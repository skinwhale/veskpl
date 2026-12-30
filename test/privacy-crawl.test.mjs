import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

import { chromium } from 'playwright';
import sharp from 'sharp';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { createPool } from '../src/server/db/pool.ts';
import { createRankingIntegrityService } from '../src/server/referral/ranking.ts';
import { createSharedLeaderboardSnapshotStore } from '../src/server/leaderboard/persisted.ts';
import comparisonFixture from './fixtures/comparison.json' with { type: 'json' };
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import {
  enterWithSampleCountry,
  sampleOpenCountries,
} from './helpers/giveaway-entry-country.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { sourcePagePaths } from './helpers/page-inventory.mjs';
import {
  partnerAuditStates,
  runPartnerSeed,
} from './helpers/partner-audit.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import { testPool } from './helpers/pg-pool.ts';
import { inPool } from './helpers/rendered-site.mjs';
import {
  seedSteamMember,
  seedSteamSession,
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

// E10-02 (founder decision D-276, 2026-12-30): the privacy crawl of the site
// as it opens. `test/e11-05-page-inventory.test.mjs` crawls every route with
// only `signup.enabled` and `partners.enabled` on; this crawl applies the
// same checks with every flag that changes a rendered page switched on, and
// asserts that each flag-on section is on the page, so a section that stays
// hidden fails here instead of passing unaudited. The five e-mail flags
// (`email.broadcast`, `email.weekly_note`, `email.launch_announcement`,
// `partners.digest`, `partners.announcements`) render no page and stay off.

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const emailTokenSecret = 'privacy-crawl-email-token-secret-32-chars';
// The fixture key's shape only: every Steam request goes to the stub below.
const steamWebApiKey = '0123456789ABCDEF0123456789ABCDEF';
const steamEndpoint = 'https://steamcommunity.com/openid/login';
const sessionCookieName = '__Host-velskins_session';
// The crawl's page origin: a name of the site's own, answered from the app.
const siteHost = 'velskins.test';
const turnstileHost = 'challenges.cloudflare.com';
const turnstileTestSiteKey = '1x00000000000000000000AA';
const turnstileStorageKey = 'cf.turnstile.u';

/** Every flag that changes a rendered page (D-276), all on. */
const flagOnState = Object.freeze({
  'signup.enabled': true,
  'partners.enabled': true,
  'referral.enabled': true,
  'leaderboard.public': true,
  'giveaway.visible': true,
  'giveaway.open': true,
  'member.dashboard': true,
  'comparison.enabled': true,
  'auth.steam': true,
  'steam.profile': true,
  'giveaway.social_entries': true,
  'payout.figures': true,
});

const notFoundPaths = new Set([
  '/404',
  '/not-a-page',
  '/giveaway/rules/not-a-version',
]);
const protectedPages = new Set([
  '/',
  '/verify',
  '/me',
  '/dsr',
  '/partners/apply',
]);

// The protected-form count each page renders, as E11-05 counts it; a
// signed-in visit names its own.
function expectedProtectedFormCount(url) {
  if (url.pathname === '/dsr') return url.searchParams.has('t') ? 0 : 1;
  if (url.pathname === '/partners/apply')
    return url.searchParams.has('token') ? 0 : 1;
  return 0;
}

// The sample published rules version the section suites serve, so
// `giveaway.open` opens an entry period (test/helpers/rendered-site.mjs).
const sampleRules = {
  rulesVersion: 'VS-GW1-20260925-r1',
  entriesFrom: '2026-10-01T00:00:00.000Z',
  waitlistLiveAt: '2026-10-01T00:00:00.000Z',
};
const checkedOn = '2026-01-01';

/**
 * A working directory whose every entry links to the project's, except the
 * settings and data the flag-on sections need, as their suites give them:
 * the sample open-country list and rules version (test/member-page.test.mjs),
 * and the fixture competitors with their default
 * (test/landing-comparison.test.mjs).
 */
async function flagOnRoot() {
  const directory = await mkdtemp(join(tmpdir(), 'velskins-privacy-crawl-'));
  const overlay = async (from, to, ...keep) => {
    for (const name of await readdir(from))
      if (!keep.includes(name)) await symlink(join(from, name), join(to, name));
  };
  await overlay(root, directory, 'src', 'config');
  await mkdir(join(directory, 'config'));
  await overlay(
    join(root, 'config'),
    join(directory, 'config'),
    'campaign.json',
    'comparison.json',
  );
  const settings = JSON.parse(
    await readFile(join(root, 'config/campaign.json'), 'utf8'),
  );
  settings.campaign.giveaway1.openCountries = [...sampleOpenCountries];
  settings.comparison = {
    ...settings.comparison,
    defaultCompetitor: comparisonFixture[0].id,
    maxAgeDays: 3650,
  };
  await writeFile(
    join(directory, 'config/campaign.json'),
    `${JSON.stringify(settings, null, 2)}\n`,
  );
  await writeFile(
    join(directory, 'config/comparison.json'),
    JSON.stringify(
      comparisonFixture.map((market) => ({ ...market, checkedOn })),
    ),
  );
  await mkdir(join(directory, 'src'));
  await overlay(join(root, 'src'), join(directory, 'src'), 'content');
  await mkdir(join(directory, 'src/content'));
  await overlay(
    join(root, 'src/content'),
    join(directory, 'src/content'),
    'giveaway-rules',
  );
  await mkdir(join(directory, 'src/content/giveaway-rules'));
  const { rulesVersion, entriesFrom } = sampleRules;
  await writeFile(
    join(directory, 'src/content/giveaway-rules', `${rulesVersion}.md`),
    `---\nrulesVersion: ${rulesVersion}\nportTarget: /giveaway/rules\n` +
      `publishedOn: '2026-09-25'\nrevision: 1\n` +
      `title: Velskins Giveaway 1 rules\n` +
      `description: The rules for Velskins Giveaway 1.\n` +
      `versionLabel: 'Rules version:'\n` +
      `earlierVersionsNote: Earlier versions stay available at their own permanent addresses.\n` +
      `prizeCount: 5\nprizeValueUsd: 300\nplaceholder: false\n` +
      `entriesFrom: '${entriesFrom}'\n` +
      `sha256: '${'ab'.repeat(32)}'\n---\n\nFixture rules.\n`,
  );
  return directory;
}

async function startBrowser() {
  await removeOrphanedContainers();
  const { stdout } = await executeFile(
    'docker',
    [
      'create',
      '--quiet',
      ...containerOwnerArguments(),
      '--rm',
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      `${root}:/work:ro`,
      '--workdir',
      '/work',
      playwrightImage,
      '/work/node_modules/.bin/playwright',
      'run-server',
      '--host',
      '0.0.0.0',
      '--port',
      '3000',
    ],
    { timeout: 180_000 },
  );
  const container = stdout.trim();
  const child = spawn('docker', ['start', '--attach', container], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  async function stopContainer() {
    await executeFile('docker', ['rm', '--force', container]).catch(() => {});
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
  let output = '';
  let launchError;
  child.once('error', (error) => {
    launchError = error;
  });
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  try {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      if (launchError) throw launchError;
      if (output.includes('Listening on')) {
        const browser = await chromium.connect(
          `ws://127.0.0.1:${await publishedPort(container, 3000)}/`,
        );
        return {
          browser,
          async close() {
            try {
              await browser.close();
            } finally {
              await stopContainer();
            }
          },
        };
      }
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error(output);
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
    throw new Error(`Playwright container did not start: ${output}`);
  } catch (error) {
    await stopContainer();
    throw error;
  }
}

async function withDatabase(label, run) {
  const name = `velskins_e1002_${randomUUID().replaceAll('-', '')}`;
  const admin = testPool({ connectionString: adminUrl });
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const appUrl = new URL(url);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const database = testPool({ connectionString: url.toString() });
  await admin.query(`CREATE DATABASE "${name}"`);
  try {
    await executeFile(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', label],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: url.toString(),
          VELSKINS_APP_DB_PASSWORD: appPassword,
        },
      },
    );
    await run(database, appUrl.toString());
  } finally {
    await database.end();
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  }
}

async function seedFlags(database) {
  for (const [key, enabled] of Object.entries(flagOnState))
    await database.query(
      `INSERT INTO campaign_flag (key, enabled, updated_by)
       VALUES ($1, $2, 'privacy-crawl')
       ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [key, enabled],
    );
  const { rows } = await database.query(
    'SELECT key FROM campaign_flag WHERE enabled ORDER BY key',
  );
  assert.deepEqual(
    rows.map((row) => row.key),
    Object.keys(flagOnState).sort(),
    'exactly the flag-on state is seeded',
  );
}

function emailToken(id) {
  return createHmac('sha256', emailTokenSecret)
    .update(id, 'utf8')
    .digest('base64url');
}

/** The e-mailed links' subscribers and tokens, as E11-05 seeds them. */
async function seedEmailLinks(database) {
  const ownerId = randomUUID();
  const pendingId = randomUUID();
  await database.query(
    `INSERT INTO subscriber
      (id, email, email_normalised, email_domain, status, verified_at,
       referral_code)
     VALUES ($1, 'crawl-owner@example.test', 'crawl-owner@example.test',
       'example.test', 'verified', $3, 'CRAWLWNER234'),
       ($2, 'crawl-pending@example.test', 'crawl-pending@example.test',
       'example.test', 'pending', NULL, NULL)`,
    [ownerId, pendingId, new Date('2026-10-01T00:00:00.000Z')],
  );
  const tokens = { ownerId };
  for (const [purpose, subscriberId] of [
    ['status', ownerId],
    ['unsubscribe', ownerId],
    ['verify', pendingId],
  ]) {
    const id = randomUUID();
    const token = emailToken(id);
    await database.query(
      `INSERT INTO verification_token
        (id, subscriber_id, token_hash, purpose, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        subscriberId,
        createHash('sha256').update(token).digest(),
        purpose,
        new Date('2099-01-01T00:00:00.000Z'),
      ],
    );
    tokens[purpose] = token;
  }
  return tokens;
}

