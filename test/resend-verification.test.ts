import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import {
  createResendVerificationRoute,
  createResendVerificationRateLimits,
  resendVerificationMinimumResponseMs,
  resendVerificationResponseTargetMs,
  type ResendVerificationRouteDependencies,
} from '../src/pages/api/resend-verification.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createResendVerificationService } from '../src/server/subscriber/resend-verification.ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import { newSessionToken } from '../src/server/session/token.ts';
import { signupCopy } from '../src/copy/join.ts';
import { securityCopy } from '../src/copy/security.ts';

import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import type { SteamMember } from '../src/server/db/subscriber.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { normaliseEmail } from '../src/server/subscriber/normalise-email.ts';
import type { SteamId64 } from '../src/server/steam/openid.ts';
import {
  seedSteamMember,
  signedInMember,
  signupFixtureSession,
} from './helpers/steam-member-fixture.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

interface DatabaseFixture {
  readonly applicationDatabase: DatabasePool;
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e309_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationDatabaseUrl = new URL(databaseUrl);
  applicationDatabaseUrl.username = 'velskins_app';
  applicationDatabaseUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword,
    release: 'e3-09-test',
  });
  const applicationDatabase = createPool(applicationDatabaseUrl.toString());

  return {
    applicationDatabase,
    database,
    async dispose() {
      await applicationDatabase.close();
      await database.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [databaseName],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${databaseName}"` });
      await admin.close();
    },
  };
}

const requests = new WeakMap<Request, SteamMember>();
const members = new Map<string, SteamMember>();
const steamIdsByEmail = new Map<string, string>();

function pendingMember(email: string): SteamMember {
  let steamId = steamIdsByEmail.get(email);
  if (steamId === undefined) {
    steamId = String(76561198000405000n + BigInt(steamIdsByEmail.size));
    steamIdsByEmail.set(email, steamId);
    members.set(steamId, {
      ...signedInMember,
      id: randomUUID(),
      steam_id64: steamId,
      status: 'pending',
      email,
      email_normalised: normaliseEmail(email)?.normalised ?? null,
    });
  }
  return members.get(steamId)!;
}

function makeRequest(
  email: string,
  token = 'valid-token',
  accept?: string,
  member = email.startsWith('unknown@') ? signedInMember : pendingMember(email),
  csrf = signupFixtureSession.csrf,
): Request {
  const request = new Request('http://velskins.test/api/resend-verification', {
    body: new URLSearchParams({ email, turnstile_token: token, csrf }),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(accept === undefined ? {} : { Accept: accept }),
    },
    method: 'POST',
  });
  members.set(member.steam_id64, member);
  requests.set(request, member);
  return request;
}

function routeContext(request: Request, clientAddress = '203.0.113.10') {
  const member = requests.get(request);
  return {
    clientAddress,
    request,
    cookies: {
      get: () =>
        member === undefined ? undefined : { value: member.steam_id64 },
    },
  } as never;
}

function elapsedMilliseconds(startedAt: bigint): number {
  return Number(process.hrtime.bigint() - startedAt) / 1_000_000;
}

function routeDependencies(
  overrides: Partial<ResendVerificationRouteDependencies> = {},
): ResendVerificationRouteDependencies {
  return {
    verifyTurnstile: async () => 'verified',
    resolveSession: async (cookies) => {
      const steamId64 = cookies.get('fixture')?.value;
      return steamId64 === undefined
        ? null
        : { ...signupFixtureSession, steamId64: steamId64 as SteamId64 };
    },
    findMember: async (steamId64) => members.get(steamId64) ?? null,
    consumeMemberAddressRateLimit: async () => 'ok',
    consumeAddressRateLimit: async () => 'ok',
    consumeIpRateLimit: async () => 'ok',
    resendVerification: async () => ({ pendingSubscriberId: null }),
    flagChallengeTimeout: async () => undefined,
    ...overrides,
  };
}

function deterministicTiming(): Pick<
  ResendVerificationRouteDependencies,
  'monotonicClock' | 'sleep'
> {
  let elapsed = 0;
  return {
    monotonicClock: () => elapsed,
    async sleep(milliseconds) {
      elapsed += milliseconds;
    },
  };
}

