import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  marketingOptInCopy,
  marketingOptInVersionsByAgePolicy,
  marketingOptInWordingByVersion,
} from '../src/copy/marketing.ts';

import {
  POST as signupPost,
  createSignupRoute,
  signupErrorCatalogue,
  type SignupRouteDependencies,
} from '../src/pages/api/signup.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { DatabaseUnavailableError } from '../src/server/db/errors.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { signupCopy } from '../src/copy/join.ts';
import { securityCopy } from '../src/copy/security.ts';
import { emailStepAnswer } from '../src/server/subscriber/native-answer.ts';
import {
  seedSteamMember,
  seedSteamSession,
  signedInMember,
  signupFixtureSession,
} from './helpers/steam-member-fixture.ts';
import {
  createSignupService,
  type SignupInput,
  type SignupOutcome,
} from '../src/server/subscriber/signup.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import type { VerificationTestMail } from '../src/server/subscriber/verification-mail.ts';

const pendingSubscriber = {
  ...signedInMember,
  email: 'person@example.test',
  email_normalised: 'person@example.test',
  status: 'pending',
} as const;

function makeRequest(
  fields: Record<string, string> = {
    email: 'person@example.test',
    turnstile_token: 'valid-token',
  },
  accept?: string,
  csrf = signupFixtureSession.csrf,
): Request {
  return new Request('http://velskins.test/api/signup', {
    method: 'POST',
    body: new URLSearchParams({ csrf, ...fields }),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(accept === undefined ? {} : { Accept: accept }),
    },
  });
}

function routeContext(
  request: Request,
  clientAddress = '203.0.113.10',
  cookies?: Awaited<ReturnType<typeof seedSteamSession>>['cookies'],
) {
  return { clientAddress, request, cookies } as never;
}

function deps(
  overrides: Partial<SignupRouteDependencies> = {},
): SignupRouteDependencies {
  return {
    isSignupEnabled: async () => true,
    verifyTurnstile: async () => 'verified',
    consumeIpRateLimit: async () => 'ok',
    signup: async (): Promise<SignupOutcome> => ({
      kind: 'created',
      subscriber: pendingSubscriber,
    }),
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'signup-route-test-pepper',
    resolveSession: async () => signupFixtureSession,
    findMember: async () => signedInMember,
    monotonicClock: () => 500,
    sleep: async () => undefined,
    ...overrides,
  };
}

test('legacy location fields are ignored and marketing opt-in never changes the accepted response', async () => {
  const received: unknown[] = [];
  const route = createSignupRoute(
    deps({
      async signup(input) {
        received.push(input);
        return { kind: 'created', subscriber: pendingSubscriber };
      },
    }),
  );
  const ordinary = await route(routeContext(makeRequest()));
  const legacy = await route(
    routeContext(
      makeRequest({
        email: 'person@example.test',
        turnstile_token: 'valid-token',
        country: 'CA',
        region: 'QC',
        marketing_opt_in: marketingOptInCopy.version,
      }),
    ),
  );
  assert.equal(ordinary.status, 200);
  assert.equal(legacy.status, 200);
  assert.deepEqual(await ordinary.json(), await legacy.json());
  assert.equal(
    (received[0] as { marketingOptInVersion: string | null })
      .marketingOptInVersion,
    null,
  );
  assert.equal(
    (received[1] as { marketingOptInVersion: string | null })
      .marketingOptInVersion,
    'v4',
  );
  assert.equal('country' in (received[1] as object), false);
  assert.equal('region' in (received[1] as object), false);
});

test('a form left open across a marketing copy version change keeps its shown version and accepted response', async () => {
  const received: Array<string | null> = [];
  const route = createSignupRoute(
    deps({
      async signup(input) {
        received.push(input.marketingOptInVersion ?? null);
        return { kind: 'created', subscriber: pendingSubscriber };
      },
    }),
  );
  const copy = marketingOptInCopy as { version: string; wording: string };
  const wordingByVersion = marketingOptInWordingByVersion as Record<
    string,
    string
  >;
  // v2 is the 16+ wording of the 13+ form (E11.8-06), so the next 18+
  // wording is simulated under an unused version.
  const adultVersions = marketingOptInVersionsByAgePolicy[
    '18_plus'
  ] as unknown as string[];
  const originalVersion = copy.version;
  const originalWording = copy.wording;
  try {
    // A cached form still submits v1 after a deployment starts rendering v9.
    wordingByVersion.v9 = 'New marketing opt-in wording.';
    adultVersions.push('v9');
    copy.version = 'v9';
    copy.wording = wordingByVersion.v9;
    const unticked = await route(routeContext(makeRequest()));
    const ticked = await route(
      routeContext(
        makeRequest({
          email: 'person@example.test',
          turnstile_token: 'valid-token',
          marketing_opt_in: originalVersion,
        }),
      ),
    );
    assert.equal(ticked.status, 200);
    const untickedBody = await unticked.json();
    assert.deepEqual(await ticked.json(), untickedBody);
    const current = await route(
      routeContext(
        makeRequest({
          email: 'person@example.test',
          turnstile_token: 'valid-token',
          marketing_opt_in: copy.version,
        }),
      ),
    );
    assert.equal(current.status, 200);
    assert.deepEqual(await current.json(), untickedBody);
    assert.deepEqual(received, [null, originalVersion, 'v9']);
  } finally {
    copy.version = originalVersion;
    copy.wording = originalWording;
    adultVersions.splice(adultVersions.indexOf('v9'), 1);
    delete wordingByVersion.v9;
  }
});

