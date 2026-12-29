import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

import type { AstroCookies } from 'astro';

import { joinCopy } from '../src/copy/join.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createSignOut } from '../src/server/session/sign-out.ts';
import { createMemberSessionService } from '../src/server/session/index.ts';
import {
  createSteamSignIn,
  type SteamProfileGate,
} from '../src/server/steam/index.ts';
import { createSteamProfileProvider } from '../src/server/steam/profile.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import { fixtureSessionSettings } from './helpers/member-session-fixture.ts';
import { startRenderedSiteServer } from './helpers/rendered-site.mjs';
import {
  bansBody,
  cookieJar,
  fixtureKey,
  freshSteamId,
  hanging,
  hashA,
  jpegResponse,
  json,
  steamFetch,
  stubOpenId,
  summaryBody,
  xmlPage,
  type SteamRoute,
} from './helpers/steam-profile-fixture.ts';
import { seedSteamSession } from './helpers/steam-member-fixture.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';

// E4-03: the joining gate between Steam sign-in and the e-mail step
// (founder decisions 1 to 7, 9 and 14), through the real callback, signed
// state and database; only Steam is a stand-in.

const origin = 'https://velskins.example';
type Handlers = Parameters<typeof steamFetch>[0];

function healthy(limited: '0' | '1' = '0'): Handlers {
  return {
    summary: (url) =>
      json(summaryBody(url.searchParams.get('steamids')!, { hash: hashA })),
    bans: (url) => json(bansBody(url.searchParams.get('steamids')!)),
    xml: (url) => xmlPage(url.pathname.split('/')[2]!, limited),
    avatar: () => jpegResponse(),
  };
}

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const database = await migratedDatabase('E4-03-join-steam-gate');
  t.after(database.dispose);
  let now = Date.parse('2026-12-27T10:00:00Z');
  const clock = () => new Date(now);
  const flags: Partial<Record<FlagKey, boolean>> = {
    'auth.steam': true,
    'steam.profile': true,
    'referral.enabled': false,
  };
  let handlers: Handlers = healthy();
  const steam = steamFetch({
    summary: (url, init) => handlers.summary!(url, init),
    bans: (url, init) => handlers.bans!(url, init),
    xml: (url, init) => handlers.xml!(url, init),
    avatar: (url, init) => handlers.avatar!(url, init),
  });
  let steamId = freshSteamId();
  const tasks: Promise<void>[] = [];
  const gate: SteamProfileGate = {
    provider: createSteamProfileProvider({
      key: fixtureKey,
      fetch: steam.fetch,
      clock,
      timeoutMs: 50,
      log: () => {},
    }),
    refreshHours: 24,
    background: (task) => tasks.push(task),
  };
  const options = {
    database: database.app,
    flags: { isEnabled: async (key: FlagKey) => flags[key] ?? false },
    provider: stubOpenId(() => steamId, clock),
    referralSecret: randomBytes(32).toString('hex'),
    ipPrefixPepper: randomBytes(32).toString('hex'),
    settings: fixtureSessionSettings,
    alerts: { send: async () => {} },
    clock,
    analytics: { track: async () => {} },
  };
  const signIn = createSteamSignIn({ ...options, profile: gate });

  async function start(cookies: AstroCookies, ack = false) {
    const url = new URL('/auth/steam/start', origin);
    const request = new Request(url, {
      method: 'POST',
      body: new URLSearchParams(ack ? { steam_limited_ack: 'yes' } : {}),
      headers: { Origin: origin },
    });
    const location = await signIn.start({
      request,
      url,
      cookies,
      clientAddress: '192.0.2.10',
    });
    return new URL(location).searchParams.get('state')!;
  }

  async function callback(cookies: AstroCookies, state: string) {
    const url = new URL('/auth/steam/callback', origin);
    url.searchParams.set('state', state);
    return signIn.callback({
      request: new Request(url),
      url,
      cookies,
      clientAddress: '192.0.2.11',
    });
  }

  const count = async (table: string, where = 'true', values: unknown[] = []) =>
    (
      await database.owner.readOne<{ count: number }>({
        text: `SELECT count(*)::int AS count FROM ${table} WHERE ${where}`,
        values,
      })
    )?.count;

  return {
    database,
    steam,
    tasks,
    clock,
    flags,
    signInOptions: options,
    advance: (ms: number) => {
      now += ms;
    },
    use: (next: Handlers) => {
      handlers = next;
    },
    as: (next = freshSteamId()) => {
      steamId = next;
      return next;
    },
    async signIn(cookies = cookieJar(), ack = false) {
      const state = await start(cookies, ack);
      return { location: await callback(cookies, state), cookies };
    },
    member: (steamId64: string) =>
      database.owner.readOne<{
        steam_limited: boolean | null;
        steam_limited_ack_at: Date | null;
        steam_persona: string | null;
        steam_avatar_ref: string | null;
        steam_bans: Record<string, unknown> | null;
        steam_checked_at: Date | null;
      }>({
        text: `SELECT steam_limited, steam_limited_ack_at, steam_persona,
          steam_avatar_ref, steam_bans, steam_checked_at
          FROM subscriber WHERE steam_id64 = $1`,
        values: [steamId64],
      }),
    count,
    routes: (): SteamRoute[] =>
      steam.calls.map((url) =>
        url.pathname.includes('GetPlayerSummaries')
          ? 'summary'
          : url.pathname.includes('GetPlayerBans')
            ? 'bans'
            : url.hostname === 'steamcommunity.com'
              ? 'xml'
              : 'avatar',
      ),
  };
}

