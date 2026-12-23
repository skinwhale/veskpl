import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { Pool } from 'pg';

import { ensureAppBuild, inputPaths } from '../scripts/ci/app-build.mjs';
import { marketingOptInWordingByVersion } from '../src/copy/marketing.ts';
import { securityCopy } from '../src/copy/security.ts';
import { seedMemberSession } from './helpers/member-session-fixture.ts';
import { partnersCopy } from '../src/copy/partners.ts';
import { signupFormCopy } from '../src/copy/join.ts';
import { createPool } from '../src/server/db/pool.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import { currentRulesFromFiles } from '../src/server/giveaway/current-rules-file.ts';
import { startAppServer } from './helpers/listen-port.mjs';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';

// E11.8-06: the age statement, the boxes and the giveaway status on every
// surface, served by the real built app. Off, every signup placement is the
// 18+ form it was; with `waitlist.age_13` on, every surface that states the
// joining age says "13 and over", every giveaway mention says 18 and over,
// the 16+ marketing box carries its new version, the 18+ giveaway box is
// separate and unticked, and /me states each member's real entry status.

const execFileAsync = promisify(execFile);
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const thirteen = signupFormCopy.ageThirteen;
const signupPlacements = ['/'];
// The hero form and the sticky bar; the landing also closes with the form.
const formLines = (path) => (path === '/' ? 3 : 2);

let admin;
let database;
let databaseName;
let server;
let appOptions;
let session;
let landingSession;

before(async () => {
  await ensureAppBuild();
  databaseName = `velskins_age13_render_${randomUUID().replaceAll('-', '')}`;
  admin = new Pool({ connectionString: adminUrl });
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  await execFileAsync(
    'npx',
    ['tsx', 'src/server/db/run-migrations.ts', 'e11-8-06-rendered-test'],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: url.toString(),
        VELSKINS_APP_DB_PASSWORD: appPassword,
      },
    },
  );
  database = new Pool({ connectionString: url.toString() });
  session = await seedMemberSession(url.toString());
  const memberDatabase = createPool(url.toString());
  try {
    const member = await seedSteamMember(memberDatabase, new Date());
    landingSession = await seedSteamSession(memberDatabase, member.steam_id64);
  } finally {
    await memberDatabase.close();
  }
  appOptions = {
    label: 'E11.8-06 rendered',
    cwd: projectRoot,
    env: (port) => ({
      ADMIN_CREDENTIAL: 'age13-rendered-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: (() => {
        const appUrl = new URL(url);
        appUrl.username = 'velskins_app';
        appUrl.password = appPassword;
        return appUrl.toString();
      })(),
      EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
      IP_PREFIX_PEPPER: 'age13-rendered-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'age13-rendered-referral-secret',
      RESEND_API_KEY: 'age13-rendered-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'age13-rendered-turnstile-secret',
      HOST: '127.0.0.1',
    }),
  };
  server = await startAppServer(appOptions);
});

after(async () => {
  await server?.stop();
  await database?.end();
  if (admin !== undefined) {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [databaseName],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    await admin.end();
  }
});

async function setFlags(values) {
  for (const [key, enabled] of Object.entries(values))
    await database.query(
      `INSERT INTO campaign_flag (key, enabled, updated_by)
       VALUES ($1, $2, 'e11-8-06-test')
       ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [key, enabled],
    );
  await new Promise((resolve) =>
    globalThis.setTimeout(resolve, flagCacheTtlMilliseconds + 500),
  );
}

async function page(path, app = server, cookie) {
  const response = await globalThis.fetch(
    `http://127.0.0.1:${app.port}${path}`,
    {
      signal: globalThis.AbortSignal.timeout(15_000),
      headers: cookie ? { Cookie: cookie } : {},
    },
  );
  assert.equal(response.status, 200, path);
  return response.text();
}