// --- Order of operations ----------------------------------------------------

test('the waiting room, Turnstile, session, CSRF, flag and rate limit precede the e-mail step', async () => {
  const order: string[] = [];
  const route = createSignupRoute(
    deps({
      async admit() {
        order.push('waiting-room');
        return () => {};
      },
      async resolveSession() {
        order.push('session');
        return signupFixtureSession;
      },
      async findMember() {
        order.push('member');
        return signedInMember;
      },
      async isSignupEnabled() {
        order.push('flag');
        return true;
      },
      async verifyTurnstile() {
        order.push('turnstile');
        return 'verified';
      },
      async consumeIpRateLimit() {
        order.push('rate-limit');
        return 'ok';
      },
      async signup() {
        order.push('signup');
        return { kind: 'created', subscriber: pendingSubscriber };
      },
    }),
  );

  const response = await route(routeContext(makeRequest()));
  assert.equal(response.status, 200);
  assert.deepEqual(order, [
    'waiting-room',
    'turnstile',
    'session',
    'flag',
    'rate-limit',
    'member',
    'signup',
  ]);

  order.length = 0;
  const invalidCsrf = await route(
    routeContext(makeRequest(undefined, undefined, 'wrong')),
  );
  assert.equal(invalidCsrf.status, 403);
  assert.equal((await invalidCsrf.json()).error.code, 'csrf_failed');
  assert.deepEqual(order, ['waiting-room', 'turnstile', 'session']);
});

test('each rejected signup emits its closed reason code once, while flag-off emits none', async () => {
  const cases: Array<{
    reason: keyof typeof signupErrorCatalogue;
    overrides: Partial<SignupRouteDependencies>;
    fields?: Record<string, string>;
  }> = [
    {
      reason: 'challenge_failed',
      overrides: { verifyTurnstile: async () => 'rejected' },
    },
    {
      reason: 'rate_limited',
      overrides: {
        consumeIpRateLimit: async () => ({ retryAfterSeconds: 600 }),
      },
    },
    {
      reason: 'invalid_input',
      overrides: {},
      fields: { turnstile_token: 'valid-token' },
    },
    {
      reason: 'invalid_email',
      overrides: { signup: async () => ({ kind: 'invalid_email' }) },
    },
    {
      reason: 'blocked_domain',
      overrides: { signup: async () => ({ kind: 'blocked_domain' }) },
    },
    {
      reason: 'unavailable',
      overrides: {
        isSignupEnabled: async () => {
          throw new DatabaseUnavailableError(new Error('down'));
        },
      },
    },
    {
      reason: 'unavailable',
      overrides: {
        signup: async () => {
          throw new DatabaseUnavailableError('offline');
        },
      },
    },
    {
      reason: 'internal',
      overrides: {
        signup: async () => {
          throw new Error('failure');
        },
      },
    },
  ];
  for (const { reason, overrides, fields } of cases) {
    const events: string[] = [];
    const route = createSignupRoute(
      deps({
        ...overrides,
        onRejected: (code) => events.push(code),
      }),
    );
    const response = await route(routeContext(makeRequest(fields)));
    assert.equal((await response.json()).error.code, reason);
    assert.deepEqual(events, [reason]);
  }
  const events: string[] = [];
  const paused = createSignupRoute(
    deps({
      isSignupEnabled: async () => false,
      onRejected: (reason) => events.push(reason),
    }),
  );
  assert.equal(
    (await (await paused(routeContext(makeRequest()))).json()).status,
    'paused',
  );
  assert.deepEqual(events, []);
});

test('a rejected Turnstile token stops the route before the rate limit or any work', async () => {
  const order: string[] = [];
  const route = createSignupRoute(
    deps({
      async verifyTurnstile() {
        order.push('turnstile');
        return 'rejected';
      },
      async consumeIpRateLimit() {
        order.push('rate-limit');
        return 'ok';
      },
      async signup() {
        order.push('signup');
        return { kind: 'created', subscriber: pendingSubscriber };
      },
    }),
  );

  const response = await route(
    routeContext(
      makeRequest({ country: 'GB', email: 'a@b.co', turnstile_token: 'nope' }),
    ),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'challenge_failed');
  assert.deepEqual(order, ['turnstile']);
});

// --- Provider timeout: accept, strict limits, flag the row -----------------

