import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { joinCopy } from '../src/copy/join.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { createPool } from '../src/server/db/pool.ts';
import { startRenderedSiteServer } from './helpers/rendered-site.mjs';
import { seedSteamSession } from './helpers/steam-member-fixture.ts';

// Founder decision 2026-12-29: Giveaway 1 is hidden behind `giveaway.visible`,
// off by default, and nothing is removed (docs/modules/giveaway.md).

const root = fileURLToPath(new URL('..', import.meta.url));
const rulesVersions = (
  await readdir(new URL('../src/content/giveaway-rules/', import.meta.url))
)
  .filter((name) => name.endsWith('.md'))
  .map((name) => name.slice(0, -3));
// E8-05 (D-272 item 2): a draw's entry list. Not in giveawayPaths, which
// answer 200 when visible: with no published draw it is an empty 404 then.
const entryListPath =
  '/giveaway/draw/2f1c7a3e-8b4d-4c6a-9e2f-5a7b3c9d1e04/entries.csv';
const giveawayPaths = [
  '/rules',
  '/giveaway/rules',
  '/giveaway/rules/',
  ...rulesVersions.map((version) => `/giveaway/rules/${version}`),
  '/giveaway/draw',
  '/giveaway/award',
];
// The other public pages, whose menu and footer must not name it either.
const publicPaths = [
  '/',
  '/terms',
  '/privacy',
  '/partners',
  '/leaderboard',
  '/me',
  '/verify',
];

const names = (html) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gu, ' ')
    .match(/[^<>]{0,60}giveaway[^<>]{0,60}/iu)?.[0] ?? null;

async function site(t, flags) {
  const app = await startRenderedSiteServer({
    label: 'Hidden giveaway',
    flags,
  });
  const owner = createPool(app.ownerDatabaseUrl);
  const database = createPool(app.databaseUrl);
  t.after(async () => {
    await database.close();
    await owner.close();
    await app.dispose();
  });
  const get = (path, cookie) =>
    globalThis.fetch(`http://127.0.0.1:${app.port}${path}`, {
      redirect: 'manual',
      headers: cookie === undefined ? {} : { Cookie: cookie },
    });
  const session = async (steamId64, status, limited = true) => {
    if (status !== undefined)
      await owner.execute({
        text: `INSERT INTO subscriber (id, steam_id64, status, steam_limited,
            email, email_normalised, email_domain, email_submitted_at, verified_at)
          SELECT gen_random_uuid(), $1, $2, $4, address, address,
            CASE WHEN address IS NULL THEN NULL ELSE 'example.test' END, at, at
          FROM (SELECT $3::text AS address,
            CASE WHEN $3::text IS NULL THEN NULL ELSE now() END AS at) given`,
        values: [
          steamId64,
          status,
          status === 'signed_in' ? null : `${steamId64}@example.test`,
          limited,
        ],
      });
    return (await seedSteamSession(database, steamId64)).cookie;
  };
  return { get, session };
}

const surroundings = {
  'signup.enabled': true,
  'member.dashboard': true,
  'steam.profile': true,
  'leaderboard.public': true,
  'partners.enabled': true,
};

for (const [state, flags] of [
  ['by default', surroundings],
  [
    'even with giveaway.open and giveaway.social_entries on',
    {
      ...surroundings,
      'giveaway.open': true,
      'giveaway.social_entries': true,
    },
  ],
]) {
  test(`the giveaway is hidden ${state}: no page names it and its pages are not found`, async (t) => {
    const { get, session } = await site(t, flags);
    for (const path of publicPaths) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.equal(names(await response.text()), null, path);
    }
    const notFound = await readFile(`${root}/dist/client/404.html`, 'utf8');
    assert.equal(names(notFound), null, 'the 404 page');
    for (const path of giveawayPaths) {
      const response = await get(path);
      assert.equal(response.status, 404, path);
      assert.equal(await response.text(), notFound, path);
    }
    const entryList = await get(entryListPath);
    assert.equal(entryList.status, 404, entryListPath);
    assert.equal(await entryList.text(), notFound, entryListPath);
    assert.equal(names(await (await get('/sitemaps/pages.xml')).text()), null);
    assert.equal(names(await (await get('/llms.txt')).text()), null);

    // A visitor at the limited-account step, before any member exists.
    const waiting = await session('76561198000901001');
    const step = await (await get('/', waiting)).text();
    assert.match(step, /data-join-state="steam-limited"/u);
    assert.equal(names(step), null, 'the limited-account step');

    // A limited member keeps the notice and the re-check, without the giveaway.
    const limited = await session('76561198000901002', 'signed_in');
    const form = await (await get('/', limited)).text();
    assert.match(form, /<form action="\/api\/signup"/u);
    assert.equal(names(form), null, 'the e-mail form');
    const me = await (await get('/me', limited)).text();
    assert.ok(me.includes(memberStatusCopy.steam.headingWithoutGiveaway));
    assert.ok(me.includes(memberStatusCopy.steam.recheckBodyWithoutGiveaway));
    assert.match(me, /data-me-steam-recheck/u);
    assert.equal(names(me), null, 'a limited member on /me');

    const removed = await session('76561198000901003', 'disqualified');
    const notice = await (await get('/me', removed)).text();
    assert.ok(
      notice.includes(memberStatusCopy.disqualified.bodyWithoutGiveaway),
    );
    assert.equal(names(notice), null, 'a disqualified member on /me');

    // E4-14 AC4: a verified member who has not entered sees no entry step,
    // no line pointing to it and no answer to it.
    const unentered = await session('76561198000901004', 'verified', false);
    for (const path of ['/', '/me', '/me?giveaway=entered']) {
      const body = await (await get(path, unentered)).text();
      assert.doesNotMatch(
        body,
        /data-me-enter|data-entries|me-enter-country/u,
        path,
      );
      assert.equal(names(body), null, `a member who has not entered, ${path}`);
    }
  });
}

test('with giveaway.visible on, everything hidden is back', async (t) => {
  const { get, session } = await site(t, {
    ...surroundings,
    'giveaway.visible': true,
  });
  const landing = await (await get('/')).text();
  assert.match(landing, /<section\b[^>]*\bid="giveaway"/u);
  assert.match(landing, /href="#giveaway"/u);
  assert.match(landing, /href="\/giveaway\/rules"/u);
  for (const path of giveawayPaths.filter((item) => item !== '/rules'))
    assert.equal((await get(path)).status, 200, path);
  const entryList = await get(entryListPath);
  assert.equal(entryList.status, 404, entryListPath);
  assert.equal(await entryList.text(), '', entryListPath);
  const shortcut = await get('/rules');
  assert.equal(shortcut.status, 302);
  assert.equal(shortcut.headers.get('location'), '/giveaway/rules');

  const waiting = await session('76561198000901001');
  assert.ok(
    (await (await get('/', waiting)).text()).includes(
      joinCopy.steamProfile.limited.eligibility,
    ),
  );
  const limited = await session('76561198000901002', 'signed_in');
  const me = await (await get('/me', limited)).text();
  assert.ok(me.includes(memberStatusCopy.steam.heading));
  assert.match(me, /id="me-giveaway-title"/u);
});