test('known and unknown addresses have the same response, status, and padded timing', async () => {
  let elapsed = 0;
  const completionTimes: number[] = [];
  const route = createResendVerificationRoute(
    routeDependencies({
      monotonicClock: () => elapsed,
      async resendVerification(input) {
        elapsed +=
          input.member.email_normalised === 'known@example.test' ? 30 : 5;
        return {
          pendingSubscriberId:
            input.member.email_normalised === 'known@example.test'
              ? 'subscriber-id'
              : null,
        };
      },
      async sleep(milliseconds) {
        const deadline = elapsed + milliseconds;
        await Promise.resolve();
        elapsed = Math.max(elapsed, deadline);
      },
    }),
  );

  const known = await route(routeContext(makeRequest('known@example.test')));
  completionTimes.push(elapsed);
  elapsed = 0;
  const unknown = await route(
    routeContext(makeRequest('unknown@example.test')),
  );
  completionTimes.push(elapsed);

  assert.equal(known.status, unknown.status);
  assert.deepEqual(await known.json(), await unknown.json());
  assert.deepEqual(completionTimes, [
    resendVerificationResponseTargetMs,
    resendVerificationResponseTargetMs,
  ]);
});

test('the response floor survives a timer that wakes before a fractional deadline', async () => {
  let elapsed = 0.25;
  const startedAt = elapsed;
  let timerCalls = 0;
  const route = createResendVerificationRoute(
    routeDependencies({
      monotonicClock: () => elapsed,
      async resendVerification() {
        elapsed += 0.6;
        return { pendingSubscriberId: null };
      },
      async sleep(milliseconds) {
        timerCalls += 1;
        elapsed += Math.max(0.25, Math.trunc(milliseconds) - 0.75);
      },
    }),
  );

  const response = await route(
    routeContext(makeRequest('unknown@example.test')),
  );

  assert.equal(response.status, 200);
  assert.ok(elapsed - startedAt >= resendVerificationResponseTargetMs);
  assert.ok(timerCalls >= 2);
});

test('known resend-work errors and unknown addresses have the same accepted response timing', async () => {
  const route = createResendVerificationRoute(
    routeDependencies({
      async resendVerification(input) {
        if (input.member.email_normalised === 'known@example.test') {
          throw new Error('private resend work failed');
        }
        return { pendingSubscriberId: null };
      },
    }),
  );

  const knownStartedAt = process.hrtime.bigint();
  const known = await route(routeContext(makeRequest('known@example.test')));
  const knownElapsed = elapsedMilliseconds(knownStartedAt);
  const unknownStartedAt = process.hrtime.bigint();
  const unknown = await route(
    routeContext(makeRequest('unknown@example.test')),
  );
  const unknownElapsed = elapsedMilliseconds(unknownStartedAt);

  assert.equal(known.status, unknown.status);
  assert.deepEqual(await known.json(), await unknown.json());
  assert.ok(knownElapsed >= resendVerificationResponseTargetMs);
  assert.ok(knownElapsed < resendVerificationResponseTargetMs + 75);
  assert.ok(unknownElapsed >= resendVerificationResponseTargetMs);
  assert.ok(unknownElapsed < resendVerificationResponseTargetMs + 75);
});

test('known work exceeding the response deadline has the same response timing as unknown work', async () => {
  let knownWorkSettled: (() => void) | undefined;
  const knownWorkFinished = new Promise<void>((resolve) => {
    knownWorkSettled = resolve;
  });
  const route = createResendVerificationRoute(
    routeDependencies({
      async resendVerification(input) {
        if (input.member.email_normalised === 'known@example.test') {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, resendVerificationResponseTargetMs + 100);
          });
          knownWorkSettled?.();
        }
        return { pendingSubscriberId: null };
      },
    }),
  );

  const knownStartedAt = process.hrtime.bigint();
  const known = await route(routeContext(makeRequest('known@example.test')));
  const knownElapsed = elapsedMilliseconds(knownStartedAt);
  const unknownStartedAt = process.hrtime.bigint();
  const unknown = await route(
    routeContext(makeRequest('unknown@example.test')),
  );
  const unknownElapsed = elapsedMilliseconds(unknownStartedAt);

  assert.equal(known.status, unknown.status);
  assert.deepEqual(await known.json(), await unknown.json());
  assert.ok(knownElapsed >= resendVerificationResponseTargetMs);
  assert.ok(knownElapsed < resendVerificationResponseTargetMs + 75);
  assert.ok(unknownElapsed >= resendVerificationResponseTargetMs);
  assert.ok(unknownElapsed < resendVerificationResponseTargetMs + 75);
  await knownWorkFinished;
  assert.ok(
    resendVerificationResponseTargetMs > resendVerificationMinimumResponseMs,
  );
});

