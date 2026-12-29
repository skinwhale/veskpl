import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import { testPool } from './helpers/pg-pool.ts';

import { leaderboardCopy } from '../src/copy/leaderboard.ts';
import { securityCopy } from '../src/copy/security.ts';
import { seedMemberSession } from './helpers/member-session-fixture.ts';
import { attachPageSession } from './helpers/session-page.mjs';
import { createPool } from '../src/server/db/pool.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  checkPageLayout,
  designThemes,
  designWidths,
  enforcedPages,
} from '../scripts/design/layout-checks.mjs';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { entranceEnded, focusMotionIssues } from './helpers/motion.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const execFileAsync = promisify(execFile);
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const browserContainer = `velskins-member-final-playwright-${process.pid}`;
const turnstileHost = 'challenges.cloudflare.com';

// The canvas's sample leaderboard (Leaderboard.dc.html renderVals): ten
// anonymous handles and exact counts, the snapshot at 06:40 UTC on 28
// October 2026, read three minutes later.
const sampleHandles = [
  'k7Qx2LmP9aZb',
  'Rt4mW8qLzN2c',
  'p9VbX3kQe7Ls',
  'Hn2Zc8RtY5wd',
  'u6JqP4mXa9Ke',
  'D3sLw7NbQ2vy',
  'mF8xT2pRk6Ga',
  'Yq5Ve9LcH3nb',
  'b2KwR7sZm4Pt',
  'Zp4Rm81QwTxe',
];
const sampleCounts = [12, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const sampleAsOf = '2026-10-28T06:40:00.000Z';
const sampleNow = new Date('2026-10-28T06:43:00.000Z');
const snapshotBody = (count) => ({
  as_of: sampleAsOf,
  entries: sampleHandles.slice(0, count).map((handle, index) => ({
    confirmed_referrals: count === 3 ? [3, 2, 1][index] : sampleCounts[index],
    display_handle: handle,
    rank: index + 1,
  })),
});

let fixture;
let app;
let browser;
let browserServer;
let origin;
let localOrigin;

async function createFixture() {
  const name = 'velskins_member_final_' + randomUUID().replaceAll('-', '');
  const adminUrl = new URL(databaseUrl);
  const fixtureUrl = new URL(adminUrl);
  fixtureUrl.pathname = '/' + name;
  const appUrl = new URL(fixtureUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = testPool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  const database = testPool({ connectionString: fixtureUrl.toString() });
  await execFileAsync(
    'npx',
    ['tsx', 'src/server/db/run-migrations.ts', 'e11-5-11r-test'],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: fixtureUrl.toString(),
        VELSKINS_APP_DB_PASSWORD: appPassword,
      },
    },
  );
  const ids = {
    main: randomUUID(),
    zero: randomUUID(),
    off: randomUUID(),
    left: randomUUID(),
    other: randomUUID(),
  };
  const verified = (id, label, code, referrals, marketing) =>
    database.query(
      `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,referral_code,confirmed_referrals,marketing_consent_at,marketing_consent_version,marketing_consent_source)
       VALUES ($1,$2,$2,'example.test','verified',$3,$4,$5,$6,$7,$8)`,
      [
        id,
        `member-final-${label}@example.test`,
        new Date('2026-10-02T10:00:00Z'),
        code,
        referrals,
        marketing ? new Date('2026-10-02T10:05:00Z') : null,
        marketing ? 'v1' : null,
        marketing ? 'member_status' : null,
      ],
    );
  await verified(ids.main, 'main', 'K7QX2MPR9AZB', 4, true);
  await verified(ids.zero, 'zero', 'ZERX23456789', 0, true);
  await verified(ids.off, 'off', 'PFFX23456789', 4, false);
  await verified(ids.other, 'other', 'PTHER2345678', 9, true);
  await database.query(
    "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,unsubscribed_at,referral_code) VALUES ($1,$2,$2,'example.test','unsubscribed',$3,$3,'LEFT23456789')",
    [
      ids.left,
      'member-final-left@example.test',
      new Date('2026-10-02T12:00:00Z'),
    ],
  );
  const pool = createPool(fixtureUrl.toString());
  try {
    await seedGiveawayEntryRows(pool, ids.main, 5, { rulesVersion: '2026-09' });
    await seedGiveawayEntryRows(pool, ids.off, 5, { rulesVersion: '2026-09' });
    await seedGiveawayEntryRows(pool, ids.zero, 1, { rulesVersion: '2026-09' });
  } finally {
    await pool.close();
  }
  // E5-14: member.dashboard defaults to off; this fixture's /me has it on.
  // E4-12: so does leaderboard.public; this fixture's board has it on.
  await database.query(
    "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ('giveaway.visible',true,'e11-5-11r-test'), ('member.dashboard',true,'e11-5-11r-test'), ('leaderboard.public',true,'e11-5-11r-test')",
  );
  const memberSession = await seedMemberSession(appUrl.toString());
  return {
    appUrl: appUrl.toString(),
    fixtureUrl: fixtureUrl.toString(),
    database,
    ids,
    memberSession,
    async setFlag(key, enabled) {
      await database.query(
        "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ($1,$2,'e11-5-11r-test') ON CONFLICT (key) DO UPDATE SET enabled=EXCLUDED.enabled",
        [key, enabled],
      );
      // The app reads flags through its cache.
      await new Promise((resolve) =>
        globalThis.setTimeout(resolve, flagCacheTtlMilliseconds + 100),
      );
    },
    async dispose() {
      await database.end();
      await admin.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
        [name],
      );
      await admin.query('DROP DATABASE "' + name + '"');
      await admin.end();
    },
  };
}

