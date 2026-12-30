import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { chromium } from 'playwright';
import { testPool } from './helpers/pg-pool.ts';

import { landingCopy } from '../src/copy/landing.ts';
import { leaderboardCopy } from '../src/copy/leaderboard.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createRankingIntegrityService } from '../src/server/referral/ranking.ts';
import { createSharedLeaderboardSnapshotStore } from '../src/server/leaderboard/persisted.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;

const execFileAsync = promisify(execFile);
// No fixed ports: the app server gets a reserved port below the kernel's
// ephemeral range and Docker allocates the browser server's host port (see
// test/helpers/listen-port.mjs).
const browserContainer = `velskins-leaderboard-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

let app;
let browser;
let browserOrigin;
let browserServerEndpoint;
let hostOrigin;
let browserServer;
let browserServerError;
let databaseFixture;

async function createDatabaseFixture() {
  const databaseName = `velskins_leaderboard_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = testPool({ connectionString: adminUrl.toString() });
  const database = testPool({ connectionString: databaseUrl.toString() });

  await admin.query(`CREATE DATABASE "${databaseName}"`);
  try {
    await execFileAsync(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', 'leaderboard-rendered-test'],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: databaseUrl.toString(),
          VELSKINS_APP_DB_PASSWORD: applicationRolePassword,
        },
      },
    );
    // E4-02 (items 11, 16(b) and 41): only a verified member is ranked, so
    // each leader signs in with Steam and confirms an e-mail through the
    // e-mail step; the stored referral count stays the fixture's own.
    const memberDatabase = createPool(databaseUrl.toString());
    try {
      for (const [email, referrals, verifiedAt] of [
        ['leader-one@example.com', 7, new Date('2026-09-21T10:00:00.000Z')],
        ['leader-two@example.com', 3, new Date('2026-09-21T10:01:00.000Z')],
      ]) {
        const member = await submitMemberEmail(memberDatabase, verifiedAt, {
          email,
        });
        await verifyFixtureMember(memberDatabase, verifiedAt, member.token);
        await database.query(
          'UPDATE subscriber SET confirmed_referrals = $2 WHERE id = $1',
          [member.id, referrals],
        );
      }
    } finally {
      await memberDatabase.close();
    }
    const snapshotDatabase = createPool(databaseUrl.toString());
    try {
      await createSharedLeaderboardSnapshotStore(
        snapshotDatabase,
        createRankingIntegrityService(snapshotDatabase),
        () => new Date('2026-09-21T10:02:00.000Z'),
      ).refresh();
    } finally {
      await snapshotDatabase.close();
    }
    // E4-12 (D-242 Q3): leaderboard.public's code default is off; this
    // fixture's board has it on.
    await database.query(
      "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('leaderboard.public', true, 'leaderboard-rendered-test')",
    );
  } catch (error) {
    await database.end();
    await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    throw error;
  }

  return {
    database,
    databaseUrl: databaseUrl.toString(),
    async dispose() {
      await database.end();
      await admin.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
        [databaseName],
      );
      await admin.query(`DROP DATABASE "${databaseName}"`);
      await admin.end();
    },
  };
}