test('a Turnstile provider timeout accepts the signup, applies the strict limit, and flags the row', async () => {
  const order: string[] = [];
  const flagged: string[] = [];
  let strictArgument: boolean | undefined;
  const route = createSignupRoute(
    deps({
      async verifyTurnstile() {
        order.push('turnstile');
        return 'unavailable';
      },
      async consumeIpRateLimit(_ip, _now, strict) {
        order.push('rate-limit');
        strictArgument = strict;
        return 'ok';
      },
      async signup() {
        order.push('signup');
        return { kind: 'created', subscriber: pendingSubscriber };
      },
      async flagChallengeTimeout(subscriberId) {
        order.push('flag');
        flagged.push(subscriberId);
      },
    }),
  );

  const response = await route(routeContext(makeRequest()));
  // Accepted — a real person is never rejected because Cloudflare was slow.
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'pending');
  // The rate limit ran in strict mode, and the row was flagged after the upsert.
  assert.equal(strictArgument, true);
  assert.deepEqual(order, ['turnstile', 'rate-limit', 'signup', 'flag']);
  assert.deepEqual(flagged, [pendingSubscriber.id]);
});

test('the strict limit can still reject a timed-out request, and then nothing is signed up or flagged', async () => {
  let signupCalled = false;
  let flagCalled = false;
  const route = createSignupRoute(
    deps({
      verifyTurnstile: async () => 'unavailable',
      consumeIpRateLimit: async () => ({ retryAfterSeconds: 600 }),
      async signup() {
        signupCalled = true;
        return { kind: 'created', subscriber: pendingSubscriber };
      },
      async flagChallengeTimeout() {
        flagCalled = true;
      },
    }),
  );

  const response = await route(routeContext(makeRequest()));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '600');
  assert.equal(
    (await response.clone().json()).error.message,
    'Too many attempts — try again in 10 minutes.',
  );
  assert.equal((await response.json()).error.code, 'rate_limited');
  assert.equal(signupCalled, false);
  assert.equal(flagCalled, false);
});

test('an already-verified repeat during a timeout is not flagged', async () => {
  let flagCalled = false;
  const route = createSignupRoute(
    deps({
      verifyTurnstile: async () => 'unavailable',
      findMember: async () => ({
        ...pendingSubscriber,
        status: 'verified',
        verified_at: new Date('2026-12-01'),
      }),
      async flagChallengeTimeout() {
        flagCalled = true;
      },
    }),
  );

  const response = await route(routeContext(makeRequest()));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'pending');
  assert.equal(flagCalled, false);
});

test('a failed flag write never turns a committed signup into an error', async () => {
  const route = createSignupRoute(
    deps({
      verifyTurnstile: async () => 'unavailable',
      async flagChallengeTimeout() {
        throw new Error('flag store down');
      },
    }),
  );

  const response = await route(routeContext(makeRequest()));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'pending');
});

test('a confirmed challenge uses the normal limit and never flags', async () => {
  let strictArgument: boolean | undefined;
  let flagCalled = false;
  const route = createSignupRoute(
    deps({
      verifyTurnstile: async () => 'verified',
      async consumeIpRateLimit(_ip, _now, strict) {
        strictArgument = strict;
        return 'ok';
      },
      async flagChallengeTimeout() {
        flagCalled = true;
      },
    }),
  );

  const response = await route(routeContext(makeRequest()));
  assert.equal(response.status, 200);
  assert.equal(strictArgument, false);
  assert.equal(flagCalled, false);
});

test('the rate limit runs before validation — a rate-limited request with a bad body is rate_limited, not invalid_input', async () => {
  let signupCalled = false;
  const route = createSignupRoute(
    deps({
      async consumeIpRateLimit() {
        return { retryAfterSeconds: 600 };
      },
      async signup() {
        signupCalled = true;
        return { kind: 'created', subscriber: pendingSubscriber };
      },
    }),
  );

  // The rate limit is checked before signup work, so the honest 429 wins.
  const response = await route(
    routeContext(
      makeRequest({
        email: 'limited@example.test',
        turnstile_token: 'valid-token',
      }),
    ),
  );
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, 'rate_limited');
  assert.equal(signupCalled, false);
});

test('validation runs before the signup module — a missing email never reaches it', async () => {
  let signupCalled = false;
  const route = createSignupRoute(
    deps({
      async signup() {
        signupCalled = true;
        return { kind: 'created', subscriber: pendingSubscriber };
      },
    }),
  );

  const response = await route(
    routeContext(
      makeRequest({
        turnstile_token: 'valid-token',
      }),
    ),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_input');
  assert.equal(signupCalled, false);
});

// --- Flag off ---------------------------------------------------------------

test('with signup.enabled off the route verifies Turnstile first, returns an honest paused response, and does no database work', async () => {
  let turnstileCalled = false;
  let rateLimitCalled = false;
  let signupCalled = false;
  const route = createSignupRoute(
    deps({
      isSignupEnabled: async () => false,
      async verifyTurnstile() {
        turnstileCalled = true;
        return 'verified';
      },
      async consumeIpRateLimit() {
        rateLimitCalled = true;
        return 'ok';
      },
      async signup() {
        signupCalled = true;
        return { kind: 'created', subscriber: pendingSubscriber };
      },
    }),
  );

  const response = await route(routeContext(makeRequest()));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'paused');
  assert.equal(typeof body.message, 'string');
  assert.equal(turnstileCalled, true);
  assert.equal(rateLimitCalled, false);
  assert.equal(signupCalled, false);
});