function startApp() {
  return startAppServer({
    label: 'Member and leaderboard final design',
    readyPath: '/leaderboard',
    env: () => ({
      ADMIN_CREDENTIAL: 'member-final-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: fixture.appUrl,
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'member-final-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'member-final-referral-secret',
      RESEND_API_KEY: 'member-final-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
      WEEKLY_SEND_UTC: '2@09:00',
    }),
  });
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
  browserServer.stdout.on('data', (chunk) => (output += chunk));
  browserServer.stderr.on('data', (chunk) => (output += chunk));
  for (let attempt = 0; attempt < 720; attempt += 1) {
    if (output.includes('Listening on'))
      return `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
    if (browserServer.exitCode !== null)
      throw new Error(`Playwright server exited.\n${output}`);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  throw new Error(`Playwright server did not start.\n${output}`);
}

before(async () => {
  await ensureAppBuild();
  fixture = await createFixture();
  app = await startApp();
  origin = `http://host.docker.internal:${app.port}`;
  localOrigin = `http://127.0.0.1:${app.port}`;
  browser = await connectBrowser(await startBrowserServer());
});

after(async () => {
  await browser?.close();
  await execFileAsync('docker', ['rm', '--force', browserContainer]).catch(
    () => {},
  );
  if (browserServer !== undefined && browserServer.exitCode === null) {
    const exited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await exited;
  }
  await app?.stop();
  await fixture?.dispose();
});

const scrollTimelineQuery = /\(\s*animation-timeline\s*:\s*view\(\)\s*\)/gu;
const withoutScrollTimelines = (text) =>
  text.replace(scrollTimelineQuery, '(-x-unsupported-timeline: view())');