async function startBrowserServer() {
  const projectRoot = fileURLToPath(new URL('..', import.meta.url));
  await removeOrphanedContainers();
  browserServer = spawn(
    'docker',
    [
      'run',
      ...containerOwnerArguments(),
      '--rm',
      '--name',
      browserContainer,
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      `${projectRoot}:/work:ro`,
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
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  browserServer.stdout.setEncoding('utf8');
  browserServer.stderr.setEncoding('utf8');
  browserServer.stdout.on('data', (chunk) => {
    output += chunk;
  });
  browserServer.stderr.on('data', (chunk) => {
    output += chunk;
  });
  browserServer.once('error', (error) => {
    browserServerError = error;
  });

  for (let attempt = 0; attempt < 720; attempt += 1) {
    if (output.includes('Listening on')) {
      browserServerEndpoint = `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
      return;
    }
    if (browserServerError !== undefined) {
      throw new Error(
        `Could not start Playwright: ${browserServerError.message}`,
      );
    }
    if (browserServer.exitCode !== null) {
      throw new Error(`Playwright exited before startup.\n${output}`);
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  throw new Error(`Playwright did not start within three minutes.\n${output}`);
}

before(async () => {
  await ensureAppBuild();
  databaseFixture = await createDatabaseFixture();
  app = await startAppServer({
    label: 'Leaderboard test',
    readyPath: '/leaderboard',
    env: () => ({
      ADMIN_CREDENTIAL: 'leaderboard-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseFixture.databaseUrl,
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'leaderboard-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'leaderboard-referral-secret',
      RESEND_API_KEY: 'leaderboard-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'leaderboard-turnstile-secret',
      WEEKLY_SEND_UTC: '2@09:00',
    }),
  });
  hostOrigin = `http://127.0.0.1:${app.port}`;
  browserOrigin = `http://host.docker.internal:${app.port}`;
  await startBrowserServer();
  browser = await chromium.connect(browserServerEndpoint);
});

after(async () => {
  await browser?.close();
  if (browserServerError === undefined) {
    await execFileAsync('docker', ['rm', '--force', browserContainer]).catch(
      (error) => {
        if (!String(error.stderr).includes('No such container')) throw error;
      },
    );
  }
  if (browserServer !== undefined && browserServer.exitCode === null) {
    const exited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await exited;
  }
  await app?.stop();
  await databaseFixture?.dispose();
});

// E5-09 named rewrite (founder-authorised 2026-12-28): the count cells show
// the figures alone and the meta line reads "Updated {time}".
test('the short anonymised board renders exact counts and the snapshot time', async () => {
  const context = await browser.newContext();
  const requests = [];
  const page = await context.newPage();
  page.on('request', (request) => requests.push(request.url()));
  await page.goto(`${browserOrigin}/leaderboard`);

  const entries = page.locator('.leaderboard-entry');
  await assert.doesNotReject(() =>
    entries.first().waitFor({ timeout: 12_000 }),
  );
  assert.equal(await entries.count(), 2, 'a two-row snapshot is not padded');
  assert.deepEqual(await page.locator('.leaderboard-count').allTextContents(), [
    '7',
    '3',
  ]);
  const meta = await page.locator('[data-leaderboard-meta]').textContent();
  assert.match(meta ?? '', /Updated /u);

  assert.deepEqual(await context.cookies(), []);
  assert.deepEqual(
    await page.evaluate(() => Object.keys(globalThis.localStorage)),
    [],
  );
  assert.ok(
    requests.every(
      (requestUrl) => new URL(requestUrl).origin === browserOrigin,
    ),
    'the leaderboard loads only same-origin resources',
  );
  await context.close();
});

test('flipping leaderboard.public off removes the section within the flag TTL', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${browserOrigin}/leaderboard`);
  await page.locator('.leaderboard-entry').first().waitFor({ timeout: 12_000 });

  const startedAt = globalThis.performance.now();
  await databaseFixture.database.query(
    `
      INSERT INTO campaign_flag (key, enabled, updated_by)
      VALUES ('leaderboard.public', false, 'leaderboard-kill-switch-drill')
      ON CONFLICT (key) DO UPDATE
      SET enabled = EXCLUDED.enabled,
          updated_at = CURRENT_TIMESTAMP,
          updated_by = EXCLUDED.updated_by
    `,
  );
  await page.locator('[data-leaderboard-section]').waitFor({
    state: 'detached',
    timeout: flagCacheTtlMilliseconds + 1_500,
  });
  const elapsed = globalThis.performance.now() - startedAt;
  assert.ok(
    elapsed <= flagCacheTtlMilliseconds + 1_000,
    `section removal took ${elapsed}ms`,
  );

  const routeResponse = await globalThis.fetch(`${hostOrigin}/api/leaderboard`);
  assert.equal(routeResponse.status, 503);
  assert.deepEqual(await routeResponse.json(), {
    error: { code: 'unavailable', message: leaderboardCopy.paused },
  });

  const pageResponse = await globalThis.fetch(`${hostOrigin}/leaderboard`);
  const pageBody = await pageResponse.text();
  assert.equal(pageResponse.status, 200);
  assert.doesNotMatch(pageBody, /<velskins-leaderboard\b/u);
  assert.doesNotMatch(pageBody, /data-leaderboard-section/u);
  await context.close();
});

test('the built route contains the third island and no fourth', async () => {
  await databaseFixture.database.query(
    `UPDATE campaign_flag SET enabled = true WHERE key = 'leaderboard.public'`,
  );
  let body = '';
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await globalThis.fetch(`${hostOrigin}/leaderboard`);
    body = await response.text();
    if (body.includes('<velskins-leaderboard')) break;
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  assert.match(body, /<velskins-leaderboard\b/u);
  const scripts = [
    ...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gu),
  ].map(([, attributes, content]) => ({ attributes, content }));
  const theme = scripts.filter((script) =>
    script.content.includes(`${legacyName}-theme`),
  );
  const leaderboard = scripts.filter((script) =>
    script.content.includes('velskins-leaderboard'),
  );
  const structuredData = scripts.filter((script) =>
    script.attributes.includes('type="application/ld+json"'),
  );
  const pageView = scripts.filter((script) =>
    script.attributes.includes('src="/page-view.js"'),
  );
  assert.equal(theme.length, 0, 'no theme script ships');
  assert.equal(leaderboard.length, 1);
  assert.equal(structuredData.length, 1);
  assert.equal(pageView.length, 1);
  assert.equal(JSON.parse(structuredData[0].content)['@type'], 'Organization');
  assert.equal(
    scripts.length,
    theme.length + leaderboard.length + structuredData.length + pageView.length,
  );
});

// --- E5-09 founder decision 4: both flag states, on / and /leaderboard ----

async function setLeaderboardFlag(enabled) {
  await databaseFixture.database.query(
    `
      INSERT INTO campaign_flag (key, enabled, updated_by)
      VALUES ('leaderboard.public', $1, 'leaderboard-rendered-test')
      ON CONFLICT (key) DO UPDATE
      SET enabled = EXCLUDED.enabled,
          updated_at = CURRENT_TIMESTAMP,
          updated_by = EXCLUDED.updated_by
    `,
    [enabled],
  );
}

// The page as the server renders it once the flag cache has the new state.
async function renderedOnceFlag(path, test) {
  let body = '';
  for (let attempt = 0; attempt < 40; attempt += 1) {
    body = await (await globalThis.fetch(`${hostOrigin}${path}`)).text();
    if (test(body)) return body;
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  return body;
}

const competitionSection = (body) =>
  /<section\b[^>]*\bid="competition"[^>]*>[\s\S]*?<\/section>/u.exec(
    body,
  )?.[0] ?? '';

const islandScripts = (body) =>
  [...body.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gu)].filter(
    ([, content]) => content.includes('velskins-leaderboard'),
  );

test('E5-09: leaderboard.public on, the landing table shows the same snapshot rows as /leaderboard under <th scope> headers', async () => {
  await setLeaderboardFlag(true);
  const body = await renderedOnceFlag('/', (html) =>
    html.includes('<velskins-leaderboard'),
  );
  const section = competitionSection(body);
  assert.match(section, /data-leaderboard-column/u);
  assert.equal((body.match(/<velskins-leaderboard\b/gu) ?? []).length, 1);
  assert.equal(islandScripts(body).length, 1);
  const headers = [
    ...section.matchAll(/<th\b[^>]*scope="col"[^>]*>([\s\S]*?)<\/th>/gu),
  ].map(([, text]) => text.replace(/<[^>]+>/gu, '').trim());
  assert.deepEqual(headers, Object.values(leaderboardCopy.columns));

  const context = await browser.newContext();
  try {
    const rows = async (path) => {
      const page = await context.newPage();
      await page.goto(`${browserOrigin}${path}`);
      const board = page.locator('velskins-leaderboard');
      await board.scrollIntoViewIfNeeded();
      await board
        .locator('.leaderboard-entry')
        .first()
        .waitFor({ timeout: 12_000 });
      const read = await board
        .locator('.leaderboard-entry')
        .evaluateAll((entries) =>
          entries.map((row) => [
            row.querySelector('.leaderboard-rank').textContent,
            row.querySelector('th[scope="row"].leaderboard-handle').textContent,
            row.querySelector('.leaderboard-count').textContent,
          ]),
        );
      const meta = await board.locator('[data-leaderboard-meta]').textContent();
      await page.close();
      return { read, meta };
    };
    const landing = await rows('/');
    const full = await rows('/leaderboard');
    assert.deepEqual(
      landing.read.map(([rank, , count]) => [rank, count]),
      [
        ['1', '7'],
        ['2', '3'],
      ],
    );
    assert.deepEqual(landing.read, full.read);
    assert.match(landing.meta ?? '', /Updated /u);
    assert.equal(landing.meta, full.meta);
  } finally {
    await context.close();
  }
});

test('E5-09: with leaderboard.public on, a paused poll on the landing removes only the table column', async () => {
  await setLeaderboardFlag(true);
  await renderedOnceFlag('/', (html) => html.includes('<velskins-leaderboard'));
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${browserOrigin}/`);
    const board = page.locator('velskins-leaderboard');
    await board.scrollIntoViewIfNeeded();
    await board.locator('.leaderboard-entry').first().waitFor({
      timeout: 12_000,
    });
    await setLeaderboardFlag(false);
    await page.locator('[data-leaderboard-column]').waitFor({
      state: 'detached',
      timeout: flagCacheTtlMilliseconds * 2 + 1_500,
    });
    assert.equal(await page.locator('#competition').count(), 1);
    assert.equal(await page.locator('velskins-leaderboard').count(), 0);
    assert.equal(
      await page.locator('#competition [data-competition-ladder]').count(),
      1,
    );
    assert.equal(
      (
        await page
          .locator('#competition [data-competition-distinction]')
          .textContent()
      )
        .trim()
        .includes(landingCopy.competition.distinction.joining),
      true,
    );
    // No paused card or notice takes the column's place.
    assert.equal(
      await page.locator('#competition [data-leaderboard-paused]').count(),
      0,
    );
    assert.ok(
      !(await page.locator('#competition').textContent()).includes(
        leaderboardCopy.paused,
      ),
    );
  } finally {
    await context.close();
  }
});