/**
 * A published draw and its winner's award, for the status link. Seeded after
 * the open-entries crawl: a published draw turns the giveaway card to its
 * drawn state.
 */
async function seedAward(database, subscriberId) {
  const drawId = randomUUID();
  const entryId = randomUUID();
  const awardId = randomUUID();
  const { rulesVersion } = sampleRules;
  await database.query(
    `INSERT INTO giveaway_draw (id, executed_by) VALUES ($1, 'privacy-crawl')`,
    [drawId],
  );
  await database.query(
    `INSERT INTO giveaway_entry
       (id, subscriber_id, method, entries, rules_version, rules_sha256)
     VALUES ($1, $2, 'base', 1, $3, decode($4, 'hex'))`,
    [entryId, subscriberId, rulesVersion, 'ab'.repeat(32)],
  );
  await database.query(
    `INSERT INTO giveaway_draw_snapshot_row
       (draw_id, entry_id, subscriber_id, method, rules_version, rules_sha256)
     VALUES ($1, $2, $3, 'base', $4, decode($5, 'hex'))`,
    [drawId, entryId, subscriberId, rulesVersion, 'ab'.repeat(32)],
  );
  await database.query(
    `INSERT INTO giveaway_draw_selection
       (draw_id, position, subscriber_id, entry_id, is_winner)
     VALUES ($1, 1, $2, $3, true)`,
    [drawId, subscriberId, entryId],
  );
  await database.query(
    `UPDATE giveaway_draw SET
       snapshot_committed_at = '2026-10-01T00:00:00Z',
       entry_snapshot_hash = decode($2, 'hex'), snapshot_count = 1,
       prize_count = 1, rules_version = $3,
       rules_sha256 = decode($4, 'hex'),
       drand_chain_hash = decode($5, 'hex'), drand_chain_info = '{}'::jsonb,
       target_round = 1, target_round_at = '2026-10-01T00:06:00Z'
     WHERE id = $1`,
    [drawId, 'cd'.repeat(32), rulesVersion, 'ab'.repeat(32), 'ef'.repeat(32)],
  );
  await database.query(
    `UPDATE giveaway_draw SET state = 'published', seed = $2,
       seed_generated_at = '2026-10-01T00:01:00Z', beacon_round = 1,
       beacon_randomness = decode($3, 'hex'),
       beacon_signature = decode($4, 'hex'), beacon_relay_used = 'test',
       beacon_verified_relays = '["one", "two"]'::jsonb,
       winners = $5::jsonb, reproduced_at = '2026-10-01T00:02:00Z',
       published_at = '2026-10-01T00:02:00Z' WHERE id = $1`,
    [
      drawId,
      'ab'.repeat(32),
      '12'.repeat(32),
      '34'.repeat(48),
      JSON.stringify([subscriberId]),
    ],
  );
  await database.query(
    `INSERT INTO giveaway_award
       (id, draw_id, prize_slot, entry_snapshot_hash, selection_position,
        entry_id, subscriber_id, notified_at, response_deadline_at)
     VALUES ($1, $2, 1, decode($3, 'hex'), 1, $4, $5,
       '2026-10-01T00:03:00Z', '2099-01-01T00:00:00Z')`,
    [awardId, drawId, 'cd'.repeat(32), entryId, subscriberId],
  );
  return awardId;
}

