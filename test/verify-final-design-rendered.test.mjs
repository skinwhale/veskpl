import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import { Pool } from 'pg';

import { referralLadderCopy } from '../src/copy/referral-ladder.ts';
import { verificationCopy } from '../src/copy/verification.ts';
import { surveyCopy } from '../src/copy/survey.ts';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { accessWindowBands } from '../src/server/referral/config.ts';
import { earlyAccess } from '../src/server/referral/ladder-presentation.ts';
import { verificationReferralFigures } from '../src/server/referral/verification-presentation.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  checkPageLayout,
  designThemes,
  designWidths,
  enforcedPages,
} from '../scripts/design/layout-checks.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { entranceEnded, focusMotionIssues } from './helpers/motion.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// E11.5-07 built /verify; E11.5-11q added its motion and states; E11.9-12
// restyles every state to the redesign (design rules 2 to 5). Named rewrite:
// the canvas geometry (verify-geometry.json and its measurers) is replaced by
// the redesign's own grid, measured on the live page at rest (a reduced-motion
// context) with a 1px tolerance, in both themes. Behaviour assertions stay.

const execFileAsync = promisify(execFile);
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const browserContainer = `velskins-verify-final-playwright-${process.pid}`;
// The redesign's widths: the split from 1024px, the stack below it.
const verifyWidths = [1440, 1024, 768, 390];
const tolerance = 1;

let fixture;
let app;
let browser;
let browserServer;
let origin;
let localOrigin;

