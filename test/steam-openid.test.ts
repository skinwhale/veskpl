import assert from 'node:assert/strict';
import {
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import test from 'node:test';

import type { AstroCookies } from 'astro';

import {
  createReferralCaptureService,
  referralCaptureTtlMs,
} from '../src/server/referral/capture.ts';
import { readSessionCookie } from '../src/server/session/cookie.ts';
import { authRateWindowMs } from '../src/server/session/rate-limit.ts';
import { hashSessionToken } from '../src/server/session/token.ts';
import { stateLifetimeMs } from '../src/server/steam/constants.ts';
import { createSteamSignIn, steamRedirect } from '../src/server/steam/index.ts';
import { createSteamOpenIdProvider } from '../src/server/steam/openid.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import { isVerifiedMember } from '../src/server/db/verified-member.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import type { Alert } from '../src/server/verification-rate/p1-webhook.ts';
import {
  seedMemberSession,
  fixtureSteamId,
  fixtureSessionSettings,
} from './helpers/member-session-fixture.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';

const origin = 'https://velskins.example';
const steam = 'https://steamcommunity.com/openid/login';
const ns = 'http://specs.openid.net/auth/2.0';
const instant = Date.parse('2026-12-22T08:00:00Z');
const endpoint = '/auth/steam/callback';
const failure = '/?join=error-failed';
const unavailable = '/?join=error-unavailable';

function cookieJar(initial?: string) {
  let token = initial;
  return {
    get: () => (token === undefined ? undefined : { value: token }),
    set: (name: string, value: string) => {
      assert.equal(name, '__Host-velskins_session');
      token = value;
    },
    delete: () => {
      token = undefined;
    },
  } as unknown as AstroCookies;
}

function assertion(target: URL, nonceTime: number) {
  const url = new URL(target);
  const id = `https://steamcommunity.com/openid/id/${fixtureSteamId}`;
  const timestamp = new Date(nonceTime)
    .toISOString()
    .replace(/\.\d{3}Z$/u, 'Z');
  const values = {
    'openid.ns': ns,
    'openid.mode': 'id_res',
    'openid.op_endpoint': steam,
    'openid.claimed_id': id,
    'openid.identity': id,
    'openid.return_to': target.href,
    'openid.response_nonce': timestamp + randomBytes(20).toString('base64'),
    'openid.assoc_handle': '1234567890',
    'openid.signed':
      'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': Buffer.from('fixture-signature').toString('base64'),
  };
  for (const [key, value] of Object.entries(values))
    url.searchParams.set(key, value);
  return url;
}

function assertRedirect(response: Response, location: string) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), location);
}

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const database = await migratedDatabase('E4-01-openid');
  t.after(database.dispose);
  let now = instant;
  let enabled = true;
  let calls = 0;
  let verify: typeof fetch = async () =>
    new Response(`ns:${ns}\nis_valid:true\n`);
  const alerts: Alert[] = [];
  const events: Array<{ name: string; props: unknown }> = [];
  const clock = () => new Date(now);
  const secret = randomBytes(32).toString('hex');
  const provider = createSteamOpenIdProvider(origin, {
    clock,
    fetch: (...args) => {
      calls++;
      return verify(...args);
    },
  });
  const signIn = createSteamSignIn({
    database: database.app,
    flags: {
      isEnabled: async (key) => {
        // The capture these cases carry needs referral on (E4-05 item 2).
        if (key === 'referral.enabled') return true;
        assert.equal(key, 'auth.steam');
        return enabled;
      },
    },
    provider,
    referralSecret: secret,
    ipPrefixPepper: randomBytes(32).toString('hex'),
    settings: fixtureSessionSettings,
    alerts: {
      send: async (alert) => {
        alerts.push(alert);
      },
    },
    clock,
    analytics: {
      track: async (name, props) => {
        events.push({ name, props });
      },
    },
  });
  return {
    database,
    alerts,
    events,
    clock,
    secret,
    advance: (ms: number) => {
      now += ms;
    },
    toggle: (value: boolean) => {
      enabled = value;
    },
    providerCalls: () => calls,
    useFetch: (replacement: typeof fetch) => {
      verify = replacement;
    },
    sessionCount: async () =>
      (
        await database.owner.readOne<{ count: number }>({
          text: 'SELECT count(*)::int AS count FROM member_session',
        })
      )?.count,
    async start(
      cookie = cookieJar(),
      capture?: string,
      clientAddress = '192.0.2.10',
    ) {
      const url = new URL(
        '/auth/steam/start?return_to=https://ignored.example',
        origin,
      );
      const body = new URLSearchParams({ csrf: 'unused' });
      if (capture !== undefined) body.set('referral_capture', capture);
      const request = new Request(url, {
        method: 'POST',
        body,
        headers: { Origin: origin },
      });
      const response = steamRedirect(
        await signIn.start({ request, url, cookies: cookie, clientAddress }),
      );
      const started = new URL(response.headers.get('location')!, origin);
      const returnTo = started.searchParams.get('openid.return_to');
      return {
        response,
        cookie,
        started,
        target: returnTo === null ? null : new URL(returnTo),
      };
    },
    async callback(
      url: URL,
      cookie: AstroCookies,
      clientAddress = '192.0.2.11',
    ) {
      const request = new Request(url);
      return steamRedirect(
        await signIn.callback({ request, url, cookies: cookie, clientAddress }),
      );
    },
  };
}