test('E5-09: leaderboard.public off, the landing section keeps its heading, distinction line, ladder and footer, with no table, notice or island, and /leaderboard shows the paused card', async () => {
  await setLeaderboardFlag(false);
  try {
    const body = await renderedOnceFlag(
      '/',
      (html) => !html.includes('<velskins-leaderboard'),
    );
    const section = competitionSection(body);
    assert.match(section, /<h2\b[^>]*>Referral competition<\/h2>/u);
    assert.match(section, /data-competition-distinction/u);
    assert.match(section, /data-competition-ladder/u);
    assert.match(section, /data-competition-footer/u);
    assert.doesNotMatch(
      section,
      /data-leaderboard-column|<table\b|data-leaderboard-paused/u,
    );
    assert.ok(!section.includes(leaderboardCopy.paused));
    assert.doesNotMatch(body, /<velskins-leaderboard\b/u);
    assert.equal(islandScripts(body).length, 0, 'no Leaderboard island ships');

    const paused = await renderedOnceFlag(
      '/leaderboard',
      (html) => !html.includes('data-leaderboard-section'),
    );
    assert.match(paused, /data-leaderboard-paused/u);
    assert.doesNotMatch(paused, /<velskins-leaderboard\b/u);
    assert.ok(paused.includes(leaderboardCopy.paused));
  } finally {
    await setLeaderboardFlag(true);
  }
});