// Open the requested page with its test clock and motion settings.
async function openPage({
  path,
  width = 1440,
  height = 900,
  theme = 'light',
  motion = false,
  javaScriptEnabled = true,
  signedIn = false,
  leaderboard = null,
  supported = true,
  frozen = false,
  now = null,
  hash = '',
  ready = null,
  init = null,
}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: theme,
    reducedMotion: motion ? 'no-preference' : 'reduce',
    javaScriptEnabled,
  });
  // A context closed while a routed request is still in flight disposes its
  // response under the handler, whose late rejection would otherwise surface
  // as an unhandled rejection that fails the file. Each test has finished
  // asserting by the time it closes its context, so closing first unroutes
  // and drops those late handler errors.
  const closeContext = context.close.bind(context);
  context.close = async (options) => {
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    return closeContext(options);
  };
  if (init !== null) await context.addInitScript(init);
  await context.route(`https://${turnstileHost}/**`, (route) => route.abort());
  const requests = [];
  await context.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    requests.push({ method: route.request().method(), path: url.pathname });
    if (url.pathname === '/api/leaderboard' && leaderboard !== null) {
      if (leaderboard === 'hang') return new Promise(() => {});
      const answer =
        typeof leaderboard === 'function' ? leaderboard() : leaderboard;
      return route.fulfill({
        status: answer.status,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(answer.body),
      });
    }
    // Every same-origin resource is served through the route: a document
    // the route fulfils counts as public to Chromium's Private Network
    // Access, which would otherwise block its stylesheets and fonts on this
    // local host.
    const response = await route.fetch(
      signedIn && url.pathname === '/me'
        ? {
            headers: {
              ...route.request().headers(),
              cookie: fixture.memberSession.cookie,
            },
          }
        : undefined,
    );
    const type = response.headers()['content-type'] ?? '';
    if (supported || !/text\/(?:html|css)/u.test(type))
      return route.fulfill({ response });
    return route.fulfill({
      response,
      body: withoutScrollTimelines(await response.text()),
    });
  });
  const page = await context.newPage();
  if (now !== null) await page.clock.setFixedTime(now);
  if (frozen) {
    const session = await context.newCDPSession(page);
    await session.send('Animation.enable');
    await session.send('Animation.setPlaybackRate', { playbackRate: 0 });
  }
  await page.goto(`${origin}${path}${hash}`);
  await page.evaluate(() => globalThis.document.fonts.ready);
  if (ready !== null) await page.locator(ready).first().waitFor();
  if (motion && !frozen) await entranceEnded(page);
  return { context, page, requests };
}

const leaderboardAnswers = {
  full: { status: 200, body: snapshotBody(10) },
  short: { status: 200, body: snapshotBody(3) },
  empty: { status: 200, body: { as_of: sampleAsOf, entries: [] } },
  unavailable: {
    status: 500,
    body: { error: { code: 'internal', message: 'unavailable' } },
  },
};

// Open the geometry states with the controls available at each width.
function stateOptions(board, state) {
  if (board === 'Me')
    return {
      path: '/me',
      signedIn: state === 'signed-in',
      ready:
        state === 'signed-in' ? 'form[action="/auth/sign-out"]' : 'main h1',
    };
  const ready = {
    full: '.leaderboard-entry',
    short: '.leaderboard-entry',
    empty: '[data-state="empty"]',
    loading: '[data-state="loading"]',
    paused: '[data-leaderboard-paused]',
    unavailable: '[data-state="unavailable"]',
  }[state];
  return {
    path: '/leaderboard',
    leaderboard:
      state === 'loading'
        ? 'hang'
        : state === 'paused'
          ? null
          : leaderboardAnswers[state],
    now: sampleNow,
    ready,
  };
}