test('Turnstile is verified before rate limits and the resend service', async () => {
  const order: string[] = [];
  const route = createResendVerificationRoute(
    routeDependencies({
      async verifyTurnstile() {
        order.push('turnstile');
        return 'verified';
      },
      async consumeIpRateLimit() {
        order.push('ip');
        return 'ok';
      },
      async consumeAddressRateLimit() {
        order.push('address');
        return 'ok';
      },
      async resendVerification() {
        order.push('resend');
        return { pendingSubscriberId: null };
      },
      ...deterministicTiming(),
    }),
  );

  await route(routeContext(makeRequest('person@example.test')));
  assert.deepEqual(order, ['turnstile', 'ip', 'address', 'resend']);
});

test('a malformed body returns challenge_failed before rate limits or resend work', async () => {
  const order: string[] = [];
  const route = createResendVerificationRoute(
    routeDependencies({
      async verifyTurnstile() {
        order.push('turnstile');
        return 'verified';
      },
      async consumeIpRateLimit() {
        order.push('ip');
        return 'ok';
      },
      async resendVerification() {
        order.push('resend');
        return { pendingSubscriberId: null };
      },
    }),
  );
  const malformed = new Request(
    'http://velskins.test/api/resend-verification',
    {
      body: '{',
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    },
  );

  const response = await route(routeContext(malformed));

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'challenge_failed',
      message: "We couldn't confirm that request. Please try again.",
    },
  });
  assert.deepEqual(order, []);
});

test('both IP-prefix and normalised-address limits independently reject requests', async () => {
  let addressCalled = false;
  const ipLimited = createResendVerificationRoute(
    routeDependencies({
      consumeIpRateLimit: async () => 'rate_limited',
      async consumeAddressRateLimit() {
        addressCalled = true;
        return 'ok';
      },
      sleep: async () => undefined,
    }),
  );
  const ipResponse = await ipLimited(
    routeContext(makeRequest('one@example.test')),
  );
  assert.equal(ipResponse.status, 429);
  assert.equal(addressCalled, false);

  let receivedAddress: string | undefined;
  const addressLimited = createResendVerificationRoute(
    routeDependencies({
      async consumeMemberAddressRateLimit(id, address) {
        assert.equal(id, pendingMember('User+tag@Gmail.com').id);
        receivedAddress = address;
        return 'rate_limited';
      },
      sleep: async () => undefined,
    }),
  );
  const addressResponse = await addressLimited(
    routeContext(makeRequest('User+tag@Gmail.com')),
  );
  assert.equal(addressResponse.status, 429);
  assert.equal(receivedAddress, 'user@gmail.com');
});

test('database-backed address and IP-prefix counters reject attempts beyond their actual limits', async () => {
  const fixture = await createDatabaseFixture();
  const rateLimits = createResendVerificationRateLimits(
    fixture.applicationDatabase,
    'test-ip-prefix-pepper',
  );
  const route = createResendVerificationRoute(
    routeDependencies({
      ...rateLimits,
      clock: () => new Date('2026-09-09T12:00:00.000Z'),
      ...deterministicTiming(),
    }),
  );

  try {
    const firstAddressAttempt = await route(
      routeContext(makeRequest('address@example.test'), '203.0.113.10'),
    );
    const secondAddressAttempt = await route(
      routeContext(makeRequest('address@example.test'), '203.0.113.11'),
    );
    assert.equal(firstAddressAttempt.status, 200);
    assert.equal(secondAddressAttempt.status, 429);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await route(
        routeContext(
          makeRequest(`ip-${attempt}@example.test`),
          '198.51.100.10',
        ),
      );
      assert.equal(response.status, 200);
    }
    const sixthIpAttempt = await route(
      routeContext(makeRequest('ip-six@example.test'), '198.51.100.10'),
    );
    assert.equal(sixthIpAttempt.status, 429);
  } finally {
    await fixture.dispose();
  }
});

test('a rejected Turnstile token stops the route before either rate limit', async () => {
  const order: string[] = [];
  const route = createResendVerificationRoute(
    routeDependencies({
      async verifyTurnstile() {
        order.push('turnstile');
        return 'rejected';
      },
      async consumeIpRateLimit() {
        order.push('ip');
        return 'ok';
      },
      sleep: async () => undefined,
    }),
  );

  const response = await route(
    routeContext(makeRequest('person@example.test')),
  );
  assert.equal(response.status, 400);
  assert.deepEqual(order, ['turnstile']);
});