test('no profilestate: joining stops with the no-profile message, and nothing is created, a session included', async (t) => {
  const f = await fixture(t);
  const id = f.as();
  f.use({
    ...healthy('1'),
    summary: () => json(summaryBody(id, { profile: false })),
  });
  const { location, cookies } = await f.signIn();
  assert.equal(location, '/?join=steam-no-profile');
  assert.equal(await f.count('subscriber'), 0);
  assert.equal(await f.count('member_session'), 0);
  assert.equal(await f.count('openid_nonce'), 1, 'the nonce is consumed');
  assert.equal((cookies as ReturnType<typeof cookieJar>).token(), undefined);
});

test('isLimitedAccount 1: a session with no member, then "continue" creates the member limited and acknowledged', async (t) => {
  const f = await fixture(t);
  const id = f.as();
  f.use(healthy('1'));
  const first = await f.signIn();
  assert.equal(first.location, '/?join=steam-limited');
  assert.equal(await f.count('subscriber'), 0, 'no member, no pending row');
  assert.equal(
    await f.count('member_session', 'steam_id64 = $1', [id]),
    1,
    'the visitor waits as a session',
  );

  // "Continue" is a second Steam sign-in carrying the acknowledgement.
  const second = await f.signIn(first.cookies, true);
  assert.equal(second.location, '/');
  const member = await f.member(id);
  assert.equal(member?.steam_limited, true);
  assert.deepEqual(member?.steam_limited_ack_at, f.clock());
  assert.equal(await f.count('member_session'), 1, 'the waiting session ended');
});

test('the acknowledgement counts only for the SteamID64 of the session that saw the step', async (t) => {
  const f = await fixture(t);
  f.as();
  f.use(healthy('1'));
  const first = await f.signIn();
  assert.equal(first.location, '/?join=steam-limited');
  // Steam returns another account on "continue".
  const other = f.as();
  const second = await f.signIn(first.cookies, true);
  assert.equal(second.location, '/?join=steam-limited');
  assert.equal(await f.member(other), null);
  assert.equal(await f.count('subscriber'), 0);
  // An acknowledgement without a limited session carries nothing.
  const third = await f.signIn(cookieJar(), true);
  assert.equal(third.location, '/?join=steam-limited');
  assert.equal(await f.count('subscriber'), 0);
});

test('"continue" runs the checks again: an account no longer limited joins as not limited', async (t) => {
  const f = await fixture(t);
  const id = f.as();
  f.use(healthy('1'));
  const first = await f.signIn();
  f.use(healthy('0'));
  const second = await f.signIn(first.cookies, true);
  assert.equal(second.location, '/');
  assert.equal((await f.member(id))?.steam_limited, false);
  assert.equal((await f.member(id))?.steam_limited_ack_at, null);
});

test('"cancel" is the sign-out: no subscriber row is left and the visitor is signed out', async (t) => {
  const f = await fixture(t);
  f.as();
  f.use(healthy('1'));
  const { cookies } = await f.signIn();
  const token = (cookies as ReturnType<typeof cookieJar>).token();
  const session = await createMemberSessionService(
    f.database.app,
    fixtureSessionSettings,
    f.clock,
  ).resolve(token, false);
  assert.ok(session);
  const signOut = createSignOut({
    database: f.database.app,
    ipPrefixPepper: 'gate-pepper',
    settings: fixtureSessionSettings,
    clock: f.clock,
  });
  const result = await signOut({
    request: new Request(`${origin}/auth/sign-out`, {
      method: 'POST',
      body: new URLSearchParams({ csrf: session.csrf }),
    }),
    cookies,
    clientAddress: '192.0.2.12',
  });
  assert.equal(result.kind, 'signed_out');
  assert.equal(await f.count('subscriber'), 0);
  assert.equal(await f.count('member_session'), 0);
});