async function measureRedesign(page, { member, state }) {
  if (member) {
    const expected =
      state === 'signed-in' ? securityCopy.signedIn : securityCopy.signedOut;
    assert.equal(
      await page.getByRole('heading', { name: expected }).count(),
      1,
    );
    return checkPageLayout(page);
  }
  return page.evaluate(
    ({ state }) => {
      const { document, getComputedStyle, innerWidth } = globalThis;
      const container = document.querySelector('.leaderboard-container');
      const box = (element) => element.getBoundingClientRect();
      const root = box(container);
      const problems = [];
      const close = (actual, expected, label) => {
        if (Math.abs(actual - expected) > 1)
          problems.push(label + ': ' + actual + ' expected ' + expected);
      };
      const check = (condition, label) => {
        if (!condition) problems.push(label);
      };
      // Read the resolved size, including clamp() and the theme's font roles.
      const probe = document.createElement('span');
      probe.style.fontSize = 'var(--text-display-2)';
      container.append(probe);
      const displaySize = getComputedStyle(probe).fontSize;
      probe.remove();

      const split = innerWidth >= 1024;
      const width = Math.min(1280, innerWidth - 48);
      const half = (width - 24) / 2;
      const heading = container.querySelector('h1');
      const headingStyle = getComputedStyle(heading);
      const header = document.querySelector('body > header');
      close(root.width, width, 'container width');
      close(root.left, (innerWidth - width) / 2, 'container left edge');
      close(
        root.top + globalThis.scrollY,
        box(header).bottom,
        'container starts below header',
      );
      check(headingStyle.fontSize === displaySize, 'display heading size');
      check(headingStyle.fontWeight === '600', 'display heading weight');
      check(
        ['left', 'start'].includes(headingStyle.textAlign),
        'heading alignment',
      );
      check(
        document.documentElement.scrollWidth <= innerWidth,
        'horizontal scroll',
      );

      const horizontal = (element, offset, span, label) => {
        const rect = box(element);
        close(rect.left, root.left + offset, label + ' left edge');
        close(rect.width, span, label + ' width');
      };
      const stack = (above, below, gap, label) =>
        close(box(below).top - box(above).bottom, gap, label + ' gap');
      const topGap = split ? 64 : innerWidth >= 768 ? 48 : 32;
      const softCard = (element, label) => {
        const cardStyle = getComputedStyle(element);
        check(cardStyle.boxShadow !== 'none', label + ' soft shadow');
        check(cardStyle.borderRadius === '12px', label + ' radius');
      };

      const intro = container.querySelector('.leaderboard-intro');
      const board = container.querySelector('.leaderboard-board');
      const aside = container.querySelector('.leaderboard-aside');
      horizontal(intro, 0, Math.min(split ? half : width, 640), 'intro');
      close(box(intro).top, root.top + topGap, 'leaderboard intro top');
      horizontal(board, split ? half + 24 : 0, split ? half : width, 'board');
      if (split) close(box(board).top, box(intro).top, 'board top alignment');
      else stack(intro, board, 24, 'intro to board');
      softCard(board, 'leaderboard');
      if (state !== 'paused') {
        horizontal(aside, 0, split ? half : width, 'side panels');
        stack(split ? intro : board, aside, 24, 'side panel position');
        const panels = [...aside.children];
        for (const panel of panels) softCard(panel, 'side panel');
        stack(panels[0], panels[1], 24, 'side panels');
      }
      for (const row of board.querySelectorAll('.leaderboard-row')) {
        if (!row.getClientRects().length) continue;
        close(box(row).left, box(board).left, 'row left edge');
        close(box(row).right, box(board).right, 'row right edge');
        check(box(row).height >= 64, 'row height');
      }
      return problems;
    },
    { state },
  );
}

async function measureStates(boardStates, issues) {
  for (const [board, state] of boardStates)
    for (const width of [1440, 1024, 820, 768, 390])
      for (const theme of designThemes) {
        const { context, page } = await openPage({
          ...stateOptions(board, state),
          width,
          theme,
        });
        try {
          for (const problem of await measureRedesign(page, {
            member: board === 'Me',
            state,
          }))
            issues.push(
              board + ' ' + state + ' ' + width + ' ' + theme + ': ' + problem,
            );
        } finally {
          await context.close();
        }
      }
}

test('every /me and /leaderboard state uses the redesign geometry and styles in both themes, at rest', async () => {
  const issues = [];
  await measureStates(
    [
      ...['signed-in', 'signed-out'].map((state) => ['Me', state]),
      ...['full', 'short', 'empty', 'loading', 'unavailable'].map((state) => [
        'Leaderboard',
        state,
      ]),
    ],
    issues,
  );
  await fixture.setFlag('member.dashboard', false);
  await fixture.setFlag('leaderboard.public', false);
  try {
    await measureStates(
      [
        ['Me', 'signed-in'],
        ['Leaderboard', 'paused'],
      ],
      issues,
    );
  } finally {
    await fixture.setFlag('member.dashboard', true);
    await fixture.setFlag('leaderboard.public', true);
  }
  assert.deepEqual(issues, []);
});