async function createFixture() {
  const name = 'velskins_verify_final_' + randomUUID().replaceAll('-', '');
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
    ['tsx', 'src/server/db/run-migrations.ts', 'e11-5-11q-test'],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: fixtureUrl.toString(),
        VELSKINS_APP_DB_PASSWORD: appPassword,
      },
    },
  );
  const subscribers = {};
  for (const label of ['main', 'figures', 'saved', 'notYet']) {
    const subscriberId = randomUUID();
    const tokenId = randomUUID();
    const token = deriveEmailToken(tokenId, process.env.EMAIL_TOKEN_SECRET);
    await database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status) VALUES ($1,$2,$2,'example.test','pending')",
      [subscriberId, `verify-final-${label}@example.test`],
    );
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify','2099-01-01T00:00:00Z')",
      [tokenId, subscriberId, createHash('sha256').update(token).digest()],
    );
    subscribers[label] = { subscriberId, token };
  }
  return {
    appUrl: appUrl.toString(),
    database,
    subscribers,
    // Verified members up to the first-members limit, so the next member to
    // verify is placed after it by the real verification order (the order
    // window is write-once and assigned by verification itself).
    async seedVerifiedMembersUpTo(limit) {
      await database.query(
        "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at) SELECT gen_random_uuid(), 'verify-final-seed-' || n || '@example.test', 'verify-final-seed-' || n || '@example.test', 'example.test', 'verified', now() FROM generate_series(1, $1::integer - (SELECT count(*)::integer FROM subscriber WHERE status = 'verified')) n",
        [limit],
      );
    },
    async setFlag(key, enabled) {
      await database.query(
        "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ($1,$2,'e11-5-11q-test') ON CONFLICT (key) DO UPDATE SET enabled=EXCLUDED.enabled",
        [key, enabled],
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
    label: 'Verification final design',
    readyPath: '/verify',
    env: () => ({
      ADMIN_CREDENTIAL: 'verify-final-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: fixture.appUrl,
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'verify-final-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'verify-final-referral-secret',
      RESEND_API_KEY: 'verify-final-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    }),
  });
}

async function restartApp() {
  await app.stop();
  app = await startApp();
  origin = `http://host.docker.internal:${app.port}`;
  localOrigin = `http://127.0.0.1:${app.port}`;
  // The browser runs in a container, which reaches a newly started server
  // only after a short delay: wait, bounded, until it answers there.
  const context = await browser.newContext();
  try {
    for (let attempt = 0; ; attempt += 1) {
      const ready = await context.request
        .get(`${origin}/verify`, { timeout: 2000 })
        .then((response) => response.ok())
        .catch(() => false);
      if (ready) break;
      assert.ok(
        attempt < 30,
        'the restarted app is reachable from the browser',
      );
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
  } finally {
    await context.close();
  }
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

// The success page, as a POST with the token renders it. A replay renders
// the same page (E3-07), so this can be fetched again at any time.
async function successHtml(token) {
  const response = await globalThis.fetch(`${localOrigin}/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: localOrigin,
    },
    body: new globalThis.URLSearchParams({ token }),
  });
  assert.equal(response.status, 200);
  return response.text();
}

const scrollTimelineQuery = /\(\s*animation-timeline\s*:\s*view\(\)\s*\)/gu;
const withoutScrollTimelines = (text) =>
  text.replace(scrollTimelineQuery, '(-x-unsupported-timeline: view())');

// Opens /verify in one of its states. The success states are served from a
// replayed POST at the same URL, so a test never consumes a subscriber.
// `motion` allows motion (otherwise the page is at rest, design rule 12);
// `share` gives the browser navigator.share; `clipboard` gives it a clipboard
// that accepts ('ok') or none at all (the default on this http origin, so a
// copy fails); `survey` and `resend` answer those routes in the browser with
// a given response; `supported: false` renders without scroll-driven
// animations; `frozen` stops the animation clock before the page loads.
async function openVerify({
  state = 'success',
  token = fixture.subscribers.main.token,
  width = 1440,
  height = 900,
  theme = 'light',
  motion = false,
  javaScriptEnabled = true,
  share = false,
  clipboard = null,
  survey = null,
  resend = null,
  supported = true,
  frozen = false,
  init = null,
}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: theme,
    reducedMotion: motion ? 'no-preference' : 'reduce',
    javaScriptEnabled,
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.abort(),
  );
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
  if (init !== null) await context.addInitScript(init);
  const success = !['confirm', 'invalid'].includes(state);
  const html = success ? await successHtml(token) : null;
  await context.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/verify' && html !== null && url.search === '')
      return route.fulfill({
        body: supported ? html : withoutScrollTimelines(html),
        contentType: 'text/html; charset=utf-8',
      });
    if (url.pathname === '/api/survey' && survey !== null)
      return route.fulfill({
        status: survey.status,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(survey.body),
      });
    if (url.pathname === '/api/resend-verification' && resend !== null)
      return route.fulfill({
        status: resend.status,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(resend.body),
      });
    // Every same-origin resource is served through the route: a document
    // the route fulfils counts as public to Chromium's Private Network
    // Access, which would otherwise block its stylesheets and fonts on this
    // local host.
    const response = await route.fetch();
    if (supported) return route.fulfill({ response });
    const type = response.headers()['content-type'] ?? '';
    if (!/text\/(?:html|css)/u.test(type)) return route.fulfill({ response });
    return route.fulfill({
      response,
      body: withoutScrollTimelines(await response.text()),
    });
  });
  const page = await context.newPage();
  if (frozen) {
    const session = await context.newCDPSession(page);
    await session.send('Animation.enable');
    await session.send('Animation.setPlaybackRate', { playbackRate: 0 });
  }
  await page.goto(
    state === 'confirm'
      ? `${origin}/verify?token=${encodeURIComponent(token)}`
      : `${origin}/verify`,
  );
  await page.evaluate(() => globalThis.document.fonts.ready);
  if (motion && !frozen) await entranceEnded(page);
  return { context, page };
}

const savedResponse = {
  status: 200,
  body: { message: surveyCopy.saved, status: 'saved' },
};
const skippedResponse = {
  status: 200,
  body: { message: surveyCopy.skipped, status: 'skipped' },
};
const invalidResponse = {
  status: 400,
  body: {
    error: { code: 'invalid_input', message: surveyCopy.invalidInput },
  },
};
const unavailableResponse = {
  status: 503,
  body: { error: { code: 'unavailable', message: surveyCopy.unavailable } },
};
const acceptedResponse = {
  status: 200,
  body: { status: 'pending', message: resendVerificationCopy.accepted },
};

// Drives an opened page into one of the canvas's states.
async function enterState(page, state) {
  if (state === 'copied-saved') {
    await page.locator('[data-copy-referral]').click();
    await page
      .locator('[data-copy-referral][data-copy-state="copied"]')
      .waitFor();
    await page.locator('input[value="ai"]').check();
    await page.locator('[data-survey-form] button[type="submit"]').click();
    await page.getByText(surveyCopy.saved).waitFor();
  }
  if (state === 'failed-skipped') {
    await page.locator('[data-copy-referral]').click();
    await page.getByText(verificationCopy.referral.copyFailed).waitFor();
    await page.locator('[data-survey-skip]').click();
    await page.getByText(surveyCopy.skipped).waitFor();
  }
  if (state === 'survey-errors') {
    for (const value of ['ai', 'software', 'game_keys'])
      await page.locator(`input[value="${value}"]`).check();
    await page.locator('input[value="monthly"]').check();
  }
  if (state === 'invalid-sent') {
    await page
      .locator('#resend-email')
      .fill('alexandra.konstantinidou@example.com');
    await page.locator('[data-resend-submit]').click();
    await page.locator('[data-resend-result="success"]').waitFor();
  }
}

// How each canvas state is opened.
const stateOptions = {
  confirm: { state: 'confirm' },
  success: {},
  'copied-saved': { clipboard: 'ok', survey: savedResponse },
  'failed-skipped': { survey: skippedResponse },
  'survey-errors': {},
  invalid: { state: 'invalid' },
  'invalid-sent': { state: 'invalid', resend: acceptedResponse },
  'invalid-nojs': { state: 'invalid', javaScriptEnabled: false },
};

// The page's layout, read at the top of the page: the shell's and the page's
// containers, the content's distance below the header, each top-level block
// of the state (the task card and its picture, or the verified text, the
// referral panel, the survey and the status card), the referral card's inset
// on its panel, the headings' type and the wave line's box.
function measureLayout(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    globalThis.scrollTo({ top: 0, behavior: 'instant' });
    const box = (element) => {
      const rect = element.getBoundingClientRect();
      return {
        x: rect.left,
        y: rect.top,
        w: rect.width,
        h: rect.height,
        right: rect.right,
        bottom: rect.bottom,
      };
    };
    const names = [
      ['.verification-task__card', 'task'],
      ['.verification-picture', 'picture'],
      ['.verification-hero', 'hero'],
      ['.verification-referral-panel', 'referral'],
      ['.verification-survey-card', 'survey'],
      ['.verification-status', 'status'],
    ];
    const grid = document.querySelector(
      '.verification-success, .verification-task',
    );
    const blocks = [...grid.children]
      .map((child) =>
        child.matches('form')
          ? child.querySelector('.verification-task__card')
          : child,
      )
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({
        name:
          names.find(([selector]) => element.matches(selector))?.[1] ??
          String(element.className),
        ...box(element),
      }));
    const probe = document.createElement('div');
    probe.style.fontSize = 'var(--text-display-2)';
    document.body.append(probe);
    const display = getComputedStyle(probe).fontSize;
    probe.remove();
    const panel = document.querySelector('.verification-referral-panel');
    const card = panel?.querySelector('[data-referral-card]') ?? null;
    const wave = document.querySelector('[data-access-wave]');
    const hero = document.querySelector('.verification-hero');
    const inset = () => {
      const outer = box(panel);
      const inner = box(card);
      return [
        inner.x - outer.x,
        inner.y - outer.y,
        outer.right - inner.right,
        outer.bottom - inner.bottom,
      ];
    };
    return {
      viewport: document.documentElement.clientWidth,
      header: box(document.querySelector('.site-header')),
      shell: box(
        document.querySelector('.site-header [data-design-container]'),
      ),
      container: box(document.querySelector('.verification-container')),
      grid: box(grid),
      blocks,
      display,
      headings: [...grid.querySelectorAll('h1')].map((heading) => ({
        size: getComputedStyle(heading).fontSize,
        align: getComputedStyle(heading).textAlign,
      })),
      inset: card === null ? null : inset(),
      wave:
        wave === null
          ? null
          : {
              ...box(wave),
              tag: wave.tagName.toLowerCase(),
              children: wave.children.length,
              inHero: hero?.contains(wave) ?? false,
              heroRight: hero === null ? null : box(hero).right,
            },
    };
  });
}

// Where the redesign puts each block (design rule 2): one 1280px container
// with 24px gutters on the shell's edges; from 1024px the 12-column split,
// text in columns 1–6 and the picture from column 7, top-aligned, in rows
// 24px apart; below 1024px one column in reading order, 16px apart (24px
// from 768px). Returns every difference found.
function layoutIssues(layout, label) {
  const issues = [];
  const near = (actual, expected, what) => {
    if (Math.abs(actual - expected) > tolerance)
      issues.push(
        `${label} ${what}: ${Math.round(actual * 100) / 100} is not ${Math.round(expected * 100) / 100}`,
      );
  };
  const width = layout.viewport;
  const gutter = 24;
  const containerWidth = Math.min(width - 2 * gutter, 1280);
  const left = (width - containerWidth) / 2;
  near(layout.container.x, left, 'container left');
  near(layout.container.w, containerWidth, 'container width');
  near(layout.container.x, layout.shell.x, 'container on the shell left');
  near(
    layout.container.right,
    layout.shell.right,
    'container on the shell right',
  );
  near(
    layout.grid.y - layout.header.bottom,
    width >= 1024 ? 64 : width >= 768 ? 48 : 32,
    'content below the header',
  );
  for (const heading of layout.headings) {
    if (heading.size !== layout.display)
      issues.push(`${label} heading size ${heading.size} is not Display 2`);
    if (!['start', 'left'].includes(heading.align))
      issues.push(`${label} heading is aligned ${heading.align}`);
  }
  const known = ['task', 'picture', 'hero', 'referral', 'survey', 'status'];
  const unknown = layout.blocks.filter(({ name }) => !known.includes(name));
  if (unknown.length > 0)
    issues.push(
      `${label} unknown blocks ${unknown.map(({ name }) => name).join(' ')}`,
    );
  const byName = Object.fromEntries(
    layout.blocks.map((block) => [block.name, block]),
  );
  if (width >= 1024) {
    const column = (containerWidth - 11 * gutter) / 12;
    const half = 6 * column + 5 * gutter;
    const split = left + half + gutter;
    const rowGap = 24;
    const place = (name, side, top) => {
      const block = byName[name];
      if (block === undefined) return;
      near(block.x, side === 'left' ? left : split, `${name} left`);
      near(block.w, half, `${name} width`);
      near(block.y, top, `${name} top`);
    };
    const top = layout.grid.y;
    if (byName.task) {
      place('task', 'left', top);
      place('picture', 'right', top);
      if (byName.picture === undefined) issues.push(`${label} no picture`);
      else near(byName.picture.h, byName.task.h, 'picture height');
    } else {
      // Two split rows: the text beside its picture (the referral panel,
      // else the survey, else the status card), then what is left, under
      // the taller of the two above.
      const { referral, survey, status } = byName;
      const right =
        referral !== undefined
          ? 'referral'
          : survey !== undefined
            ? 'survey'
            : 'status';
      place('hero', 'left', top);
      place(right, 'right', top);
      const secondTop =
        Math.max(
          ...['hero', right]
            .filter((name) => byName[name] !== undefined)
            .map((name) => byName[name].bottom),
        ) + rowGap;
      if (referral && survey) {
        place('survey', 'left', secondTop);
        place('status', 'right', secondTop);
      } else if (right !== 'status' && status) {
        place('status', 'left', secondTop);
      }
    }
  } else {
    const gap = width >= 768 ? 24 : 16;
    let previous = null;
    for (const block of layout.blocks) {
      near(block.x, left, `${block.name} left`);
      near(block.w, containerWidth, `${block.name} width`);
      near(
        block.y,
        previous === null ? layout.grid.y : previous.bottom + gap,
        `${block.name} top`,
      );
      previous = block;
    }
  }
  if (layout.inset !== null) {
    const inset = width >= 1280 ? 48 : width >= 768 ? 32 : 16;
    layout.inset.forEach((value, index) =>
      near(value, inset, `referral card inset ${index + 1}`),
    );
  }
  if (layout.wave !== null) {
    if (layout.wave.tag === 'p' || layout.wave.children !== 0)
      issues.push(`${label} wave line is not one text element`);
    if (!layout.wave.inHero) issues.push(`${label} wave line outside the text`);
    if (layout.wave.right > layout.wave.heroRight + tolerance)
      issues.push(`${label} wave line overflows the text column`);
  }
  return issues;
}

test('every /verify state follows the redesign grid at 1440, 1024, 768 and 390, in both themes, at rest', async () => {
  const issues = [];
  for (const width of verifyWidths)
    for (const theme of designThemes)
      for (const [state, options] of Object.entries(stateOptions)) {
        const { context, page } = await openVerify({
          ...options,
          width,
          theme,
          share: width < 1024,
        });
        try {
          await enterState(page, state);
          issues.push(
            ...layoutIssues(
              await measureLayout(page),
              `${width} ${theme} ${state}`,
            ),
          );
          if (state === 'copied-saved')
            // Founder decision 2026-11-10: "Link copied." is the button's
            // label, and the live region that announces it is not shown.
            assert.equal(
              await page
                .locator('[data-copy-result]')
                .evaluate(
                  (element) => globalThis.getComputedStyle(element).clipPath,
                ),
              'inset(50%)',
            );
        } finally {
          await context.close();
        }
      }
  assert.deepEqual(issues, []);
});

// The survey's result and the boxes around it, relative to the form.
function measureSurveyResult(page) {
  return page.evaluate(() => {
    const { document } = globalThis;
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { x: rect.left, y: rect.top, w: rect.width, bottom: rect.bottom };
    };
    return {
      fields: box('.verification-survey__fields'),
      segmented: box('.verification-segments'),
      result: box('[data-survey-result]'),
      actions: box('.verification-survey-actions .button'),
    };
  });
}

test('the survey result: an invalid option sits under its question, a server error above the actions, in the redesign', async () => {
  const issues = [];
  const near = (actual, expected, what) => {
    if (Math.abs(actual - expected) > tolerance)
      issues.push(`${what}: ${actual} is not ${expected}`);
  };
  for (const width of verifyWidths)
    for (const theme of designThemes) {
      for (const [response, check] of [
        [
          invalidResponse,
          (survey) => {
            // The field-error line, 8px under its question, then the actions
            // 32px under it.
            const label = `${width} ${theme} invalid option`;
            near(survey.result.y - survey.segmented.bottom, 8, `${label} gap`);
            near(survey.result.x, survey.fields.x, `${label} left`);
            near(
              survey.actions.y - survey.result.bottom,
              32,
              `${label} actions`,
            );
          },
        ],
        [
          unavailableResponse,
          (survey) => {
            // The notice is 24px under the questions, as wide as they are,
            // and 32px above the actions.
            const label = `${width} ${theme} server error`;
            near(survey.result.y - survey.segmented.bottom, 24, `${label} gap`);
            near(survey.result.x, survey.fields.x, `${label} left`);
            near(survey.result.w, survey.fields.w, `${label} width`);
            near(
              survey.actions.y - survey.result.bottom,
              32,
              `${label} actions`,
            );
          },
        ],
      ]) {
        const { context, page } = await openVerify({
          width,
          theme,
          share: width < 1024,
          survey: response,
        });
        try {
          await enterState(page, 'survey-errors');
          await page
            .locator('[data-survey-form] button[type="submit"]')
            .click();
          await page.getByText(response.body.error.message).waitFor();
          check(await measureSurveyResult(page));
          // The questions stay, with the answers given.
          assert.equal(
            await page.locator('input[value="ai"]').isChecked(),
            true,
          );
          // An error is in the error colour and carries the alert icon.
          const style = await page.evaluate(() => {
            const result = globalThis.document.querySelector(
              '[data-survey-result]',
            );
            const icon = [...result.querySelectorAll('svg')].find(
              (svg) => globalThis.getComputedStyle(svg).display !== 'none',
            );
            return {
              icon: icon?.getAttribute('class'),
              iconColour: icon && globalThis.getComputedStyle(icon).color,
            };
          });
          assert.match(style.icon, /icon--alert-circle/u);
        } finally {
          await context.close();
        }
      }
    }
  assert.deepEqual(issues, []);
});

test('the flag-off matrix: referral off has no referral card or meter, survey off no survey, both off neither, each on the redesign grid', async () => {
  const issues = [];
  try {
    for (const [state, referral, survey] of [
      ['referral-off', false, true],
      ['survey-off', true, false],
      ['both-off', false, false],
    ]) {
      await fixture.setFlag('referral.enabled', referral);
      await fixture.setFlag('survey.enabled', survey);
      await restartApp();
      const html = await successHtml(fixture.subscribers.main.token);
      assert.equal(/data-referral-card/u.test(html), referral, `${state} card`);
      assert.equal(
        /data-referral-progress/u.test(html),
        referral,
        `${state} meter`,
      );
      assert.equal(/data-meter-track/u.test(html), referral, `${state} track`);
      assert.equal(
        /<form[^>]*data-survey-form/u.test(html),
        survey,
        `${state} survey`,
      );
      assert.match(html, /data-access-wave/u);
      assert.match(html, /\/me\?t=/u);
      assert.equal(
        html.includes(verificationCopy.completeNext),
        referral,
        `${state} line`,
      );
      for (const width of verifyWidths)
        for (const theme of designThemes) {
          const { context, page } = await openVerify({
            width,
            theme,
            share: width < 1024,
          });
          try {
            issues.push(
              ...layoutIssues(
                await measureLayout(page),
                `${width} ${theme} ${state}`,
              ),
            );
          } finally {
            await context.close();
          }
        }
    }
  } finally {
    await fixture.setFlag('referral.enabled', true);
    await fixture.setFlag('survey.enabled', true);
    await restartApp();
  }
  assert.deepEqual(issues, []);
});

// The figures a page shows, read from it.
function shownFigures(page) {
  return page.evaluate(() => {
    const { document } = globalThis;
    const progress = document.querySelector('[data-referral-progress]');
    return {
      meter: document.querySelector('[data-meter-text]').textContent.trim(),
      value: progress.getAttribute('value'),
      max: progress.getAttribute('max'),
      segments: document.querySelectorAll('.verification-meter__segment')
        .length,
      filled: document.querySelectorAll(
        '.verification-meter__segment.is-filled',
      ).length,
      wave: document.querySelector('[data-access-wave]').textContent.trim(),
      // Named rewrite (D-109): no bars render, in or beside the wave line.
      bars: document.querySelectorAll(
        '[data-access-wave] *, .verification-wave__bars',
      ).length,
      unlocks: document
        .querySelector('.verification-unlocks .verification-label')
        .textContent.trim(),
      pills: [
        ...document.querySelectorAll('.verification-unlocks__list .pill'),
      ].map((pill) => pill.textContent.replace(/\s+/gu, ' ').trim()),
    };
  });
}

// What the page must show for a status, from the shared presentation and
// the configured ladder. A fixture that verifies among the first 1,000 is in
// wave 1 by verification order, so its next step promises only a coupon; the
// not-yet member verifies after them (order window 'wave-2'), so its next
// step also brings early access.
function expectedFigures(
  confirmedReferrals,
  accessWindow,
  verificationOrderWindow = 'wave-1',
) {
  const status = {
    accessWindow,
    confirmedReferrals,
    giveawayEntries: 0,
    ownRank: null,
    referralLink: 'https://valstara.com/?ref=X',
    subscriberStatus: 'verified',
    verificationOrderWindow,
  };
  const figures = verificationReferralFigures(status);
  const { line, meter } = figures.ladder;
  return {
    meter: line,
    value: String(meter.progress),
    max: String(meter.span),
    segments: meter.span,
    filled: meter.progress,
    // Named rewrite (founder-authorised 2026-12-01, D-109): wave 1 in words,
    // the early-access line /me shows, and no bars.
    wave: earlyAccess(status).line,
    bars: 0,
    unlocks: referralLadderCopy.nextAt(meter.target),
    pills: [
      ...(meter.earlyAccessTiming === null
        ? []
        : [referralLadderCopy.earlyAccessPill]),
      ...(meter.coupon === null
        ? []
        : [
            referralLadderCopy.coupon(
              meter.coupon.number,
              meter.coupon.percent,
            ),
          ]),
    ],
  };
}

test('every figure comes from ReferralService.status and the ladder: count, next step, coupon, wave and the meter', async () => {
  const { subscriberId, token } = fixture.subscribers.figures;
  await successHtml(token);
  for (const [confirmed, wave] of [
    [0, 'wave-1'],
    [2, 'wave-3'],
    [3, 'wave-4'],
    [20, 'wave-2'],
  ]) {
    await fixture.database.query(
      'UPDATE subscriber SET confirmed_referrals=$2, access_window=$3 WHERE id=$1',
      [subscriberId, confirmed, wave],
    );
    const { context, page } = await openVerify({ token });
    try {
      assert.deepEqual(
        await shownFigures(page),
        expectedFigures(confirmed, wave),
        `${confirmed} confirmed in ${wave}`,
      );
    } finally {
      await context.close();
    }
  }
  // Named rewrite (D-109): a member who verifies after the first members
  // (order window 'wave-2') with fewer confirmed referrals than wave 1's
  // threshold is told what still qualifies them, and the meter's next step
  // brings early access.
  const notYet = fixture.subscribers.notYet;
  const [firstMembers] = accessWindowBands;
  await fixture.seedVerifiedMembersUpTo(firstMembers.maximumVerificationOrder);
  await successHtml(notYet.token);
  const { rows } = await fixture.database.query(
    'SELECT verification_order_window FROM subscriber WHERE id=$1',
    [notYet.subscriberId],
  );
  assert.equal(rows[0].verification_order_window, 'wave-2');
  await fixture.database.query(
    "UPDATE subscriber SET confirmed_referrals=1, access_window='wave-2' WHERE id=$1",
    [notYet.subscriberId],
  );
  const { context, page } = await openVerify({ token: notYet.token });
  try {
    const shown = await shownFigures(page);
    assert.deepEqual(shown, expectedFigures(1, 'wave-2', 'wave-2'));
    assert.match(shown.wave, /to get early access/u);
  } finally {
    await context.close();
  }
});

test('the meter text is exact in every captured frame of the entrance, while the meter fills from 0', async () => {
  const { subscriberId, token } = fixture.subscribers.figures;
  // Verified first, so the status set below is the one the page renders,
  // whichever test ran before this one.
  await successHtml(token);
  await fixture.database.query(
    "UPDATE subscriber SET confirmed_referrals=2, access_window='wave-2' WHERE id=$1",
    [subscriberId],
  );
  const expected = expectedFigures(2, 'wave-2');
  for (const width of [1440, 390]) {
    const { context, page } = await openVerify({
      token,
      width,
      motion: true,
      frozen: true,
    });
    try {
      const frames = [];
      for (const at of [0, 120, 240, 360, 480, 600]) {
        frames.push(
          await page.evaluate((time) => {
            const { document, getComputedStyle } = globalThis;
            for (const animation of document.getAnimations()) {
              if (!(animation.timeline instanceof globalThis.DocumentTimeline))
                continue;
              animation.pause();
              animation.currentTime = time;
            }
            const fills = [
              ...document.querySelectorAll('.verification-meter__fill'),
            ].map(
              (fill) =>
                new globalThis.DOMMatrixReadOnly(
                  getComputedStyle(fill).transform,
                ).a,
            );
            return {
              time,
              meter: document
                .querySelector('[data-meter-text]')
                .textContent.trim(),
              value: document
                .querySelector('[data-referral-progress]')
                .getAttribute('value'),
              wave: document
                .querySelector('[data-access-wave]')
                .textContent.trim(),
              fills,
            };
          }, at),
        );
      }
      for (const frame of frames) {
        assert.equal(frame.meter, expected.meter, `meter at ${frame.time}ms`);
        assert.equal(frame.value, expected.value, `value at ${frame.time}ms`);
        assert.equal(frame.wave, expected.wave, `wave at ${frame.time}ms`);
        assert.equal(frame.fills.length, 2);
      }
      // The fill grows from nothing to whole, and is whole by the end.
      assert.ok(
        frames[0].fills.every((scale) => scale < 0.05),
        `start ${frames[0].fills}`,
      );
      assert.ok(
        frames.at(-1).fills.every((scale) => scale === 1),
        `end ${frames.at(-1).fills}`,
      );
      const middle = frames[3].fills;
      assert.ok(
        middle.every((scale) => scale > 0 && scale < 1),
        `middle ${middle}`,
      );
    } finally {
      await context.close();
    }
  }
});

test('the share button renders only where navigator.share exists, at any width, and shares the link with nothing off-origin', async () => {
  for (const width of [1440, 768, 390]) {
    const without = await openVerify({ width });
    try {
      assert.equal(
        await without.page.locator('.verification-native-share').count(),
        0,
      );
      assert.equal(
        await without.page.locator('[data-share-host] .button').count(),
        0,
      );
    } finally {
      await without.context.close();
    }
    const withShare = await openVerify({ width, share: true });
    const hosts = [];
    withShare.page.on('request', (request) =>
      hosts.push(new URL(request.url()).host),
    );
    try {
      const button = withShare.page.locator('.verification-native-share');
      assert.equal(await button.count(), 1);
      assert.equal(
        await button.textContent().then((text) => text.trim()),
        verificationCopy.referral.share,
      );
      assert.equal(await button.getAttribute('type'), 'button');
      await button.click();
      const [shared] = await withShare.page.evaluate(() => globalThis.shared);
      const link = await withShare.page
        .locator('[data-referral-link]')
        .getAttribute('data-referral-url');
      assert.equal(shared.url, link);
      assert.equal(shared.title, verificationCopy.referral.label);
      assert.match(shared.url, /^https:\/\/valstara\.com\/\?ref=[A-Z0-9]+$/u);
      assert.ok(
        hosts.every((host) => host === new URL(origin).host),
        hosts.join(' '),
      );
    } finally {
      await withShare.context.close();
    }
  }
});

test('the link box shows the whole link, wrapping and never truncated, and copy failure selects it', async () => {
  for (const width of [1440, 390, 320]) {
    const { context, page } = await openVerify({ width });
    try {
      const link = page.locator('[data-referral-link]');
      const url = await link.getAttribute('data-referral-url');
      assert.equal((await link.textContent()).trim(), url);
      const fits = await link.evaluate(
        (element) =>
          element.scrollWidth <= element.clientWidth &&
          globalThis.getComputedStyle(element).textOverflow !== 'ellipsis',
      );
      assert.ok(fits, `the link fits at ${width}`);
      await page.locator('[data-copy-referral]').click();
      await page.getByText(verificationCopy.referral.copyFailed).waitFor();
      assert.equal(
        await page.evaluate(() =>
          globalThis.getSelection().toString().replace(/\s+/gu, ''),
        ),
        url,
      );
      assert.equal(await link.getAttribute('data-selected'), 'true');
      const style = await link.evaluate(
        (element) => globalThis.getComputedStyle(element).boxShadow,
      );
      assert.match(style, /inset/u);
    } finally {
      await context.close();
    }
  }
});

test('Copy link cross-fades its label to "Link copied." over --duration-fast, announces it, and returns after the --copy-confirm-hold', async () => {
  // The injected clock: the page's timer for the hold is held, and fired
  // by the test once it has read the copied state.
  const holdTimers = () => {
    globalThis.heldTimers = [];
    const original = globalThis.setTimeout;
    globalThis.setTimeout = (callback, delay, ...rest) => {
      if (delay === 2000) {
        globalThis.heldTimers.push(callback);
        return -1;
      }
      return original(callback, delay, ...rest);
    };
  };
  for (const motion of [true, false]) {
    const { context, page } = await openVerify({
      motion,
      clipboard: 'ok',
      init: holdTimers,
    });
    try {
      const button = page.locator('[data-copy-referral]');
      const before = await button.boundingBox();
      const faces = () =>
        page.evaluate(() =>
          [
            ...globalThis.document.querySelectorAll('.verification-copy__face'),
          ].map((face) => {
            const style = globalThis.getComputedStyle(face);
            return {
              text: face.textContent.trim(),
              opacity: style.opacity,
              hidden: face.getAttribute('aria-hidden'),
              transition: `${style.transitionProperty} ${style.transitionDuration}`,
            };
          }),
        );
      const resting = await faces();
      assert.deepEqual(
        resting.map(({ text, opacity, hidden }) => [text, opacity, hidden]),
        [
          [verificationCopy.referral.copy, '1', null],
          [verificationCopy.referral.copied, '0', 'true'],
        ],
      );
      for (const face of resting)
        assert.match(face.transition, motion ? /^opacity 0\.15s$/u : /^none /u);
      await button.click();
      await page
        .locator('[data-copy-referral][data-copy-state="copied"]')
        .waitFor();
      assert.deepEqual(await page.evaluate(() => globalThis.copied), [
        await page
          .locator('[data-referral-link]')
          .getAttribute('data-referral-url'),
      ]);
      await page.waitForFunction(() =>
        [
          ...globalThis.document.querySelectorAll('.verification-copy__face'),
        ].every((face) => face.getAnimations().length === 0),
      );
      assert.deepEqual(
        (await faces()).map(({ opacity }) => opacity),
        ['0', '1'],
      );
      assert.equal(
        await page.locator('[data-copy-status]').textContent(),
        verificationCopy.referral.copied,
      );
      // Announced, not shown: "Link copied." appears once on screen.
      assert.equal(
        await page
          .locator('[data-copy-result]')
          .evaluate((element) => globalThis.getComputedStyle(element).clipPath),
        'inset(50%)',
      );
      // The accessible name stays the action.
      assert.equal(
        await page
          .getByRole('button', { name: verificationCopy.referral.copy })
          .count(),
        1,
      );
      assert.deepEqual(await button.boundingBox(), before);
      // The hold is the token's 2s, and when it ends the label returns.
      assert.equal(
        await page.evaluate(() =>
          globalThis
            .getComputedStyle(globalThis.document.documentElement)
            .getPropertyValue('--copy-confirm-hold')
            .trim(),
        ),
        '2s',
      );
      assert.equal(await page.evaluate(() => globalThis.heldTimers.length), 1);
      await page.evaluate(() => globalThis.heldTimers.shift()());
      await page.waitForFunction(() =>
        [
          ...globalThis.document.querySelectorAll('.verification-copy__face'),
        ].every((face) => face.getAnimations().length === 0),
      );
      assert.deepEqual(
        (await faces()).map(({ opacity }) => opacity),
        ['1', '0'],
      );
      assert.equal(await page.locator('[data-copy-status]').textContent(), '');
    } finally {
      await context.close();
    }
  }
});

test('skip is not visually demoted: Save and Skip compute the same styles at rest, on hover, and through the result cross-fade', async () => {
  const buttonStyles = (page) =>
    page.evaluate(() =>
      [
        ...globalThis.document.querySelectorAll(
          '.verification-survey-actions .button',
        ),
      ].map((button) => {
        const style = globalThis.getComputedStyle(button);
        let opacity = 1;
        for (let node = button; node !== null; node = node.parentElement)
          opacity *= Number(globalThis.getComputedStyle(node).opacity);
        return {
          background: style.backgroundColor,
          border: style.borderColor,
          colour: style.color,
          font: `${style.fontSize}/${style.lineHeight} ${style.fontWeight} ${style.fontFamily}`,
          shadow: style.boxShadow,
          radius: style.borderTopLeftRadius,
          height: button.getBoundingClientRect().height,
          padding: style.paddingInline,
          opacity,
        };
      }),
    );
  for (const width of [1440, 390]) {
    for (const theme of designThemes) {
      const { context, page } = await openVerify({
        width,
        theme,
        motion: true,
        survey: skippedResponse,
      });
      try {
        await page
          .locator('.verification-survey-card')
          .evaluate((card) =>
            card.scrollIntoView({ block: 'center', behavior: 'instant' }),
          );
        await page.waitForFunction(
          () =>
            globalThis.getComputedStyle(
              globalThis.document.querySelector('.verification-survey-card'),
            ).opacity === '1',
        );
        const [save, skip] = await buttonStyles(page);
        assert.deepEqual(skip, save, `${width} ${theme} at rest`);
        const buttons = page.locator('.verification-survey-actions .button');
        const hovered = [];
        for (const index of [0, 1]) {
          await buttons.nth(index).hover();
          await page.waitForTimeout(400);
          hovered.push((await buttonStyles(page))[index]);
        }
        assert.deepEqual(hovered[1], hovered[0], `${width} ${theme} on hover`);
        await page.mouse.move(0, 0);
        // Let the last hover's transitions end before the fade starts.
        await page.waitForFunction(() =>
          globalThis.document
            .getAnimations()
            .every(
              (animation) => !(animation instanceof globalThis.CSSTransition),
            ),
        );
        // Mid-fade: as the questions start to leave, every transition is
        // held at its middle and both buttons are read there.
        await page.evaluate(() => {
          const form = globalThis.document.querySelector('[data-survey-form]');
          const observer = new globalThis.MutationObserver(() => {
            if (form.dataset.surveyState !== 'leaving') return;
            observer.disconnect();
            const transitions = globalThis.document
              .getAnimations()
              .filter(
                (animation) => animation instanceof globalThis.CSSTransition,
              );
            for (const transition of transitions) {
              transition.pause();
              transition.currentTime =
                transition.effect.getComputedTiming().endTime / 2;
            }
            globalThis.midFade = {
              transitions: transitions.length,
              buttons: [
                ...globalThis.document.querySelectorAll(
                  '.verification-survey-actions .button',
                ),
              ].map((button) => {
                const style = globalThis.getComputedStyle(button);
                let opacity = 1;
                for (
                  let node = button;
                  node !== null;
                  node = node.parentElement
                )
                  opacity *= Number(globalThis.getComputedStyle(node).opacity);
                return {
                  background: style.backgroundColor,
                  colour: style.color,
                  font: `${style.fontSize}/${style.lineHeight} ${style.fontWeight}`,
                  shadow: style.boxShadow,
                  height: button.getBoundingClientRect().height,
                  opacity,
                };
              }),
            };
            for (const transition of transitions) transition.play();
          });
          observer.observe(form, {
            attributes: true,
            attributeFilter: ['data-survey-state'],
          });
        });
        // A programmatic click, so the pointer's own hover and press do not
        // touch Skip alone.
        await page
          .locator('[data-survey-skip]')
          .evaluate((skip) => skip.click());
        await page.getByText(surveyCopy.skipped).waitFor();
        const midFade = await page.evaluate(() => globalThis.midFade);
        assert.ok(midFade.transitions > 0);
        const [midSave, midSkip] = midFade.buttons;
        assert.ok(
          midSave.opacity > 0 && midSave.opacity < 1,
          `mid-fade opacity ${midSave.opacity}`,
        );
        assert.deepEqual(midSkip, midSave, `${width} ${theme} mid-fade`);
      } finally {
        await context.close();
      }
    }
  }
});

test('saving or skipping cross-fades the questions out over --duration-fast and the result in over --duration-base, once, without a page load', async () => {
  for (const [response, text, icon] of [
    [savedResponse, surveyCopy.saved, 'check-circle'],
    [skippedResponse, surveyCopy.skipped, 'check'],
  ])
    for (const motion of [true, false]) {
      const { context, page } = await openVerify({ motion, survey: response });
      const navigations = [];
      page.on('framenavigated', (frame) => navigations.push(frame.url()));
      try {
        await page.evaluate(() => {
          globalThis.surveyMotion = [];
          const form = globalThis.document.querySelector('[data-survey-form]');
          new globalThis.MutationObserver(() => {
            globalThis.surveyMotion.push({
              state: form.dataset.surveyState,
              transitions: globalThis.document
                .getAnimations()
                .filter(
                  (animation) => animation instanceof globalThis.CSSTransition,
                )
                .map((animation) => ({
                  target: animation.effect.target.className,
                  property: animation.transitionProperty,
                  duration: animation.effect.getComputedTiming().duration,
                })),
            });
          }).observe(form, {
            attributes: true,
            attributeFilter: ['data-survey-state'],
          });
        });
        await page
          .locator(
            response === savedResponse
              ? 'input[value="ai"]'
              : 'input[value="weekly"]',
          )
          .check();
        await page
          .locator(
            response === savedResponse
              ? '[data-survey-form] button[type="submit"]'
              : '[data-survey-skip]',
          )
          .click();
        await page.getByText(text).waitFor();
        await page.waitForTimeout(400);
        const states = (await page.evaluate(() => globalThis.surveyMotion)).map(
          (entry) => entry.state,
        );
        assert.deepEqual(
          states.filter((state) => state !== ''),
          motion ? ['leaving', response.body.status] : [response.body.status],
        );
        // The questions are gone for good, and the result is the route's.
        assert.equal(
          await page.locator('[data-survey-fields]').first().isVisible(),
          false,
        );
        assert.equal(
          await page.locator('.verification-survey-actions').isVisible(),
          false,
        );
        assert.equal(
          await page.locator('[data-survey-status]').textContent(),
          text,
        );
        const shownIcon = await page.evaluate(() =>
          [...globalThis.document.querySelectorAll('[data-survey-result] svg')]
            .filter(
              (svg) => globalThis.getComputedStyle(svg).display !== 'none',
            )
            .map((svg) => svg.getAttribute('class')),
        );
        assert.equal(shownIcon.length, 1);
        assert.match(shownIcon[0], new RegExp(`icon--${icon}(?:\\s|$)`, 'u'));
        // Focus moves to the result, which is announced once.
        assert.equal(
          await page.evaluate(() =>
            globalThis.document.activeElement.hasAttribute(
              'data-survey-result',
            ),
          ),
          true,
        );
        assert.equal(
          await page.locator('[aria-live]').filter({ hasText: text }).count(),
          1,
        );
        assert.equal(navigations.length, 0);
        const resultMotion = await page.evaluate(() => {
          const style = globalThis.getComputedStyle(
            globalThis.document.querySelector('[data-survey-result]'),
          );
          const fields = globalThis.getComputedStyle(
            globalThis.document.querySelector('[data-survey-fields]'),
          );
          return [
            `${style.transitionProperty} ${style.transitionDuration}`,
            `${fields.transitionProperty} ${fields.transitionDuration}`,
          ];
        });
        assert.deepEqual(
          resultMotion,
          motion ? ['opacity 0.2s', 'opacity 0.15s'] : ['all 0s', 'none 0.15s'],
        );
        // Nothing time-based is left running (the cards' scroll-driven
        // reveals are on view timelines, which never finish).
        assert.equal(
          await page.evaluate(
            () =>
              globalThis.document
                .getAnimations()
                .filter(
                  (animation) =>
                    animation.timeline instanceof globalThis.DocumentTimeline,
                ).length,
          ),
          0,
        );
      } finally {
        await context.close();
      }
    }
});

test('chips and segmented options take the canvas states: rest, hover, selected and keyboard focus, with --duration-fast transitions', async () => {
  for (const theme of designThemes) {
    for (const motion of [true, false]) {
      const { context, page } = await openVerify({ theme, motion });
      try {
        const tokens = await page.evaluate(() => {
          const probe = globalThis.document.createElement('div');
          globalThis.document.body.append(probe);
          const read = (property, value) => {
            probe.style[property] = value;
            return globalThis.getComputedStyle(probe)[property];
          };
          const values = {
            surface: read('backgroundColor', 'var(--surface)'),
            ink: read('backgroundColor', 'var(--ink)'),
            paper: read('color', 'var(--paper)'),
            ink600: read('color', 'var(--ink-600)'),
            inkText: read('color', 'var(--ink)'),
            wash: read('backgroundColor', 'var(--wash)'),
            coral: read('outlineColor', 'var(--coral)'),
            chipRest: read('boxShadow', 'var(--inset-line), var(--edge)'),
            chipHover: read('boxShadow', 'var(--inset-strong), var(--edge)'),
            segmentOn: read('boxShadow', 'var(--shadow-1), var(--edge)'),
          };
          probe.remove();
          return values;
        });
        const read = (selector) =>
          page.locator(selector).evaluate((element) => {
            const style = globalThis.getComputedStyle(element);
            return {
              background: style.backgroundColor,
              colour: style.color,
              shadow: style.boxShadow,
              weight: style.fontWeight,
              padding: style.paddingLeft,
              outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} ${style.outlineOffset}`,
              check: globalThis.getComputedStyle(element.querySelector('svg'))
                .display,
              transition: `${style.transitionProperty} ${style.transitionDuration}`,
            };
          });
        const chip = 'input[value="ai"] + .verification-chip';
        const segment = 'input[value="monthly"] + .verification-segment';
        const chipRest = await read(chip);
        assert.equal(chipRest.background, tokens.surface);
        assert.equal(chipRest.colour, tokens.inkText);
        assert.equal(chipRest.shadow, tokens.chipRest);
        assert.equal(chipRest.check, 'none');
        assert.match(
          chipRest.transition,
          motion ? /^background-color, box-shadow, color 0\.15s$/u : /^none /u,
        );
        // The native input lies over the chip and takes the pointer.
        await page.locator('input[value="ai"]').hover();
        await page.waitForTimeout(300);
        assert.equal((await read(chip)).shadow, tokens.chipHover);
        await page.locator('input[value="ai"]').check();
        await page.mouse.move(0, 0);
        await page.waitForTimeout(300);
        const chipOn = await read(chip);
        assert.equal(chipOn.background, tokens.ink);
        assert.equal(chipOn.colour, tokens.paper);
        assert.equal(chipOn.weight, '600');
        assert.equal(chipOn.padding, '12px');
        assert.equal(chipOn.check, 'block');
        const segmentRest = await read(segment);
        assert.equal(segmentRest.colour, tokens.ink600);
        assert.equal(segmentRest.background, 'rgba(0, 0, 0, 0)');
        await page.locator('input[value="monthly"]').check();
        await page.waitForTimeout(300);
        const segmentOn = await read(segment);
        assert.equal(segmentOn.background, tokens.surface);
        assert.equal(segmentOn.colour, tokens.inkText);
        assert.equal(segmentOn.shadow, tokens.segmentOn);
        assert.equal(segmentOn.check, 'block');
        assert.equal(
          await page
            .locator('.verification-segments')
            .evaluate(
              (element) => globalThis.getComputedStyle(element).backgroundColor,
            ),
          tokens.wash,
        );
        // Keyboard focus draws the coral ring on the drawn shape: 2px off a
        // chip, flush on a segment inside its track.
        await page.locator('input[value="ai"]').focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        assert.equal(
          (await read(chip)).outline,
          `solid 2px ${tokens.coral} 2px`,
        );
        await page.locator('input[value="monthly"]').focus();
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowRight');
        assert.equal(
          (await read(segment)).outline,
          `solid 2px ${tokens.coral} 0px`,
        );
        // Single choice: arrows move the selection like any radio group.
        assert.equal(
          await page
            .locator('input[name="shopping_frequency"]:checked')
            .count(),
          1,
        );
        // Every chip and segment is a 44px target at small widths.
      } finally {
        await context.close();
      }
    }
  }
  const small = await openVerify({ width: 320 });
  try {
    const heights = await small.page.evaluate(() =>
      [
        ...globalThis.document.querySelectorAll(
          '.verification-chip, .verification-segment',
        ),
      ].map((element) => element.getBoundingClientRect().height),
    );
    assert.ok(
      heights.every((height) => height >= 44),
      heights.join(' '),
    );
  } finally {
    await small.context.close();
  }
});