/**
 * The verified member the signed-in landing and /me are crawled as: signed in
 * with Steam and confirmed through the e-mail step, with a stored Steam
 * profile and avatar (`steam.profile`), an entry-step answer from an open
 * country (`giveaway.open`, E4-14) and, with a second leader, a place on the
 * leaderboard snapshot (`leaderboard.public`), as the leaderboard suites seed
 * it.
 */
async function seedVerifiedMember(database, applicationUrl) {
  const pool = createPool(applicationUrl);
  try {
    const verifiedAt = new Date('2026-10-02T10:00:00.000Z');
    const leaders = [];
    for (const [email, referrals] of [
      ['crawl-leader-one@example.test', 4],
      ['crawl-leader-two@example.test', 2],
    ]) {
      const member = await submitMemberEmail(pool, verifiedAt, { email });
      await verifyFixtureMember(pool, verifiedAt, member.token);
      await database.query(
        'UPDATE subscriber SET confirmed_referrals = $2 WHERE id = $1',
        [member.id, referrals],
      );
      leaders.push(member);
    }
    const [member] = leaders;
    const avatarHash = randomBytes(20).toString('hex');
    const image = await sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: 128, g: 128, b: 128 },
      },
    })
      .jpeg()
      .toBuffer();
    await database.query(
      `UPDATE subscriber SET steam_persona = 'Crawl fixture persona',
         steam_avatar_ref = $2,
         steam_checked_at = now()
       WHERE id = $1`,
      [member.id, avatarHash],
    );
    await database.query(
      `INSERT INTO steam_avatar (avatar_hash, image, fetched_at)
       VALUES ($1, $2, now())`,
      [avatarHash, image],
    );
    await enterWithSampleCountry(database, [member.id]);
    await createSharedLeaderboardSnapshotStore(
      pool,
      createRankingIntegrityService(pool),
      () => new Date(),
    ).refresh();
    const session = await seedSteamSession(pool, member.steamId64);
    return { ...member, avatarHash, session };
  } finally {
    await pool.close();
  }
}