test('isLimitedAccount 0: the member joins not limited with no extra step, public or private alike', async (t) => {
  for (const privacy of ['public', 'private'] as const) {
    const f = await fixture(t);
    const id = f.as();
    f.use({
      ...healthy('0'),
      summary: () =>
        json(
          summaryBody(id, {
            visibility: privacy === 'public' ? 3 : 1,
            persona: 'Private or not',
            hash: hashA,
          }),
        ),
      xml: () => xmlPage(id, '0', privacy),
    });
    const { location } = await f.signIn();
    assert.equal(location, '/', privacy);
    await Promise.all(f.tasks);
    const member = await f.member(id);
    assert.equal(member?.steam_limited, false);
    assert.equal(member?.steam_limited_ack_at, null);
    assert.equal(member?.steam_persona, 'Private or not');
    assert.equal(member?.steam_avatar_ref, hashA);
    assert.deepEqual(member?.steam_checked_at, f.clock());
    assert.equal(await f.count('steam_avatar'), 1, 'the avatar is stored');
  }
});

test('the ban flags are stored and change nothing', async (t) => {
  const f = await fixture(t);
  const id = f.as();
  f.use({
    ...healthy('0'),
    bans: () =>
      json(
        bansBody(id, {
          CommunityBanned: true,
          VACBanned: true,
          NumberOfVACBans: 3,
          DaysSinceLastBan: 12,
          NumberOfGameBans: 1,
          EconomyBan: 'banned',
        }),
      ),
  });
  const { location } = await f.signIn();
  assert.equal(location, '/');
  const member = await f.member(id);
  assert.equal(member?.steam_limited, false);
  assert.deepEqual(member?.steam_bans, {
    communityBanned: true,
    vacBanned: true,
    numberOfVacBans: 3,
    daysSinceLastBan: 12,
    numberOfGameBans: 1,
    economyBan: 'banned',
  });
});

// Decision 4: each failure of either check joins the member silently, with
// `steam_limited = null`, whatever the other check says.
const failures: Array<
  [
    string,
    (
      id: string,
    ) => (url: URL, init?: RequestInit) => Response | Promise<Response>,
  ]
> = [
  ['an HTTP error', () => () => new Response('busy', { status: 502 })],
  ['a timeout', () => hanging],
  [
    'an unparsable answer',
    () => () =>
      new Response('{"response": {', {
        status: 200,
        headers: { 'Content-Type': 'text/xml' },
      }),
  ],
  [
    'a missing field',
    (id) => (url) =>
      url.hostname === 'steamcommunity.com'
        ? xmlPage(id, null)
        : json({ response: { players: [{ steamid: id, profilestate: 1 }] } }),
  ],
  [
    'the XML page gone',
    () => () =>
      new Response('<!doctype html><title>Not found</title>', {
        status: 404,
        headers: { 'Content-Type': 'text/html' },
      }),
  ],
];
for (const check of ['summary', 'xml'] as const)
  for (const [name, answer] of failures)
    test(`${check === 'summary' ? 'GetPlayerSummaries' : 'The limited check'} fails with ${name}: the member joins with no step and steam_limited = null`, async (t) => {
      const f = await fixture(t);
      const id = f.as();
      f.use({ ...healthy('1'), [check]: answer(id) });
      const { location } = await f.signIn();
      assert.equal(location, '/', 'no extra step and no message');
      const member = await f.member(id);
      assert.ok(member, 'the member joins');
      assert.equal(member.steam_limited, null);
      assert.equal(member.steam_limited_ack_at, null);
    });

test('without the key every check fails: the member joins with steam_limited = null', async (t) => {
  const f = await fixture(t);
  const id = f.as();
  const signIn = createSteamSignIn({
    ...f.signInOptions,
    profile: {
      provider: createSteamProfileProvider({
        key: null,
        fetch: f.steam.fetch,
        log: () => {},
      }),
      refreshHours: 24,
    },
  });
  const cookies = cookieJar();
  const url = new URL('/auth/steam/start', origin);
  const location = await signIn.start({
    request: new Request(url, { method: 'POST', headers: { Origin: origin } }),
    url,
    cookies,
    clientAddress: '192.0.2.13',
  });
  const back = new URL('/auth/steam/callback', origin);
  back.searchParams.set('state', new URL(location).searchParams.get('state')!);
  assert.equal(
    await signIn.callback({
      request: new Request(back),
      url: back,
      cookies,
      clientAddress: '192.0.2.13',
    }),
    '/',
  );
  assert.equal((await f.member(id))?.steam_limited, null);
  assert.equal(f.steam.calls.length, 0);
});