// --- E5-09 founder decision 1: the rendered empty and error states and the
// design spec §3.6 10 s skeleton limit (design spec §4.9) ------------------

// Opens /leaderboard with its board in place and /api/leaderboard answered
// by `handler`, and resolves once the island has asked for a snapshot.
async function boardWithEndpoint(context, handler, { clock } = {}) {
  await setLeaderboardFlag(true);
  await renderedOnceFlag('/leaderboard', (html) =>
    html.includes('<velskins-leaderboard'),
  );
  const page = await context.newPage();
  if (clock !== undefined) await page.clock.install({ time: clock });
  let requested;
  const firstRequest = new Promise((resolve) => {
    requested = resolve;
  });
  await page.route('**/api/leaderboard', async (route) => {
    requested();
    await handler(route);
  });
  await page.goto(`${browserOrigin}/leaderboard`);
  const board = page.locator('velskins-leaderboard');
  await board.scrollIntoViewIfNeeded();
  await firstRequest;
  return { page, board };
}

const boardState = (board) => board.getAttribute('data-state');
const boardStatus = async (board) =>
  (await board.locator('[data-leaderboard-status]').textContent())?.trim();

test('E5-09: an empty snapshot renders the §4.9 empty line, with no rows and no meta line', async () => {
  const context = await browser.newContext();
  try {
    const { page, board } = await boardWithEndpoint(context, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          as_of: '2026-09-21T10:02:00.000Z',
          entries: [],
        }),
      }),
    );
    await page
      .locator('velskins-leaderboard[data-state="empty"]')
      .waitFor({ timeout: 12_000 });
    assert.equal(await boardStatus(board), leaderboardCopy.empty);
    assert.equal(
      await board.locator('[data-leaderboard-status]').isVisible(),
      true,
    );
    assert.equal(await board.locator('.leaderboard-entry').count(), 0);
    assert.equal(
      await board.locator('[data-leaderboard-meta]').isHidden(),
      true,
    );
    assert.equal(
      await board.locator('.leaderboard-state__icon--empty').isVisible(),
      true,
    );
    assert.equal(
      await board.locator('.leaderboard-state__icon--unavailable').isVisible(),
      false,
    );
    assert.equal(await board.locator('.leaderboard-scroll').isVisible(), false);
  } finally {
    await context.close();
  }
});