test('Steam request has exactly the six wire parameters, and its callback creates a fresh member and session', async (t) => {
  const f = await fixture(t);
  const previous = await seedMemberSession(f.database.app, f.clock());
  const { cookie, response, started, target } = await f.start(
    cookieJar(previous.token),
  );
  assert.ok(target);
  assertRedirect(response, started.href);
  assert.equal(started.origin + started.pathname, steam);
  assert.deepEqual(Object.fromEntries(started.searchParams), {
    'openid.ns': ns,
    'openid.mode': 'checkid_setup',
    'openid.realm': origin,
    'openid.return_to': target.href,
    'openid.identity': `${ns}/identifier_select`,
    'openid.claimed_id': `${ns}/identifier_select`,
  });
  assert.equal(started.searchParams.size, 6);
  assert.equal(target.origin + target.pathname, origin + endpoint);
  assert.deepEqual([...target.searchParams.keys()], ['state']);
  assert.equal(await f.sessionCount(), 0);
  const preAuth = readSessionCookie(cookie);
  assert.ok(preAuth && Buffer.from(preAuth, 'base64url').length >= 32);
  assert.notEqual(preAuth, previous.token);

  const callback = assertion(target, f.clock().getTime());
  f.useFetch(async (url, init) => {
    assert.equal(url, steam);
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    const expected = new URLSearchParams(callback.searchParams);
    expected.delete('state');
    expected.set('openid.mode', 'check_authentication');
    assert.equal(String(init?.body), expected.toString());
    return new Response(`ns:${ns}\nis_valid:true\n`);
  });
  assertRedirect(await f.callback(callback, cookie), '/');
  const token = readSessionCookie(cookie);
  assert.ok(token);
  assert.notEqual(token, preAuth);
  assert.notEqual(token, previous.token);
  assert.ok(BigInt(fixtureSteamId) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.deepEqual(
    await f.database.owner.readOne({
      text: 'SELECT steam_id64, token_hash, pg_typeof(steam_id64)::text AS type FROM member_session',
    }),
    {
      steam_id64: fixtureSteamId,
      token_hash: hashSessionToken(token),
      type: 'text',
    },
  );
  assert.deepEqual(
    await f.database.owner.readOne({
      text: 'SELECT steam_id64, status, email, verified_at FROM subscriber',
    }),
    {
      steam_id64: fixtureSteamId,
      status: 'signed_in',
      email: null,
      verified_at: null,
    },
  );
  for (const relation of ['referral_edge', 'email_send']) {
    assert.deepEqual(
      await f.database.owner.readOne({
        text: `SELECT count(*)::int AS count FROM ${relation}`,
      }),
      { count: 0 },
    );
  }
});

test('the Steam callback, e-mail step and verification make one verified member', async (t) => {
  const f = await fixture(t);
  const { cookie, target } = await f.start();
  assert.ok(target);
  assertRedirect(
    await f.callback(assertion(target, f.clock().getTime()), cookie),
    '/',
  );

  const subscribers = createSubscriberRepository(f.database.app);
  const signedIn = await subscribers.findSteamMember(fixtureSteamId);
  assert.ok(signedIn);
  assert.equal(isVerifiedMember(signedIn), false);
  let verificationToken: string | null = null;
  const signup = createSignupService(f.database.app, {
    clock: f.clock,
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    sendVerificationMail: async ({ verificationUrl }) => {
      verificationToken = new URL(verificationUrl).searchParams.get('token');
    },
  });
  assert.equal(
    (
      await signup({
        steamId64: fixtureSteamId,
        email: 'Steam.Join+test@gmail.com',
        verificationUrl: (token) => `${origin}/verify?token=${token}`,
      })
    ).kind,
    'created',
  );
  const pending = await subscribers.findSteamMember(fixtureSteamId);
  assert.ok(pending);
  assert.equal(pending.id, signedIn.id);
  assert.equal(pending.status, 'pending');
  assert.equal(pending.email_normalised, 'steamjoin@gmail.com');
  assert.equal(isVerifiedMember(pending), false);
  assert.ok(verificationToken);

  const complete = createVerificationCompletionService(f.database.app, {
    clock: f.clock,
  });
  assert.equal((await complete(verificationToken)).outcome, 'verified');
  assert.equal((await complete(verificationToken)).outcome, 'already');
  const verified = await subscribers.findSteamMember(fixtureSteamId);
  assert.ok(verified);
  assert.equal(verified.id, signedIn.id);
  assert.equal(verified.verified_at?.getTime(), f.clock().getTime());
  assert.equal(isVerifiedMember(verified), true);
  const next = await f.start(cookie);
  assert.ok(next.target);
  assertRedirect(
    await f.callback(assertion(next.target, f.clock().getTime()), next.cookie),
    '/me',
  );
  assert.deepEqual(await subscribers.findSteamMember(fixtureSteamId), verified);
  assert.equal(await f.sessionCount(), 1);
});

test('beginning erasure ends all Steam sessions and the next valid callback cannot create one', async (t) => {
  const f = await fixture(t);
  const initial = await f.start();
  assert.ok(initial.target);
  assertRedirect(
    await f.callback(
      assertion(initial.target, f.clock().getTime()),
      initial.cookie,
    ),
    '/',
  );
  await seedMemberSession(f.database.app, f.clock());
  assert.equal(await f.sessionCount(), 2);
  const subscribers = createSubscriberRepository(f.database.app);
  const member = await subscribers.findSteamMember(fixtureSteamId);
  assert.ok(member);
  const erasure = createErasureService(f.database.app, {
    clock: f.clock,
    deleteContact: async () => assert.fail('erasure has only begun'),
    alerts: { send: async () => assert.fail('unexpected erasure alert') },
  });
  await withTransaction(f.database.app, (connection) =>
    erasure.request(connection, member.id),
  );
  assert.equal(await f.sessionCount(), 0);
  const before = await f.database.owner.readOne({
    text: 'SELECT * FROM subscriber WHERE id=$1',
    values: [member.id],
  });
  assert.equal(before?.status, 'erasure_pending');

  const retry = await f.start();
  assert.ok(retry.target);
  assertRedirect(
    await f.callback(
      assertion(retry.target, f.clock().getTime()),
      retry.cookie,
    ),
    failure,
  );
  assert.equal(f.providerCalls(), 2);
  assert.equal(await f.sessionCount(), 0);
  assert.deepEqual(
    await f.database.owner.readOne({
      text: 'SELECT * FROM subscriber WHERE id=$1',
      values: [member.id],
    }),
    before,
  );
});

test('each issued redirect and each issued session fires its funnel event once, and no refused attempt fires one', async (t) => {
  const f = await fixture(t);
  const started = () =>
    f.events.filter((event) => event.name === 'steam_signin_started').length;
  const completed = () =>
    f.events.filter((event) => event.name === 'steam_signin_completed');

  // A paused start and callback fire nothing.
  f.toggle(false);
  assertRedirect((await f.start()).response, '/?join=error-paused');
  assertRedirect(
    await f.callback(new URL(endpoint, origin), cookieJar()),
    '/?join=error-paused',
  );
  assert.equal(f.events.length, 0);
  f.toggle(true);

  // The first sign-in creates the member: one start, one completion.
  const first = await f.start();
  assert.equal(started(), 1);
  assert.deepEqual(completed(), []);
  const preAuth = readSessionCookie(first.cookie);
  const callback = assertion(first.target!, f.clock().getTime());
  assertRedirect(await f.callback(callback, first.cookie), '/');
  assert.deepEqual(completed(), [
    { name: 'steam_signin_completed', props: { new_member: true } },
  ]);

  // A replayed assertion and a forged one issue no session and fire nothing.
  assertRedirect(await f.callback(callback, cookieJar(preAuth)), failure);
  const forged = await f.start();
  assert.equal(started(), 2);
  f.useFetch(async () => new Response(`ns:${ns}\nis_valid:false\n`));
  assertRedirect(
    await f.callback(
      assertion(forged.target!, f.clock().getTime()),
      forged.cookie,
    ),
    failure,
  );
  assert.equal(completed().length, 1);

  // The returning member's sign-in is not a new member.
  f.useFetch(async () => new Response(`ns:${ns}\nis_valid:true\n`));
  f.advance(1_000);
  const again = await f.start();
  assertRedirect(
    await f.callback(
      assertion(again.target!, f.clock().getTime()),
      again.cookie,
    ),
    '/',
  );
  assert.equal(started(), 3);
  assert.deepEqual(completed().at(-1), {
    name: 'steam_signin_completed',
    props: { new_member: false },
  });
  assert.equal(completed().length, 2);
  assert.equal(f.events.length, started() + completed().length);
});

test('a rate-limited start fires no steam_signin_started', async (t) => {
  const f = await fixture(t);
  for (let index = 0; index < 10; index++) await f.start();
  assert.equal(f.events.length, 10);
  assertRedirect((await f.start()).response, '/?join=error-rate-limited');
  assert.equal(f.events.length, 10);
});

test('forged Steam assertion creates no session and opens no outage', async (t) => {
  const f = await fixture(t);
  const { target, cookie } = await f.start();
  f.useFetch(async () => new Response(`ns:${ns}\nis_valid:false\n`));
  assertRedirect(
    await f.callback(assertion(target!, instant), cookie),
    failure,
  );
  assert.equal(f.providerCalls(), 1);
  assert.equal(await f.sessionCount(), 0);
  assert.deepEqual(f.alerts, []);
});

test('a replay under concurrent verification creates one session in PostgreSQL', async (t) => {
  const f = await fixture(t);
  const { target, cookie } = await f.start();
  const preAuth = readSessionCookie(cookie);
  const callback = assertion(target!, instant);
  const responses = await Promise.all([
    f.callback(callback, cookieJar(preAuth)),
    f.callback(callback, cookieJar(preAuth)),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status),
    [303, 303],
  );
  assert.deepEqual(
    responses.map((response) => response.headers.get('location')).sort(),
    ['/', failure].sort(),
  );
  assert.equal(f.providerCalls(), 2);
  assert.equal(await f.sessionCount(), 1);
  assert.deepEqual(
    f.events.filter((event) => event.name === 'steam_signin_completed'),
    [{ name: 'steam_signin_completed', props: { new_member: true } }],
  );
  assert.deepEqual(
    await f.database.owner.readOne({
      text: 'SELECT count(*)::int AS count FROM openid_nonce',
    }),
    { count: 1 },
  );
});

test('state passes at 14:59 and fails at 15:00, and a nonce passes at five minutes but fails just after', async (t) => {
  const f = await fixture(t);
  const fresh = await f.start();
  const expired = await f.start();
  const oldNonce = await f.start();
  f.advance(14 * 60_000 + 59_000);
  const nonceIssuedAt = f.clock().getTime() - 5 * 60_000;
  assertRedirect(
    await f.callback(assertion(fresh.target!, nonceIssuedAt), fresh.cookie),
    '/',
  );
  f.advance(1);
  assertRedirect(
    await f.callback(
      assertion(oldNonce.target!, nonceIssuedAt),
      oldNonce.cookie,
    ),
    failure,
  );
  f.advance(999);
  assertRedirect(
    await f.callback(
      assertion(expired.target!, f.clock().getTime()),
      expired.cookie,
    ),
    failure,
  );
  assert.equal(f.providerCalls(), 1);
  assert.equal(await f.sessionCount(), 1);
});

test('tampered and forwarded callbacks fail before Steam or session creation', async (t) => {
  const f = await fixture(t);
  const { target, cookie } = await f.start();
  const callback = assertion(target!, instant);
  const wrongReturn = new URL(callback);
  wrongReturn.searchParams.set(
    'openid.return_to',
    origin + endpoint + '?state=other',
  );
  assertRedirect(await f.callback(wrongReturn, cookie), failure);
  const wrongClaim = new URL(callback);
  wrongClaim.searchParams.set(
    'openid.claimed_id',
    'https://steamcommunity.com/openid/id/12345678901234567',
  );
  assertRedirect(await f.callback(wrongClaim, cookie), failure);
  const otherBrowser = await f.start();
  assertRedirect(await f.callback(callback, cookieJar()), failure);
  assertRedirect(await f.callback(callback, otherBrowser.cookie), failure);
  assert.equal(f.providerCalls(), 0);
  assert.equal(await f.sessionCount(), 0);
});

test('state encrypts exactly the accepted capture and requires the derived signing key', async (t) => {
  const f = await fixture(t);
  const capture = createReferralCaptureService(f.secret, { clock: f.clock });
  const captured = {
    ref: 'FIXTUREREF123',
    utm: {
      source: 'private-fixture-source',
      campaign: 'private-fixture-campaign',
    },
  };
  const signedCapture = capture.signRef(captured);
  function decode(target: URL) {
    const [packed] = target.searchParams.get('state')!.split('.');
    const bytes = Buffer.from(packed!, 'base64url');
    const key = Buffer.from(
      hkdfSync(
        'sha256',
        f.secret,
        Buffer.alloc(0),
        'velskins/openid-state-enc/v1',
        32,
      ),
    );
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      bytes.subarray(0, 12),
    );
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString(),
    );
  }
  const { target, cookie } = await f.start(cookieJar(), signedCapture);
  assert.ok(target);
  const bindingHash = hashSessionToken(readSessionCookie(cookie)!).toString(
    'hex',
  );
  assert.deepEqual(decode(target), {
    capture: captured,
    bindingHash,
    iat: instant,
    exp: instant + stateLifetimeMs,
  });
  for (const value of [captured.ref, ...Object.values(captured.utm)])
    assert.equal(target.href.includes(value), false);

  const expired = createReferralCaptureService(f.secret, {
    clock: () => new Date(instant - referralCaptureTtlMs - 1),
  }).signRef(captured);
  for (const input of [undefined, expired, signedCapture + 'x']) {
    const result = await f.start(cookieJar(), input);
    const opaque = decode(result.target!);
    assert.equal(opaque.capture, null);
  }
  const [packed] = target.searchParams.get('state')!.split('.');
  const wrongLabel = Buffer.from(
    hkdfSync('sha256', f.secret, Buffer.alloc(0), 'velskins/other/v1', 32),
  );
  for (const key of [f.secret, wrongLabel]) {
    const badTarget = new URL(target);
    const signature = createHmac('sha256', key)
      .update(packed!)
      .digest('base64url');
    badTarget.searchParams.set('state', `${packed}.${signature}`);
    assertRedirect(
      await f.callback(assertion(badTarget, instant), cookie),
      failure,
    );
  }
  assert.equal(f.providerCalls(), 0);
  assert.equal(await f.sessionCount(), 0);
});