test('/me shows the session and keeps the fixture subscriber’s data private', async () => {
  const { page, context } = await openPage(stateOptions('Me', 'signed-in'));
  try {
    assert.equal(
      await page.getByRole('heading', { name: securityCopy.signedIn }).count(),
      1,
    );
    assert.equal(await page.locator('input[name="csrf"]').count(), 1);
    assert.equal(
      await page
        .locator(
          '[data-member-card], [data-referral-link], [data-marketing-switch]',
        )
        .count(),
      0,
    );
    const body = await page.content();
    for (const id of Object.values(fixture.ids)) assert.ok(!body.includes(id));
    assert.doesNotMatch(
      body,
      /member-final-[a-z]+@example\.test|K7QX2MPR9AZB|PTHER2345678/u,
    );
  } finally {
    await context.close();
  }
});

test('the marketing route refuses a session without a member and leaves the database unchanged', async () => {
  const rows = async () =>
    (
      await fixture.database.query(
        'SELECT id, marketing_consent_version FROM subscriber ORDER BY id',
      )
    ).rows;
  const before = await rows();
  for (const marketing of ['on', 'off']) {
    const response = await globalThis.fetch(localOrigin + '/api/me/marketing', {
      method: 'POST',
      headers: { Origin: localOrigin, Cookie: fixture.memberSession.cookie },
      body: new globalThis.URLSearchParams({
        csrf: fixture.memberSession.csrf,
        marketing,
      }),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'session_required',
        message: securityCopy.sessionRequired,
      },
    });
    assert.deepEqual(await rows(), before);
  }
});

test('the leaderboard never pads the list and its exact counts are at rest from the first frame and after a poll', async () => {
  for (const count of [10, 3]) {
    let served = 0;
    const { context, page } = await openPage({
      path: '/leaderboard',
      motion: true,
      frozen: true,
      init: () => {
        globalThis.rowFrames = [];
        const measure = (list) =>
          [...list.children].map((row) => {
            const style = globalThis.getComputedStyle(row);
            return {
              count: row.querySelector('.leaderboard-count').textContent,
              opacity: style.opacity,
              translate: style.translate,
              transform: style.transform,
              animation: style.animationName,
              running: row.getAnimations().length,
              entrance: row.hasAttribute('data-row-enter'),
              index: row.style.getPropertyValue('--row-index'),
            };
          });
        new globalThis.MutationObserver((changes) => {
          for (const { target } of changes) {
            if (!target.matches?.('[data-leaderboard-entries]')) continue;
            globalThis.requestAnimationFrame(() => {
              globalThis.rowFrames.push(measure(target));
            });
          }
        }).observe(globalThis.document, { childList: true, subtree: true });
      },
      leaderboard: () => {
        served += 1;
        return { status: 200, body: snapshotBody(count) };
      },
      ready: '.leaderboard-entry',
      now: sampleNow,
    });
    try {
      const expected = snapshotBody(count).entries.map((entry) => ({
        // E5-09 named rewrite (founder-authorised 2026-12-28): the figure
        // alone under its column header.
        count: String(entry.confirmed_referrals),
        opacity: '1',
        translate: 'none',
        transform: 'none',
        animation: 'none',
        running: 0,
        entrance: false,
        index: '',
      }));
      await page.waitForFunction(() => globalThis.rowFrames.length >= 1);
      assert.deepEqual(
        await page.evaluate(() => globalThis.rowFrames[0]),
        expected,
      );
      const before = served;
      await page.waitForFunction(() => globalThis.rowFrames.length >= 2);
      assert.ok(served > before, 'the island polled again');
      assert.deepEqual(
        await page.evaluate(() => globalThis.rowFrames[1]),
        expected,
      );
    } finally {
      await context.close();
    }
  }
});

