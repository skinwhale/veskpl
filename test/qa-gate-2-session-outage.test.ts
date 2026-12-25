// GATE-2 run 1, finding G2-1-B2 (pass 7, docs/engineering/prompts/03-integrated-qa.md).
// docs/architecture/fallbacks.md, "Session store unavailable (PostgreSQL
// down)": pages render signed-out, writes are refused honestly. The existing
// outage cases inject a `resolveSession` stub that throws; this case uses the
// real `resolvePageSession` against an unreachable PostgreSQL, so it fails if
// the session lookup turns an outage into "no session".
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

import type { AstroCookies } from 'astro';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { dsrCopy } from '../src/copy/dsr.ts';
import { securityCopy } from '../src/copy/security.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createPool } from '../src/server/db/pool.ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import { newSessionToken } from '../src/server/session/token.ts';
import {
  signedInMember,
  signupFixtureSession,
} from './helpers/steam-member-fixture.ts';
import { startAppServer } from './helpers/listen-port.mjs';

function cookieJar(token: string): AstroCookies {
  return {
    get: (name: string) =>
      name === '__Host-velskins_session' ? { value: token } : undefined,
    set: () => undefined,
    delete: () => undefined,
  } as unknown as AstroCookies;
}

test('with PostgreSQL unreachable, the e-mail step answers 503 unavailable, not session_required', async (t) => {
  // Port 1 on loopback refuses the connection: the pool maps that to
  // DatabaseUnavailableError, exactly as a stopped PostgreSQL would.
  const unreachable = createPool(
    'postgresql://nobody:nothing@127.0.0.1:1/none',
  );
  t.after(() => unreachable.close());
  const work: string[] = [];
  const route = createSignupRoute({
    isSignupEnabled: async () => true,
    verifyTurnstile: async () => 'verified',
    consumeIpRateLimit: async () => 'ok',
    signup: async () => {
      work.push('signup');
      return { kind: 'invalid_input' };
    },
    resolveSession: (jar) => resolvePageSession(jar, false, unreachable),
    findMember: async () => signedInMember,
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'qa-gate-2-prefix-pepper',
    monotonicClock: () => 0,
    sleep: async () => undefined,
  });
  const response = await route({
    clientAddress: '203.0.113.10',
    cookies: cookieJar(newSessionToken()),
    request: new Request('http://velskins.test/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        email: 'person@example.test',
        turnstile_token: 'valid-token',
        csrf: signupFixtureSession.csrf,
      }),
    }),
  } as never);
  const body = (await response.json()) as { error?: { code?: string } };
  assert.equal(
    body.error?.code,
    'unavailable',
    'a session-store outage must not read as a missing session',
  );
  assert.equal(response.status, 503);
  assert.deepEqual(work, []);
});

// Pre-PR review round 1, R1-B1 and R1-B2: the built app against a PostgreSQL
// that refuses the connection. docs/architecture/fallbacks.md, "Session store
// unavailable": pages render signed-out (the middleware's page lookup), and
// `/api/dsr/*` answers `unavailable` (503), never `session_required`.
async function startOutageApp(t: TestContext) {
  await ensureAppBuild();
  const app = await startAppServer({
    label: 'Session-store outage',
    readyPath: '/robots.txt',
    env: (port) => ({
      ADMIN_CREDENTIAL: 'session-outage-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: 'postgresql://nobody:nothing@127.0.0.1:1/none',
      EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
      HOST: '127.0.0.1',
      IP_PREFIX_PEPPER: 'session-outage-prefix-pepper',
      NODE_ENV: 'test',
      P1_ALERT_WEBHOOK_TOKEN: 'local-only-alert-token',
      P1_ALERT_WEBHOOK_URL: 'http://127.0.0.1:9/local-only-alert-sink',
      REFERRAL_SIGNING_SECRET: 'session-outage-referral-secret',
      RESEND_API_KEY: 'session-outage-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    }),
  });
  t.after(app.stop);
  return {
    origin: `http://127.0.0.1:${app.port}`,
    cookie: `__Host-velskins_session=${newSessionToken()}`,
  };
}

test(
  'with PostgreSQL unreachable, / and /me render signed-out for a session cookie',
  { timeout: 180_000 },
  async (t) => {
    const { origin, cookie } = await startOutageApp(t);
    const landing = await fetch(`${origin}/`, { headers: { Cookie: cookie } });
    assert.equal(landing.status, 200);
    const landingBody = await landing.text();
    assert.match(landingBody, /data-join-state="signed-out"/u);
    assert.equal(landingBody.includes('/auth/sign-out'), false);
    const me = await fetch(`${origin}/me`, { headers: { Cookie: cookie } });
    assert.equal(me.status, 200);
    const meBody = await me.text();
    assert.ok(meBody.includes(securityCopy.signedOut));
    assert.equal(meBody.includes(securityCopy.signedIn), false);
    assert.equal(meBody.includes('/auth/sign-out'), false);
  },
);

test(
  'with PostgreSQL unreachable, /api/dsr/export and /api/dsr/delete answer 503 unavailable for a session cookie',
  { timeout: 180_000 },
  async (t) => {
    const { origin, cookie } = await startOutageApp(t);
    for (const operation of ['export', 'delete']) {
      const response = await fetch(`${origin}/api/dsr/${operation}`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: origin,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          csrf: 'any-csrf',
          email: 'person@example.test',
        }),
      });
      assert.equal(response.status, 503, operation);
      assert.deepEqual(
        await response.json(),
        { error: { code: 'unavailable', message: dsrCopy.unavailable } },
        operation,
      );
    }
  },
);

// GATE-2 run 2 (pass 7): docs/architecture/fallbacks.md, "Session store
// unavailable", says sign-in redirects to `/?join=error-unavailable` during the
// outage. The Steam OpenID tests cover a Steam outage only; this case starts
// and finishes sign-in in the built app against a PostgreSQL that refuses the
// connection. No session cookie is set and no visitor is sent to Steam.
test(
  'with PostgreSQL unreachable, Steam sign-in start and callback redirect to /?join=error-unavailable',
  { timeout: 180_000 },
  async (t) => {
    const { origin, cookie } = await startOutageApp(t);
    const signedIn: Record<string, string> = { Cookie: cookie };
    for (const headers of [{}, signedIn]) {
      const start = await fetch(`${origin}/auth/steam/start`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          ...headers,
          Origin: origin,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: '',
      });
      assert.equal(start.status, 303);
      assert.equal(start.headers.get('location'), '/?join=error-unavailable');
      assert.equal(start.headers.get('set-cookie'), null);
    }
    const callback = await fetch(`${origin}/auth/steam/callback?state=outage`, {
      redirect: 'manual',
      headers: { Cookie: cookie },
    });
    assert.equal(callback.status, 303);
    assert.equal(callback.headers.get('location'), '/?join=error-unavailable');
    assert.equal(callback.headers.get('set-cookie'), null);
  },
);