test('the flag runs before each independent rate limit and the window resets', async (t) => {
  const f = await fixture(t);
  f.toggle(false);
  for (let index = 0; index < 11; index++) {
    assertRedirect((await f.start()).response, '/?join=error-paused');
    assertRedirect(
      await f.callback(new URL(endpoint, origin), cookieJar()),
      '/?join=error-paused',
    );
  }
  f.toggle(true);
  const existing = await seedMemberSession(f.database.app, f.clock());
  for (let index = 0; index < 10; index++) {
    const { response, started } = await f.start();
    assertRedirect(response, started.href);
    assert.equal(started.origin, new URL(steam).origin);
    assertRedirect(
      await f.callback(new URL(endpoint, origin), cookieJar(), '192.0.2.20'),
      failure,
    );
  }
  assertRedirect(
    (await f.start(cookieJar(existing.token))).response,
    '/?join=error-rate-limited',
  );
  assertRedirect(
    await f.callback(new URL(endpoint, origin), cookieJar()),
    '/?join=error-rate-limited',
  );
  assert.equal(await f.sessionCount(), 1);
  assert.equal(f.providerCalls(), 0);
  f.advance(authRateWindowMs);
  assert.equal((await f.start()).started.origin, new URL(steam).origin);
  assertRedirect(
    await f.callback(new URL(endpoint, origin), cookieJar()),
    failure,
  );
});