// --- Error and success mapping, and the no-position rule --------------------

test('unknown, pending, and verified outcomes share the real 500ms response boundary', async () => {
  const outcomes: SignupOutcome[] = [
    { kind: 'created', subscriber: pendingSubscriber },
    {
      kind: 'existing',
      subscriber: pendingSubscriber,
    },
    {
      kind: 'already_verified',
    },
  ];

  const elapsed = await Promise.all(
    outcomes.map(async (outcome, index) => {
      const route = createSignupRoute({
        ...deps(),
        monotonicClock: undefined,
        sleep: undefined,
        async signup() {
          await new Promise((resolve) => setTimeout(resolve, index * 30));
          return outcome;
        },
      });
      const started = performance.now();
      const response = await route(routeContext(makeRequest()));
      assert.equal(response.status, 200);
      return performance.now() - started;
    }),
  );

  for (const duration of elapsed) {
    assert.ok(
      duration >= 475,
      `response returned before its boundary: ${duration}`,
    );
  }
  assert.ok(Math.max(...elapsed) - Math.min(...elapsed) < 75);
});

test('each error outcome maps to the documented code', async () => {
  const missingToken = await createSignupRoute(deps()).call(
    null,
    routeContext(makeRequest({ country: 'GB', email: 'a@b.co' })),
  );
  assert.equal(missingToken.status, 400);
  assert.equal((await missingToken.json()).error.code, 'challenge_failed');

  let emptyTokenVerified = false;
  const emptyToken = await createSignupRoute(
    deps({
      async verifyTurnstile() {
        emptyTokenVerified = true;
        return 'verified';
      },
    }),
  )(
    routeContext(
      makeRequest({ country: 'GB', email: 'a@b.co', turnstile_token: '' }),
    ),
  );
  assert.equal(emptyToken.status, 400);
  assert.equal((await emptyToken.json()).error.code, 'challenge_failed');
  assert.equal(emptyTokenVerified, false);

  const invalidEmail = await createSignupRoute(
    deps({ signup: async () => ({ kind: 'invalid_email' }) }),
  )(routeContext(makeRequest()));
  assert.equal(invalidEmail.status, 400);
  assert.equal((await invalidEmail.json()).error.code, 'invalid_email');

  const blockedDomain = await createSignupRoute(
    deps({ signup: async () => ({ kind: 'blocked_domain' }) }),
  )(routeContext(makeRequest()));
  assert.equal(blockedDomain.status, 400);
  assert.deepEqual(await blockedDomain.json(), {
    error: {
      code: 'blocked_domain',
      message: 'Use a permanent email address to join the waitlist.',
    },
  });
});

test('a database outage maps to unavailable, and an unexpected error maps to internal', async () => {
  const rateLimitOutage = await createSignupRoute(
    deps({
      async consumeIpRateLimit() {
        throw new DatabaseUnavailableError(new Error('down'));
      },
    }),
  )(routeContext(makeRequest()));
  assert.equal(rateLimitOutage.status, 503);
  assert.equal((await rateLimitOutage.json()).error.code, 'unavailable');

  const signupOutage = await createSignupRoute(
    deps({
      async signup() {
        throw new DatabaseUnavailableError(new Error('down'));
      },
    }),
  )(routeContext(makeRequest()));
  assert.equal(signupOutage.status, 503);
  assert.equal((await signupOutage.json()).error.code, 'unavailable');

  const unexpected = await createSignupRoute(
    deps({
      async signup() {
        throw new Error('unexpected');
      },
    }),
  )(routeContext(makeRequest()));
  assert.equal(unexpected.status, 500);
  assert.equal((await unexpected.json()).error.code, 'internal');
});

// --- The closed code set ----------------------------------------------------

test('every code the route can return is in the documented closed set with the same status', () => {
  const doc = readFileSync(
    fileURLToPath(new URL('../docs/api/README.md', import.meta.url)),
    'utf8',
  );
  const documented = new Map<string, number>();
  for (const match of doc.matchAll(/^\|\s*`([a-z_]+)`\s*\|\s*(\d{3})\s*\|/gm)) {
    documented.set(match[1] as string, Number(match[2]));
  }

  // Sanity: the table was actually parsed.
  assert.ok(documented.size >= 10, 'the closed code set table did not parse');

  for (const [code, status] of Object.entries(signupErrorCatalogue)) {
    assert.equal(
      documented.get(code),
      status,
      `${code} must be documented at HTTP ${status}`,
    );
  }
  assert.equal(documented.has('already_verified'), false);
});

// --- Default wiring against a real database ---------------------------------

