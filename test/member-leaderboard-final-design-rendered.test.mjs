import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import { Pool } from 'pg';

import { landingCopy } from '../src/copy/landing.ts';
import { leaderboardCopy } from '../src/copy/leaderboard.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { referralLadderCopy } from '../src/copy/referral-ladder.ts';
import { createPool } from '../src/server/db/pool.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import { landingRewardLadder } from '../src/server/referral/ladder-presentation.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { presentReferralStatus } from '../src/server/referral/status-presentation.ts';
import { verificationReferralFigures } from '../src/server/referral/verification-presentation.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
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

async function insertStatusToken(database, subscriberId, expiresAt) {
  const tokenId = randomUUID();
  const token = deriveEmailToken(tokenId, process.env.EMAIL_TOKEN_SECRET);
  await database.query(
    "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'status',$4)",
    [
      tokenId,
      subscriberId,
      createHash('sha256').update(token).digest(),
      expiresAt,
    ],
  );
  return token;
}

// The canvas's sample members: the dashboard (four confirmed referrals,
// five giveaway entries, marketing on), the zero state (no wave, no
// referrals, no rewards, one entry), the same dashboard with marketing off
// (frame 03), a member who left, and an expired link. E11.7-04: the canvas's
// dashboard is in wave 2 with the retired tier's two rewards; under the
// coupon ladder four confirmed referrals hold coupon 1 at 5% and put a
// member verified in wave 2 into wave 1.
async function createFixture() {
  const name = 'velskins_member_final_' + randomUUID().replaceAll('-', '');
  const adminUrl = new URL(databaseUrl);
  const fixtureUrl = new URL(adminUrl);
  fixtureUrl.pathname = '/' + name;
  const appUrl = new URL(fixtureUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = new Pool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  const database = new Pool({ connectionString: fixtureUrl.toString() });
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
  const verified = (id, label, code, referrals, wave, marketing, order) =>
    database.query(
      `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,referral_code,confirmed_referrals,access_window,marketing_consent_at,marketing_consent_version,marketing_consent_source,verification_order_window)
       VALUES ($1,$2,$2,'example.test','verified',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        `member-final-${label}@example.test`,
        new Date('2026-10-02T10:00:00Z'),
        code,
        referrals,
        wave,
        marketing ? new Date('2026-10-02T10:05:00Z') : null,
        marketing ? 'v1' : null,
        marketing ? 'member_status' : null,
        order,
      ],
    );
  await verified(ids.main, 'main', 'K7QX2MPR9AZB', 4, 'wave-1', true, 'wave-2');
  await verified(ids.zero, 'zero', 'ZERO23456789', 0, null, true, null);
  await verified(ids.off, 'off', 'OFFX23456789', 4, 'wave-1', false, 'wave-2');
  await verified(
    ids.other,
    'other',
    'OTHER2345678',
    9,
    'wave-1',
    true,
    'wave-3',
  );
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
  const future = new Date('2099-01-01T00:00:00Z');
  const tokens = {
    main: await insertStatusToken(database, ids.main, future),
    zero: await insertStatusToken(database, ids.zero, future),
    off: await insertStatusToken(database, ids.off, future),
    left: await insertStatusToken(database, ids.left, future),
    other: await insertStatusToken(database, ids.other, future),
    expired: await insertStatusToken(
      database,
      ids.main,
      new Date('2000-01-01T00:00:00Z'),
    ),
  };
  return {
    appUrl: appUrl.toString(),
    fixtureUrl: fixtureUrl.toString(),
    database,
    ids,
    tokens,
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
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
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

const mePath = (token) => `/me?t=${encodeURIComponent(token)}`;
const scrollTimelineQuery = /\(\s*animation-timeline\s*:\s*view\(\)\s*\)/gu;
const withoutScrollTimelines = (text) =>
  text.replace(scrollTimelineQuery, '(-x-unsupported-timeline: view())');

// Opens a page in a browser context. `motion` allows motion (otherwise the
// page is at rest, design rule 12); `share` gives the browser
// navigator.share; `clipboard: 'ok'` a clipboard that accepts (otherwise
// none, on this http origin, so a copy fails); `marketing` and `leaderboard`
// answer those routes in the browser (`leaderboard: 'hang'` never answers);
// `supported: false` renders without scroll-driven animations; `frozen`
// stops the animation clock before the page loads; `now` fixes the page's
// clock.
async function openPage({
  path,
  width = 1440,
  height = 900,
  theme = 'light',
  motion = false,
  javaScriptEnabled = true,
  share = false,
  clipboard = null,
  marketing = null,
  leaderboard = null,
  supported = true,
  frozen = false,
  now = null,
  hash = '',
  ready = null,
  html = null,
  open = false,
  answers = false,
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
  if (share)
    await context.addInitScript(() => {
      globalThis.shared = [];
      globalThis.navigator.share = async (data) => {
        globalThis.shared.push(data);
      };
    });
  if (clipboard === 'ok')
    await context.addInitScript(() => {
      globalThis.copied = [];
      Object.defineProperty(globalThis.navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            globalThis.copied.push(text);
          },
        },
      });
    });
  const requests = [];
  await context.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    requests.push({ method: route.request().method(), path: url.pathname });
    if (html !== null && url.pathname === '/me')
      return route.fulfill({
        body: html,
        contentType: 'text/html; charset=utf-8',
      });
    if (url.pathname === '/api/me/marketing' && marketing !== null) {
      const answer =
        typeof marketing === 'function' ? await marketing(route) : marketing;
      if (answer === undefined) return undefined;
      return route.fulfill({
        status: answer.status,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(answer.body),
      });
    }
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
    const response = await route.fetch();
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
  if (open) await page.locator('details.member-survey summary').click();
  if (answers)
    // The board's sample answers (Me.dc.html renderVals): AI tools,
    // Software and Game keys, and Monthly.
    await page.evaluate(() => {
      for (const value of ['ai', 'software', 'game_keys', 'monthly']) {
        const input = globalThis.document.querySelector(
          `[data-survey-form] input[value="${value}"]`,
        );
        if (input !== null) input.checked = true;
      }
    });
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
function stateOptions(board, state, width) {
  if (board === 'Leaderboard') {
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
  const token = {
    dashboard: fixture.tokens.main,
    zero: fixture.tokens.zero,
    'prefs-saved': fixture.tokens.off,
    recovery: fixture.tokens.expired,
    'recovery-sent': fixture.tokens.expired,
    left: fixture.tokens.left,
    unavailable: fixture.tokens.main,
  }[state];
  return {
    path: mePath(token),
    share: width < 1024 && ['dashboard', 'zero', 'prefs-saved'].includes(state),
    hash: state === 'prefs-saved' ? '#marketing-saved' : '',
    // Frame 03 draws the survey disclosure open for re-answering.
    open: state === 'prefs-saved',
    answers: ['dashboard', 'zero', 'prefs-saved'].includes(state),
    ready: ['recovery', 'recovery-sent', 'left', 'unavailable'].includes(state)
      ? '.member-task__card'
      : '[data-member-dashboard]',
  };
}

// The recovery-sent state is the page a recovery POST renders. It is served
// from that POST at the same URL, so the test never depends on a send.
async function recoverySentHtml() {
  const response = await globalThis.fetch(
    `${localOrigin}${mePath(fixture.tokens.expired)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: localOrigin,
      },
      body: new globalThis.URLSearchParams({
        turnstile_token: 'member-final-turnstile-token',
      }),
    },
  );
  const html = await response.text();
  assert.match(html, new RegExp(memberStatusCopy.recovery.sent, 'u'));
  return html;
}