test('a second pending member sharing an address is silently capped without consuming the first member’s visible limit', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const first = pendingMember('shared@example.test');
    const second = {
      ...first,
      id: randomUUID(),
      steam_id64: '76561198000405999',
    };
    const work: string[] = [];
    const route = createResendVerificationRoute(
      routeDependencies({
        ...createResendVerificationRateLimits(
          fixture.applicationDatabase,
          'test-ip-prefix-pepper',
        ),
        clock: () => new Date('2026-12-01T10:00:00Z'),
        async resendVerification({ member }) {
          work.push(member.id);
          return { pendingSubscriberId: member.id };
        },
      }),
    );
    const firstResponse = await route(
      routeContext(
        makeRequest('ignored@example.test', 'valid-token', undefined, first),
      ),
    );
    const secondResponse = await route(
      routeContext(
        makeRequest('ignored@example.test', 'valid-token', undefined, second),
      ),
    );
    assert.equal(firstResponse.status, 200);
    assert.equal(secondResponse.status, 200);
    assert.deepEqual(await secondResponse.json(), await firstResponse.json());
    assert.deepEqual(work, [first.id]);
    assert.equal(
      (
        await route(
          routeContext(
            makeRequest(
              'ignored@example.test',
              'valid-token',
              undefined,
              second,
            ),
          ),
        )
      ).status,
      429,
    );
  } finally {
    await fixture.dispose();
  }
});

test('native resend mirrors the JSON outcome and keeps address buckets untouched without a pending address', async (t) => {
  // G2-1-T3: the outage case uses the real session lookup against a
  // PostgreSQL that refuses the connection, as a stopped server would.
  const unreachable = createPool(
    'postgresql://nobody:nothing@127.0.0.1:1/none',
  );
  t.after(() => unreachable.close());
  const sessionCookie = {
    get: (name: string) =>
      name === '__Host-velskins_session'
        ? { value: newSessionToken() }
        : undefined,
  } as unknown as Parameters<typeof resolvePageSession>[0];
  const accepted = {
    status: 'pending',
    message: resendVerificationCopy.accepted,
  };
  const error = (code: string, message: string) => ({
    error: { code, message },
  });
  const pending = pendingMember('person@example.test');
  const cases = [
    {
      member: { ...pending, status: 'unsubscribed' as const },
      status: 400,
      body: error('invalid_input', signupCopy.invalidInput),
      location: '/?join=error-rejected',
    },
    {
      member: { ...pending, status: 'disqualified' as const },
      status: 400,
      body: error('invalid_input', signupCopy.invalidInput),
      location: '/?join=error-rejected',
    },
    { member: signedInMember, status: 200, body: accepted, location: '/' },
    {
      member: { ...pending, status: 'verified' as const },
      status: 200,
      body: accepted,
      location: '/',
    },
    {
      member: pending,
      status: 400,
      body: error('challenge_failed', resendVerificationCopy.challengeFailed),
      location: '/?join=error-challenge',
      deps: { verifyTurnstile: async () => 'rejected' as const },
    },
    {
      member: pending,
      status: 401,
      body: error('session_required', securityCopy.sessionRequired),
      location: '/',
      deps: { resolveSession: async () => null },
    },
    {
      member: pending,
      status: 403,
      body: error('csrf_failed', securityCopy.csrfFailed),
      location: '/?join=error-challenge',
      csrf: 'invalid',
    },
    {
      member: pending,
      status: 429,
      body: error('rate_limited', resendVerificationCopy.rateLimited),
      location: '/?join=error-rate-limited',
      deps: { consumeIpRateLimit: async () => 'rate_limited' as const },
    },
    {
      member: pending,
      status: 503,
      body: error('unavailable', resendVerificationCopy.unavailable),
      location: '/?join=error-unavailable',
      deps: {
        resolveSession: () =>
          resolvePageSession(sessionCookie, false, unreachable),
      },
    },
  ];
  for (const item of cases) {
    const work: string[] = [];
    const route = createResendVerificationRoute(
      routeDependencies({
        ...deterministicTiming(),
        ...item.deps,
        consumeMemberAddressRateLimit: async () => {
          work.push('member bucket');
          return 'ok';
        },
        consumeAddressRateLimit: async () => {
          work.push('address bucket');
          return 'ok';
        },
        resendVerification: async () => {
          work.push('mail');
          return { pendingSubscriberId: null };
        },
      }),
    );
    const send = (accept?: string) =>
      route(
        routeContext(
          makeRequest(
            'not an address',
            'valid-token',
            accept,
            item.member,
            item.csrf,
          ),
        ),
      );
    const json = await send();
    const native = await send('text/html');
    assert.equal(json.status, item.status);
    assert.deepEqual(await json.json(), item.body);
    assert.equal(native.status, 303);
    assert.equal(native.headers.get('Location'), item.location);
    assert.equal(
      native.headers.get('Retry-After'),
      json.headers.get('Retry-After'),
    );
    assert.deepEqual(work, []);
  }
});

