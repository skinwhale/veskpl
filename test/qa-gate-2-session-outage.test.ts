// GATE-2 run 1, finding G2-1-B2 (pass 7, docs/engineering/prompts/03-integrated-qa.md).
// docs/architecture/fallbacks.md, "Session store unavailable (PostgreSQL
// down)": pages render signed-out, writes are refused honestly. The existing
// outage cases inject a `resolveSession` stub that throws; this case uses the
// real `resolvePageSession` against an unreachable PostgreSQL, so it fails if
// the session lookup turns an outage into "no session".
import assert from 'node:assert/strict';
import test from 'node:test';

import type { AstroCookies } from 'astro';

import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createPool } from '../src/server/db/pool.ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import { newSessionToken } from '../src/server/session/token.ts';
import {
  signedInMember,
  signupFixtureSession,
} from './helpers/steam-member-fixture.ts';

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