async function measureRedesign(page, { member, earned, state }) {
  return page.evaluate(
    ({ member, earned, state, steps }) => {
      const { document, getComputedStyle, innerWidth } = globalThis;
      const container = document.querySelector(
        member ? '.member-container' : '.leaderboard-container',
      );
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
      const pair = (left, right, label) => {
        horizontal(left, 0, split ? half : width, label + ' first');
        horizontal(
          right,
          split ? half + 24 : 0,
          split ? half : width,
          label + ' second',
        );
        if (split)
          close(box(left).top, box(right).top, label + ' top alignment');
        else stack(left, right, 24, label);
      };
      const topGap = split ? 64 : innerWidth >= 768 ? 48 : 32;
      const softCard = (element, label) => {
        const cardStyle = getComputedStyle(element);
        check(cardStyle.boxShadow !== 'none', label + ' soft shadow');
        check(cardStyle.borderRadius === '12px', label + ' radius');
      };

      if (member && container.querySelector('[data-member-dashboard]')) {
        const card = (name) =>
          container.querySelector('[data-member-card="' + name + '"]');
        const status = card('status');
        const referral = card('referral');
        const rewards = card('rewards');
        const preferences = card('preferences');
        const data = card('data-rights');
        const leave = card('leave');
        horizontal(status, 0, width, 'status');
        close(box(status).top, root.top + topGap, 'status top');
        stack(status, referral, 24, 'status to referral');
        pair(referral, rewards, 'referral and coupons');
        pair(preferences, data, 'preferences and data rights');
        if (split) stack(referral, preferences, 24, 'dashboard rows');
        else stack(rewards, preferences, 24, 'coupons to preferences');
        horizontal(leave, 0, width, 'leaving');
        check(box(leave).top >= box(data).bottom, 'leaving follows the cards');
        for (const element of [status, referral, rewards, preferences, data]) {
          softCard(element, element.dataset.memberCard);
          const rect = box(element);
          for (const part of element.querySelectorAll(
            'h1, h2, .member-fact, [data-early-access], .member-linkbox, .button, .member-meter, .member-reward, .member-pref, summary, .member-data-links a',
          )) {
            if (!part.getClientRects().length) continue;
            check(
              box(part).left >= rect.left - 1 &&
                box(part).right <= rect.right + 1,
              element.dataset.memberCard + ' contains ' + part.className,
            );
          }
        }
        const facts = status.querySelector('.member-facts');
        const sentence = status.querySelector('[data-early-access]');
        stack(facts, sentence, 24, 'facts to early-access sentence');
        const chart = rewards.querySelector('.member-coupon-steps');
        const chartStyle = getComputedStyle(chart);
        const bars = [...chart.querySelectorAll('.member-coupon-step')];
        check(bars.length === steps.length, 'first coupon chart steps');
        close(Number.parseFloat(chartStyle.columnGap), 4, 'chart gutter');
        bars.forEach((bar, index) => {
          const step = steps[index];
          if (!step) return;
          const [, track] = getComputedStyle(
            bar.parentElement,
          ).gridTemplateRows.split(' ');
          const trackHeight = Number.parseFloat(track);
          close(trackHeight, 40, 'coupon bar track height ' + index);
          close(
            box(bar).height,
            trackHeight * step.fraction,
            'coupon bar height ' + index,
          );
          close(
            box(bar).bottom,
            box(bars[0]).bottom,
            'coupon bar baseline ' + index,
          );
          check(
            bar.classList.contains('is-earned') === step.count <= earned,
            'coupon bar earned ' + index,
          );
          const barStyle = getComputedStyle(bar);
          const colour = barStyle.getPropertyValue(
            step.count <= earned ? '--coral' : '--wash-strong',
          );
          const paint = document.createElement('span');
          paint.style.backgroundColor = colour;
          chart.append(paint);
          check(
            barStyle.backgroundColor ===
              getComputedStyle(paint).backgroundColor,
            'coupon bar colour ' + index,
          );
          paint.remove();
        });
      } else if (member) {
        const task = container.querySelector('.member-task__card');
        const tile = task.querySelector('.member-task__head .member-tile');
        horizontal(task, 0, split ? half : Math.min(width, 640), 'task card');
        close(box(task).top, root.top + topGap, 'task top');
        close(
          box(tile).left,
          box(heading).left,
          'task tile and heading alignment',
        );
        stack(tile, heading, 16, 'task tile to heading');
        softCard(task, 'task card');
      } else {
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
      }
      return problems;
    },
    { member, earned, state, steps: landingRewardLadder().coupon.firstSteps },
  );
}

