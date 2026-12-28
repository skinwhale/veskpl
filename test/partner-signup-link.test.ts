import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';

import { createPartnerSignupLinkHandler } from '../src/server/partner/review-http.ts';
import { createPartnerSignupIssuer } from '../src/server/partner/signup-link.ts';
import { createSteamSignIn, steamRedirect } from '../src/server/steam/index.ts';
import type { SteamId64 } from '../src/server/steam/openid.ts';
import { createOpenIdState } from '../src/server/steam/state.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { seedSteamMember } from './helpers/steam-member-fixture.ts';
import { freshSteamId64, steamCookieJar } from './helpers/steam-sign-in.ts';
import {
  createPartnerFixture,
  insertPartner,
} from './helpers/partner-review-fixture.ts';

const origin = 'https://velskins.example';
const actor = 'founder:test';
const dayMs = 86_400_000;

async function setup(t: TestContext, limited = false) {
  const fixture = await createPartnerFixture('E4-06-signup-link');
  t.after(fixture.dispose);
  let now = Date.parse('2026-12-27T10:00:00Z');
  const clock = () => new Date(now);
  const partner = await insertPartner(fixture, { status: 'active' });
  const issue = createPartnerSignupLinkHandler(
    createPartnerSignupIssuer(
      fixture.app,
      {
        canonicalHost: new URL(origin).hostname,
        signupLinkTtlDays: 14,
      },
      clock,
    ),
  );
  const events: unknown[] = [];
  const secret = randomUUID();
  let partnersEnabled = true;
  let valid = true;
  const signIn = createSteamSignIn({
    database: fixture.app,
    flags: {
      isEnabled: async (key) =>
        key === 'auth.steam' ||
        (partnersEnabled && key === 'partners.enabled') ||
        (limited && key === 'steam.profile'),
    },
    profile: {
      refreshHours: 24,
      provider: {
        summary: async () => ({
          kind: 'profile',
          persona: 'Fixture',
          avatarRef: '0'.repeat(40),
        }),
        bans: async () => null,
        limited: async () => limited,
        avatar: async () => null,
      },
    },
    provider: {
      start: (state) =>
        `${origin}/auth/steam/callback?${new URLSearchParams({ state })}`,
      verify: async (url) =>
        valid
          ? {
              kind: 'verified',
              steamId64: url.searchParams.get('steam') as SteamId64,
              nonce: randomUUID(),
              expiresAt: new Date(now + 10_000),
            }
          : { kind: 'invalid' },
    },
    settings: getCampaignSettings().session,
    referralSecret: secret,
    ipPrefixPepper: randomUUID(),
    clock,
    alerts: { send: async () => undefined },
    analytics: {
      track: async (...args) => {
        events.push(args);
      },
    },
  });
  function step(
    url: URL,
    cookie: ReturnType<typeof steamCookieJar>,
    method: 'GET' | 'POST',
  ) {
    return {
      url,
      request: new Request(url, { method }),
      cookies: cookie.jar,
      clientAddress: '203.0.113.41',
    };
  }
  async function acknowledge(cookie: ReturnType<typeof steamCookieJar>) {
    const url = new URL('/auth/steam/start', origin);
    const request = new Request(url, {
      method: 'POST',
      body: new URLSearchParams({ steam_limited_ack: 'yes' }),
    });
    const next = await signIn.start({ ...step(url, cookie, 'POST'), request });
    return { cookie, next };
  }
  async function begin(link: URL) {
    const cookie = steamCookieJar();
    const next = await signIn.start(
      step(link, cookie, 'POST'),
      link.searchParams.get('t') ?? '',
    );
    return { cookie, next, response: steamRedirect(next) };
  }
  async function finish(
    attempt: Pick<Awaited<ReturnType<typeof begin>>, 'cookie' | 'next'>,
    steam = freshSteamId64(),
  ) {
    const callback = new URL(attempt.next, origin);
    callback.searchParams.set('steam', steam);
    return steamRedirect(
      await signIn.callback(step(callback, attempt.cookie, 'GET')),
    );
  }
  async function request(partnerId = partner.id) {
    return issue({
      actor,
      id: partnerId,
      request: new Request(origin, { method: 'POST' }),
    });
  }
  async function issued(partnerId = partner.id) {
    const response = await request(partnerId);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const link = new URL((await response.json()).signup_url);
    const token = link.searchParams.get('t');
    assert.ok(token);
    const stored = await fixture.owner.readOne<{ token_hash: Buffer }>({
      text: 'SELECT token_hash FROM partner_signup_link WHERE partner_id = $1',
      values: [partnerId],
    });
    assert.deepEqual(
      stored?.token_hash,
      createHash('sha256').update(token).digest(),
    );
    return link;
  }
  function stored() {
    return fixture.owner.readOne<{
      steam_id64: string | null;
      id: string;
      consumed_at: Date | null;
    }>({
      text: `SELECT p.steam_id64, l.id, l.consumed_at FROM partner p
        LEFT JOIN partner_signup_link l ON l.partner_id = p.id WHERE p.id = $1`,
      values: [partner.id],
    });
  }
  return {
    fixture,
    partner,
    clock,
    events,
    secret,
    issued,
    request,
    stored,
    begin,
    finish,
    acknowledge,
    advance(ms: number) {
      now += ms;
    },
    async pauseProgramme() {
      await fixture.app.execute({
        text: "UPDATE campaign_flag SET enabled = false WHERE key = 'partners.enabled'",
      });
      partnersEnabled = false;
    },
    refuseProvider() {
      valid = false;
    },
    acceptProvider() {
      valid = true;
    },
  };
}