// The server's only network: Steam's OpenID check answers valid, and the
// Steam Web API, community profile and avatar CDN answer with fixtures, so
// the sign-in callback runs the `steam.profile` gate without reaching Steam.
const steamStub =
  'data:text/javascript,' +
  encodeURIComponent(`
    const network = globalThis.fetch;
    const jpeg = Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AAA//2Q==', 'base64');
    globalThis.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
      const id = url.searchParams.get('steamids') ?? url.pathname.split('/')[2];
      if (url.href.startsWith('${steamEndpoint}'))
        return Promise.resolve(new Response('ns:http://specs.openid.net/auth/2.0\\nis_valid:true\\n'));
      if (url.hostname === 'api.steampowered.com' && url.pathname.includes('GetPlayerSummaries'))
        return Promise.resolve(Response.json({ response: { players: [{
          steamid: id, communityvisibilitystate: 3, profilestate: 1,
          personaname: 'Crawl sign-in persona',
          profileurl: 'https://steamcommunity.com/profiles/' + id + '/',
          avatar: 'https://avatars.steamstatic.com/fixture.jpg',
          avatarhash: 'c'.repeat(40), personastate: 0 }] } }));
      if (url.hostname === 'api.steampowered.com' && url.pathname.includes('GetPlayerBans'))
        return Promise.resolve(Response.json({ players: [{
          SteamId: id, CommunityBanned: false, VACBanned: false,
          NumberOfVACBans: 0, DaysSinceLastBan: 0, NumberOfGameBans: 0,
          EconomyBan: 'none' }] }));
      if (url.hostname === 'steamcommunity.com' && url.pathname.startsWith('/profiles/'))
        return Promise.resolve(new Response(
          '<?xml version="1.0" encoding="UTF-8"?><profile><steamID64>' + id +
          '</steamID64><privacyState>public</privacyState><isLimitedAccount>0</isLimitedAccount></profile>',
          { headers: { 'Content-Type': 'text/xml; charset=utf-8' } }));
      if (url.hostname === 'avatars.steamstatic.com')
        return Promise.resolve(new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } }));
      return network(input, init);
    };
  `);

async function withServer(databaseUrl, cwd, run) {
  const app = await startAppServer({
    label: 'Privacy crawl',
    readyPath: '/privacy',
    cwd,
    nodeArguments: ['--import', steamStub],
    env: (port) => ({
      ADMIN_CREDENTIAL: 'privacy-crawl-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseUrl,
      EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
      EMAIL_TOKEN_SECRET: emailTokenSecret,
      RESEND_WEBHOOK_SECRET: 'whsec_bG9jYWwtb25seS1yZXNlbmQtd2ViaG9vay1rZXk=',
      BREVO_WEBHOOK_TOKEN: 'privacy-crawl-brevo-webhook-token-32-chars',
      IP_PREFIX_PEPPER: 'privacy-crawl-prefix-pepper',
      P1_ALERT_WEBHOOK_TOKEN: 'local-only-alert-token',
      P1_ALERT_WEBHOOK_URL: 'http://127.0.0.1:9/local-only-alert-sink',
      REFERRAL_SIGNING_SECRET: 'privacy-crawl-referral-secret',
      RESEND_API_KEY: 'privacy-crawl-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      STEAM_WEB_API_KEY: steamWebApiKey,
      TURNSTILE_SECRET_KEY: 'privacy-crawl-turnstile-secret',
      // The leaderboard's snapshot reader needs the weekly send slot.
      WEEKLY_SEND_UTC: '2@09:00',
      WAITLIST_LIVE_AT: sampleRules.waitlistLiveAt,
      HOST: '0.0.0.0',
    }),
  });
  const origin = `http://127.0.0.1:${app.port}`;
  try {
    await run(origin);
  } finally {
    await app.stop();
  }
}

/**
 * One page, with E11-05's checks: the status, no cookie set or read in the
 * browser, no `Set-Cookie` on any response, no local or session storage key
 * or access, no other origin but Turnstile with the test site key and only
 * on a page with a protected form, and the protected-form count. `sections`
 * then asserts the flag-on sections the page must render.
 */
