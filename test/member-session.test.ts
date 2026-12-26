import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

import type { AstroCookies } from 'astro';

import { createMemberSessionRepository } from '../src/server/db/member-session.ts';
import { createOpenIdNonceRepository } from '../src/server/db/openid-nonce.ts';
import {
  createMemberSessionService,
  verifySessionCsrf,
} from '../src/server/session/index.ts';
import { authRateWindowMs } from '../src/server/session/rate-limit.ts';
import { createSignOut } from '../src/server/session/sign-out.ts';
import {
  resolvePageSession,
  resolveRenderSession,
} from '../src/server/session/runtime.ts';
import { newSessionToken } from '../src/server/session/token.ts';
import { DatabaseUnavailableError } from '../src/server/db/errors.ts';
import { createPool } from '../src/server/db/pool.ts';
import {
  createVerificationMaintenanceScheduler,
  verificationMaintenanceBatchLimit,
} from '../src/server/subscriber/maintenance.ts';
import { createRecordedPurgeJob } from '../src/server/subscriber/purge-run.ts';
import { createPurgeJobRunRepository } from '../src/server/db/purge-job-run.ts';
import {
  seedMemberSession,
  fixtureSessionSettings,
  fixtureSteamId,
} from './helpers/member-session-fixture.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';

const initial = Date.parse('2026-12-22T08:00:00Z');
const hourMs = 60 * 60 * 1_000;
const dayMs = 24 * hourMs;

test('session lookup returns text identity and checks absolute expiry, idle expiry and CSRF', async (t) => {
  const fixture = await migratedDatabase('E4-01-session');
  t.after(fixture.dispose);
  let now = initial;
  const clock = () => new Date(now);
  const settings = { idleDays: 1, maxAgeDays: 2 };
  const service = createMemberSessionService(fixture.app, settings, clock);
  const chosen = await seedMemberSession(fixture.app, clock());
  assert.equal(await service.resolve('not-an-existing-token'), null);
  const session = await service.resolve(chosen.token);
  assert.ok(session);
  assert.equal(session.steamId64, fixtureSteamId);
  assert.equal(session.csrf, chosen.csrf);
  assert.ok(verifySessionCsrf(session.csrf, chosen.csrf));
  assert.equal(
    verifySessionCsrf(session.csrf, randomBytes(32).toString('base64url')),
    false,
  );
  assert.equal(verifySessionCsrf(session.csrf, undefined), false);
  now += dayMs - 1;
  assert.equal(
    (await service.resolve(chosen.token))?.steamId64,
    fixtureSteamId,
  );
  now += dayMs - 1;
  assert.ok(await service.resolve(chosen.token));
  now += 2;
  assert.equal(await service.resolve(chosen.token), null);
  const idle = await seedMemberSession(fixture.app, clock());
  now += dayMs;
  assert.equal(await service.resolve(idle.token), null);
});

test('sign-out checks rate, session and CSRF in order and does not end a rejected session', async (t) => {
  const fixture = await migratedDatabase('E4-01-sign-out');
  t.after(fixture.dispose);
  let now = initial;
  const clock = () => new Date(now);
  const signOut = createSignOut({
    database: fixture.app,
    settings: fixtureSessionSettings,
    clock,
    ipPrefixPepper: randomBytes(32).toString('hex'),
  });
  const { token, csrf } = await seedMemberSession(fixture.app, clock());
  const service = createMemberSessionService(
    fixture.app,
    fixtureSessionSettings,
    clock,
  );
  let deleted = 0;
  const cookies = (value?: string) =>
    ({
      get: () => (value === undefined ? undefined : { value }),
      delete(name: string) {
        assert.equal(name, '__Host-velskins_session');
        deleted++;
      },
    }) as unknown as AstroCookies;
  const call = (form: string, value?: string) =>
    signOut({
      request: new Request('https://velskins.example/auth/sign-out', {
        method: 'POST',
        body: new URLSearchParams({ csrf: form }),
      }),
      cookies: cookies(value),
      clientAddress: '192.0.2.40',
    });
  assert.deepEqual(await call('wrong'), { kind: 'session_required' });
  for (let index = 0; index < 9; index++) {
    assert.deepEqual(await call('wrong', token), { kind: 'csrf_failed' });
  }
  assert.deepEqual(await call(csrf, token), {
    kind: 'rate_limited',
    retryAfter: 900,
  });
  assert.deepEqual(await call('wrong'), {
    kind: 'rate_limited',
    retryAfter: 900,
  });
  assert.ok(await service.resolve(token, false));
  assert.equal(deleted, 0);
  now += authRateWindowMs;
  assert.deepEqual(await call(csrf, token), { kind: 'signed_out' });
  assert.equal(deleted, 1);
  assert.equal(await service.resolve(token, false), null);
});