test('two simultaneous callbacks for the same link attach exactly one Steam account', async (t) => {
  const f = await setup(t);
  const link = await f.issued();
  const [one, two] = await Promise.all([f.begin(link), f.begin(link)]);
  const left = freshSteamId64();
  const right = freshSteamId64();
  const results = await Promise.all([
    f.finish(one, left),
    f.finish(two, right),
  ]);
  const winner = results.findIndex(
    (result) => result.headers.get('location') === '/partners/dashboard',
  );
  assert.ok(winner >= 0);
  assert.equal(
    results.filter(
      (result) => result.headers.get('location') === '/partners/dashboard',
    ).length,
    1,
  );
  const state = await f.stored();
  assert.equal(state?.steam_id64, winner === 0 ? left : right);
  assert.equal(state?.consumed_at?.toISOString(), f.clock().toISOString());
  assert.equal((await f.begin(link)).next, '/partners/signup');
  assert.deepEqual(await f.stored(), state);
});

test('app output omits the URL and token on success, expiry, replacement and invalid authentication', async (t) => {
  const f = await setup(t);
  const logs: string[] = [];
  const resultBodies: string[] = [];
  t.mock.method(process.stderr, 'write', (value: string | Uint8Array) => {
    logs.push(String(value));
    return true;
  });
  t.mock.method(process.stdout, 'write', (value: string | Uint8Array) => {
    logs.push(String(value));
    return true;
  });
  const expired = await f.issued();
  f.advance(14 * dayMs - 1);
  const expiring = await f.begin(expired);
  f.advance(1);
  const expiredResult = await f.finish(expiring);
  resultBodies.push(await expiredResult.text());
  assert.notEqual(expiredResult.headers.get('location'), '/partners/dashboard');
  assert.equal((await f.stored())?.steam_id64, null);
  assert.equal((await f.stored())?.consumed_at, null);
  const expiredAttempt = await f.begin(expired);
  assert.equal(expiredAttempt.next, '/partners/signup');
  resultBodies.push(await expiredAttempt.response.text());

  const replaced = await f.issued();
  const oldState = await f.begin(replaced);
  const current = await f.issued();
  const replacedResult = await f.finish(oldState);
  resultBodies.push(await replacedResult.text());
  assert.equal((await f.stored())?.steam_id64, null);

  const failedState = await f.begin(current);
  const signed = new URL(failedState.next).searchParams.get('state');
  const decoded = createOpenIdState(f.secret).read(signed, f.clock());
  assert.equal(decoded?.partnerSignupLinkId, (await f.stored())?.id);
  f.refuseProvider();
  const failed = await f.finish(failedState);
  assert.equal(failed.headers.get('location'), '/?join=error-failed');
  resultBodies.push(await failed.text());
  assert.equal((await f.stored())?.consumed_at, null);
  f.acceptProvider();

  const existing = await seedSteamMember(f.fixture.app, f.clock());
  const linked = await f.finish(await f.begin(current), existing.steam_id64);
  assert.equal(linked.headers.get('location'), '/partners/dashboard');
  assert.equal((await f.stored())?.steam_id64, existing.steam_id64);
  const usedAttempt = await f.begin(current);
  assert.equal(usedAttempt.next, '/partners/signup');
  resultBodies.push(await usedAttempt.response.text());
  const refused = await f.request();
  assert.equal(refused.status, 400);
  resultBodies.push(await refused.text());
  const audit = await f.fixture.owner.list(
    {
      text: 'SELECT action, actor, subject_id, detail, at FROM audit_log',
    },
    20,
  );
  const issuances = audit.filter(
    (row) => row.action === 'partner.signup_link_issued',
  );
  assert.equal(issuances.length, 3);
  for (const row of issuances) assert.deepEqual(row.detail, {});
  assert.ok(f.events.length > 0);
  const output = JSON.stringify([logs, audit, resultBodies, f.events, decoded]);
  for (const link of [expired, replaced, current]) {
    assert.equal(output.includes(link.href), false);
    const token = link.searchParams.get('t');
    assert.ok(token);
    assert.equal(output.includes(token), false);
  }
});