async function crawl(
  browser,
  origin,
  path,
  { sessionCookie, expectedForms, sections, notFound, plant } = {},
) {
  const pageUrl = new URL(`http://${siteHost}${path}`);
  const pathname = pageUrl.pathname;
  const formsExpected = expectedForms ?? expectedProtectedFormCount(pageUrl);
  const isNotFound = notFound ?? notFoundPaths.has(path);
  const page = await browser.newPage();
  const requests = [];
  const firstParty = [];
  const setCookies = [];
  const turnstileResponses = [];
  const storageAccess = [];
  try {
    await page.exposeBinding('__reportStorageAccess', (_source, entry) => {
      storageAccess.push(entry);
    });
    await page.addInitScript(() => {
      const storageAreas = {
        local: globalThis.localStorage,
        session: globalThis.sessionStorage,
      };
      Object.defineProperty(globalThis, '__readStorageInventory', {
        value: () => ({
          local: Object.keys(storageAreas.local),
          session: Object.keys(storageAreas.session),
        }),
      });
      const cookie = Object.getOwnPropertyDescriptor(
        globalThis.Document.prototype,
        'cookie',
      );
      if (cookie?.get && cookie?.set) {
        Object.defineProperty(globalThis.Document.prototype, 'cookie', {
          configurable: true,
          get() {
            void globalThis.__reportStorageAccess({
              method: 'cookie.get',
              origin: globalThis.location.origin,
            });
            return cookie.get.call(this);
          },
          set(value) {
            void globalThis.__reportStorageAccess({
              method: 'cookie.set',
              origin: globalThis.location.origin,
            });
            cookie.set.call(this, value);
          },
        });
      }
      for (const method of [
        'getItem',
        'setItem',
        'removeItem',
        'clear',
        'key',
      ]) {
        const original = globalThis.Storage.prototype[method];
        globalThis.Storage.prototype[method] = function (...args) {
          void globalThis.__reportStorageAccess({
            method,
            key: args[0] ?? null,
            area: this === storageAreas.local ? 'local' : 'session',
            origin: globalThis.location.origin,
          });
          return original.apply(this, args);
        };
      }
      for (const [area, name] of [
        ['local', 'localStorage'],
        ['session', 'sessionStorage'],
      ]) {
        const storage = storageAreas[area];
        const proxy = new Proxy(storage, {
          ownKeys(target) {
            void globalThis.__reportStorageAccess({
              method: 'keys.enumerate',
              key: null,
              area,
              origin: globalThis.location.origin,
            });
            return Reflect.ownKeys(target);
          },
          get(target, property) {
            if (
              property === 'length' ||
              (typeof property === 'string' &&
                !(property in globalThis.Storage.prototype))
            ) {
              void globalThis.__reportStorageAccess({
                method: 'property.get',
                key: property === 'length' ? null : property,
                area,
                origin: globalThis.location.origin,
              });
            }
            const value = Reflect.get(target, property, target);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
        Object.defineProperty(globalThis, name, {
          configurable: true,
          get: () => proxy,
        });
      }
    });
    page.on('request', (request) => requests.push(request.url()));
    page.on('response', (response) => {
      if (new URL(response.url()).hostname === turnstileHost)
        turnstileResponses.push({
          url: response.url(),
          status: response.status(),
        });
    });
    // Every request to the site's origin is answered from the app, with the
    // session's cookie when the visit has one; Turnstile reaches Cloudflare;
    // anything else is refused and recorded.
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== siteHost) {
        if (url.hostname === turnstileHost) await route.continue();
        else await route.abort();
        return;
      }
      const response = await globalThis.fetch(
        `${origin}${url.pathname}${url.search}`,
        {
          method: route.request().method(),
          headers: {
            ...(sessionCookie === undefined ? {} : { Cookie: sessionCookie }),
            ...(route.request().method() === 'GET'
              ? {}
              : {
                  Origin: origin,
                  'Content-Type':
                    route.request().headers()['content-type'] ?? 'text/plain',
                }),
          },
          body:
            route.request().method() === 'GET'
              ? undefined
              : route.request().postDataBuffer(),
          redirect: 'manual',
        },
      );
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) setCookies.push({ path: url.pathname, cookies });
      firstParty.push({
        pathname: url.pathname,
        status: response.status,
        contentType: response.headers.get('content-type'),
      });
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(
          [...response.headers].filter(([name]) =>
            [
              'content-type',
              'referrer-policy',
              'cache-control',
              'set-cookie',
              'x-robots-tag',
            ].includes(name),
          ),
        ),
        body: globalThis.Buffer.from(await response.arrayBuffer()),
      });
    });
    const response = await page.goto(pageUrl.toString(), {
      waitUntil: formsExpected > 0 ? 'load' : 'networkidle',
    });
    assert.ok(response, `${path} has a response`);
    const protectedForms = page.locator(
      'form:has(.cf-turnstile), form:has([data-turnstile-container])',
    );
    const protectedFormCount = await protectedForms.count();
    assert.equal(
      protectedFormCount,
      formsExpected,
      `${path} protected-form count`,
    );
    if (pathname === '/' && formsExpected > 0) {
      await page.waitForFunction(
        () =>
          globalThis.document.querySelector('velskins-join-block form')
            ?.noValidate,
      );
      // Each form starts its own Turnstile widget on its first typed input.
      await page.locator('#signup-email').fill('privacy-probe@example.test');
      await page
        .locator('#signup-close-email')
        .fill('privacy-probe@example.test');
    }
    if (protectedFormCount > 0) {
      const siteKeys = await protectedForms.evaluateAll((forms) =>
        forms.map(
          (form) =>
            form.closest('velskins-join-block')?.getAttribute('data-sitekey') ??
            form.querySelector('.cf-turnstile')?.getAttribute('data-sitekey'),
        ),
      );
      assert.deepEqual(
        siteKeys,
        Array(protectedFormCount).fill(turnstileTestSiteKey),
        `${path} must use Cloudflare's always-pass test site key`,
      );
      try {
        await page.waitForFunction(
          () =>
            [...globalThis.document.querySelectorAll('form')]
              .filter((form) =>
                form.querySelector('.cf-turnstile, [data-turnstile-container]'),
              )
              .every(
                (form) =>
                  (form.querySelector('input[name="turnstile_token"]')?.value ??
                    '') !== '',
              ),
          undefined,
          { timeout: 15_000 },
        );
      } catch {
        assert.fail(
          `${path} protected form did not produce a Turnstile token before submit`,
        );
      }
      await page.waitForTimeout(5_000);
      assert.ok(
        turnstileResponses.some((entry) => {
          const url = new URL(entry.url);
          return entry.status === 200 && url.pathname.endsWith('/api.js');
        }),
        `${path} Turnstile loader must execute successfully`,
      );
    }
    const html = await page.content();
    if (isNotFound) {
      assert.equal(response.status(), 404, `${path} unknown route`);
      assert.match(html, /data-task-state="not-found"/u);
    } else {
      assert.ok(
        response.status() < 500,
        `${path} must not be a server error (got ${response.status()})`,
      );
    }
    if (sections !== undefined)
      await sections({ page, html, firstParty, path });
    if (plant !== undefined) {
      await page.evaluate(plant);
      await page.waitForTimeout(500);
    }
    const storage = await page.evaluate(() =>
      globalThis.__readStorageInventory(),
    );
    assert.deepEqual(
      storage.local,
      [],
      `${path} wrote first-party local storage`,
    );
    assert.deepEqual(storage.session, [], `${path} wrote session storage`);
    assert.deepEqual(
      await page.context().cookies(),
      [],
      `${path} set a cookie`,
    );
    assert.deepEqual(setCookies, [], `${path} answered with Set-Cookie`);
    const offOrigin = requests.filter(
      (url) => new URL(url).hostname !== siteHost,
    );
    const hosts = new Set(offOrigin.map((url) => new URL(url).hostname));
    const hasTurnstileForm =
      html.includes('class="cf-turnstile"') ||
      html.includes('data-turnstile-container');
    assert.equal(
      hasTurnstileForm,
      protectedFormCount > 0,
      `${path} protected-form inventory disagrees with markup`,
    );
    assert.equal(
      hosts.has(turnstileHost),
      hasTurnstileForm,
      `${path} must load Turnstile exactly when its protected form is rendered`,
    );
    for (const host of hosts)
      assert.equal(host, turnstileHost, `${path} requested unapproved host`);
    if (hosts.has(turnstileHost))
      assert.ok(
        protectedPages.has(pathname),
        `${path} loaded Turnstile outside a protected page`,
      );
    if (html.includes('page-view.js'))
      assert.ok(
        /<script defer(?:="")? src="\/page-view\.js"/u.test(html),
        `${path} has a same-origin emitter`,
      );
    assert.deepEqual(
      storageAccess.filter(
        (entry) =>
          entry.method.startsWith('cookie.') ||
          !(
            protectedFormCount > 0 &&
            entry.origin === `https://${turnstileHost}` &&
            entry.area === 'local' &&
            entry.key === turnstileStorageKey
          ),
      ),
      [],
      `${path} accessed unlisted browser storage or cookies`,
    );
    if (protectedFormCount === 0)
      assert.deepEqual(
        storageAccess,
        [],
        `${path} without a protected form accessed browser storage`,
      );
    return { path, status: response.status(), offOrigin };
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await page.close();
  }
}