test('the default POST route verifies Turnstile and queues one mail without a direct provider send', async () => {
  const databaseName = `velskins_e302route_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database: DatabasePool = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword:
      process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only',
    release: 'e3-02-route-test',
  });

  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  process.env.ADMIN_CREDENTIAL = 'signup-route-admin-credential-32-chars';
  process.env.ADMIN_TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  process.env.DATABASE_URL = databaseUrl.toString();
  process.env.IP_PREFIX_PEPPER = 'route-test-pepper';
  process.env.REFERRAL_SIGNING_SECRET = 'route-test-referral-signing-secret';
  process.env.TURNSTILE_SECRET_KEY = 'route-test-turnstile-secret';
  process.env.RESEND_API_KEY = 'route-test-resend-key';
  process.env.RESEND_DKIM_EXPECTED_VALUE = 'p=test-public-key';
  process.env.RESEND_KEY_MODE = 'test';
  process.env.RESEND_RSEND_CNAME_EXPECTED_TARGET = 'rsend-euw1.forge.rmta.net';
  process.env.RESEND_SEND_CNAME_EXPECTED_TARGET = 'send.forge.rmta.net';
  process.env.RESEND_SENDING_DOMAIN = 'send.valstara.com';
  const requests: string[] = [];
  const analyticsPayloads: unknown[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    requests.push(url);
    if (url.includes('challenges.cloudflare.com')) {
      return Response.json({ success: true });
    }
    if (url === 'http://umami:3000/api/send') {
      analyticsPayloads.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true });
    }
    throw new Error(`Unexpected provider request: ${url}`);
  }) as typeof globalThis.fetch;

  try {
    await database.execute({
      text: "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('signup.enabled', true, 'test')",
    });
    const member = await seedSteamMember(database, new Date('2026-12-01'));
    const session = await seedSteamSession(database, member.steam_id64);
    const response = await signupPost(
      routeContext(
        makeRequest(
          {
            email: 'default-route@gmail.com',
            turnstile_token: 'token',
          },
          undefined,
          session.csrf,
        ),
        '203.0.113.10',
        session.cookies,
      ),
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'pending');

    const count = await database.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM subscriber',
    });
    assert.equal(count?.count, '1');
    const queued = await database.readOne<{ count: string }>({
      text: "SELECT count(*)::text AS count FROM email_send WHERE state = 'queued'",
    });
    assert.equal(queued?.count, '1');
    assert.deepEqual(requests, [
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      'http://umami:3000/api/send',
    ]);
    assert.deepEqual(analyticsPayloads, [
      {
        type: 'event',
        payload: {
          website: 'a4041033-3269-4a73-8772-c16f9bdf1a33',
          hostname: 'valstara.com',
          url: '/',
          name: 'signup_submitted',
          data: {
            source_bucket: 'direct',
            had_ref: false,
            marketing_opt_in: false,
          },
        },
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of [
      'ADMIN_CREDENTIAL',
      'ADMIN_TOTP_SECRET',
      'DATABASE_URL',
      'IP_PREFIX_PEPPER',
      'TURNSTILE_SECRET_KEY',
      'RESEND_API_KEY',
      'RESEND_DKIM_EXPECTED_VALUE',
      'RESEND_KEY_MODE',
      'RESEND_RSEND_CNAME_EXPECTED_TARGET',
      'RESEND_SEND_CNAME_EXPECTED_TARGET',
      'RESEND_SENDING_DOMAIN',
    ]) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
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
  }
});

const nativeAnswers = [
  [undefined, '/'],
  ['challenge_failed', '/?join=error-challenge'],
  ['csrf_failed', '/?join=error-challenge'],
  ['invalid_input', '/?join=error-rejected'],
  ['invalid_email', '/?join=error-rejected'],
  ['blocked_domain', '/?join=error-rejected'],
  ['rate_limited', '/?join=error-rate-limited'],
  ['unavailable', '/?join=error-unavailable'],
  ['internal', '/?join=error-unavailable'],
  ['session_required', '/'],
] as const;

test('the shared native answer maps every outcome and preserves Retry-After only for rate limiting', async () => {
  for (const [code, location] of nativeAnswers) {
    const json = Response.json(
      { example: 'JSON unchanged' },
      {
        status: code === undefined ? 200 : signupErrorCatalogue[code],
        headers: { 'Retry-After': '90' },
      },
    );
    const response = emailStepAnswer(
      makeRequest(undefined, 'text/html,application/xhtml+xml'),
      json,
      code,
    );
    assert.equal(response.status, 303, code);
    assert.equal(response.headers.get('Location'), location, code);
    assert.equal(
      response.headers.get('Retry-After'),
      code === 'rate_limited' ? '90' : null,
    );
    assert.equal(await response.text(), '');
    assert.equal(emailStepAnswer(makeRequest(), json, code), json);
    assert.equal(
      emailStepAnswer(makeRequest(undefined, 'application/json'), json, code),
      json,
    );
  }
});

test('native and JSON e-mail step requests apply the same outcomes', async () => {
  const accepted = { status: 'pending', message: signupCopy.pending };
  const broken = (error: Error) => async () => {
    throw error;
  };
  const cases: {
    code:
      | keyof typeof signupErrorCatalogue
      | 'accepted'
      | 'pending-repeat'
      | 'already-verified'
      | 'paused';
    fields?: Record<string, string>;
    overrides?: Partial<SignupRouteDependencies>;
    body?: Record<string, string>;
    message?: string;
  }[] = [
    {
      code: 'accepted',
      body: { ...accepted, maskedEmail: 'p***@example.test' },
    },
    {
      code: 'pending-repeat',
      fields: {
        turnstile_token: 'valid-token',
        email: 'different@example.test',
      },
      overrides: { findMember: async () => pendingSubscriber },
      body: { ...accepted, maskedEmail: 'p***@example.test' },
    },
    {
      code: 'already-verified',
      overrides: {
        findMember: async () => ({
          ...pendingSubscriber,
          status: 'verified',
          verified_at: new Date('2026-12-01'),
        }),
      },
      body: accepted,
    },
    {
      code: 'paused',
      overrides: { isSignupEnabled: async () => false },
      body: { status: 'paused', message: signupCopy.paused },
    },
    {
      code: 'challenge_failed',
      fields: { email: 'person@example.test' },
      message: signupCopy.challengeFailed,
    },
    {
      code: 'csrf_failed',
      fields: { turnstile_token: 'valid-token', csrf: 'wrong' },
      message: securityCopy.csrfFailed,
    },
    {
      code: 'session_required',
      overrides: { resolveSession: async () => null },
      message: securityCopy.sessionRequired,
    },
    {
      code: 'invalid_input',
      fields: { turnstile_token: 'valid-token' },
      message: signupCopy.invalidInput,
    },
    {
      code: 'invalid_email',
      overrides: { signup: async () => ({ kind: 'invalid_email' }) },
      message: signupCopy.invalidEmail,
    },
    {
      code: 'blocked_domain',
      overrides: { signup: async () => ({ kind: 'blocked_domain' }) },
      message: signupCopy.blockedDomain,
    },
    {
      code: 'rate_limited',
      overrides: {
        consumeIpRateLimit: async () => ({ retryAfterSeconds: 90 }),
      },
      message: signupCopy.rateLimitedWait(2),
    },
    {
      code: 'unavailable',
      overrides: { signup: broken(new DatabaseUnavailableError('offline')) },
      message: signupCopy.unavailable,
    },
    {
      code: 'internal',
      overrides: { signup: broken(new Error('failure')) },
      message: signupCopy.internal,
    },
    ...['disqualified', 'unsubscribed'].map((status) => ({
      code: 'invalid_input' as const,
      fields: { turnstile_token: 'valid-token', email: 'not an address' },
      overrides: { findMember: async () => ({ ...pendingSubscriber, status }) },
      message: signupCopy.invalidInput,
    })),
  ];

  for (const { code, fields, overrides, body, message } of cases) {
    let work = 0;
    const route = createSignupRoute(
      deps({
        async signup() {
          work += 1;
          return { kind: 'created', subscriber: pendingSubscriber };
        },
        flagChallengeTimeout: async () => assert.fail('Unexpected fraud flag'),
        ...overrides,
      }),
    );
    const native = await route(routeContext(makeRequest(fields, 'text/html')));
    const json = await route(routeContext(makeRequest(fields)));
    assert.equal(native.status, 303, code);
    const expectedCode = Object.hasOwn(signupErrorCatalogue, code)
      ? (code as keyof typeof signupErrorCatalogue)
      : undefined;
    assert.equal(
      native.headers.get('Location'),
      nativeAnswers.find(([value]) => value === expectedCode)?.[1],
      code,
    );
    assert.equal(
      json.status,
      expectedCode === undefined ? 200 : signupErrorCatalogue[expectedCode],
      code,
    );
    assert.deepEqual(
      await json.json(),
      body ?? { error: { code, message } },
      code,
    );
    assert.equal(
      native.headers.get('Retry-After'),
      json.headers.get('Retry-After'),
      code,
    );
    assert.equal(work, code === 'accepted' ? 2 : 0, code);
  }
});

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

interface DatabaseFixture {
  readonly database: DatabasePool;
  readonly applicationDatabase: DatabasePool;
  dispose(): Promise<void>;
}

async function createSignupDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e302svc_${randomUUID().replaceAll('-', '')}`;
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
    release: 'e3-02-service-test',
  });
  const applicationDatabase = createPool(applicationDatabaseUrl.toString());

  return {
    database,
    applicationDatabase,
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

test('the Compose application role can complete the signup write path', async () => {
  const fixture = await createSignupDatabaseFixture();
  const signup = createSignupService(fixture.applicationDatabase, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-10T12:00:00.000Z'),
    async sendVerificationMail() {},
  });

  try {
    const member = await seedSteamMember(
      fixture.database,
      new Date('2026-09-06T11:59:00.000Z'),
    );
    assert.equal(
      (await signup(inputFor(member, 'role@example.test'))).kind,
      'created',
    );
    assert.equal(await rowCount(fixture.database, 'subscriber'), 1);
    assert.equal(await rowCount(fixture.database, 'verification_token'), 2);
    assert.equal(await rowCount(fixture.database, 'email_send'), 1);
    await assert.rejects(
      fixture.applicationDatabase.execute({
        text: 'UPDATE subscriber SET email = $1 WHERE email_normalised = $2',
        values: ['changed@example.test', 'role@example.test'],
      }),
      (error) =>
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P0001' &&
        'message' in error &&
        error.message === 'subscriber address changed outside the email step',
    );
  } finally {
    await fixture.dispose();
  }
});