test('deadline, network error and non-success answers raise one P2 and one concurrent P1 before recovery', async (t) => {
  const f = await fixture(t);
  const callback = async (address: string) => {
    const { target, cookie } = await f.start(cookieJar(), undefined, address);
    return f.callback(assertion(target!, f.clock().getTime()), cookie, address);
  };
  f.useFetch(async () => {
    f.advance(5_000);
    return new Response(`ns:${ns}\nis_valid:true\n`);
  });
  assertRedirect(await callback('192.0.2.10'), unavailable);
  assert.equal(await f.sessionCount(), 0);
  f.useFetch(async () => {
    throw new Error('fixture network error');
  });
  f.advance(15 * 60 * 1_000 - 1);
  assertRedirect(await callback('192.0.2.10'), unavailable);
  assert.deepEqual(
    f.alerts.map(({ severity }) => severity),
    ['P2'],
  );
  f.advance(1);
  f.useFetch(async () => new Response('fixture unavailable', { status: 503 }));
  const errors = await Promise.all([
    callback('198.51.100.2'),
    callback('203.0.113.3'),
  ]);
  for (const response of errors) assertRedirect(response, unavailable);
  assert.deepEqual(
    f.alerts.map(({ severity }) => severity),
    ['P2', 'P1'],
  );
  for (const alert of f.alerts) assert.deepEqual(alert.detail, {});
  f.useFetch(async () => {
    f.advance(4_999);
    return new Response(`ns:${ns}\nis_valid:true\n`);
  });
  assertRedirect(await callback('192.0.2.10'), '/');
  f.advance(1);
  f.useFetch(async () => new Response('unexpected result'));
  const newOutage = await Promise.all([
    callback('198.51.100.2'),
    callback('203.0.113.3'),
  ]);
  for (const response of newOutage) assertRedirect(response, unavailable);
  assert.deepEqual(
    f.alerts.map(({ severity }) => severity),
    ['P2', 'P1', 'P2'],
  );
});