async function present(page, selector, label, timeout = 15_000) {
  try {
    await page
      .locator(selector)
      .first()
      .waitFor({ state: 'attached', timeout });
  } catch {
    assert.fail(`${label}: ${selector} is not rendered with its flag on`);
  }
}

// The board polls once it is in view (src/islands/Leaderboard.astro): its
// rows are the seeded snapshot's, fetched from the site's own origin.
async function leaderboardRows(page, label) {
  const board = page.locator('velskins-leaderboard').first();
  await board.scrollIntoViewIfNeeded();
  await present(page, 'velskins-leaderboard .leaderboard-entry', label);
  assert.equal(
    await board.locator('.leaderboard-entry').count(),
    2,
    `${label}: both seeded leaders`,
  );
}

// The signed-out landing's flag-on sections.
async function landingSections({ page }) {
  await present(page, '.keep-card', 'payout.figures: the hero card');
  await present(page, '#comparison', 'payout.figures: the comparison');
  await present(
    page,
    '#comparison [data-competitor] [data-market-panel]',
    'comparison.enabled: the competitor panel',
  );
  await present(page, '#giveaway', 'giveaway.visible: Giveaway 1');
  await present(
    page,
    '#giveaway [data-entries="open"]',
    'giveaway.open: the open checklist',
  );
  await present(
    page,
    '#giveaway [data-entries-row="x"]',
    'giveaway.social_entries: the X row',
  );
  await present(
    page,
    '#referrals [data-referral-card]',
    'referral.enabled: the referral card',
  );
  await present(
    page,
    '#competition [data-leaderboard-column] velskins-leaderboard',
    'leaderboard.public: the landing table',
  );
  await leaderboardRows(page, 'leaderboard.public: the landing table');
  await present(page, '#partners', 'partners.enabled: the partner section');
  await present(
    page,
    'main form[action="/auth/steam/start"]',
    'auth.steam: the Steam sign-in form',
  );
}