async function rowCount(
  database: DatabasePool,
  table: string,
): Promise<number> {
  const row = await database.readOne<{ count: string }>({
    text: `SELECT count(*)::text AS count FROM ${table}`,
  });
  return Number(row?.count);
}

function inputFor(
  member: { steam_id64: string },
  email: string,
  extra: Partial<SignupInput> = {},
): SignupInput {
  return {
    email,
    steamId64: member.steam_id64,
    verificationUrl: (token) => `http://velskins.test/verify?token=${token}`,
    ...extra,
  };
}

test('the first e-mail submission makes the signed-in member pending, creates a verify and unsubscribe token, queues one email, and sends once', async () => {
  const fixture = await createSignupDatabaseFixture();
  const sent: VerificationTestMail[] = [];
  const signup = createSignupService(fixture.database, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-06T12:00:00.000Z'),
    async sendVerificationMail(mail) {
      sent.push(mail);
    },
  });

  try {
    const member = await seedSteamMember(
      fixture.database,
      new Date('2026-09-06T11:59:00.000Z'),
    );
    assert.equal(member.admission_age_policy, null);
    const outcome = await signup(inputFor(member, 'New.User@Example.test'));
    assert.equal(outcome.kind, 'created');

    const subscriber = await fixture.database.readOne<{
      email: string;
      email_normalised: string;
      status: string;
    }>({
      text: 'SELECT email, email_normalised, status FROM subscriber',
    });
    assert.equal(subscriber?.status, 'pending');
    assert.equal(subscriber?.email, 'New.User@Example.test'); // raw preserved
    assert.equal(subscriber?.email_normalised, 'new.user@example.test');
    await assert.rejects(
      fixture.applicationDatabase.execute({
        text: "UPDATE subscriber SET admission_age_policy='13_plus' WHERE id=$1",
        values: [member.id],
      }),
      /subscriber\.admission_age_policy is write-once/u,
    );
    assert.equal(
      (
        await createSubscriberRepository(
          fixture.applicationDatabase,
        ).findSteamMember(member.steam_id64)
      )?.admission_age_policy,
      '18_plus',
    );

    assert.equal(await rowCount(fixture.database, 'verification_token'), 2);
    assert.equal(await rowCount(fixture.database, 'email_send'), 1);
    assert.equal(sent.length, 1);
  } finally {
    await fixture.dispose();
  }
});