test('the leaderboard is still the third island, and a paused poll swaps the whole section for the paused card', async () => {
  const html = await (
    await globalThis.fetch(`${localOrigin}/leaderboard`)
  ).text();
  // E5-09 named rewrite (founder-authorised 2026-12-28): velskins-leaderboard.
  assert.equal((html.match(/<velskins-leaderboard\b/gu) ?? []).length, 1);
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gu)];
  assert.equal(
    scripts.filter(([, content]) => content.includes('velskins-leaderboard'))
      .length,
    1,
  );
  // The paused card is never inside the flagged section.
  assert.doesNotMatch(
    html.slice(html.indexOf('data-leaderboard-section')),
    /data-leaderboard-paused(?![\w-])(?![\s\S]*<\/template>)/u,
  );
  const { context, page } = await openPage({
    path: '/leaderboard',
    leaderboard: {
      status: 503,
      body: { error: { code: 'unavailable', message: leaderboardCopy.paused } },
    },
    ready: '[data-leaderboard-paused]',
  });
  try {
    assert.equal(await page.locator('[data-leaderboard-section]').count(), 0);
    assert.equal(await page.locator('velskins-leaderboard').count(), 0);
    assert.equal(await page.locator('[data-leaderboard-counts]').count(), 0);
    assert.equal(await page.locator('[data-leaderboard-cta]').count(), 0);
    assert.equal(await page.locator('h1').count(), 1);
    assert.equal(
      (
        await page
          .locator('[data-leaderboard-paused] [role="status"]')
          .textContent()
      ).trim(),
      leaderboardCopy.paused,
    );
  } finally {
    await context.close();
  }
});

test('the session page has no entrance animation before sign-out', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openPage({
      ...stateOptions('Me', 'signed-in'),
      width,
      motion: true,
      frozen: true,
    });
    try {
      assert.equal(
        await page.locator('main [data-enter], main [data-reveal]').count(),
        0,
      );
      assert.equal(
        await page
          .locator('form[action="/auth/sign-out"]')
          .evaluate((form) => form.getAnimations({ subtree: true }).length),
        0,
      );
    } finally {
      await context.close();
    }
  }
});

test('the session card is at rest at 70% of the viewport height and at the page end at every design width', async () => {
  for (const width of designWidths) {
    const { context, page } = await openPage({
      ...stateOptions('Me', 'signed-in'),
      width,
      motion: true,
    });
    try {
      const issues = await page.evaluate(async () => {
        const { document, getComputedStyle } = globalThis;
        const frame = () =>
          new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
        const problems = [];
        const atRest = (element, where) => {
          const style = getComputedStyle(element);
          if (
            style.opacity !== '1' ||
            !['none', '0px', '0px 0px'].includes(style.translate) ||
            style.transform !== 'none' ||
            style.animationName !== 'none' ||
            element.hasAttribute('data-reveal')
          )
            problems.push(`${element.className} ${where}`);
        };
        const cards = [...document.querySelectorAll('main .card')];
        if (cards.length !== 1) throw new Error('Missing session card');
        for (const element of cards) {
          const top = element.getBoundingClientRect().top + globalThis.scrollY;
          globalThis.scrollTo({
            top: Math.max(0, top - globalThis.innerHeight * 0.7),
            behavior: 'instant',
          });
          await frame();
          await frame();
          atRest(element, 'at 70%');
        }
        globalThis.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'instant',
        });
        await frame();
        await frame();
        for (const element of cards) atRest(element, 'at the end');
        return problems;
      });
      assert.deepEqual(issues, [], `${width}`);
    } finally {
      await context.close();
    }
  }
});

test('focus is never mid-motion: a keyboard walk through /me during its entrance', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openPage({
      ...stateOptions('Me', 'signed-in'),
      width,
      motion: true,
    });
    try {
      const issues = [];
      for (let step = 0; step < 60; step += 1) {
        await page.keyboard.press('Tab');
        const found = await focusMotionIssues(page);
        const where = await page.evaluate(() =>
          globalThis.document.activeElement?.outerHTML.slice(0, 80),
        );
        issues.push(...found.map((issue) => `${width} ${where}: ${issue}`));
        if (
          await page.evaluate(
            () => globalThis.document.activeElement?.closest('footer') !== null,
          )
        )
          break;
      }
      assert.deepEqual(issues, []);
    } finally {
      await context.close();
    }
  }
});

