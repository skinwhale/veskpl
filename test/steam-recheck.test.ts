import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { memberStatusCopy } from '../src/copy/member-status.ts';
import { securityCopy } from '../src/copy/security.ts';
import { createSteamRecheckRoute } from '../src/pages/api/me/steam-recheck.ts';
import { createPool } from '../src/server/db/pool.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import { createSteamRecheck } from '../src/server/steam/profile.ts';
import { startRenderedSiteServer } from './helpers/rendered-site.mjs';
import { freshSteamId } from './helpers/steam-profile-fixture.ts';
import { seedSteamSession } from './helpers/steam-member-fixture.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';

// E4-03 decision 3 (amended 2026-12-20) and decision 8: the limited
// member's re-check on /me, `POST /api/me/steam-recheck`.

const html = { Accept: 'text/html,application/xhtml+xml' };
const cooldownMinutes = 10;

async function insertMember(
  owner: { execute: (query: { text: string; values: unknown[] }) => unknown },
  steamId64: string,
  limited: boolean | null,
) {
  const id = randomUUID();
  await owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
        email_domain, verified_at, steam_limited,
        steam_limited_ack_at, steam_checked_at)
      VALUES ($1, $2, 'verified', $3, $3, 'example.test', now(), $4,
        CASE WHEN $4 THEN now() END, now())`,
    values: [id, steamId64, `${id}@example.test`, limited],
  });
  return id;
}

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const database = await migratedDatabase('E4-03-steam-recheck');
  t.after(database.dispose);
  let now = Date.parse('2026-12-27T12:00:00Z');
  const flags: Partial<Record<FlagKey, boolean>> = { 'steam.profile': true };
  let answer: () => Promise<boolean | null> = async () => false;
  let calls = 0;
  const service = createSteamRecheck({
    database: database.app,
    flags: { isEnabled: async (key) => flags[key] ?? false },
    provider: {
      limited: async () => {
        calls++;
        return answer();
      },
    },
    cooldownMinutes,
    clock: () => new Date(now),
  });
  const route = createSteamRecheckRoute({
    resolveSession: (cookies, touch) =>
      resolvePageSession(cookies, touch, database.app),
    recheck: (steamId64) => service.recheck(steamId64),
  });
  return {
    database,
    flags,
    service,
    calls: () => calls,
    answer: (next: () => Promise<boolean | null>) => {
      answer = next;
    },
    advance: (ms: number) => {
      now += ms;
    },
    row: (steamId64: string) =>
      database.owner.readOne<{
        steam_limited: boolean | null;
        steam_rechecked_at: Date | null;
      }>({
        text: 'SELECT steam_limited, steam_rechecked_at FROM subscriber WHERE steam_id64 = $1',
        values: [steamId64],
      }),
    async post(
      session: { cookies: unknown; csrf: string } | null,
      headers: Record<string, string> = {},
      csrf = session?.csrf,
    ) {
      const request = new Request(
        'https://velskins.example/api/me/steam-recheck',
        {
          method: 'POST',
          headers,
          body: new URLSearchParams(csrf === undefined ? {} : { csrf }),
        },
      );
      return route({
        request,
        cookies: session?.cookies ?? { get: () => undefined },
      } as never) as Promise<Response>;
    },
  };
}

test('isLimitedAccount 0 lifts the limit at once: steam_limited = false and steam_rechecked_at set', async (t) => {
  const f = await fixture(t);
  const id = freshSteamId();
  await insertMember(f.database.owner, id, true);
  const session = await seedSteamSession(f.database.app, id);
  const response = await f.post(session);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: 'lifted',
    message: memberStatusCopy.steam.lifted,
  });
  const row = await f.row(id);
  assert.equal(row?.steam_limited, false);
  assert.deepEqual(row?.steam_rechecked_at, new Date('2026-12-27T12:00:00Z'));
});

test('still limited, or a failed check, changes nothing and says which', async (t) => {
  const f = await fixture(t);
  const id = freshSteamId();
  await insertMember(f.database.owner, id, true);
  const session = await seedSteamSession(f.database.app, id);
  f.answer(async () => true);
  const limited = await f.post(session);
  assert.equal(limited.status, 200);
  assert.deepEqual(await limited.json(), {
    status: 'still_limited',
    message: memberStatusCopy.steam.stillLimited,
  });
  f.advance(cooldownMinutes * 60 * 1_000);
  f.answer(async () => null);
  const failed = await f.post(session);
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), {
    error: { code: 'unavailable', message: memberStatusCopy.steam.failed },
  });
  assert.deepEqual(await f.row(id), {
    steam_limited: true,
    steam_rechecked_at: null,
  });
});

test('within steam.recheckCooldownMinutes the re-check is refused without asking Steam', async (t) => {
  const f = await fixture(t);
  const id = freshSteamId();
  await insertMember(f.database.owner, id, true);
  const session = await seedSteamSession(f.database.app, id);
  f.answer(async () => true);
  assert.equal((await f.post(session)).status, 200);
  f.advance(cooldownMinutes * 60 * 1_000 - 1_000);
  const refused = await f.post(session);
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '1');
  assert.deepEqual(await refused.json(), {
    error: { code: 'rate_limited', message: memberStatusCopy.steam.cooldown },
  });
  assert.equal(f.calls(), 1);
  f.advance(1_000);
  f.answer(async () => false);
  assert.equal((await f.post(session)).status, 200);
  assert.equal((await f.row(id))?.steam_limited, false);
});

test('concurrent presses from one member ask Steam once', async (t) => {
  const f = await fixture(t);
  const id = freshSteamId();
  await insertMember(f.database.owner, id, true);
  const session = await seedSteamSession(f.database.app, id);
  f.answer(async () => true);
  const statuses = (
    await Promise.all(Array.from({ length: 5 }, () => f.post(session)))
  )
    .map((response) => response.status)
    .sort();
  assert.deepEqual(statuses, [200, 429, 429, 429, 429]);
  assert.equal(f.calls(), 1);
});

test('the re-check is offered only while steam_limited = true', async (t) => {
  const f = await fixture(t);
  for (const limited of [false, null]) {
    const id = freshSteamId();
    await insertMember(f.database.owner, id, limited);
    const session = await seedSteamSession(f.database.app, id);
    const response = await f.post(session);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'invalid_input',
        message: memberStatusCopy.steam.notLimited,
      },
    });
    assert.equal((await f.row(id))?.steam_limited, limited);
  }
  assert.equal(f.calls(), 0);
});

test('session, CSRF and the flag come first, and the flag off answers unavailable 503', async (t) => {
  const f = await fixture(t);
  const id = freshSteamId();
  await insertMember(f.database.owner, id, true);
  const session = await seedSteamSession(f.database.app, id);
  const noSession = await f.post(null);
  assert.equal(noSession.status, 401);
  assert.equal(
    (await noSession.json()).error.message,
    securityCopy.sessionRequired,
  );
  assert.equal((await f.post(session, {}, 'forged')).status, 403);
  // A session with no member (the limited step) has nothing to re-check.
  const waiting = await seedSteamSession(f.database.app, freshSteamId());
  assert.equal((await f.post(waiting)).status, 401);
  f.flags['steam.profile'] = false;
  const off = await f.post(session);
  assert.equal(off.status, 503);
  assert.deepEqual(await off.json(), {
    error: {
      code: 'unavailable',
      message: memberStatusCopy.steam.unavailable,
    },
  });
  assert.equal(f.calls(), 0);
  assert.equal((await f.row(id))?.steam_limited, true);
});

test('a native form gets a 303 back to /me with the outcome', async (t) => {
  const f = await fixture(t);
  const id = freshSteamId();
  await insertMember(f.database.owner, id, true);
  const session = await seedSteamSession(f.database.app, id);
  const location = async (response: Response) => {
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.headers.get('location');
  };
  f.answer(async () => true);
  assert.equal(
    await location(await f.post(session, html)),
    '/me?steam=limited',
  );
  const cooldown = await f.post(session, html);
  assert.equal(await location(cooldown), '/me?steam=cooldown');
  assert.ok(cooldown.headers.get('retry-after'));
  f.advance(cooldownMinutes * 60 * 1_000);
  f.answer(async () => null);
  assert.equal(await location(await f.post(session, html)), '/me?steam=failed');
  f.advance(cooldownMinutes * 60 * 1_000);
  f.answer(async () => false);
  assert.equal(await location(await f.post(session, html)), '/me?steam=lifted');
  assert.equal(await location(await f.post(null, html)), '/me');
  assert.equal(await location(await f.post(session, html, 'forged')), '/me');
});

test('/me: a limited member sees "Not eligible for giveaways", Steam\'s instructions and the re-check button', async (t) => {
  const app = await startRenderedSiteServer({
    label: 'E4-03 re-check',
    flags: {
      'giveaway.visible': true,
      'member.dashboard': true,
      'steam.profile': true,
    },
  });
  const owner = createPool(app.ownerDatabaseUrl);
  const database = createPool(app.databaseUrl);
  t.after(async () => {
    await database.close();
    await owner.close();
    await app.dispose();
  });
  const limitedId = freshSteamId();
  const liftedId = freshSteamId();
  const eligibleId = freshSteamId();
  await insertMember(owner, limitedId, true);
  await insertMember(owner, liftedId, true);
  await owner.execute({
    text: `UPDATE subscriber SET steam_limited = false, steam_rechecked_at = now() WHERE steam_id64 = $1`,
    values: [liftedId],
  });
  await insertMember(owner, eligibleId, null);
  const limited = await seedSteamSession(database, limitedId);
  const lifted = await seedSteamSession(database, liftedId);
  const eligible = await seedSteamSession(database, eligibleId);
  const origin = `http://127.0.0.1:${app.port}`;
  const page = async (path: string, cookie: string) => {
    const response = await globalThis.fetch(origin + path, {
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 200);
    return response.text();
  };
  const escape = (text: string) => text.replaceAll("'", '&#39;');
  const copy = memberStatusCopy.steam;

  const body = await page('/me', limited.cookie);
  assert.match(body, /data-me-steam="limited"/u);
  assert.ok(body.includes(escape(copy.heading)));
  assert.ok(body.includes(escape(copy.body)));
  assert.ok(body.includes(copy.instructionsUrl));
  assert.ok(body.includes(escape(copy.instructions)));
  assert.match(body, /action="\/api\/me\/steam-recheck"/u);
  assert.ok(body.includes(escape(copy.recheck)));

  for (const [query, message] of [
    ['limited', copy.stillLimited],
    ['failed', copy.failed],
    ['cooldown', copy.cooldown],
  ] as const) {
    const notice = await page(`/me?steam=${query}`, limited.cookie);
    assert.ok(notice.includes(escape(message)), query);
  }
  const liftedPage = await page('/me?steam=lifted', lifted.cookie);
  assert.ok(liftedPage.includes(escape(copy.lifted)));
  assert.doesNotMatch(liftedPage, /data-me-steam=/u);
  // An eligible member sees no notice and no outcome from a stray query.
  const eligiblePage = await page('/me?steam=limited', eligible.cookie);
  assert.doesNotMatch(eligiblePage, /data-me-steam=/u);
  assert.ok(!eligiblePage.includes(escape(copy.stillLimited)));
  assert.doesNotMatch(liftedPage + body, /unverified/iu);

  // The real route, natively, with no key configured: the check fails and
  // the next press is refused within the cooldown.
  const press = () =>
    globalThis.fetch(`${origin}/api/me/steam-recheck`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        ...html,
        Cookie: limited.cookie,
        Origin: origin,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ csrf: limited.csrf }),
    });
  assert.equal((await press()).headers.get('location'), '/me?steam=failed');
  assert.equal((await press()).headers.get('location'), '/me?steam=cooldown');

  // steam.profile off: the notice stays, the button goes, the route is 503.
  await owner.execute({
    text: `UPDATE campaign_flag SET enabled = false WHERE key = 'steam.profile'`,
    values: [],
  });
  await new Promise((resolve) =>
    setTimeout(resolve, flagCacheTtlMilliseconds + 250),
  );
  const off = await page('/me', limited.cookie);
  assert.match(off, /data-me-steam="limited-paused"/u);
  assert.ok(off.includes(escape(copy.heading)));
  assert.doesNotMatch(off, /action="\/api\/me\/steam-recheck"/u);
  const refused = await globalThis.fetch(`${origin}/api/me/steam-recheck`, {
    method: 'POST',
    headers: {
      Cookie: limited.cookie,
      Origin: origin,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ csrf: limited.csrf }),
  });
  assert.equal(refused.status, 503);
  assert.equal((await refused.json()).error.code, 'unavailable');
});