test('the hourly recorded purges are bounded and preserve live sessions and nonces', async (t) => {
  const fixture = await migratedDatabase('E4-01-purge');
  t.after(fixture.dispose);
  let now = initial;
  const clock = () => new Date(now);
  const sessions = createMemberSessionRepository(fixture.app);
  const nonces = createOpenIdNonceRepository(fixture.app);
  const expired = [
    await seedMemberSession(fixture.app, new Date(now - 2 * dayMs)),
    await seedMemberSession(fixture.app, new Date(now - 2 * dayMs)),
  ];
  const live = await seedMemberSession(fixture.app, clock());
  for (const nonce of ['expired-one', 'expired-two'])
    await nonces.consume(nonce, new Date(now - 60_000), new Date(now - 1));
  await nonces.consume('live', clock(), new Date(now + 2 * hourMs));
  const runs = createPurgeJobRunRepository(fixture.app);
  const noop = { run: async () => {} };
  const purgeLimits: number[] = [];
  const scheduler = createVerificationMaintenanceScheduler(
    {
      expiry: noop,
      rateLimitRetention: noop,
      referralCounterRepair: noop,
      reminder: noop,
      strandedReferral: noop,
      verificationRate: noop,
      verificationTokenRetention: noop,
      memberSessionPurge: createRecordedPurgeJob(
        {
          run(limit) {
            purgeLimits.push(limit);
            return sessions.purgeExpired(clock(), 1);
          },
        },
        runs,
        'member_session_purge',
        clock,
      ),
      openIdNoncePurge: createRecordedPurgeJob(
        {
          run(limit) {
            purgeLimits.push(limit);
            return nonces.purgeExpired(clock(), 1);
          },
        },
        runs,
        'openid_nonce_purge',
        clock,
      ),
    },
    { clock },
  );
  await scheduler.runCycle();
  await scheduler.runCycle();
  assert.deepEqual(purgeLimits, [
    verificationMaintenanceBatchLimit,
    verificationMaintenanceBatchLimit,
  ]);
  assert.deepEqual(
    (await runs.list()).map(({ job_key, rows_purged }) => [
      job_key,
      rows_purged,
    ]),
    [
      ['member_session_purge', 1],
      ['openid_nonce_purge', 1],
    ],
  );
  assert.equal(
    (await fixture.owner.list({ text: 'SELECT id FROM member_session' }, 3))
      .length,
    2,
  );
  assert.equal(
    (await fixture.owner.list({ text: 'SELECT nonce FROM openid_nonce' }, 3))
      .length,
    2,
  );
  now += hourMs;
  await scheduler.runCycle();
  assert.equal(purgeLimits.length, 4);
  assert.deepEqual(
    await fixture.owner.list({ text: 'SELECT id FROM member_session' }, 3),
    [{ id: live.id }],
  );
  assert.ok(expired.every((session) => session.id !== live.id));
  assert.deepEqual(
    await fixture.owner.list({ text: 'SELECT nonce FROM openid_nonce' }, 3),
    [{ nonce: 'live' }],
  );
});

// G2-1-B2: docs/architecture/fallbacks.md, "Session store unavailable":
// pages render signed-out, writes are refused honestly. With PostgreSQL
// refusing the connection, a page's lookup is signed-out and a write's lookup
// raises the outage for the route to answer `unavailable`.
test('a session-store outage renders pages signed-out and reaches write routes as an outage', async (t) => {
  const unreachable = createPool(
    'postgresql://nobody:nothing@127.0.0.1:1/none',
  );
  t.after(() => unreachable.close());
  const token = newSessionToken();
  const cookies = {
    get: (name: string) =>
      name === '__Host-velskins_session' ? { value: token } : undefined,
  } as unknown as AstroCookies;
  assert.equal(await resolveRenderSession(cookies, false, unreachable), null);
  await assert.rejects(
    resolvePageSession(cookies, false, unreachable),
    DatabaseUnavailableError,
  );
});