test('under reduced motion nothing moves on /me or /leaderboard, and without scroll-driven animations or with animations off everything is at rest', async () => {
  const rest = (page) =>
    page.evaluate(() => {
      const { document, getComputedStyle } = globalThis;
      return [
        ...document.querySelectorAll(
          '[data-enter], [data-reveal], .member-meter__fill, .leaderboard-entry',
        ),
      ]
        .map((element) => {
          const style = getComputedStyle(element);
          return {
            what: String(element.className) || element.tagName,
            opacity: style.opacity,
            translate: style.translate,
            transform: style.transform,
          };
        })
        .filter(
          ({ opacity, translate, transform }) =>
            opacity !== '1' ||
            !['none', '0px', '0px 0px'].includes(translate) ||
            !['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(transform),
        );
    });
  const pages = [
    stateOptions('Me', 'signed-in'),
    {
      path: '/leaderboard',
      leaderboard: leaderboardAnswers.full,
      ready: '.leaderboard-entry',
    },
    {
      path: '/leaderboard',
      leaderboard: 'hang',
      ready: '[data-state="loading"]',
    },
  ];
  for (const width of [1440, 390])
    for (const options of pages) {
      const reduced = await openPage({ ...options, width });
      try {
        assert.equal(
          await reduced.page.evaluate(
            () => globalThis.document.getAnimations().length,
          ),
          0,
          options.path,
        );
        assert.deepEqual(await rest(reduced.page), []);
        assert.deepEqual(
          await reduced.page.evaluate(() =>
            [
              ...globalThis.document.querySelectorAll(
                '.member-switch__track, .member-switch__knob, .member-switch__word, .member-copy__face, .member-chip',
              ),
            ]
              .map((element) => globalThis.getComputedStyle(element))
              .filter((style) => style.transitionProperty !== 'none')
              .map((style) => style.transitionProperty),
          ),
          [],
        );
        if (options.path === '/me') {
          await reduced.page
            .getByRole('button', { name: securityCopy.signOut })
            .focus();
          assert.equal(
            await reduced.page.evaluate(
              () => globalThis.document.getAnimations().length,
            ),
            0,
          );
        }
      } finally {
        await reduced.context.close();
      }
      const unsupported = await openPage({
        ...options,
        width,
        motion: true,
        supported: false,
      });
      try {
        await unsupported.page.waitForTimeout(700);
        assert.deepEqual(await rest(unsupported.page), []);
        assert.equal(
          await unsupported.page.evaluate(() =>
            globalThis.document
              .getAnimations()
              .some(
                (animation) =>
                  !(animation.timeline instanceof globalThis.DocumentTimeline),
              ),
          ),
          false,
        );
      } finally {
        await unsupported.context.close();
      }
      const off = await openPage({
        ...options,
        width,
        motion: true,
        frozen: true,
      });
      try {
        await off.page.addStyleTag({
          content: '*, *::before, *::after { animation: none !important; }',
        });
        assert.deepEqual(await rest(off.page), []);
      } finally {
        await off.context.close();
      }
    }
});

async function axeViolations(page) {
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(async () =>
    (
      await globalThis.axe.run(globalThis.document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
        },
      })
    ).violations.map((violation) => violation.id),
  );
}