test(
  'E10-02 crawls every route with every page-rendering flag on: one cookie, no storage, no third party beyond Turnstile',
  { timeout: 1_200_000 },
  async () => {
    await ensureAppBuild();
    const inventory = await sourcePagePaths();
    assert.deepEqual(inventory.dataRoutes, []);
    assert.ok(inventory.routes.includes('/404'));
    assert.ok(inventory.routes.includes('/500'));
    const cwd = await flagOnRoot();
    const remote = await startBrowser();
    try {
      await withDatabase('e10-02-privacy-crawl', async (database, appUrl) => {
        await seedFlags(database);
        const tokens = await seedEmailLinks(database);
        const member = await seedVerifiedMember(database, appUrl);
        const appDatabase = createPool(appUrl);
        let joinSession;
        let dashboard;
        try {
          const joining = await seedSteamMember(appDatabase, new Date());
          joinSession = await seedSteamSession(appDatabase, joining.steam_id64);
          dashboard = await seedPartnerDashboard(
            database,
            tokens.ownerId,
            appUrl,
          );
        } finally {
          await appDatabase.close();
        }
        await withServer(appUrl, cwd, async (origin) => {
          // The snapshot cache starts lazily: the second read is served.
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const warm = await globalThis.fetch(`${origin}/api/leaderboard`);
            await warm.arrayBuffer();
          }
          const board = await globalThis.fetch(`${origin}/api/leaderboard`);
          assert.equal(board.status, 200, 'the leaderboard snapshot is live');
          await board.arrayBuffer();

          const routes = inventory.routes.filter((route) => route !== '/500');
          // The crawl's own checks catch what they look for: a planted
          // storage read, cookie read or third-party request fails it.
          for (const [plant, refusal] of [
            [
              () => void globalThis.localStorage.length,
              /accessed unlisted browser storage or cookies/u,
            ],
            [
              () => void globalThis.sessionStorage.getItem('probe'),
              /accessed unlisted browser storage or cookies/u,
            ],
            [
              () => void globalThis.document.cookie,
              /accessed unlisted browser storage or cookies/u,
            ],
            [
              () =>
                void globalThis
                  .fetch('https://third-party.example/pixel')
                  .catch(() => undefined),
              /requested unapproved host/u,
            ],
          ])
            await assert.rejects(
              crawl(remote.browser, origin, '/privacy', { plant }),
              refusal,
            );
          const sectionsFor = {
            '/': landingSections,
            '/leaderboard': async ({ page }) =>
              leaderboardRows(page, 'leaderboard.public: /leaderboard'),
            '/partners': async ({ page }) =>
              present(
                page,
                '[data-partner-card]',
                'partners.enabled: /partners',
              ),
          };
          for (const path of routes)
            await crawl(remote.browser, origin, path, {
              sections: sectionsFor[path],
            });
          for (const path of [
            '/verify?token=invalid',
            `/verify?token=${encodeURIComponent(tokens.verify)}`,
            '/unsubscribe?t=invalid',
            `/unsubscribe?t=${encodeURIComponent(tokens.unsubscribe)}`,
            '/dsr?t=invalid',
            '/dsr?operation=delete',
            '/dsr?operation=delete&t=invalid',
            '/partners/apply?token=invalid',
            '/partners/signup',
            '/giveaway/award?award=invalid&t=invalid',
            '/not-a-page',
            '/giveaway/rules/not-a-version',
          ])
            await crawl(remote.browser, origin, path);

          // Signed in with no e-mail yet: both signup forms, each with its
          // Turnstile widget (`signup.enabled`).
          await crawl(remote.browser, origin, '/', {
            sessionCookie: joinSession.cookie,
            expectedForms: 2,
          });
          // The verified member's landing: their referral link, their
          // checklist and the X entry.
          await crawl(remote.browser, origin, '/', {
            sessionCookie: member.session.cookie,
            expectedForms: 0,
            sections: async ({ page }) => {
              await present(
                page,
                '#referrals [data-referrals-link]',
                'referral.enabled: the member link',
              );
              await present(
                page,
                '#giveaway [data-entries="open"][data-entries-viewer="verified"]',
                'giveaway.open: the member checklist',
              );
              await present(
                page,
                '#giveaway [data-entries-row="x"]',
                'giveaway.social_entries: the X row',
              );
            },
          });
          // /me for the verified member: the dashboard, the stored avatar
          // from the site's own origin, the referral link and the X action.
          await crawl(remote.browser, origin, '/me', {
            sessionCookie: member.session.cookie,
            sections: async ({ page, html, firstParty }) => {
              await present(
                page,
                '[data-me-state="verified"]',
                'member.dashboard: the verified member view',
              );
              // With `steam.profile` on, the stored persona names the member
              // in place of "Signed in" (E4-03 decision 14).
              assert.ok(
                html.includes('Crawl fixture persona') &&
                  html.includes('/auth/sign-out'),
                'steam.profile: /me names the stored persona',
              );
              await present(
                page,
                '[data-me-referral-link]',
                'referral.enabled',
              );
              await present(
                page,
                '[data-me-social="eligible"] [data-me-social-action="x"]',
                'giveaway.social_entries: the X action',
              );
              const avatarPath = `/images/avatar/${member.avatarHash}`;
              await present(
                page,
                `img[data-steam-avatar][src="${avatarPath}"]`,
                'steam.profile: the stored avatar',
              );
              // The header's avatar and the card's: both the stored image.
              await page.waitForFunction(() =>
                [
                  ...globalThis.document.querySelectorAll(
                    'img[data-steam-avatar]',
                  ),
                ].every((image) => image.complete),
              );
              const avatars = await page
                .locator('img[data-steam-avatar]')
                .evaluateAll((images) =>
                  images.map((image) => ({
                    src: image.getAttribute('src'),
                    decoded: image.naturalWidth > 0,
                  })),
                );
              assert.ok(avatars.length > 0);
              assert.deepEqual(
                avatars,
                avatars.map(() => ({ src: avatarPath, decoded: true })),
                'steam.profile: every avatar is the stored image and decodes',
              );
              const fetched = firstParty.filter(
                (entry) => entry.pathname === avatarPath,
              );
              assert.ok(fetched.length > 0, 'steam.profile: the avatar loads');
              assert.deepEqual(
                fetched,
                fetched.map(() => ({
                  pathname: avatarPath,
                  status: 200,
                  contentType: 'image/jpeg',
                })),
                'steam.profile: the avatar is fetched from the site origin',
              );
            },
          });
          await crawl(remote.browser, origin, '/partners/dashboard', {
            sessionCookie: dashboard.session.cookie,
            sections: async ({ page }) => {
              assert.equal(
                await page.locator('input[name="settings_token"]').count(),
                1,
                'partners.enabled: the signed-in dashboard',
              );
            },
          });

          // The status link of a published draw's winner.
          const awardId = await seedAward(database, tokens.ownerId);
          await crawl(
            remote.browser,
            origin,
            `/giveaway/award?award=${awardId}&t=${encodeURIComponent(tokens.status)}`,
            {
              sections: async ({ html }) =>
                assert.match(html, /data-task-state="notified"/u),
            },
          );

          await assertSessionCookieWrites(origin);
        });
      });

      // The seeded partner programme's dashboards, as E11.7-15 crawls them,
      // with the same flag-on state.
      await withDatabase(
        'e10-02-privacy-crawl-partners',
        async (database, appUrl) => {
          const manifest = await runPartnerSeed(
            appUrl,
            emailTokenSecret,
            'http://localhost:4321',
          );
          await seedFlags(database);
          const dashboards = partnerAuditStates(manifest).filter(
            (state) =>
              state.covers === '/partners/dashboard' &&
              state.post === undefined &&
              state.flags === undefined &&
              state.state !== 'partners-dashboard-terminated-standard',
          );
          assert.ok(
            dashboards.some((state) => state.paused),
            'a paused dashboard is crawled',
          );
          assert.ok(
            dashboards.some((state) => state.steamId64 === undefined),
            'the invalid dashboard link is crawled',
          );
          await withServer(appUrl, cwd, async (origin) => {
            const sessions = createPool(appUrl);
            try {
              await inPool(dashboards, 4, async (state) => {
                const session =
                  state.steamId64 === undefined
                    ? undefined
                    : await seedSteamSession(sessions, state.steamId64);
                return crawl(remote.browser, origin, state.path, {
                  sessionCookie: session?.cookie,
                  notFound: false,
                });
              });
            } finally {
              await sessions.close();
            }
          });
        },
      );
    } finally {
      await remote.close();
      await rm(cwd, { recursive: true, force: true });
    }
  },
);

