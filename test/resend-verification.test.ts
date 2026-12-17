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

function makeRequest(email: string, token = 'valid-token'): Request {
  return new Request('http://valstara.test/api/resend-verification', {
    body: new URLSearchParams({ email, turnstile_token: token }),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    method: 'POST',
  });
}

function routeContext(request: Request, clientAddress = '203.0.113.10') {
  return { clientAddress, request } as never;
}

function elapsedMilliseconds(startedAt: bigint): number {
  return Number(process.hrtime.bigint() - startedAt) / 1_000_000;
}

function routeDependencies(
  overrides: Partial<ResendVerificationRouteDependencies> = {},
): ResendVerificationRouteDependencies {
  return {
    verifyTurnstile: async () => 'verified',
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
        elapsed += input.email === 'known@example.test' ? 30 : 5;
        return {
          pendingSubscriberId:
            input.email === 'known@example.test' ? 'subscriber-id' : null,
        };
      },
      async sleep(milliseconds) {
        elapsed += milliseconds;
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
        if (input.email === 'known@example.test') {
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
        if (input.email === 'known@example.test') {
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
    'http://valstara.test/api/resend-verification',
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
      async consumeAddressRateLimit(address) {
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
  const pendingId = randomUUID();
  const verifiedId = randomUUID();
  const now = new Date('2026-09-09T12:00:00.000Z');

  try {
    await fixture.database.execute({
      text: `
        INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
        VALUES
          ($1, 'pending@example.test', 'pending@example.test', 'example.test', 'pending'),
          ($2, 'verified@example.test', 'verified@example.test', 'example.test', 'verified')
      `,
      values: [pendingId, verifiedId],
    });

    const pending = await resendVerification({
      email: 'pending@example.test',
      now,
      verificationUrl: (token) => `http://valstara.test/verify?token=${token}`,
    });
    const verified = await resendVerification({
      email: 'verified@example.test',
      now,
      verificationUrl: (token) => `http://valstara.test/verify?token=${token}`,
    });
    const unknown = await resendVerification({
      email: 'unknown@example.test',
      now,
      verificationUrl: (token) => `http://valstara.test/verify?token=${token}`,
    });

    assert.deepEqual(pending, { pendingSubscriberId: pendingId });
    assert.deepEqual(verified, { pendingSubscriberId: null });
    assert.deepEqual(unknown, { pendingSubscriberId: null });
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