test('with steam.profile off, sign-in is as E4-02 left it: no Steam call, no gate, steam_limited = null', async (t) => {
  const f = await fixture(t);
  f.flags['steam.profile'] = false;
  f.use(healthy('1'));
  const id = f.as();
  const { location } = await f.signIn();
  assert.equal(location, '/');
  assert.equal((await f.member(id))?.steam_limited, null);
  assert.equal(f.steam.calls.length, 0);
  // A visitor already at the limited step can still continue.
  f.flags['steam.profile'] = true;
  const waiting = f.as();
  const first = await f.signIn();
  assert.equal(first.location, '/?join=steam-limited');
  f.flags['steam.profile'] = false;
  const second = await f.signIn(first.cookies, true);
  assert.equal(second.location, '/');
  assert.equal((await f.member(waiting))?.steam_limited, null);
});

test('the sign-in refresh: persona, avatar and bans only, at most once per steam.profileRefreshHours, never steam_limited, never waited for', async (t) => {
  const f = await fixture(t);
  const id = f.as();
  f.use(healthy('1'));
  const first = await f.signIn();
  await f.signIn(first.cookies, true);
  await Promise.all(f.tasks.splice(0));
  assert.equal((await f.member(id))?.steam_limited, true);
  f.steam.calls.length = 0;

  // Within the refresh window: no profile call.
  f.advance(23 * 60 * 60 * 1_000);
  await f.signIn();
  await Promise.all(f.tasks.splice(0));
  assert.deepEqual(f.routes(), []);

  // Past it: the redirect is decided before Steam answers.
  f.advance(2 * 60 * 60 * 1_000);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.use({
    ...healthy('0'),
    summary: async () => {
      await held;
      return json(
        summaryBody(id, { persona: 'Renamed', hash: 'c'.repeat(40) }),
      );
    },
  });
  const { location } = await f.signIn();
  assert.equal(location, '/');
  assert.equal((await f.member(id))?.steam_persona, 'Fixture persona');
  release();
  await Promise.all(f.tasks.splice(0));
  const member = await f.member(id);
  assert.equal(member?.steam_persona, 'Renamed');
  assert.equal(member?.steam_avatar_ref, 'c'.repeat(40));
  assert.equal(member?.steam_limited, true, 'Steam said 0; nothing changed');
  assert.deepEqual(member?.steam_checked_at, f.clock());
  assert.ok(!f.routes().includes('xml'), 'the refresh makes no XML call');
  assert.deepEqual(f.routes().sort(), ['avatar', 'bans', 'summary']);
});

test('two concurrent first sign-ins for one SteamID64 create exactly one member', async (t) => {
  const f = await fixture(t);
  const id = f.as();
  f.use(healthy('0'));
  const results = await Promise.all([f.signIn(), f.signIn()]);
  assert.deepEqual(
    results.map((result) => result.location),
    ['/', '/'],
  );
  assert.equal(await f.count('subscriber', 'steam_id64 = $1', [id]), 1);
});

test('the landing page shows the limited step to a session with no member, and the no-profile message', async (t) => {
  const app = await startRenderedSiteServer({
    label: 'E4-03 join gate',
    flags: {
      'giveaway.visible': true,
      'auth.steam': true,
      'steam.profile': true,
    },
  });
  const database = createPool(app.databaseUrl);
  t.after(async () => {
    await database.close();
    await app.dispose();
  });
  const waiting = await seedSteamSession(database, freshSteamId());
  const page = async (path: string, cookie?: string) => {
    const response = await globalThis.fetch(
      `http://127.0.0.1:${app.port}${path}`,
      {
        headers: cookie === undefined ? {} : { Cookie: cookie },
      },
    );
    assert.equal(response.status, 200);
    return response.text();
  };
  const limited = await page('/?join=steam-limited', waiting.cookie);
  const copy = joinCopy.steamProfile.limited;
  assert.match(limited, /data-join-state="steam-limited"/u);
  for (const text of [
    copy.heading,
    copy.eligibility,
    copy.continue,
    copy.cancel,
  ])
    assert.ok(limited.includes(text.replaceAll("'", '&#39;')), text);
  assert.ok(
    limited.includes(
      'https://help.steampowered.com/faqs/view/71D3-35C2-AD96-AA3A',
    ),
  );
  assert.match(limited, /name="steam_limited_ack" type="hidden" value="yes"/u);
  assert.match(limited, /action="\/auth\/sign-out"/u);
  assert.ok(limited.includes('mailto:support@velskins.com'));
  assert.doesNotMatch(limited, /unverified/iu);

  const noProfile = await page('/?join=steam-no-profile');
  assert.match(noProfile, /data-join-state="signed-out"/u);
  assert.ok(noProfile.includes(joinCopy.steamProfile.noProfile));
});