function decode(text) {
  return text
    .replace(/&#39;|’/gu, "'")
    .replace(/&amp;/gu, '&')
    .replace(/&quot;/gu, '"');
}

/** The text of every element matching the opening-tag pattern. */
function texts(html, opening, tag) {
  return [
    ...html.matchAll(
      new RegExp(`<${tag}\\b[^>]*${opening}[^>]*>([\\s\\S]*?)</${tag}>`, 'gu'),
    ),
  ].map((match) =>
    decode(match[1].replace(/<[^>]+>/gu, ''))
      .replace(/\s+/gu, ' ')
      .trim(),
  );
}

/** Every `<input>` tag in the signup form, as written. */
function inputs(html) {
  const start = html.indexOf('<form action="/api/signup"');
  const end = html.indexOf('</form>', start);
  assert.ok(start > 0 && end > start, 'the signup form is present');
  return [...html.slice(start, end).matchAll(/<input\b[^>]*>/gu)].map(
    (match) => match[0],
  );
}

const ageLines = (html) => texts(html, 'class="signup-age"', 'p');
const membership = (html) =>
  texts(html, 'data-partner-membership', 'p')[0] ?? '';
async function assertMeWithoutMember() {
  const html = await page('/me', server, session.cookie);
  assert.ok(decode(html).includes(securityCopy.signedIn));
  assert.match(html, /action="\/auth\/sign-out"/u);
  assert.doesNotMatch(
    html,
    /data-giveaway-form|data-marketing-paused|data-marketing-switch|data-member-field|name="marketing_age_affirmed"/u,
  );
}

test('flag off: every signup placement states the 18+ age of the giveaway alone, with no giveaway box and no age field', async () => {
  await setFlags({ 'giveaway.open': true, 'signup.enabled': true });
  for (const path of signupPlacements) {
    const html = await page(path, server, landingSession.cookie);
    const lines = ageLines(html);
    assert.equal(lines.length, formLines(path), path);
    for (const line of lines) {
      assert.ok(line.startsWith(signupFormCopy.giveawayAgeStatement), line);
      assert.doesNotMatch(line, /13 and over/u);
    }
    const fields = inputs(html);
    assert.equal(
      fields.filter((tag) => /name="giveaway_opt_in"/u.test(tag)).length,
      0,
    );
    assert.equal(
      fields.filter((tag) => /name="age_policy"/u.test(tag)).length,
      0,
    );
    assert.ok(
      fields.some((tag) => /name="marketing_opt_in"[^>]*value="v4"/u.test(tag)),
    );
    assert.ok(
      decode(html).includes(marketingOptInWordingByVersion.v4),
      `${path}: the 18+ marketing wording`,
    );
    assert.doesNotMatch(decode(html), /16 or over/u);
  }
  // D-050 unchanged: confirming joins the waitlist and enters the giveaway.
  const apply = membership(await page('/partners/apply'));
  assert.ok(
    apply.startsWith(
      `${partnersCopy.apply.membership.waitlistAndGiveaway} ${partnersCopy.apply.ageStatement}`,
    ),
    apply,
  );
});

test(
  'flag off: /me shows a session without member or age controls',
  assertMeWithoutMember,
);

test('partner and ambassador application copy offers only a waitlist join before the giveaway entry period', async () => {
  const clock = `data:text/javascript,${encodeURIComponent(`
    import { mock } from 'node:test';
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-26T23:59:59.999Z') });
  `)}`;
  for (const ageThirteen of [false, true]) {
    await setFlags({ 'giveaway.open': true, 'waitlist.age_13': ageThirteen });
    const beforeEntries = await startAppServer({
      ...appOptions,
      label: 'E11.8-06 before entries open',
      nodeArguments: ['--import', clock],
      env: (port) => ({
        ...appOptions.env(port),
        WAITLIST_LIVE_AT: '2026-11-27T00:00:00.000Z',
      }),
    });
    try {
      const html = await page('/partners/apply', beforeEntries);
      assert.equal(
        membership(html),
        `${partnersCopy.apply.membership.waitlist}${ageThirteen ? '' : ` ${partnersCopy.apply.ageStatement}`}`,
      );
      assert.match(html, /name="age_confirmed"/u);
    } finally {
      await beforeEntries.stop();
    }
  }
});

test('flag off: an application promises only a waitlist join when the published rules require the box', async () => {
  await setFlags({ 'giveaway.open': true, 'waitlist.age_13': false });
  const root = await mkdtemp(join(tmpdir(), 'velskins-age-rules-'));
  let fixtureServer;
  try {
    for (const path of inputPaths) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await cp(join(projectRoot, path), target, { recursive: true });
    }
    await symlink(
      join(projectRoot, 'node_modules'),
      join(root, 'node_modules'),
    );
    // Set the metadata only on the isolated build. The article and its hash
    // remain intact, and E11.8-07 owns the reviewed rules revision.
    const rulesDirectory = join(root, 'src/content/giveaway-rules');
    const { rulesVersion } = await currentRulesFromFiles(rulesDirectory);
    const revision = join(rulesDirectory, `${rulesVersion}.md`);
    const source = await readFile(revision, 'utf8');
    assert.doesNotMatch(source, /^entryRequiresGiveawayBox:/mu);
    await writeFile(
      revision,
      source.replace(
        /^---\n/u,
        '$&"entryRequiresGiveawayBox": true # required to enter\n',
      ),
    );
    await execFileAsync('npm', ['run', 'build'], {
      cwd: root,
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    fixtureServer = await startAppServer({
      ...appOptions,
      label: 'E11.8-06 box-required rules',
      cwd: root,
    });
    const html = await page('/partners/apply', fixtureServer);
    assert.equal(
      membership(html),
      `${partnersCopy.apply.membership.waitlist} ${partnersCopy.apply.ageStatement}`,
    );
    assert.match(html, /name="age_confirmed"/u);
  } finally {
    await fixtureServer?.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('flag on: every signup placement says 13 and over, says the giveaway is 18 and over, and carries both unticked boxes and its policy', async () => {
  await setFlags({
    'giveaway.open': true,
    'signup.enabled': true,
    'waitlist.age_13': true,
  });
  for (const path of signupPlacements) {
    const html = await page(path, server, landingSession.cookie);
    const lines = ageLines(html);
    assert.equal(lines.length, formLines(path), path);
    for (const line of lines) {
      assert.ok(
        line.startsWith(
          `${thirteen.ageStatement} ${signupFormCopy.giveawayAgeStatement}`,
        ),
        line,
      );
      assert.doesNotMatch(line, /aged 18 and over\.$|Open to people aged 18/u);
    }
    const fields = inputs(html);
    const box = fields.filter((tag) => /name="giveaway_opt_in"/u.test(tag));
    const marketing = fields.filter((tag) =>
      /name="marketing_opt_in"/u.test(tag),
    );
    assert.equal(box.length, 1, `${path}: one giveaway box`);
    assert.equal(marketing.length, 1, `${path}: one marketing box`);
    for (const tag of [...box, ...marketing]) {
      assert.match(tag, /type="checkbox"/u);
      assert.doesNotMatch(tag, /\bchecked\b|\brequired\b/u, tag);
    }
    assert.match(box[0], /value="yes"/u);
    assert.match(marketing[0], /value="v2"/u);
    assert.notEqual(
      box[0].match(/id="([^"]+)"/u)?.[1],
      marketing[0].match(/id="([^"]+)"/u)?.[1],
    );
    assert.ok(
      fields.some((tag) => /name="age_policy"[^>]*value="13_plus"/u.test(tag)),
    );
    const text = decode(html);
    assert.ok(text.includes(thirteen.giveawayOptIn), `${path}: the box label`);
    assert.ok(text.includes(marketingOptInWordingByVersion.v2), path);
    assert.ok(!text.includes(marketingOptInWordingByVersion.v4), path);
    assert.doesNotMatch(text, /Open to people aged 18 and over/u);
  }
  // The landing's giveaway card still says 18 and over.
  assert.match(decode(await page('/')), /No purchase necessary · 18 and over/u);
  // The application: joining, and entering from /me, at 18 and over.
  const apply = membership(await page('/partners/apply'));
  assert.ok(
    apply.startsWith(partnersCopy.apply.membership.waitlistThenGiveaway),
    apply,
  );
  assert.doesNotMatch(apply, /Open to people aged 18 and over/u);
});

test(
  'flag on: /me still shows a session without member or age controls',
  assertMeWithoutMember,
);