test('a repeat for a verified subscriber reports the internal already_verified outcome and sends nothing', async () => {
  const fixture = await createSignupDatabaseFixture();
  const sent: VerificationTestMail[] = [];
  const signup = createSignupService(fixture.database, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-06T12:00:00.000Z'),
    async sendVerificationMail(mail) {
      sent.push(mail);
    },
  });

  try {
    const member = await seedSteamMember(
      fixture.database,
      new Date('2026-09-06T11:59:00.000Z'),
    );
    await signup(inputFor(member, 'member@example.test'));
    await fixture.database.execute({
      text: "UPDATE subscriber SET status = 'verified', verified_at = now() WHERE email_normalised = $1",
      values: ['member@example.test'],
    });

    const outcome = await signup(inputFor(member, 'member@example.test'));
    assert.equal(outcome.kind, 'already_verified');

    // No second email was queued or sent for the verified row.
    assert.equal(await rowCount(fixture.database, 'email_send'), 1);
    assert.equal(sent.length, 1);
  } finally {
    await fixture.dispose();
  }
});

test('a malformed e-mail is rejected with invalid_email and leaves the signed-in member unchanged', async () => {
  const fixture = await createSignupDatabaseFixture();
  const signup = createSignupService(fixture.database, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    async sendVerificationMail() {
      return undefined;
    },
  });

  try {
    const member = await seedSteamMember(
      fixture.database,
      new Date('2026-09-06T11:59:00.000Z'),
    );
    const outcome = await signup(inputFor(member, 'not an email'));
    assert.equal(outcome.kind, 'invalid_email');
    assert.deepEqual(
      await createSubscriberRepository(fixture.database).findSteamMember(
        member.steam_id64,
      ),
      member,
    );
    assert.equal(await rowCount(fixture.database, 'email_send'), 0);
  } finally {
    await fixture.dispose();
  }
});