test('a Turnstile timeout uses the strict IP limit and flags a pending row without changing the response', async () => {
  let strict: boolean | undefined;
  const flagged: string[] = [];
  const route = createResendVerificationRoute(
    routeDependencies({
      verifyTurnstile: async () => 'unavailable',
      async consumeIpRateLimit(_ip, _now, strictLimit) {
        strict = strictLimit;
        return 'ok';
      },
      resendVerification: async () => ({ pendingSubscriberId: 'pending-id' }),
      async flagChallengeTimeout(subscriberId) {
        flagged.push(subscriberId);
      },
      ...deterministicTiming(),
    }),
  );

  const response = await route(
    routeContext(makeRequest('person@example.test')),
  );
  assert.equal(response.status, 200);
  assert.equal(strict, true);
  assert.deepEqual(flagged, ['pending-id']);
});

test('through the application role, only a pending subscriber receives a newly queued verification token and mail', async () => {
  const fixture = await createDatabaseFixture();
  const resendVerification = createResendVerificationService(
    fixture.applicationDatabase,
  );
  const now = new Date('2026-09-09T12:00:00.000Z');

  try {
    const pendingMember = await seedSteamMember(
      fixture.applicationDatabase,
      now,
    );
    const verifiedMember = await seedSteamMember(
      fixture.applicationDatabase,
      now,
    );
    const unknownMember = await seedSteamMember(
      fixture.applicationDatabase,
      now,
    );
    const pendingId = pendingMember.id;
    const repository = createSubscriberRepository(fixture.applicationDatabase);
    for (const [member, email] of [
      [pendingMember, 'pending@example.test'],
      [verifiedMember, 'verified@example.test'],
    ] as const) {
      await repository.acceptEmail(member, {
        email,
        emailNormalised: email,
        emailDomain: 'example.test',
        now,
        agePolicy: '18_plus',
        marketingVersion: null,
        giveawayOptIn: false,
        prefixHash: null,
      });
    }
    await fixture.database.execute({
      text: "UPDATE subscriber SET status = 'verified', verified_at = $2 WHERE id = $1",
      values: [verifiedMember.id, now],
    });
    const verificationUrl = (token: string) =>
      `http://velskins.test/verify?token=${token}`;
    const pending = await resendVerification({
      member: {
        ...pendingMember,
        status: 'pending',
        email_normalised: 'pending@example.test',
      },
      now,
      verificationUrl,
    });
    const route = createResendVerificationRoute(
      routeDependencies({
        findMember: (steamId64) => repository.findSteamMember(steamId64),
        resendVerification,
        ...deterministicTiming(),
      }),
    );
    const [verified, unknown] = await Promise.all([
      route(
        routeContext(
          makeRequest(
            'ignored@example.test',
            'valid-token',
            undefined,
            verifiedMember,
          ),
        ),
      ),
      route(
        routeContext(
          makeRequest(
            'ignored@example.test',
            'valid-token',
            undefined,
            unknownMember,
          ),
        ),
      ),
    ]);
    for (const ignored of [verified, unknown]) {
      assert.equal(ignored.status, 200);
      assert.deepEqual(await ignored.json(), {
        status: 'pending',
        message: resendVerificationCopy.accepted,
      });
    }

    assert.deepEqual(pending, { pendingSubscriberId: pendingId });
    const tokenCount = await fixture.database.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM verification_token',
    });
    const emailCount = await fixture.database.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM email_send',
    });
    assert.equal(tokenCount?.count, '2');
    assert.equal(emailCount?.count, '1');
  } finally {
    await fixture.dispose();
  }
});