function assertSessionCookie(response, label, { cleared = false } = {}) {
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 1, `${label} sets one cookie`);
  const [pair, ...parts] = cookies[0].split(/;\s*/u);
  const [name, value] = pair.split('=');
  assert.equal(name, sessionCookieName, `${label} sets only the session`);
  const attributes = new Set(parts.map((part) => part.toLowerCase()));
  for (const attribute of ['httponly', 'secure', 'samesite=lax', 'path=/'])
    assert.ok(attributes.has(attribute), `${label} cookie is ${attribute}`);
  if (cleared) assert.equal(value, 'deleted', `${label} clears the session`);
  return pair;
}

/**
 * The three writes that may answer with `Set-Cookie`, on the flag-on server:
 * the sign-in start, the Steam callback through the `steam.profile` gate,
 * and the sign-out. Each sets the session cookie and nothing else.
 */
async function assertSessionCookieWrites(origin) {
  const post = (path, { cookie, body = new globalThis.URLSearchParams() }) =>
    globalThis.fetch(origin + path, {
      method: 'POST',
      headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
      body,
      redirect: 'manual',
    });
  const start = await post('/auth/steam/start', {});
  assert.equal(start.status, 303, 'the sign-in start redirects');
  const preAuth = assertSessionCookie(start, 'the sign-in start');
  const destination = new URL(start.headers.get('location'));
  assert.equal(destination.origin + destination.pathname, steamEndpoint);
  const returned = new URL(destination.searchParams.get('openid.return_to'));
  const steamId64 = '76561198000910002';
  const id = `https://steamcommunity.com/openid/id/${steamId64}`;
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z');
  for (const [key, value] of Object.entries({
    ns: 'http://specs.openid.net/auth/2.0',
    mode: 'id_res',
    op_endpoint: steamEndpoint,
    claimed_id: id,
    identity: id,
    return_to: returned.href,
    response_nonce: timestamp + randomBytes(20).toString('base64'),
    assoc_handle: '1234567890',
    signed:
      'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    sig: globalThis.Buffer.from('fixture-signature').toString('base64'),
  }))
    returned.searchParams.set(`openid.${key}`, value);
  const callback = await globalThis.fetch(
    origin + returned.pathname + returned.search,
    { headers: { Cookie: preAuth }, redirect: 'manual' },
  );
  assert.equal(callback.status, 303, 'the callback redirects');
  assert.equal(callback.headers.get('location'), '/');
  const signedIn = assertSessionCookie(callback, 'the callback');
  assert.notEqual(signedIn, preAuth);
  const me = await globalThis.fetch(`${origin}/me`, {
    headers: { Cookie: signedIn },
  });
  assert.deepEqual(me.headers.getSetCookie(), [], '/me sets no cookie');
  const csrf = /name="csrf" value="([A-Za-z0-9_-]+)"/u.exec(
    await me.text(),
  )?.[1];
  assert.ok(csrf, '/me carries the sign-out form');
  const signedOut = await post('/auth/sign-out', {
    cookie: signedIn,
    body: new globalThis.URLSearchParams({ csrf }),
  });
  assert.equal(signedOut.status, 303, 'the sign-out redirects');
  assertSessionCookie(signedOut, 'the sign-out', { cleared: true });
}