test('a send failure never rolls back the committed subscriber, token or queued email', async () => {
  const fixture = await createSignupDatabaseFixture();
  const signup = createSignupService(fixture.database, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-06T12:00:00.000Z'),
    async sendVerificationMail() {
      throw new Error('provider outage');
    },
  });

  try {
    const member = await seedSteamMember(
      fixture.database,
      new Date('2026-09-06T11:59:00.000Z'),
    );
    // Mutating the implementation to send inside the write transaction would
    // roll these rows back and fail this test.
    const outcome = await signup(inputFor(member, 'committed@example.test'));
    assert.equal(outcome.kind, 'created');
    assert.equal(await rowCount(fixture.database, 'subscriber'), 1);
    assert.equal(await rowCount(fixture.database, 'verification_token'), 2);
    assert.equal(await rowCount(fixture.database, 'email_send'), 1);
  } finally {
    await fixture.dispose();
  }
});

test('a concurrent double-submit produces one subscriber and exactly one email, against a real database', async () => {
  const fixture = await createSignupDatabaseFixture();
  const sent: VerificationTestMail[] = [];
  const submitted: boolean[] = [];
  const signup = createSignupService(fixture.database, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-06T12:00:00.000Z'),
    async sendVerificationMail(mail) {
      sent.push(mail);
    },
    onCreated: ({ hasValidRef }) => submitted.push(hasValidRef),
  });

  try {
    const member = await seedSteamMember(
      fixture.database,
      new Date('2026-09-06T11:59:00.000Z'),
    );
    const outcomes = await Promise.all([
      signup(inputFor(member, 'race@example.test')),
      signup(inputFor(member, 'race@example.test')),
    ]);

    const kinds = outcomes.map((outcome) => outcome.kind).sort();
    assert.deepEqual(kinds, ['created', 'existing']);
    assert.equal(await rowCount(fixture.database, 'subscriber'), 1);
    assert.equal(await rowCount(fixture.database, 'email_send'), 1);
    assert.equal(sent.length, 1);
    assert.deepEqual(submitted, [false]);
  } finally {
    await fixture.dispose();
  }
});

test('an already-owned address has the ordinary pending journey and never queues a verification e-mail', async () => {
  const fixture = await createSignupDatabaseFixture();
  const clock = () => new Date('2026-12-01T12:00:00.000Z');
  try {
    const owner = await seedSteamMember(fixture.database, clock());
    const ordinary = await seedSteamMember(fixture.database, clock());
    const refused = await seedSteamMember(fixture.database, clock());
    const send: string[] = [];
    const signup = createSignupService(fixture.applicationDatabase, {
      addressPepper: 'signup-test-address-pepper',
      clock,
      screenEmailDomain: async () => ({ flags: [] }),
      raiseFraudFlag: async () => undefined,
      async sendVerificationMail(mail) {
        send.push(mail.businessKey);
      },
    });
    await signup(inputFor(owner, 'person@example.test'));
    await fixture.database.execute({
      text: "UPDATE subscriber SET status = 'verified', verified_at = $2 WHERE id = $1",
      values: [owner.id, clock()],
    });
    const subscriber = createSubscriberRepository(fixture.applicationDatabase);
    const post = (member: typeof owner, email: string) =>
      createSignupRoute(
        deps({
          resolveSession: async () => ({
            ...signupFixtureSession,
            steamId64:
              member.steam_id64 as typeof signupFixtureSession.steamId64,
          }),
          findMember: subscriber.findSteamMember,
          signup,
        }),
      )(routeContext(makeRequest({ email, turnstile_token: 'valid-token' })));

    const accepted = await post(ordinary, 'private@example.test');
    const conflict = await post(refused, 'person@example.test');
    for (const response of [accepted, conflict])
      assert.equal(response.status, 200);
    assert.deepEqual(await accepted.json(), await conflict.json());
    const pending = await subscriber.findSteamMember(refused.steam_id64);
    assert.equal(pending?.status, 'pending');
    assert.equal(pending?.email_normalised, 'person@example.test');
    assert.equal(pending?.admission_age_policy, '18_plus');
    const repeat = await post(refused, 'different@example.test');
    assert.deepEqual(await repeat.json(), {
      status: 'pending',
      message: signupCopy.pending,
      maskedEmail: 'p***@example.test',
    });
    assert.deepEqual(
      await subscriber.findSteamMember(refused.steam_id64),
      pending,
    );
    assert.equal(send.length, 2);
    for (const table of ['verification_token', 'email_send']) {
      assert.equal(
        await fixture.database.readOne({
          text: `SELECT 1 FROM ${table} WHERE subscriber_id = $1`,
          values: [refused.id],
        }),
        null,
      );
    }
    const flags = await fixture.database.list(
      {
        text: 'SELECT kind FROM fraud_flag WHERE subscriber_id = $1',
        values: [refused.id],
      },
      5,
    );
    assert.deepEqual(flags, [{ kind: 'verified_address_conflict' }]);
  } finally {
    await fixture.dispose();
  }
});