test('the success entrance: tile and check, heading and line, wave badge, then the referral card, within 600ms; text and controls at full opacity from first paint', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openVerify({
      width,
      motion: true,
      frozen: true,
    });
    try {
      const entrance = await page.evaluate(() => {
        const { document, getComputedStyle } = globalThis;
        for (const animation of document.getAnimations()) {
          if (!(animation.timeline instanceof globalThis.DocumentTimeline))
            continue;
          animation.pause();
          animation.currentTime = 0;
        }
        const opacity = (element) => {
          let value = 1;
          for (let node = element; node !== null; node = node.parentElement)
            value *= Number(getComputedStyle(node).opacity);
          return value;
        };
        const entering = [...document.querySelectorAll('[data-enter]')].map(
          (element) => {
            const [animation] = element.getAnimations();
            return {
              what: element.matches('.verification-tile')
                ? 'tile'
                : element.matches('h1')
                  ? 'heading'
                  : element.matches('p')
                    ? 'line'
                    : element.matches('[data-access-wave]')
                      ? 'badge'
                      : element.matches('[data-referral-card]')
                        ? 'referral'
                        : element.tagName,
              kind: element.getAttribute('data-enter'),
              index: getComputedStyle(element)
                .getPropertyValue('--enter-index')
                .trim(),
              name: animation?.animationName,
              end: Math.round(animation.effect.getComputedTiming().endTime),
              opacity: opacity(element),
            };
          },
        );
        const check = document.querySelector('.verification-check path');
        const [draw] = check.getAnimations();
        const fills = document.querySelectorAll('.verification-meter__fill');
        return {
          entering,
          check: {
            name: draw.animationName,
            end: Math.round(draw.effect.getComputedTiming().endTime),
            pathLength: check.getAttribute('pathLength'),
            offset: getComputedStyle(check).strokeDashoffset,
            keyframes: draw.effect
              .getKeyframes()
              .map((keyframe) => keyframe.strokeDashoffset ?? null),
          },
          fillEnds: [...fills].map((fill) =>
            Math.round(
              fill.getAnimations()[0].effect.getComputedTiming().endTime,
            ),
          ),
          controls: [
            ...document.querySelectorAll(
              '.verification-hero a, .verification-hero button, [data-referral-card] a, [data-referral-card] button',
            ),
          ].map(opacity),
          text: [
            ...document.querySelectorAll(
              '.verification-hero h1, .verification-hero p, [data-access-wave], [data-referral-card] h2, [data-meter-text], .verification-linkbox',
            ),
          ].map(opacity),
          survey: document
            .querySelector('.verification-survey-card')
            .hasAttribute('data-reveal'),
          status: document
            .querySelector('.verification-status')
            .hasAttribute('data-reveal'),
          reveals: document.querySelectorAll('[data-reveal]').length,
        };
      });
      assert.deepEqual(
        entrance.entering.map(({ what, kind, index, name }) => [
          what,
          kind,
          index,
          name,
        ]),
        [
          ['tile', '', '0', 'motion-enter'],
          ['heading', 'shift', '1', 'motion-enter-shift'],
          ['line', 'shift', '1', 'motion-enter-shift'],
          ['badge', 'shift', '2', 'motion-enter-shift'],
          ['referral', 'shift', '3', 'motion-enter-shift'],
        ],
      );
      assert.ok(
        entrance.entering.every(({ end }) => end <= 600),
        JSON.stringify(entrance.entering),
      );
      assert.equal(Math.max(...entrance.entering.map(({ end }) => end)), 580);
      // Only the tile fades; everything readable or usable is opaque.
      assert.equal(entrance.entering[0].opacity, 0);
      assert.ok(
        entrance.entering.slice(1).every(({ opacity }) => opacity === 1),
      );
      assert.ok(
        entrance.controls.length > 0 &&
          entrance.controls.every((value) => value === 1),
      );
      assert.ok(entrance.text.every((value) => value === 1));
      // The check draws in, on its own path length, within the entrance.
      assert.equal(entrance.check.name, 'verification-check-draw');
      assert.equal(entrance.check.pathLength, '1');
      assert.equal(Number.parseFloat(entrance.check.offset), 1);
      assert.ok(entrance.check.end <= 600);
      // The meter fills with the referral card, by 580ms.
      assert.ok(entrance.fillEnds.every((end) => end === 580));
      // Named rewrite (founder-authorised 2026-12-01, D-109): design rule 5
      // removes the scroll reveals, so neither card carries data-reveal and
      // the page renders none.
      assert.equal(entrance.survey, false);
      assert.equal(entrance.status, false);
      assert.equal(entrance.reveals, 0);
    } finally {
      await context.close();
    }
  }
});