// Every state of both pages, as the user reaches it.
function everyState() {
  return [
    ['me-signed-in', stateOptions('Me', 'signed-in')],
    ['me-signed-out', stateOptions('Me', 'signed-out')],
    [
      'lb-full',
      {
        path: '/leaderboard',
        leaderboard: leaderboardAnswers.full,
        ready: '.leaderboard-entry',
      },
    ],
    [
      'lb-short',
      {
        path: '/leaderboard',
        leaderboard: leaderboardAnswers.short,
        ready: '.leaderboard-entry',
      },
    ],
    [
      'lb-empty',
      {
        path: '/leaderboard',
        leaderboard: leaderboardAnswers.empty,
        ready: '[data-state="empty"]',
      },
    ],
    [
      'lb-loading',
      {
        path: '/leaderboard',
        leaderboard: 'hang',
        ready: '[data-state="loading"]',
      },
    ],
    [
      'lb-unavailable',
      {
        path: '/leaderboard',
        leaderboard: leaderboardAnswers.unavailable,
        ready: '[data-state="unavailable"]',
      },
    ],
  ];
}

const flagOffStates = [
  ['lb-paused', { path: '/leaderboard', ready: '[data-leaderboard-paused]' }],
];

async function checkEveryState(states, { layout, axeCheck }) {
  const issues = [];
  for (const width of layout ? designWidths : [390, 1440])
    for (const theme of designThemes)
      for (const [label, { after, ...options }] of states) {
        const { context, page } = await openPage({
          ...options,
          width,
          theme,
        });
        try {
          if (after) await after(page);
          if (layout)
            for (const issue of await checkPageLayout(page))
              issues.push(
                `${label} ${width} ${theme}: ${JSON.stringify(issue)}`,
              );
          if (axeCheck)
            for (const violation of await axeViolations(page))
              issues.push(`${label} ${width} ${theme}: axe ${violation}`);
        } finally {
          await context.close();
        }
      }
  return issues;
}

test('/me and /leaderboard stay in the enforced layout-check set, and every state passes the layout checks at every design width in both themes', async () => {
  assert.ok(enforcedPages.includes('/me'));
  assert.ok(enforcedPages.includes('/leaderboard'));
  const states = everyState();
  const issues = await checkEveryState(states, { layout: true });
  await fixture.setFlag('member.dashboard', false);
  await fixture.setFlag('leaderboard.public', false);
  try {
    issues.push(...(await checkEveryState(flagOffStates, { layout: true })));
  } finally {
    await fixture.setFlag('member.dashboard', true);
    await fixture.setFlag('leaderboard.public', true);
  }
  assert.deepEqual(issues, []);
});

test('every /me and /leaderboard state passes WCAG axe in both themes', async () => {
  const states = everyState();
  const issues = await checkEveryState(states, { axeCheck: true });
  await fixture.setFlag('member.dashboard', false);
  await fixture.setFlag('leaderboard.public', false);
  try {
    issues.push(...(await checkEveryState(flagOffStates, { axeCheck: true })));
  } finally {
    await fixture.setFlag('member.dashboard', true);
    await fixture.setFlag('leaderboard.public', true);
  }
  assert.deepEqual(issues, []);
});

test('both pages load nothing off-origin beyond the existing Turnstile script, set no cookie and write no storage', async () => {
  for (const options of [
    stateOptions('Me', 'signed-in'),
    {
      path: '/leaderboard',
      // E5-09 named rewrite (founder-authorised 2026-12-28, D-249 Q2).
      ready: 'velskins-leaderboard:not([data-state="loading"])',
    },
  ]) {
    const context = await browser.newContext();
    await context.route(`https://${turnstileHost}/**`, (route) =>
      route.abort(),
    );
    const page = await context.newPage();
    const hosts = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith('http')) hosts.push(url.host);
    });
    try {
      if (options.signedIn)
        await attachPageSession(
          page,
          origin,
          localOrigin,
          fixture.memberSession.cookie,
        );
      await page.goto(`${origin}${options.path}`);
      await page.locator(options.ready).first().waitFor();
      assert.ok(
        hosts.every(
          (host) => host === new URL(origin).host || host === turnstileHost,
        ),
        hosts.join(', '),
      );
      assert.deepEqual(await context.cookies(), []);
      assert.deepEqual(
        await page.evaluate(() => [
          Object.keys(globalThis.localStorage),
          Object.keys(globalThis.sessionStorage),
        ]),
        [[], []],
      );
    } finally {
      await context.close();
    }
  }
});