async function measureStates(boardStates, issues) {
  for (const [board, state] of boardStates)
    for (const width of [1440, 1024, 820, 768, 390])
      for (const theme of designThemes) {
        const { context, page } = await openPage({
          ...stateOptions(board, state, width),
          width,
          theme,
          html: state === 'recovery-sent' ? await recoverySentHtml() : null,
        });
        try {
          for (const problem of await measureRedesign(page, {
            member: board === 'Me',
            earned: state === 'zero' ? 0 : 4,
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
      ...[
        'dashboard',
        'zero',
        'prefs-saved',
        'recovery',
        'recovery-sent',
        'left',
      ].map((state) => ['Me', state]),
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
        ['Me', 'unavailable'],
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

test('/me renders only the bearer’s data, every fact from the shared status computation, in today’s field order', async () => {
  const statusPool = createPool(fixture.fixtureUrl);
  let mainStatus;
  let zeroStatus;
  try {
    const referrals = createReferralService(statusPool);
    mainStatus = await referrals.status(fixture.ids.main);
    zeroStatus = await referrals.status(fixture.ids.zero);
  } finally {
    await statusPool.close();
  }
  for (const [token, status] of [
    [fixture.tokens.main, mainStatus],
    [fixture.tokens.zero, zeroStatus],
  ]) {
    const { context, page } = await openPage({
      path: mePath(token),
      ready: '[data-member-dashboard]',
    });
    try {
      const view = presentReferralStatus(status);
      const byKey = new Map(view.fields.map((field) => [field.key, field]));
      const keys = [
        'subscriberStatus',
        'accessWindow',
        'ownRank',
        'confirmedReferrals',
        'earlyAccess',
        ...(status.giveawayEntries > 0 ? ['giveawayEntries'] : []),
      ];
      // Every fact sits on the status card (E11.5-11r decision 1).
      assert.deepEqual(
        await page
          .locator('[data-member-card="status"] [data-member-field]')
          .evaluateAll((facts) =>
            facts.map((fact) => [
              fact.getAttribute('data-member-field'),
              fact.querySelector('dt').textContent.trim(),
              fact.querySelector('data')?.getAttribute('value') ??
                fact.querySelector('dd').textContent.trim(),
            ]),
          ),
        keys.map((key) => [key, byKey.get(key).label, byKey.get(key).value]),
      );
      assert.equal(
        await page.locator('[data-member-field]').count(),
        keys.length,
      );
      const ladder = verificationReferralFigures(status).ladder;
      assert.equal(
        (await page.locator('[data-meter-text]').textContent()).trim(),
        ladder.line,
      );
      assert.equal(
        await page.locator('.member-meter__segment').count(),
        ladder.meter.span,
      );
      assert.equal(
        await page.locator('.member-meter__segment.is-filled').count(),
        ladder.meter.progress,
      );
      // E11.7-04: early access, its reason or what earns it, and every
      // coupon with its first-order condition. E11.8-05 decision 6: the
      // line is followed by its timing, which is decision 3's sentence.
      assert.equal(
        view.earlyAccess.timing,
        'Early access opens on 12 September 2027.',
      );
      assert.equal(
        (await page.locator('[data-early-access]').textContent()).trim(),
        `${view.earlyAccess.line} ${view.earlyAccess.timing}`,
      );
      assert.deepEqual(
        await page
          .locator('[data-coupon]')
          .evaluateAll((rows) =>
            rows.map((row) =>
              [...row.children]
                .map((part) => part.textContent.trim())
                .join(' '),
            ),
          ),
        view.coupons.map(
          ({ label, state, percent, condition }) =>
            `${label} ${state} ${percent} ${condition}`,
        ),
      );
      assert.equal(
        (await page.locator('[data-held-condition]').textContent()).trim(),
        view.ladder.held,
      );
      assert.equal(
        await page
          .locator('[data-referral-link]')
          .getAttribute('data-referral-url'),
        status.referralLink,
      );
      const html = await page.content();
      for (const other of [
        'OTHER2345678',
        fixture.ids.other,
        'member-final-other@example.test',
        ...(token === fixture.tokens.main
          ? ['ZERO23456789', fixture.ids.main, 'member-final-main@example.test']
          : ['K7QX2MPR9AZB', fixture.ids.zero]),
      ])
        assert.ok(!html.includes(other), other);
    } finally {
      await context.close();
    }
  }
  // A member with no entries shows no entries fact.
  await fixture.database.query(
    'UPDATE giveaway_entry SET voided_at = CURRENT_TIMESTAMP WHERE subscriber_id = $1',
    [fixture.ids.other],
  );
  const otherHtml = await (
    await globalThis.fetch(`${localOrigin}${mePath(fixture.tokens.other)}`)
  ).text();
  assert.doesNotMatch(otherHtml, /data-member-field="giveawayEntries"/u);
  assert.match(otherHtml, /data-member-field="earlyAccess"/u);
  assert.doesNotMatch(otherHtml, /data-member-field="tier"/u);
});

test('a held coupon is readable without colour: word, icon and a real outline, in both themes and in forced colours', async () => {
  const { firstName, firstSteps, laterCoupons } = landingRewardLadder().coupon;
  for (const theme of designThemes)
    for (const forced of [false, true]) {
      const { context, page } = await openPage({
        path: mePath(fixture.tokens.main),
        theme,
        ready: '[data-member-dashboard]',
      });
      try {
        if (forced) await page.emulateMedia({ forcedColors: 'active' });
        const chart = page.locator('.member-coupon-chart');
        const steps = chart.locator('[data-coupon-step]');
        assert.equal(await steps.count(), firstSteps.length, 'labelled steps');
        for (const label of [firstName, landingCopy.rewards.couponScale]) {
          assert.ok(await chart.getByText(label, { exact: true }).isVisible());
        }
        for (const [index, { count, percent }] of firstSteps.entries()) {
          const step = steps.nth(index);
          assert.ok(await step.getByText(percent, { exact: true }).isVisible());
          assert.ok(
            await step.getByText(String(count), { exact: true }).isVisible(),
          );
          assert.equal(
            await step.getAttribute('aria-label'),
            landingCopy.rewards.couponStep(count, percent),
          );
        }
        const unlocks = chart.locator('[data-coupon-unlock]');
        assert.equal(await unlocks.count(), laterCoupons.length);
        for (const [index, { name, count }] of laterCoupons.entries()) {
          const unlock = unlocks.nth(index);
          assert.ok(await unlock.getByText(name, { exact: true }).isVisible());
          assert.ok(await unlock.getByText(count, { exact: true }).isVisible());
        }
        const shapes = await page
          .locator('.member-reward__state')
          .evaluateAll((badges) =>
            badges.map((badge) => {
              const style = globalThis.getComputedStyle(badge);
              const path = badge.querySelector('svg path');
              return {
                text: badge.textContent.trim(),
                hidden: badge.querySelector('svg').getAttribute('aria-hidden'),
                paint: [path.getAttribute('fill'), path.getAttribute('stroke')],
                filled: style.backgroundColor !== 'rgba(0, 0, 0, 0)',
                outline:
                  style.borderTopStyle !== 'none' &&
                  Number.parseFloat(style.borderTopWidth) > 0,
                why: badge
                  .closest('.member-reward')
                  .querySelector('.member-reward__why')
                  .textContent.trim(),
              };
            }),
          );
        // Four confirmed referrals hold coupon 1, and only coupon 1.
        assert.equal(shapes.length, 1);
        for (const shape of shapes) {
          assert.equal(shape.text, referralLadderCopy.heldState);
          assert.equal(shape.why, referralLadderCopy.heldShort);
          assert.equal(shape.hidden, 'true');
          assert.ok(shape.paint.includes('currentColor'));
          // Held is an outline, which forced colours keep.
          assert.equal(shape.outline, true, `${theme} forced ${forced}`);
          if (!forced) assert.equal(shape.filled, false);
        }
      } finally {
        await context.close();
      }
    }
});

test('the marketing switch is still the Turnstile form on the existing route, and only the current label is in the page', async () => {
  for (const [token, on] of [
    [fixture.tokens.main, true],
    [fixture.tokens.off, false],
  ]) {
    const html = await (
      await globalThis.fetch(`${localOrigin}${mePath(token)}`)
    ).text();
    const current = on
      ? memberStatusCopy.marketing.turnOff
      : memberStatusCopy.marketing.turnOn;
    const other = on
      ? memberStatusCopy.marketing.turnOn
      : memberStatusCopy.marketing.turnOff;
    assert.ok(html.includes(current));
    assert.ok(!html.includes(other), other);
    const form = html.match(
      /<form[^>]+action="\/api\/me\/marketing"[\s\S]*?<\/form>/u,
    )?.[0];
    assert.ok(form);
    assert.match(form, /method="post"/u);
    assert.match(form, /name="t" type="hidden"/u);
    assert.match(
      form,
      /class="cf-turnstile"[^>]*data-appearance="interaction-only"[^>]*data-response-field-name="turnstile_token"/u,
    );
    assert.equal((form.match(/<button\b/gu) ?? []).length, 1);
    const button = form.match(/<button\b[^>]*>/u)[0];
    assert.match(button, /type="submit"/u);
    assert.match(button, /name="marketing"/u);
    assert.match(button, new RegExp(`value="${on ? 'off' : 'on'}"`, 'u'));
    assert.match(button, /role="switch"/u);
    assert.match(button, new RegExp(`aria-checked="${on}"`, 'u'));
  }
  // The leave and recovery forms' Turnstile widgets render only when the
  // check needs interaction too (E11.5-11r decision 6).
  const mainHtml = await (
    await globalThis.fetch(`${localOrigin}${mePath(fixture.tokens.main)}`)
  ).text();
  const recoveryHtml = await (
    await globalThis.fetch(`${localOrigin}${mePath(fixture.tokens.expired)}`)
  ).text();
  for (const html of [mainHtml, recoveryHtml])
    for (const widget of html.match(/<div class="cf-turnstile"[^>]*>/gu))
      assert.match(widget, /data-appearance="interaction-only"/u);
  assert.equal((mainHtml.match(/<div class="cf-turnstile"/gu) ?? []).length, 2);
});

test('the switch posts the same fields, reloads with #marketing-saved on success and shows the saved notice, and an error puts it back', async () => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const posted = [];
  const { context, page, requests } = await openPage({
    path: mePath(fixture.tokens.main),
    motion: true,
    ready: '[data-member-dashboard]',
    marketing: async (route) => {
      posted.push(route.request().postDataBuffer()?.toString() ?? '');
      await held;
      return {
        status: 200,
        body: { status: 'accepted', message: memberStatusCopy.marketing.saved },
      };
    },
  });
  try {
    await page.evaluate(() => {
      const field = globalThis.document.querySelector(
        '[data-marketing-form] [name="turnstile_token"]',
      );
      if (field === null) {
        const input = globalThis.document.createElement('input');
        input.type = 'hidden';
        input.name = 'turnstile_token';
        input.value = 'switch-test-token';
        globalThis.document
          .querySelector('[data-marketing-form] .cf-turnstile')
          .append(input);
      }
    });
    const toggle = page.locator('[data-marketing-switch]');
    const knob = page.locator('.member-switch__knob');
    const rest = await knob.evaluate(
      (element) => globalThis.getComputedStyle(element).transform,
    );
    await toggle.click();
    // While the request is in flight the knob slides to Off over
    // --duration-base (200ms) and the word cross-fades over --duration-fast
    // (150ms).
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector('[data-marketing-switch]').dataset
          .switchState === 'off',
    );
    const pending = await page.evaluate(() => {
      const { document, getComputedStyle } = globalThis;
      const knobStyle = getComputedStyle(
        document.querySelector('.member-switch__knob'),
      );
      const words = document.querySelector('[data-marketing-words]');
      return {
        checked: document
          .querySelector('[data-marketing-switch]')
          .getAttribute('aria-checked'),
        knob: [knobStyle.transitionProperty, knobStyle.transitionDuration],
        word: getComputedStyle(words.querySelector('[data-marketing-state]'))
          .transitionDuration,
        next: words.querySelector('.member-switch__word--next')?.textContent,
        nextHidden: words.getAttribute('aria-hidden'),
      };
    });
    assert.equal(pending.checked, 'false');
    assert.match(pending.knob[0], /transform/u);
    assert.equal(pending.knob[1].split(',')[0].trim(), '0.2s');
    assert.equal(pending.word, '0.15s');
    assert.equal(pending.next, memberStatusCopy.marketing.disabled);
    assert.equal(pending.nextHidden, 'true');
    await page.waitForTimeout(250);
    assert.notEqual(
      await knob.evaluate(
        (element) => globalThis.getComputedStyle(element).transform,
      ),
      rest,
    );
    // The request is the existing one.
    assert.equal(posted.length, 1);
    const fields = new globalThis.URLSearchParams(
      posted[0].includes('Content-Disposition')
        ? [...posted[0].matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)/gu)].map(
            ([, key, value]) => [key, value],
          )
        : posted[0],
    );
    assert.equal(fields.get('marketing'), 'off');
    assert.equal(fields.get('t'), fixture.tokens.main);
    assert.equal(fields.get('turnstile_token'), 'switch-test-token');
    // Success reloads, and the reloaded page shows the route's saved message,
    // focuses it and drops the fragment.
    const reloaded = page.waitForEvent('load');
    release();
    await reloaded;
    await page
      .locator('[data-marketing-result][data-result="success"]')
      .waitFor();
    assert.equal(
      (await page.locator('[data-marketing-status]').textContent()).trim(),
      memberStatusCopy.marketing.saved,
    );
    assert.equal(
      await page.evaluate(() =>
        globalThis.document.activeElement?.hasAttribute(
          'data-marketing-result',
        ),
      ),
      true,
    );
    assert.equal(await page.evaluate(() => globalThis.location.hash), '');
    assert.equal(
      requests.filter(({ path }) => path === '/me').length,
      2,
      'one load and one reload',
    );
  } finally {
    await context.close();
  }

  // An error: the switch returns, the route's message shows, no reload.
  for (const answer of [
    {
      status: 400,
      body: {
        error: {
          code: 'challenge_failed',
          message: memberStatusCopy.marketing.challengeFailed,
        },
      },
    },
    {
      status: 429,
      body: {
        error: {
          code: 'rate_limited',
          message: memberStatusCopy.marketing.rateLimited,
        },
      },
    },
  ]) {
    const errored = await openPage({
      path: mePath(fixture.tokens.main),
      ready: '[data-member-dashboard]',
      marketing: answer,
    });
    try {
      await errored.page.locator('[data-marketing-switch]').click();
      await errored.page
        .locator('[data-marketing-result][data-result="error"]')
        .waitFor();
      assert.equal(
        (
          await errored.page.locator('[data-marketing-status]').textContent()
        ).trim(),
        answer.body.error.message,
      );
      assert.equal(
        await errored.page
          .locator('[data-marketing-switch]')
          .getAttribute('data-switch-state'),
        'on',
      );
      assert.equal(
        await errored.page
          .locator('[data-marketing-switch]')
          .getAttribute('aria-checked'),
        'true',
      );
      assert.equal(
        errored.requests.filter(({ path }) => path === '/me').length,
        1,
      );
    } finally {
      await errored.context.close();
    }
  }
});

test('Copy referral link behaves as on /verify: it cross-fades to the copied line, announces it and returns; a refused copy selects the link', async () => {
  const copied = await openPage({
    path: mePath(fixture.tokens.main),
    motion: true,
    clipboard: 'ok',
    ready: '[data-member-dashboard]',
  });
  try {
    const { page } = copied;
    await page.clock.install();
    await page.locator('[data-copy-referral]').click();
    await page
      .locator('[data-copy-referral][data-copy-state="copied"]')
      .waitFor();
    assert.deepEqual(await page.evaluate(() => globalThis.copied), [
      await page
        .locator('[data-referral-link]')
        .getAttribute('data-referral-url'),
    ]);
    assert.equal(
      await page.locator('[data-copy-status]').textContent(),
      memberStatusCopy.referral.copied,
    );
    // Announced, not shown: the visible confirmation is the button's label.
    assert.notEqual(
      await page
        .locator('[data-copy-result]')
        .evaluate((element) => globalThis.getComputedStyle(element).clipPath),
      'none',
    );
    assert.equal(
      await page
        .locator('.member-copy__face--done')
        .evaluate(
          (element) => globalThis.getComputedStyle(element).transitionDuration,
        ),
      '0.15s',
    );
    await page.clock.runFor(2_100);
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector('[data-copy-referral]').dataset
          .copyState === '',
    );
    assert.equal(await page.locator('[data-copy-status]').textContent(), '');
  } finally {
    await copied.context.close();
  }
  const refused = await openPage({
    path: mePath(fixture.tokens.main),
    ready: '[data-member-dashboard]',
  });
  try {
    const { page } = refused;
    await page.locator('[data-copy-referral]').click();
    await page.getByText(memberStatusCopy.referral.copyFailed).waitFor();
    assert.equal(
      await page.locator('[data-referral-link]').getAttribute('data-selected'),
      'true',
    );
    assert.equal(
      await page.evaluate(() => globalThis.getSelection().toString()),
      await page
        .locator('[data-referral-link]')
        .getAttribute('data-referral-url'),
    );
  } finally {
    await refused.context.close();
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
        count: leaderboardCopy.confirmedReferrals(entry.confirmed_referrals),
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
  assert.equal((html.match(/<valstara-leaderboard\b/gu) ?? []).length, 1);
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gu)];
  assert.equal(
    scripts.filter(([, content]) => content.includes('valstara-leaderboard'))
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
    assert.equal(await page.locator('valstara-leaderboard').count(), 0);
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

test('the status card enters within 600ms and the meter shows its exact value from first paint', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openPage({
      path: mePath(fixture.tokens.main),
      width,
      motion: true,
      frozen: true,
      ready: '[data-member-dashboard]',
    });
    try {
      const motion = await page.evaluate(() => {
        const { document, getComputedStyle } = globalThis;
        const entering = [...document.querySelectorAll('[data-enter]')].map(
          (element) => {
            const [animation] = element.getAnimations();
            return [
              element.matches('.member-head')
                ? 'heading'
                : element.matches('.member-facts')
                  ? 'facts'
                  : element.matches('[data-access-wave]')
                    ? 'wave words'
                    : element.tagName,
              element.getAttribute('data-enter'),
              getComputedStyle(element)
                .getPropertyValue('--enter-index')
                .trim(),
              animation?.animationName,
              Math.round(animation.effect.getComputedTiming().endTime),
            ];
          },
        );
        const fills = [...document.querySelectorAll('.member-meter__fill')];
        return {
          entering,
          reveals: document.querySelectorAll('[data-reveal]').length,
          fill: fills.map((fill) => ({
            animation: getComputedStyle(fill).animationName,
            transform: getComputedStyle(fill).transform,
            width: fill.getBoundingClientRect().width,
            segmentWidth: fill.parentElement.getBoundingClientRect().width,
          })),
          meterText: document
            .querySelector('[data-meter-text]')
            .textContent.trim(),
          leave: document
            .querySelector('[data-member-card="leave"]')
            .getAnimations({ subtree: true }).length,
        };
      });
      assert.deepEqual(
        motion.entering.map((entry) => entry.slice(0, 4)),
        [
          ['heading', 'shift', '0', 'motion-enter-shift'],
          ['facts', 'shift', '1', 'motion-enter-shift'],
          ['wave words', 'shift', '2', 'motion-enter-shift'],
        ],
      );
      assert.ok(motion.entering.every((entry) => entry[4] <= 600));
      assert.equal(motion.reveals, 0);
      assert.equal(motion.fill.length, 1);
      for (const fill of motion.fill) {
        assert.equal(fill.animation, 'none');
        assert.equal(fill.transform, 'none');
        assert.ok(fill.width > 0);
        assert.equal(fill.width, fill.segmentWidth);
      }
      assert.equal(
        motion.meterText,
        'Coupon 1: 5% · 2 more confirmed referrals to 10%.',
      );
      assert.equal(motion.leave, 0, 'leaving has no motion');
    } finally {
      await context.close();
    }
  }
});

test('the cards and meter are at rest at 70% of the viewport height and at the page end at every design width', async () => {
  for (const width of designWidths) {
    const { context, page } = await openPage({
      path: mePath(fixture.tokens.main),
      width,
      motion: true,
      ready: '[data-member-dashboard]',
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
        const cards = ['referral', 'rewards', 'preferences', 'data-rights'].map(
          (name) => {
            const card = document.querySelector(
              '[data-member-card="' + name + '"]',
            );
            if (card === null) throw new Error('Missing member card: ' + name);
            return card;
          },
        );
        const fill = document.querySelector('.member-meter__fill');
        if (fill === null) throw new Error('Missing member meter fill');
        for (const element of cards) {
          const top = element.getBoundingClientRect().top + globalThis.scrollY;
          globalThis.scrollTo({
            top: Math.max(0, top - globalThis.innerHeight * 0.7),
            behavior: 'instant',
          });
          await frame();
          await frame();
          atRest(element, 'at 70%');
          atRest(fill, 'at 70%');
        }
        globalThis.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'instant',
        });
        await frame();
        await frame();
        for (const element of cards) atRest(element, 'at the end');
        atRest(fill, 'at the end');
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
      path: mePath(fixture.tokens.main),
      width,
      motion: true,
      share: true,
      ready: '[data-member-dashboard]',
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
    { path: mePath(fixture.tokens.main), ready: '[data-member-dashboard]' },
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
        // Turning the switch under reduced motion moves nothing.
        if (options.path.startsWith('/me')) {
          await reduced.page.evaluate(() => {
            globalThis.document.querySelector(
              '[data-marketing-switch]',
            ).dataset.switchState = 'off';
          });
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
    [
      'me-dashboard',
      { path: mePath(fixture.tokens.main), ready: '[data-member-dashboard]' },
    ],
    [
      'me-zero',
      { path: mePath(fixture.tokens.zero), ready: '[data-member-dashboard]' },
    ],
    [
      'me-saved-survey-open',
      {
        path: mePath(fixture.tokens.off),
        hash: '#marketing-saved',
        open: true,
        ready: '[data-marketing-result][data-result="success"]',
      },
    ],
    [
      'me-marketing-error',
      {
        path: mePath(fixture.tokens.main),
        ready: '[data-member-dashboard]',
        marketing: {
          status: 503,
          body: {
            error: {
              code: 'unavailable',
              message: memberStatusCopy.marketing.unavailable,
            },
          },
        },
        after: async (page) => {
          await page.locator('[data-marketing-switch]').click();
          await page
            .locator('[data-marketing-result][data-result="error"]')
            .waitFor();
        },
      },
    ],
    [
      'me-copy-failed',
      {
        path: mePath(fixture.tokens.main),
        ready: '[data-member-dashboard]',
        after: async (page) => {
          await page.locator('[data-copy-referral]').click();
          await page.locator('[data-copy-result="failed"]').waitFor();
        },
      },
    ],
    [
      'me-share',
      {
        path: mePath(fixture.tokens.main),
        share: true,
        ready: '.member-native-share',
      },
    ],
    [
      'me-recovery',
      { path: mePath(fixture.tokens.expired), ready: '.member-task__card' },
    ],
    [
      'me-left',
      { path: mePath(fixture.tokens.left), ready: '.member-task__card' },
    ],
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
  ['me-unavailable', { path: '', ready: '[data-member-state="disabled"]' }],
  ['lb-paused', { path: '/leaderboard', ready: '[data-leaderboard-paused]' }],
];

async function checkEveryState(states, { layout, axeCheck }) {
  const issues = [];
  for (const width of layout ? designWidths : [390, 1440])
    for (const theme of designThemes)
      for (const [label, { after, ...options }] of states) {
        const { context, page } = await openPage({
          ...options,
          path: options.path || mePath(fixture.tokens.main),
          width,
          theme,
          html: label === 'me-recovery-sent' ? await recoverySentHtml() : null,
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
  const states = [
    ...everyState(),
    [
      'me-recovery-sent',
      { path: mePath(fixture.tokens.expired), ready: '.member-task__card' },
    ],
  ];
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

test('every selected member survey frequency fits at 320 and 1024px in both themes', async () => {
  for (const width of [320, 1024])
    for (const theme of designThemes) {
      const { context, page } = await openPage({
        path: mePath(fixture.tokens.main),
        width,
        theme,
        open: true,
      });
      try {
        const options = page.locator('.member-segments').getByRole('radio');
        assert.equal(await options.count(), 4);
        for (const option of await options.all()) {
          await option.check();
          assert.deepEqual(
            await checkPageLayout(page),
            [],
            `${await option.getAttribute('value')} at ${width}px in ${theme}`,
          );
        }
      } finally {
        await context.close();
      }
    }
});

test('every /me and /leaderboard state passes WCAG axe in both themes', async () => {
  const states = [
    ...everyState(),
    [
      'me-recovery-sent',
      { path: mePath(fixture.tokens.expired), ready: '.member-task__card' },
    ],
  ];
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
    { path: mePath(fixture.tokens.main), ready: '[data-member-dashboard]' },
    {
      path: '/leaderboard',
      ready: 'valstara-leaderboard:not([data-state="loading"])',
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
          Object.keys(globalThis.localStorage).filter(
            (key) => key !== 'valstara-theme',
          ),
          Object.keys(globalThis.sessionStorage),
        ]),
        [[], []],
      );
    } finally {
      await context.close();
    }
  }
});