test('E5-09: a failing endpoint with no snapshot renders the §4.9 error line and the alert icon', async () => {
  const context = await browser.newContext();
  try {
    const { page, board } = await boardWithEndpoint(context, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'internal', message: 'Something went wrong.' },
        }),
      }),
    );
    // Well under the 10 s skeleton limit, so only the failed response can
    // switch the board to the error state.
    await page
      .locator('velskins-leaderboard[data-state="unavailable"]')
      .waitFor({ timeout: 5_000 });
    assert.equal(await boardStatus(board), leaderboardCopy.unavailable);
    assert.equal(
      await board.locator('[data-leaderboard-status]').isVisible(),
      true,
    );
    assert.equal(
      await board.locator('.leaderboard-state__icon--unavailable').isVisible(),
      true,
    );
    assert.equal(
      await board.locator('.leaderboard-state__icon--empty').isVisible(),
      false,
    );
    assert.equal(await board.locator('.leaderboard-entry').count(), 0);
    assert.equal(
      await board.locator('[data-leaderboard-meta]').isHidden(),
      true,
    );
  } finally {
    await context.close();
  }
});

test('E5-09: a hanging endpoint keeps the skeleton until 10 s, then shows the §4.9 error line', async () => {
  const context = await browser.newContext();
  const held = [];
  try {
    // The endpoint never answers; the page's clock is Playwright's.
    const { board } = await boardWithEndpoint(
      context,
      (route) => {
        held.push(route);
      },
      { clock: new Date('2026-09-21T10:02:00.000Z') },
    );
    assert.equal(await boardState(board), 'loading');
    assert.equal(
      await board.locator('.leaderboard-skeleton').isVisible(),
      true,
    );

    await board.page().clock.runFor(9_000);
    assert.equal(await boardState(board), 'loading', 'still loading at 9 s');
    assert.equal(await boardStatus(board), leaderboardCopy.loading);
    assert.equal(
      await board.locator('.leaderboard-skeleton').isVisible(),
      true,
    );

    await board.page().clock.runFor(1_000);
    assert.equal(await boardState(board), 'unavailable', 'error at 10 s');
    assert.equal(await boardStatus(board), leaderboardCopy.unavailable);
    assert.equal(
      await board.locator('.leaderboard-skeleton').isVisible(),
      false,
    );
    assert.equal(
      await board.locator('.leaderboard-state__icon--unavailable').isVisible(),
      true,
    );
  } finally {
    await Promise.all(held.map((route) => route.abort().catch(() => {})));
    await context.close();
  }
});