// Named rewrite (founder-authorised 2026-12-01, D-109): the cards no longer
// reveal on scroll (design rule 5), so each is selected by name, must exist
// without data-reveal, and is checked at rest at both points.
test('the survey and status cards are at rest at 70% of the viewport height and at the page end, with no data-reveal, at every design width', async () => {
  for (const width of designWidths) {
    for (const theme of designThemes) {
      const { context, page } = await openVerify({
        width,
        theme,
        motion: true,
      });
      try {
        const issues = await page.evaluate(async () => {
          const { document, getComputedStyle } = globalThis;
          const frame = () =>
            new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
          const problems = [];
          const cards = [
            '.verification-survey-card',
            '.verification-status',
          ].map((selector) => [selector, document.querySelector(selector)]);
          const atRest = (selector, element, where) => {
            const style = getComputedStyle(element);
            if (
              style.opacity !== '1' ||
              !['none', '0px', '0px 0px'].includes(style.translate) ||
              !['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(style.transform)
            )
              problems.push(
                `${selector} ${where}: ${style.opacity} ${style.translate} ${style.transform}`,
              );
          };
          for (const [selector, element] of cards) {
            if (element === null) {
              problems.push(`${selector} is missing`);
              continue;
            }
            if (element.hasAttribute('data-reveal'))
              problems.push(`${selector} carries data-reveal`);
            const top =
              element.getBoundingClientRect().top + globalThis.scrollY;
            globalThis.scrollTo({
              top: Math.max(0, top - globalThis.innerHeight * 0.7),
              behavior: 'instant',
            });
            await frame();
            await frame();
            atRest(selector, element, 'at 70%');
          }
          globalThis.scrollTo({
            top: document.documentElement.scrollHeight,
            behavior: 'instant',
          });
          await frame();
          await frame();
          for (const [selector, element] of cards)
            if (element !== null) atRest(selector, element, 'at the end');
          return problems;
        });
        assert.deepEqual(issues, [], `${width} ${theme}`);
      } finally {
        await context.close();
      }
    }
  }
});

test('focus is never mid-motion: a keyboard walk through the success page during its entrance and reveals', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openVerify({
      width,
      motion: true,
      share: true,
      frozen: false,
    });
    try {
      const issues = [];
      for (let step = 0; step < 40; step += 1) {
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

test('under reduced motion nothing moves, and without scroll-driven animations or with animations off every element is at rest', async () => {
  const rest = (page) =>
    page.evaluate(() => {
      const { document, getComputedStyle } = globalThis;
      return [
        ...document.querySelectorAll(
          '[data-enter], [data-reveal], .verification-meter__fill, .verification-check path',
        ),
      ]
        .map((element) => {
          const style = getComputedStyle(element);
          return {
            what:
              String(element.className.baseVal ?? element.className) ||
              element.tagName,
            opacity: style.opacity,
            translate: style.translate,
            transform: style.transform,
            dash: style.strokeDashoffset,
          };
        })
        .filter(
          ({ opacity, translate, transform, dash }) =>
            opacity !== '1' ||
            !['none', '0px', '0px 0px'].includes(translate) ||
            !['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(transform) ||
            !['0px', '0'].includes(dash),
        );
    });
  for (const width of [1440, 390]) {
    const reduced = await openVerify({ width });
    try {
      assert.equal(
        await reduced.page.evaluate(
          () => globalThis.document.getAnimations().length,
        ),
        0,
      );
      assert.deepEqual(await rest(reduced.page), []);
      assert.equal(
        await reduced.page.evaluate(() =>
          [...globalThis.document.querySelectorAll('*')].some(
            (element) =>
              globalThis.getComputedStyle(element).animationTimeline !== 'auto',
          ),
        ),
        false,
      );
    } finally {
      await reduced.context.close();
    }
    const unsupported = await openVerify({
      width,
      motion: true,
      supported: false,
    });
    try {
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
    const off = await openVerify({ width, motion: true, frozen: true });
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

test('the invalid card asks for a new link in the card: the button waits for JavaScript, the route answers in place, and an error says so', async () => {
  // Without JavaScript the security check cannot run: the button is
  // disabled and the notice says why (founder decision 2026-11-10).
  const noScript = await openVerify({
    state: 'invalid',
    javaScriptEnabled: false,
  });
  try {
    assert.equal(
      await noScript.page.locator('[data-resend-submit]').isDisabled(),
      true,
    );
    // Read by selector: Playwright's text engine skips <noscript>.
    const notice = noScript.page.locator('noscript .verification-notice');
    assert.equal(await notice.isVisible(), true);
    assert.equal(
      (await notice.textContent()).trim(),
      verificationCopy.resend.javaScriptRequired,
    );
    assert.equal(
      await noScript.page
        .locator('form[data-resend-form]')
        .getAttribute('action'),
      '/api/resend-verification',
    );
    assert.equal(
      await noScript.page
        .locator('form[data-resend-form]')
        .getAttribute('method'),
      'post',
    );
  } finally {
    await noScript.context.close();
  }

  // With JavaScript the request posts the form's own fields to the
  // unchanged route and shows its message, the same for any address.
  const rendered = [];
  for (const address of ['known@example.test', 'unknown@example.test']) {
    const { context, page } = await openVerify({
      state: 'invalid',
      resend: acceptedResponse,
    });
    const posts = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/resend-verification')
        posts.push({
          method: request.method(),
          body: request.postData() ?? '',
        });
    });
    const navigations = [];
    page.on('framenavigated', (frame) => navigations.push(frame.url()));
    try {
      assert.equal(
        await page.locator('[data-resend-submit]').isDisabled(),
        false,
      );
      assert.equal(
        await page
          .getByText(verificationCopy.resend.javaScriptRequired)
          .isVisible(),
        false,
      );
      await page.locator('#resend-email').fill(address);
      await page.locator('[data-resend-submit]').click();
      await page.locator('[data-resend-result="success"]').waitFor();
      assert.equal(posts.length, 1);
      assert.equal(posts[0].method, 'POST');
      assert.ok(
        posts[0].body.includes(`name="email"\r\n\r\n${address}\r\n`),
        posts[0].body,
      );
      assert.equal(navigations.length, 0);
      assert.equal(
        await page.locator('[data-resend-status]').textContent(),
        resendVerificationCopy.accepted,
      );
      rendered.push(
        await page
          .locator('[data-resend-result]')
          .evaluate((element) => element.outerHTML),
      );
      assert.equal(
        await page.locator('[data-resend-submit]').isDisabled(),
        false,
      );
    } finally {
      await context.close();
    }
  }
  assert.equal(rendered[0], rendered[1]);

  // The real route, unmocked: with no security-check token it answers with
  // its challenge failure, which the card shows as an error notice.
  const { context, page } = await openVerify({ state: 'invalid' });
  try {
    await page.locator('#resend-email').fill('nobody@example.test');
    await page.locator('[data-resend-submit]').click();
    await page.locator('[data-resend-result="error"]').waitFor();
    assert.equal(
      await page.locator('[data-resend-status]').textContent(),
      resendVerificationCopy.challengeFailed,
    );
    const notice = await page
      .locator('[data-resend-result]')
      .evaluate((element) => ({
        shadow: globalThis.getComputedStyle(element).boxShadow,
        icon: [...element.querySelectorAll('svg')]
          .filter((svg) => globalThis.getComputedStyle(svg).display !== 'none')
          .map((svg) => svg.getAttribute('class')),
      }));
    assert.match(notice.shadow, /inset/u);
    assert.equal(notice.icon.length, 1);
    assert.match(notice.icon[0], /icon--alert-circle/u);
    // A failed request leaves the stated network message, never a vendor body.
    await page.route('**/api/resend-verification', (route) => route.abort());
    await page.locator('[data-resend-submit]').click();
    await page.waitForFunction(
      (message) =>
        globalThis.document.querySelector('[data-resend-status]')
          .textContent === message,
      resendVerificationCopy.unavailable,
    );
  } finally {
    await context.close();
  }
});

test('/verify stays in the enforced layout-check set, and every state passes the layout checks at every design width in both themes', async () => {
  assert.ok(enforcedPages.includes('/verify'));
  const issues = [];
  for (const width of designWidths)
    for (const theme of designThemes)
      for (const [state, options] of Object.entries(stateOptions)) {
        const { context, page } = await openVerify({
          ...options,
          width,
          theme,
          share: width < 1024,
        });
        try {
          await enterState(page, state);
          const found = await checkPageLayout(page);
          issues.push(
            ...found.map((issue) => `${state} ${width} ${theme}: ${issue}`),
          );
        } finally {
          await context.close();
        }
      }
  assert.deepEqual(issues, []);
});

async function axeViolations(page) {
  await entranceEnded(page);
  // Evaluated rather than added as a script tag, so it also runs where the
  // page itself has JavaScript disabled.
  await page.evaluate(axe.source);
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

test('every /verify state passes WCAG axe in both themes, at rest and once the motion is over', async () => {
  const issues = [];
  for (const width of [1440, 390])
    for (const theme of designThemes)
      for (const motion of [false, true])
        for (const [state, options] of Object.entries(stateOptions)) {
          // axe needs the page's own timers, which do not run with
          // JavaScript disabled. The no-JavaScript card is read on a page
          // with JavaScript, with its <noscript> content in place and the
          // button disabled, exactly as a browser without it parses them.
          const noScript = state === 'invalid-nojs';
          const { context, page } = await openVerify({
            ...options,
            javaScriptEnabled: true,
            width,
            theme,
            motion,
            share: width < 1024,
          });
          try {
            await enterState(page, state);
            if (noScript)
              await page.evaluate(() => {
                const { document } = globalThis;
                const element = document.querySelector('noscript');
                const parsed = document.createElement('template');
                parsed.innerHTML = element.textContent;
                element.replaceWith(parsed.content);
                document.querySelector('[data-resend-submit]').disabled = true;
              });
            if (motion) await page.waitForTimeout(400);
            const found = await axeViolations(page);
            issues.push(
              ...found.map(
                (id) =>
                  `${state} ${width} ${theme}${motion ? ' motion' : ''}: ${id}`,
              ),
            );
          } finally {
            await context.close();
          }
        }
  assert.deepEqual(issues, []);
});

test('the page loads nothing off-origin beyond the existing Turnstile script, sets no cookie and writes no storage', async () => {
  for (const state of ['success', 'invalid']) {
    const { context, page } = await openVerify({
      state,
      motion: true,
      share: true,
      clipboard: 'ok',
    });
    const hosts = new Set();
    page.on('request', (request) => hosts.add(new URL(request.url()).host));
    try {
      await page.reload();
      await page.evaluate(() => globalThis.document.fonts.ready);
      if (state === 'success') {
        await page.locator('[data-copy-referral]').click();
        await page.locator('.verification-native-share').click();
      }
      const allowed = new Set([
        new URL(origin).host,
        'challenges.cloudflare.com',
      ]);
      assert.deepEqual(
        [...hosts].filter((host) => !allowed.has(host)),
        [],
      );
      if (state === 'success')
        assert.equal(hosts.has('challenges.cloudflare.com'), false);
      assert.deepEqual(await context.cookies(), []);
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.localStorage.length + globalThis.sessionStorage.length,
        ),
        0,
      );
    } finally {
      await context.close();
    }
  }
});

test('the real save path stores the answers and the success page never shows another subscriber, with no survey after it is answered', async () => {
  const { token, subscriberId } = fixture.subscribers.saved;
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.abort(),
  );
  const page = await context.newPage();
  try {
    await page.goto(`${origin}/verify?token=${encodeURIComponent(token)}`);
    await page.locator('.verification-confirm button').click();
    await page.locator('.verification-success').waitFor();
    await page.locator('input[value="game_keys"]').check();
    await page.locator('input[value="rarely"]').check();
    await page.locator('[data-survey-form] button[type="submit"]').click();
    await page.getByText(surveyCopy.saved).waitFor();
    const stored = await fixture.database.query(
      'SELECT answers FROM survey_response WHERE subscriber_id=$1',
      [subscriberId],
    );
    assert.deepEqual(stored.rows[0].answers, {
      category_preference: ['game_keys'],
      shopping_frequency: 'rarely',
    });
    const replay = await successHtml(token);
    assert.doesNotMatch(replay, /<form[^>]*data-survey-form/u);
    assert.doesNotMatch(replay, /verify-final-main@|verify-final-figures@/u);
  } finally {
    await context.close();
  }
});