test('a link issued before the partner was linked elsewhere stays unused, and a rebind is refused', async (t) => {
  const f = await setup(t);
  const link = await f.issued();
  const start = await f.begin(link);
  const existing = await seedSteamMember(f.fixture.app, f.clock());
  const other = await seedSteamMember(f.fixture.app, f.clock());
  async function bind(steamId64: string) {
    await f.fixture.owner.execute({
      text: 'UPDATE partner SET steam_id64 = $1 WHERE id = $2',
      values: [steamId64, f.partner.id],
    });
  }
  await bind(existing.steam_id64);
  const before = await f.stored();
  assert.notEqual(
    (await f.finish(start, other.steam_id64)).headers.get('location'),
    '/partners/dashboard',
  );
  assert.deepEqual(await f.stored(), before);
  assert.equal(before?.consumed_at, null);
  await assert.rejects(bind(other.steam_id64), /cannot change Steam account/u);
  assert.deepEqual(await f.stored(), before);
});

test('the same Steam account cannot redeem links for two different partners', async (t) => {
  const f = await setup(t);
  const other = await insertPartner(f.fixture, { status: 'active' });
  const [first, second] = await Promise.all([
    f.begin(await f.issued()),
    f.begin(await f.issued(other.id)),
  ]);
  const steam = freshSteamId64();
  const results = await Promise.all([
    f.finish(first, steam),
    f.finish(second, steam),
  ]);
  assert.equal(
    results.filter(
      (result) => result.headers.get('location') === '/partners/dashboard',
    ).length,
    1,
  );
  const rows = await f.fixture.owner.list<{
    steam_id64: string | null;
    consumed_at: Date | null;
  }>(
    {
      text: `SELECT p.steam_id64, l.consumed_at FROM partner p
      JOIN partner_signup_link l ON l.partner_id = p.id
      WHERE p.id IN ($1, $2) ORDER BY p.steam_id64 NULLS LAST`,
      values: [f.partner.id, other.id],
    },
    2,
  );
  assert.deepEqual(rows, [
    { steam_id64: steam, consumed_at: f.clock() },
    { steam_id64: null, consumed_at: null },
  ]);
});

test('a limited new account finishes acknowledgement and must reopen its link', async (t) => {
  const f = await setup(t, true);
  const link = await f.issued();
  const steam = freshSteamId64();
  const first = await f.begin(link);
  assert.equal(
    (await f.finish(first, steam)).headers.get('location'),
    '/?join=steam-limited',
  );
  const waiting = await f.stored();
  assert.equal(waiting?.steam_id64, null);
  assert.equal(waiting?.consumed_at, null);
  const continuation = await f.acknowledge(first.cookie);
  const state = new URL(continuation.next).searchParams.get('state');
  assert.ok(state);
  const claims = createOpenIdState(f.secret).read(state, f.clock());
  assert.ok(claims);
  assert.equal(claims.partnerSignupLinkId, undefined);
  await f.finish(continuation, steam);
  assert.deepEqual(await f.stored(), waiting);
  assert.equal(
    (await f.finish(await f.begin(link), steam)).headers.get('location'),
    '/partners/dashboard',
  );
  assert.equal((await f.stored())?.steam_id64, steam);
  assert.equal((await f.begin(link)).next, '/partners/signup');
});

test('pausing the programme blocks link issuance, Steam starts and in-flight redemptions', async (t) => {
  const f = await setup(t);
  const link = await f.issued();
  const start = await f.begin(link);
  const before = await f.stored();
  await f.pauseProgramme();

  assert.equal((await f.request()).status, 400);
  assert.equal((await f.begin(link)).next, '/partners/signup');
  const callback = await f.finish(start);
  assert.notEqual(callback.headers.get('location'), '/partners/dashboard');
  assert.deepEqual(await f.stored(), before);
  assert.equal(before?.steam_id64, null);
  assert.equal(before?.consumed_at, null);
  const issuances = await f.fixture.owner.list(
    {
      text: "SELECT action FROM audit_log WHERE action = 'partner.signup_link_issued'",
    },
    2,
  );
  assert.equal(issuances.length, 1);
});