test('a failed P1 claim leaves P2 delivered and the P1 claim retryable', async (t) => {
  const f = await fixture(t);
  await f.database.owner.execute({
    text: 'UPDATE steam_openid_outage SET observed_at = $1, started_at = $1',
    values: [f.clock()],
  });
  f.advance(15 * 60_000);
  f.useFetch(async () => new Response(null, { status: 503 }));
  const callback = async () => {
    const { target, cookie } = await f.start();
    return f.callback(assertion(target!, f.clock().getTime()), cookie);
  };

  await f.database.owner.execute({
    text: 'REVOKE UPDATE (p1_alerted_at) ON steam_openid_outage FROM velskins_app',
  });
  assertRedirect(await callback(), unavailable);
  assert.deepEqual(
    f.alerts.map(({ severity }) => severity),
    ['P2'],
  );

  await f.database.owner.execute({
    text: 'GRANT UPDATE (p1_alerted_at) ON steam_openid_outage TO velskins_app',
  });
  f.advance(1);
  assertRedirect(await callback(), unavailable);
  assert.deepEqual(
    f.alerts.map(({ severity }) => severity),
    ['P2', 'P1'],
  );
  assert.equal(await f.sessionCount(), 0);
});

test('Steam direct replies distinguish verified, invalid and malformed bodies', async () => {
  const cases = [
    [`ns:${ns}\nis_valid:true\n`, 'verified'],
    [`ns:${ns}\r\nis_valid:false\r\n`, 'invalid'],
    ['ns:unexpected\nis_valid:true\n', 'unavailable'],
    [`ns:${ns}\nis_valid:unknown\n`, 'unavailable'],
    [`ns:${ns}\nis_valid:true`, 'unavailable'],
    [`ns:${ns}\nis_valid:true\nis_valid:false\n`, 'unavailable'],
  ] as const;
  for (const [body, expected] of cases) {
    const provider = createSteamOpenIdProvider(origin, {
      clock: () => new Date(instant),
      fetch: async () => new Response(body),
    });
    const target = new URL(
      new URL(provider.start('fixture-state')).searchParams.get(
        'openid.return_to',
      )!,
    );
    const result = await provider.verify(
      assertion(target, instant),
      'fixture-state',
    );
    assert.equal(result.kind, expected, JSON.stringify(body));
  }
});

test('a Steam fetch that never finishes is aborted at the five-second deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const observed: { signal?: AbortSignal | null } = {};
  const provider = createSteamOpenIdProvider(origin, {
    clock: () => new Date(instant),
    fetch: async (_url, options) => {
      observed.signal = options?.signal ?? null;
      return new Promise(() => {});
    },
  });
  const target = new URL(
    new URL(provider.start('fixture-state')).searchParams.get(
      'openid.return_to',
    )!,
  );
  const pending = provider.verify(assertion(target, instant), 'fixture-state');
  t.mock.timers.tick(4_999);
  assert.equal(observed.signal?.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(observed.signal?.aborted, true);
  assert.deepEqual(await pending, { kind: 'unavailable' });
});
