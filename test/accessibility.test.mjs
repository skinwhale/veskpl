import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import { signupFormCopy } from '../src/copy/join.ts';
import { securityCopy } from '../src/copy/security.ts';
import { verificationCopy } from '../src/copy/verification.ts';
import { seedMemberSession } from './helpers/member-session-fixture.ts';
import { attachPageSession } from './helpers/session-page.mjs';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';
import { testPool } from './helpers/pg-pool.ts';
import { createPool } from '../src/server/db/pool.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import {
  assertShellLayout,
  openRoute,
} from '../scripts/design/layout-checks.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { entranceEnded, motionUnderReducedMotion } from './helpers/motion.mjs';
import { sourcePagePaths } from './helpers/page-inventory.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const execFileAsync = promisify(execFile);
// E4-09 item 22 (b): the rules versions are the content directory's, latest
// last by publication date and revision; every one but the latest is
// archived.
const rulesVersionRoutes = readdirSync(
  new URL('../src/content/giveaway-rules/', import.meta.url),
)
  .filter((name) => name.endsWith('.md'))
  .map((name) => {
    const match = /-(\d{8})-r([1-9]\d*)\.md$/u.exec(name);
    assert.ok(match, name);
    return {
      route: `/giveaway/rules/${name.slice(0, -3)}`,
      date: match[1],
      revision: Number(match[2]),
    };
  })
  .sort((left, right) =>
    left.date === right.date
      ? left.revision - right.revision
      : left.date.localeCompare(right.date),
  )
  .map(({ route }) => route);
const archivedRulesRoutes = rulesVersionRoutes.slice(0, -1);
// No fixed ports: the app server gets a reserved port below the kernel's
// ephemeral range and Docker allocates the browser server's host port (see
// test/helpers/listen-port.mjs).
const browserContainer = `velskins-a11y-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
// WCAG 2.2 AA is the standard docs/design/design-spec.md#35-accessibility commits
// to. These are the axe tags that make up A and AA across 2.0, 2.1 and 2.2.
const wcag22aaTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Both palettes the token file defines. Emulating the OS colour scheme renders
// the same theme a visitor with no stored preference sees (the media-query
// path), so the gate covers what actually ships without depending on the toggle
// island having hydrated.
const themes = ['light', 'dark'];

let browser;
let browserServer;
let browserServerError;
let databaseFixture;
let app;
let browserOrigin;
let browserServerEndpoint;
let hostOrigin;

async function createDatabaseFixture() {
  const databaseName = `velskins_e605a11y_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'velskins_app';
  applicationUrl.password = applicationRolePassword;
  const admin = testPool({ connectionString: adminUrl.toString() });
  const database = testPool({ connectionString: databaseUrl.toString() });

  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await execFileAsync(
    'npx',
    ['tsx', 'src/server/db/run-migrations.ts', 'e6-05-accessibility-test'],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: databaseUrl.toString(),
        VELSKINS_APP_DB_PASSWORD: applicationRolePassword,
      },
    },
  );

  const subscriberId = randomUUID();
  await database.query(
    `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, verified_at,
        referral_code, confirmed_referrals) VALUES (
        $1, $2, $2, 'example.test', 'verified', CURRENT_TIMESTAMP,
        'AHHY23456789', 3
      )
    `,
    [subscriberId, 'dashboard-accessibility@example.test'],
  );
  const session = await seedMemberSession(applicationUrl.toString());
  await database.query(
    // E4-12: leaderboard.public's code default is off; the gate checks the
    // board, so this fixture has it on.
    "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('giveaway.visible', true, 'test:accessibility'), ('signup.enabled', true, 'test:accessibility'), ('partners.enabled', true, 'test:accessibility'), ('leaderboard.public', true, 'test:accessibility')",
  );
  const partnerDashboard = await seedPartnerDashboard(
    database,
    subscriberId,
    applicationUrl.toString(),
  );
  const signup = await seedPartnerDashboard(
    database,
    subscriberId,
    applicationUrl.toString(),
    'SEGNUP23456',
    { issueSignup: true },
  );

  return {
    applicationUrl: applicationUrl.toString(),
    database,
    partnerDashboard,
    signup,
    session,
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

// Every built page, discovered from the filesystem rather than hard-coded, so a
// page added in a later ticket is covered by this gate automatically instead of
// being silently omitted. API routes are not rendered pages, and a dynamic
// route needs parameters this gate cannot invent.
async function renderedRoutes() {
  const pagesDirectory = fileURLToPath(
    new URL('../src/pages', import.meta.url),
  );
  const entries = await readdir(pagesDirectory, {
    recursive: true,
    withFileTypes: true,
  });
  const routes = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.astro')) {
      continue;
    }
    const parent = entry.parentPath ?? entry.path;
    const relative = `${parent}/${entry.name}`
      .slice(pagesDirectory.length + 1)
      .replaceAll('\\', '/');
    if (relative.startsWith('api/') || relative.includes('[')) {
      continue;
    }
    const route = `/${relative.replace(/\.astro$/u, '').replace(/(^|\/)index$/u, '')}`;
    routes.push(route === '' ? '/' : route);
  }
  return routes.sort();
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
        `Could not start the containerized Playwright server: ${browserServerError.message}`,
        { cause: browserServerError },
      );
    }
    if (browserServer.exitCode !== null) {
      throw new Error(
        `Containerized Playwright server exited before startup.\n${output}`,
      );
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }

  throw new Error(
    `Containerized Playwright server did not start within three minutes.\n${output}`,
  );
}

// Inject axe from node_modules into the page and run it. The same runner backs
// both the real-page assertions and the planted-fixture test, so the fixture
// genuinely exercises the machinery the pages depend on. axe-core is injected
// into the test browser only; it never reaches a shipped page.
async function axeViolations(page) {
  // E11.5-11m named rewrite (founder-authorised 2026-11-08): axe reads the
  // page at rest. The hero's first-paint entrance fades its text in, and a
  // contrast read mid-fade blends that text with the background, so every
  // read waits, bounded at 2s, for the entrance to end. Where no entrance
  // runs, this returns at once.
  await entranceEnded(page);
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(
    async (tags) =>
      (
        await globalThis.axe.run(globalThis.document, {
          resultTypes: ['violations'],
          runOnly: { type: 'tag', values: tags },
        })
      ).violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        nodes: violation.nodes.map((node) => node.target.join(' ')),
      })),
    wcag22aaTags,
  );
}

before(async () => {
  await ensureAppBuild();
  databaseFixture = await createDatabaseFixture();
  app = await startAppServer({
    label: 'Accessibility test',
    env: () => ({
      ADMIN_CREDENTIAL: 'accessibility-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseFixture.applicationUrl,
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'accessibility-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'accessibility-referral-secret',
      RESEND_API_KEY: 'accessibility-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    }),
  });
  hostOrigin = `http://127.0.0.1:${app.port}`;
  browserOrigin = `http://host.docker.internal:${app.port}`;
  const signedIn = await globalThis.fetch(`${hostOrigin}/me`, {
    headers: { Cookie: databaseFixture.session.cookie },
  });
  const signedInBody = await signedIn.text();
  assert.ok(
    signedIn.ok && signedInBody.includes(securityCopy.signedIn),
    `session fixture did not render: ${signedIn.status}`,
  );
  await startBrowserServer();
  browser = await connectBrowser(browserServerEndpoint);
});

after(async () => {
  await browser?.close();
  if (browserServerError === undefined) {
    await execFileAsync('docker', ['rm', '--force', browserContainer]).catch(
      (error) => {
        if (!String(error.stderr).includes('No such container')) {
          throw error;
        }
      },
    );
  }
  if (browserServer !== undefined && browserServer.exitCode === null) {
    const browserServerExited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await browserServerExited;
  }
  await app?.stop();
  await databaseFixture?.dispose();
});

async function openSignedInPage(page) {
  await attachPageSession(
    page,
    browserOrigin,
    hostOrigin,
    databaseFixture.session.cookie,
  );
  await page.goto(`${browserOrigin}/me`, { waitUntil: 'load' });
}

async function openEmailStep(page) {
  const database = createPool(databaseFixture.applicationUrl);
  try {
    const member = await seedSteamMember(database, new Date());
    const { cookie } = await seedSteamSession(database, member.steam_id64);
    // A fulfilled document and its assets need the same browser origin.
    await page.route(`${browserOrigin}/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = await request.allHeaders();
      if (url.pathname === '/' || url.pathname === '/api/signup')
        headers.cookie = cookie;
      const response = await route.fetch({ headers, maxRedirects: 0 });
      await route.fulfill({ response });
    });
  } finally {
    await database.close();
  }
  const response = await page.goto(browserOrigin);
  assert.equal(response.status(), 200);
  assert.equal(
    await page
      .locator('#join velskins-join-block')
      .getAttribute('data-join-state'),
    'signed-in-no-email',
  );
}

async function waitForJoinBlock(page) {
  await page.waitForFunction(() =>
    globalThis.customElements.get('velskins-join-block'),
  );
}

test('every built page has zero WCAG 2.2 AA violations in both themes', async () => {
  const routes = await renderedRoutes();
  // The pages built through E6-02 are present, so the gate is proving something
  // rather than passing over an empty set. This explicit inventory also fails
  // when a new route appears without joining the accessibility pass.
  assert.deepEqual(routes, [
    '/',
    '/404',
    '/500',
    '/dsr',
    '/giveaway/award',
    // E4-09 item 18 (P-049): the draw proof page.
    '/giveaway/draw',
    '/giveaway/rules',
    '/leaderboard',
    '/me',
    '/partners',
    '/partners/apply',
    '/partners/dashboard',
    '/partners/signup',
    '/privacy',
    '/terms',
    '/unsubscribe',
    '/verify',
  ]);

  for (const route of new Set([
    ...routes,
    ...(await sourcePagePaths()).routes,
  ])) {
    for (const colorScheme of themes) {
      const context = await browser.newContext({ colorScheme });
      const page = await context.newPage();
      await stubTurnstileScript(page);
      if (route === '/me') {
        await openSignedInPage(page);
      } else {
        // The built 500 page has no URL of its own (E11.5-10).
        await openRoute(page, route, browserOrigin);
      }
      if (route === '/me') {
        assert.equal(
          await page
            .getByRole('heading', { name: securityCopy.signedIn })
            .count(),
          1,
        );
        assert.equal(
          await page.locator('form[action="/auth/sign-out"]').count(),
          1,
        );
      }
      const violations = await axeViolations(page);
      assert.deepEqual(
        violations,
        [],
        `axe found WCAG 2.2 AA violations on ${route} in ${colorScheme}: ${JSON.stringify(violations)}`,
      );
      await context.close();
    }
  }
});

// GATE-3 run 1, finding G3-1-T3: the scan above sees /me with
// member.dashboard off. With the flag on, /me's leave confirmation and its
// no-e-mail and pending states are scanned too (E5-14, design spec §5).
test('/me passes WCAG 2.2 AA in its leave-confirm, no-e-mail and pending states with member.dashboard on, in both themes', async (t) => {
  const database = createPool(databaseFixture.applicationUrl);
  const owner = databaseFixture.database;
  const now = new Date();
  const verified = { id: randomUUID(), steam_id64: '76561198000913001' };
  await owner.query(
    `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
      email_domain, verified_at, referral_code)
    VALUES ($1, $2, 'verified', $3, $3, 'example.test', $4, 'AMEV23456789')`,
    [verified.id, verified.steam_id64, 'me-verified@example.test', now],
  );
  const pending = { id: randomUUID(), steam_id64: '76561198000913002' };
  await owner.query(
    `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
      email_domain, email_submitted_at)
    VALUES ($1, $2, 'pending', $3, $3, 'example.test', $4)`,
    [pending.id, pending.steam_id64, 'me-pending@example.test', now],
  );
  const noEmail = await seedSteamMember(database, now);
  const states = [
    ['/me?leave=confirm', verified, 'leave-confirm'],
    ['/me', noEmail, 'signed-in-no-email'],
    ['/me', pending, 'email-pending'],
  ];
  const sessions = new Map();
  for (const [, member] of states)
    sessions.set(
      member.id,
      (await seedSteamSession(database, member.steam_id64)).cookie,
    );
  await database.close();
  const stateOf = async (path, cookie) =>
    /data-me-state="([a-z-]+)"/u.exec(
      await (
        await globalThis.fetch(`${hostOrigin}${path}`, {
          headers: { Cookie: cookie },
        })
      ).text(),
    )?.[1];
  // The flag service caches for a few seconds: wait for each change to show.
  const setDashboard = async (enabled, expected) => {
    await owner.query(
      `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('member.dashboard', $1, 'test:accessibility')
        ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [enabled],
    );
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if ((await stateOf('/me', sessions.get(noEmail.id))) === expected) return;
      await new Promise((resolve) => globalThis.setTimeout(resolve, 100));
    }
    assert.fail(`/me did not reach ${expected}`);
  };
  t.after(() => setDashboard(false, 'unavailable'));
  await setDashboard(true, 'signed-in-no-email');

  for (const [path, member, state] of states) {
    for (const colorScheme of themes) {
      const context = await browser.newContext({ colorScheme });
      const page = await context.newPage();
      await stubTurnstileScript(page);
      await attachPageSession(
        page,
        browserOrigin,
        hostOrigin,
        sessions.get(member.id),
      );
      await page.goto(`${browserOrigin}${path}`, { waitUntil: 'load' });
      assert.equal(
        await page.locator('[data-me-state]').getAttribute('data-me-state'),
        state,
      );
      const violations = await axeViolations(page);
      assert.deepEqual(
        violations,
        [],
        `axe found WCAG 2.2 AA violations on ${path} (${state}) in ${colorScheme}: ${JSON.stringify(violations)}`,
      );
      await context.close();
    }
  }
});

test('the authenticated partner dashboard and sign-up form pass WCAG 2.2 AA in both themes', async () => {
  for (const colorScheme of themes) {
    const context = await browser.newContext({
      colorScheme,
      viewport: { width: 320, height: 800 },
    });
    try {
      const page = await context.newPage();
      await page.route(`${browserOrigin}/**`, async (route) => {
        if (new URL(route.request().url()).pathname !== '/partners/dashboard') {
          await route.fulfill({ response: await route.fetch() });
          return;
        }
        const response = await globalThis.fetch(
          hostOrigin + '/partners/dashboard',
          {
            headers: {
              Cookie: databaseFixture.partnerDashboard.session.cookie,
            },
          },
        );
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: globalThis.Buffer.from(await response.arrayBuffer()),
        });
      });
      const dashboard = await page.goto(`${browserOrigin}/partners/dashboard`);
      assert.equal(dashboard?.status(), 200);
      assert.equal(
        await page.getByRole('button', { name: 'Save settings' }).count(),
        1,
      );
      assert.deepEqual(
        await axeViolations(page),
        [],
        `partner dashboard in ${colorScheme}`,
      );
      assert.ok(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.innerWidth,
        ),
      );
      await page.goto(browserOrigin + databaseFixture.signup.signupPath);
      assert.equal(await page.locator('main form[method=post]').count(), 1);
      assert.deepEqual(
        await axeViolations(page),
        [],
        `partner sign-up in ${colorScheme}`,
      );
    } finally {
      await context.close();
    }
  }
});

test('D-064 saves with Chromium native form submission and JavaScript disabled', async () => {
  // Chromium includes Fetch Metadata for a trustworthy loopback URL. This
  // TCP relay forwards its real, unmodified requests to the built app.
  const relay = spawn(
    'docker',
    [
      'exec',
      browserContainer,
      'node',
      '-e',
      `
    const net = require('node:net');
    const port = Number(process.argv[1]);
    net.createServer((browser) => {
      const app = net.connect(port, 'host.docker.internal');
      browser.pipe(app).pipe(browser);
      app.on('error', () => browser.destroy());
      browser.on('error', () => app.destroy());
    }).listen(port, '127.0.0.1', () => process.stdout.write('ready'));
  `,
      String(app.port),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let context;
  try {
    await Promise.race([
      once(relay.stdout, 'data'),
      once(relay, 'exit').then(() => {
        throw new Error('The Chromium loopback relay exited before listening.');
      }),
    ]);
    context = await browser.newContext({
      javaScriptEnabled: false,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await context.addCookies([
      {
        name: '__Host-velskins_session',
        value: databaseFixture.partnerDashboard.session.token,
        domain: new URL(hostOrigin).hostname,
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const dashboard = `${hostOrigin}/partners/dashboard`;
    const initial = await page.goto(dashboard);
    assert.equal(initial?.headers()['referrer-policy'], 'same-origin');
    await page
      .getByRole('textbox', { name: 'Display name' })
      .fill('Native Riley');
    const show = page.getByRole('checkbox', {
      name: 'Show my display name on the partner leaderboard',
    });
    await show.press('Space');
    assert.ok(await show.isChecked());
    const [posted] = await Promise.all([
      page.waitForResponse(
        (response) => response.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Save settings' }).press('Enter'),
    ]);
    const headers = await posted.request().allHeaders();
    assert.equal(headers.origin, hostOrigin);
    assert.equal(headers['sec-fetch-site'], 'same-origin');
    assert.ok(headers.referer);
    assert.equal(new URL(headers.referer).origin, hostOrigin);
    assert.equal(new URL(headers.referer).search, '');
    assert.equal(posted.status(), 303);
    const saved = await databaseFixture.database.query(
      'SELECT display_name, show_on_leaderboard FROM partner WHERE id = $1',
      [databaseFixture.partnerDashboard.partnerId],
    );
    assert.deepEqual(saved.rows, [
      { display_name: 'Native Riley', show_on_leaderboard: true },
    ]);

    await context.clearCookies();
    await page.route('https://steamcommunity.com/openid/**', (route) =>
      route.fulfill({ status: 200, body: '' }),
    );
    const signupUrl = new URL(databaseFixture.signup.signupPath, hostOrigin);
    await page.goto(signupUrl.href);
    const signupForm = page.locator('main form[method=post]');
    const [submitted] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === signupUrl.href &&
          response.request().method() === 'POST',
      ),
      signupForm.locator('button[type=submit]').press('Enter'),
    ]);
    const signupHeaders = await submitted.request().allHeaders();
    assert.equal(submitted.status(), 303);
    assert.equal(signupHeaders.origin, 'null');
    assert.equal(signupHeaders.referer, undefined);
    const destination = new URL(submitted.headers().location);
    assert.equal(destination.origin, 'https://steamcommunity.com');
    assert.equal(destination.pathname, '/openid/login');
    const token = signupUrl.searchParams.get('t');
    assert.ok(token);
    assert.equal(destination.href.includes(token), false);
  } finally {
    await context?.close();
    relay.kill();
  }
});

test('the site shell passes the layout checks on every rendered page', async () => {
  await assertShellLayout(browser, browserOrigin, [
    ...(await renderedRoutes()),
    ...rulesVersionRoutes,
  ]);
});

test('legal pages fit mobile and desktop, and render the same for a light and a dark system setting', async () => {
  const backgrounds = new Map();
  for (const colorScheme of themes) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    for (const route of ['/terms', '/privacy']) {
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${browserOrigin}${route}`);
        const metrics = await page.evaluate(() => ({
          width: globalThis.document.documentElement.scrollWidth,
          background: globalThis.getComputedStyle(globalThis.document.body)
            .backgroundColor,
          heading: globalThis.document.querySelector('h1')?.textContent,
        }));
        assert.ok(metrics.heading, `${route} needs a visible heading`);
        assert.ok(
          metrics.width <= width,
          `${route} overflows at ${width}px in ${colorScheme}`,
        );
        if (width === 320) {
          const key = `${route}:${colorScheme}`;
          backgrounds.set(key, metrics.background);
        }
      }
    }
    await context.close();
  }
  for (const route of ['/terms', '/privacy']) {
    // The site is dark-only (ADR-010): the system setting does not change these pages.
    assert.equal(
      backgrounds.get(`${route}:light`),
      backgrounds.get(`${route}:dark`),
    );
  }
});

test('the axe gate fails on a planted violation', async () => {
  // A deliberately broken document run through the same runner the real pages
  // use: an input with no accessible name and an image with no alt text are
  // unambiguous WCAG A failures. If this stopped detecting them, a regression
  // on a real page would pass unnoticed — which is what the fixture guards.
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await context.newPage();
  await page.setContent(
    '<!doctype html><html lang="en"><head><title>Planted</title></head>' +
      '<body><main><input type="text" /><img src="data:," /></main></body></html>',
    { waitUntil: 'load' },
  );
  const violations = await axeViolations(page);
  const ids = violations.map((violation) => violation.id);
  assert.ok(
    ids.includes('label'),
    `expected the missing-label violation to be caught; saw ${JSON.stringify(ids)}`,
  );
  assert.ok(
    ids.includes('image-alt'),
    `expected the missing-alt violation to be caught; saw ${JSON.stringify(ids)}`,
  );
  await context.close();
});

test('every animation is disabled under prefers-reduced-motion', async () => {
  for (const route of await renderedRoutes()) {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await stubTurnstileScript(page);
    await page.goto(`${browserOrigin}${route}`, { waitUntil: 'load' });

    // Over every element, not only the decorative ones: with reduced motion
    // requested, nothing may still carry a live transition or animation. An
    // element animates only if its property is not "none" and some duration is
    // above zero, so the browser default (property "all", duration 0s) is not a
    // false positive, while a real animation added without a reduced-motion
    // guard would be caught here.
    const animating = await page.evaluate(() => {
      const positive = (durations) =>
        durations.split(',').some((value) => Number.parseFloat(value) > 0);
      const offenders = [];
      for (const element of globalThis.document.querySelectorAll('*')) {
        const style = globalThis.getComputedStyle(element);
        const transitions =
          style.transitionProperty !== 'none' &&
          positive(style.transitionDuration);
        const animations =
          style.animationName !== 'none' && positive(style.animationDuration);
        if (transitions || animations) {
          offenders.push(
            `${element.tagName.toLowerCase()}.${element.className || '(no class)'}`,
          );
        }
      }
      return offenders;
    });

    assert.deepEqual(
      animating,
      [],
      `elements still animate under reduced motion on ${route}: ${JSON.stringify(animating)}`,
    );
    await context.close();
  }
});

// E11.5-11i, design rule 12: with reduced motion requested nothing moves. This
// extends the assertion above, which stays as it is. That assertion cannot see
// a scroll-driven animation, whose duration computes to `auto` and reads as
// zero, so three more things must hold on every rendered route: no element
// carries a scroll-driven animation, no animation exists once the page has
// loaded, and a same-origin navigation starts no view transition.

test('under reduced motion no route has a scroll-driven animation, a live animation or a view transition', async () => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await stubTurnstileScript(context);
  // The outgoing page reports whether its navigation runs a view transition;
  // the report survives the navigation in the test browser's session storage.
  await context.addInitScript(() => {
    globalThis.addEventListener('pageswap', (event) => {
      globalThis.sessionStorage.setItem(
        'motion-test-view-transition',
        String(event.viewTransition !== null),
      );
    });
    globalThis.addEventListener('pagereveal', (event) => {
      globalThis.__viewTransition = event.viewTransition !== null;
    });
  });
  const routes = new Set([
    ...(await renderedRoutes()),
    ...(await sourcePagePaths()).routes,
  ]);
  for (const route of routes) {
    const page = await context.newPage();
    try {
      if (route === '/me') {
        await openSignedInPage(page);
      } else {
        await openRoute(page, route, browserOrigin);
        await page.waitForLoadState('load');
      }
      assert.deepEqual(
        await motionUnderReducedMotion(page),
        [],
        `motion under reduced motion on ${route}`,
      );
      // A same-origin navigation away from the route, and into the next page.
      const destination = route === '/terms' ? '/privacy' : '/terms';
      await page.evaluate(
        (href) => globalThis.location.assign(href),
        destination,
      );
      await page.waitForURL(`${browserOrigin}${destination}`);
      // pagereveal fires at the first rendering opportunity, which can come
      // after the load event.
      await page.waitForFunction(
        () => globalThis.__viewTransition !== undefined,
      );
      assert.deepEqual(
        await page.evaluate(() => ({
          leaving: globalThis.sessionStorage.getItem(
            'motion-test-view-transition',
          ),
          arriving: globalThis.__viewTransition,
        })),
        { leaving: 'false', arriving: false },
        `view transition leaving ${route}`,
      );
    } finally {
      await page.close();
    }
  }
  await context.close();
});

test('the extended reduced-motion check fails on a planted unguarded scroll-driven animation', async () => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.setContent(
    '<!doctype html><html lang="en"><head><title>Planted</title><style>' +
      '@keyframes planted-reveal { from { opacity: 0; } }' +
      '.planted { animation-name: planted-reveal; animation-duration: auto;' +
      ' animation-fill-mode: backwards; animation-timeline: view(); }' +
      '</style></head><body><main><div style="height: 2000px"></div>' +
      '<p class="planted">Planted</p></main></body></html>',
    { waitUntil: 'load' },
  );
  const issues = await motionUnderReducedMotion(page);
  assert.ok(
    issues.includes('scroll-driven animation on p.planted'),
    JSON.stringify(issues),
  );
  assert.ok(
    issues.some((issue) => issue.startsWith('CSSAnimation planted-reveal')),
    JSON.stringify(issues),
  );
  await context.close();
});

test('tab order follows the visual reading order with no focus trap', async () => {
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin, { waitUntil: 'load' });

  const focusableSelector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'summary',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  // A positive tabindex is the one thing that divorces tab order from DOM (and
  // therefore visual) order; asserting its absence is what keeps the two equal.
  const positiveTabindex = await page.evaluate(
    () =>
      [...globalThis.document.querySelectorAll('[tabindex]')].filter(
        (element) => Number.parseInt(element.getAttribute('tabindex'), 10) > 0,
      ).length,
  );
  assert.equal(positiveTabindex, 0, 'no element uses a positive tabindex');

  const layout = await focusLayout(page, focusableSelector);
  assert.ok(layout.length >= 4, 'the page has the expected focusable controls');
  // Given no positive tabindex, tab order equals DOM order, so proving DOM
  // order equals the visual reading order proves tab order matches it.
  assert.deepEqual(
    visualReadingOrder(layout),
    layout.map((_, index) => index),
    'DOM order matches the visual reading order',
  );

  // Walk the whole page by keyboard and record the order focus actually visits.
  await page.evaluate(() => globalThis.document.body.focus());
  const visited = [];
  for (let step = 0; step < layout.length; step += 1) {
    await page.keyboard.press('Tab');
    visited.push(
      await page.evaluate(() =>
        globalThis.document.activeElement?.getAttribute('data-a11y-order'),
      ),
    );
  }
  assert.deepEqual(
    visited,
    layout.map((_, index) => String(index)),
    'focus visits every control in DOM order',
  );

  // No trap: tabbing past the last control does not stay stuck on it. Without
  // browser chrome focus wraps to the first control, so the invariant is simply
  // that focus leaves the final element.
  await page.keyboard.press('Tab');
  const afterLast = await page.evaluate(() =>
    globalThis.document.activeElement?.getAttribute('data-a11y-order'),
  );
  assert.notEqual(
    afterLast,
    String(layout.length - 1),
    'focus is not trapped on the last control',
  );

  await context.close();
});

// Tag every focusable in DOM order and record each one's on-screen box, plus
// the list it belongs to. A control that renders no box is not in the tab order
// and the keyboard walk never reaches it, so it is excluded: "tab order follows
// reading order" ranges over the controls that are actually tabbable.
test('the reading-order check fails on a list whose DOM order differs from its visual order', async () => {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  });
  const footer = (listStyle) =>
    `<!doctype html><html lang="en"><body><footer style="display:flex;gap:40px"><a href="/">Home</a><ul style="${listStyle}"><li><a href="/a">A</a></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul><ul><li><a href="/d">D</a></li><li><a href="/e">E</a></li></ul></footer></body></html>`;
  const selector = 'a[href]';
  try {
    // Two stacked columns side by side: read column by column, so DOM order
    // passes.
    await page.setContent(footer('margin:0'));
    let layout = await focusLayout(page, selector);
    assert.deepEqual(visualReadingOrder(layout), [0, 1, 2, 3, 4, 5]);

    // Planted: the first column renders bottom to top, so C is seen first
    // while the DOM (and tab order) visits A first. The check must fail.
    await page.setContent(
      footer('margin:0;display:flex;flex-direction:column-reverse'),
    );
    layout = await focusLayout(page, selector);
    assert.notDeepEqual(
      visualReadingOrder(layout),
      layout.map((_, index) => index),
    );
    assert.deepEqual(visualReadingOrder(layout), [0, 3, 2, 1, 4, 5]);

    // Planted: the columns are swapped visually. The check must fail.
    await page.setContent(footer('margin:0;order:2'));
    layout = await focusLayout(page, selector);
    assert.notDeepEqual(
      visualReadingOrder(layout),
      layout.map((_, index) => index),
    );

    // E11.9-11 (founder decision 2026-12-02): the two named columns of a split
    // section, side by side, with the right column's first control above the
    // left column's first. Each column is read as one block at its box.
    const split = (leftStyle, rightStyle) =>
      `<!doctype html><html lang="en"><body><section id="faq" style="display:flex;gap:40px;align-items:flex-start"><div class="faq__support" style="display:flex;flex-direction:column;padding-top:60px;${leftStyle}"><a href="/a">A</a><a href="/b">B</a></div><div class="faq__list" style="display:flex;flex-direction:column;${rightStyle}"><a href="/c">C</a><a href="/d">D</a></div></section></body></html>`;

    // Column order passes, though C sits above A.
    await page.setContent(split('', ''));
    layout = await focusLayout(page, selector);
    assert.ok(layout[2].top < layout[0].top, 'C renders above A');
    assert.deepEqual(visualReadingOrder(layout), [0, 1, 2, 3]);

    // Planted: the columns are swapped visually with order. The check must
    // fail.
    await page.setContent(split('order:2', ''));
    layout = await focusLayout(page, selector);
    assert.notDeepEqual(
      visualReadingOrder(layout),
      layout.map((_, index) => index),
    );
    assert.deepEqual(visualReadingOrder(layout), [2, 3, 0, 1]);

    // Planted: the left column renders bottom to top. The check must fail.
    await page.setContent(split('flex-direction:column-reverse', ''));
    layout = await focusLayout(page, selector);
    assert.notDeepEqual(
      visualReadingOrder(layout),
      layout.map((_, index) => index),
    );
    assert.deepEqual(visualReadingOrder(layout), [1, 0, 2, 3]);
  } finally {
    await page.close();
  }
});

// The columns of a split section (D-123, founder decision 2026-12-02). A
// control inside one is read with its column as one block at the column's box,
// as a control inside a list is read at its list's.
const splitColumns = ['#faq .faq__support', '#faq .faq__list'];

async function focusLayout(page, selector) {
  return page.evaluate(
    ({ focusable, columnSelector }) => {
      const elements = [
        ...globalThis.document.querySelectorAll(focusable),
      ].filter(
        // A link in a closed answer keeps its boxes but takes no focus.
        (element) =>
          element.getClientRects().length > 0 && element.checkVisibility(),
      );
      const lists = [];
      const columns = [];
      const indexOf = (seen, element) => {
        if (element === null) return null;
        if (!seen.includes(element)) seen.push(element);
        return seen.indexOf(element);
      };
      const boxOf = (element) => {
        if (element === null) return null;
        const box = element.getBoundingClientRect();
        return { bottom: box.bottom, left: box.left, top: box.top };
      };
      return elements.map((element, index) => {
        element.setAttribute('data-a11y-order', String(index));
        const rectangle = element.getBoundingClientRect();
        const list = element.closest('ul, ol');
        const column = element.closest(columnSelector);
        return {
          bottom: rectangle.bottom,
          column: indexOf(columns, column),
          columnBox: boxOf(column),
          left: rectangle.left,
          list: indexOf(lists, list),
          listBox: boxOf(list),
          top: rectangle.top,
        };
      });
    },
    { columnSelector: splitColumns.join(','), focusable: selector },
  );
}

// Cluster boxes into rows by vertical overlap — so two controls centred on one
// header row are one row regardless of a few pixels of height difference — then
// read each row left to right.
function rowOrder(units) {
  const rows = [];
  for (const unit of [...units].sort((a, b) => a.top - b.top)) {
    const row = rows.find(
      (candidate) => unit.top < candidate.bottom && candidate.top < unit.bottom,
    );
    if (row === undefined) {
      rows.push({ bottom: unit.bottom, top: unit.top, units: [unit] });
    } else {
      row.units.push(unit);
      row.top = Math.min(row.top, unit.top);
      row.bottom = Math.max(row.bottom, unit.bottom);
    }
  }
  return rows
    .sort((a, b) => a.top - b.top)
    .flatMap((row) => row.units.sort((a, b) => a.left - b.left));
}

// The visual reading order. Controls inside one list (a footer column, a nav
// row) are read as a single block at that list's position, and within the
// block top to bottom by the same row rule (E11.5-03, founder decision
// 2026-10-20). Controls inside one column of a split section are read the same
// way at that column's position, and within the column by the same rules, so a
// list inside it is still one block (E11.9-11, founder decision 2026-12-02).
// Every other control is read by the row rule directly.
function visualReadingOrder(layout) {
  const units = [];
  const columns = new Map();
  layout.forEach((box, index) => {
    const item = { ...box, index };
    if (box.column === null) {
      units.push(item);
      return;
    }
    let column = columns.get(box.column);
    if (column === undefined) {
      column = { ...box.columnBox, items: [] };
      columns.set(box.column, column);
      units.push(column);
    }
    column.items.push(item);
    column.bottom = Math.max(column.bottom, item.bottom);
  });
  for (const column of columns.values()) {
    column.members = listBlocks(column.items);
  }
  return flattenReading(listBlocks(units));
}

// Gather controls that share a list into one block at the list's box; every
// other unit (a control, or a column block) stands alone.
function listBlocks(units) {
  const result = [];
  const blocks = new Map();
  for (const unit of units) {
    if (unit.members !== undefined || unit.items !== undefined) {
      result.push(unit);
      continue;
    }
    if (unit.list === null) {
      result.push(unit);
      continue;
    }
    let block = blocks.get(unit.list);
    if (block === undefined) {
      block = { ...unit.listBox, members: [] };
      blocks.set(unit.list, block);
      result.push(block);
    }
    block.members.push(unit);
    block.bottom = Math.max(block.bottom, unit.bottom);
  }
  return result;
}

function flattenReading(units) {
  return rowOrder(units).flatMap((unit) =>
    unit.members === undefined ? [unit.index] : flattenReading(unit.members),
  );
}

async function tabTo(page, selector) {
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press('Tab');
    if (
      await page.evaluate(
        (target) => globalThis.document.activeElement?.matches(target),
        selector,
      )
    ) {
      return;
    }
  }
  assert.fail(`Keyboard focus never reached ${selector}`);
}

test('keyboard-only signup and verification expose errors and reach verified state', async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  await context.addInitScript(() => {
    globalThis.turnstile = {
      ready(callback) {
        callback();
      },
      render(_element, options) {
        options.callback('XXXX.DUMMY.TOKEN.XXXX');
        return 'audit-widget';
      },
      reset() {},
    };
  });
  const page = await context.newPage();
  await openEmailStep(page);
  await waitForJoinBlock(page);

  await tabTo(page, '#signup-email');
  assert.equal(
    await page.locator('#signup-email').getAttribute('aria-describedby'),
    'signup-email-error',
  );
  await tabTo(page, '#join [data-submit]');
  await page.keyboard.press('Enter');
  await page.locator('#signup-email-error:not([hidden])').waitFor();
  assert.deepEqual(await axeViolations(page), []);
  assert.equal(
    await page.locator('#signup-email').getAttribute('aria-invalid'),
    'true',
  );
  assert.equal(
    await page.locator('#signup-email-error').getAttribute('role'),
    'alert',
  );
  assert.match(
    await page.locator('main').ariaSnapshot(),
    /Enter your email address/u,
  );
  assert.equal(
    await page.evaluate(() => globalThis.document.activeElement?.id),
    'signup-email',
  );

  const email = `a11y${randomUUID().replaceAll('-', '')}@gmail.com`;
  await page.keyboard.type(email);
  await page.route('**/api/signup', (route) =>
    route.fulfill({
      status: 429,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'rate_limited',
          message: 'Too many attempts — try again in a few minutes.',
        },
      }),
    }),
  );
  await tabTo(page, '#join [data-submit]');
  await page.keyboard.press('Enter');
  await page.locator('#join [data-form-error]:not([hidden])').waitFor();
  assert.deepEqual(await axeViolations(page), []);
  assert.equal(
    await page.locator('#join [data-form-error]').getAttribute('role'),
    'alert',
  );
  assert.match(await page.locator('main').ariaSnapshot(), /Too many attempts/u);
  assert.equal(
    await page.evaluate(() =>
      globalThis.document.activeElement?.hasAttribute('data-form-error'),
    ),
    true,
    'form-level errors receive keyboard focus',
  );
  await page.unroute('**/api/signup');
  await tabTo(page, '#join [data-submit]');
  await page.keyboard.press('Enter');
  await page.locator('#join [data-success]:not([hidden])').waitFor();
  assert.equal(await page.locator('#signup-email-error').isHidden(), true);
  assert.ok(
    (await page.locator('#join [data-success]').textContent()).includes(
      signupFormCopy.successStep,
    ),
  );
  assert.equal(
    await page.evaluate(() =>
      globalThis.document.activeElement?.hasAttribute('data-success'),
    ),
    true,
    'focus moves to the status after the form is hidden',
  );

  const issued = await databaseFixture.database.query(
    `SELECT s.status, v.id AS token_id
       FROM subscriber s
       JOIN verification_token v ON v.subscriber_id = s.id
      WHERE s.email_normalised = $1 AND v.purpose = 'verify'
      ORDER BY v.created_at DESC LIMIT 1`,
    [email],
  );
  assert.equal(issued.rows.length, 1);
  assert.equal(issued.rows[0].status, 'pending');
  const token = deriveEmailToken(
    issued.rows[0].token_id,
    process.env.EMAIL_TOKEN_SECRET,
  );

  const verification = await browser.newContext({ javaScriptEnabled: false });
  t.after(() => verification.close());
  const verificationPage = await verification.newPage();
  const url = `${browserOrigin}/verify?token=${encodeURIComponent(token)}`;
  await verificationPage.goto(url);
  const confirmButton = verificationPage.locator(
    'form.verification-confirm button',
  );
  assert.equal(await confirmButton.count(), 1);
  assert.equal(await confirmButton.isVisible(), true);
  assert.equal(await confirmButton.getAttribute('type'), 'submit');
  assert.equal(await confirmButton.getAttribute('aria-label'), null);
  assert.equal(await confirmButton.getAttribute('aria-labelledby'), null);
  assert.equal(
    (await confirmButton.textContent())?.trim(),
    verificationCopy.confirm.submit,
  );
  await tabTo(verificationPage, 'form.verification-confirm button');
  await verificationPage.keyboard.press('Enter');
  await verificationPage.getByText('Your email address is verified.').waitFor();
  const verified = await databaseFixture.database.query(
    'SELECT status FROM subscriber WHERE email_normalised = $1',
    [email],
  );
  assert.equal(verified.rows[0].status, 'verified');
  assert.equal(verificationPage.url(), `${browserOrigin}/verify`);
});

function contrastRatio(first, second) {
  const channels = (color) =>
    color
      .match(/[\d.]+/gu)
      .slice(0, 3)
      .map((channel) => {
        const value = Number(channel) / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      });
  const luminance = (color) => {
    const [red, green, blue] = channels(color);
    return red * 0.2126 + green * 0.7152 + blue * 0.0722;
  };
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('the archived giveaway notice link has a 3:1 keyboard focus indicator in both themes', async () => {
  for (const archivedRoute of archivedRulesRoutes)
    for (const colorScheme of themes) {
      const context = await browser.newContext({
        colorScheme,
        reducedMotion: 'reduce',
      });
      try {
        const page = await context.newPage();
        const selector = '.rules-archived-notice a';
        await page.goto(`${browserOrigin}${archivedRoute}`);
        await tabTo(page, selector);
        const { visible, width, outline, background } = await page
          .locator(selector)
          .evaluate((link) => {
            const style = globalThis.getComputedStyle(link);
            const canvas = globalThis.document.createElement('canvas');
            const pixel = canvas.getContext('2d');
            pixel.fillStyle = globalThis.getComputedStyle(
              globalThis.document.body,
            ).backgroundColor;
            pixel.fillRect(0, 0, 1, 1);
            pixel.fillStyle = globalThis.getComputedStyle(
              link.closest('.rules-archived-notice'),
            ).backgroundColor;
            pixel.fillRect(0, 0, 1, 1);
            const [red, green, blue] = pixel.getImageData(0, 0, 1, 1).data;
            return {
              visible:
                link.matches(':focus-visible') &&
                style.outlineStyle === 'solid',
              width: style.outlineWidth,
              outline: style.outlineColor,
              background: `rgb(${red}, ${green}, ${blue})`,
            };
          });
        assert.ok(visible, colorScheme);
        assert.equal(width, '2px', colorScheme);
        const ratio = contrastRatio(outline, background);
        assert.ok(
          ratio >= 3,
          `${colorScheme} focus contrast: ${ratio.toFixed(2)}:1`,
        );
      } finally {
        await context.close();
      }
    }
});

test('signup and verification text clears AA contrast at rendered font sizes in both themes', async () => {
  for (const colorScheme of themes) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    const verification = await browser.newContext({
      colorScheme,
      javaScriptEnabled: false,
    });
    const confirmationPage = await verification.newPage();
    await stubTurnstileScript(page);
    for (const [route, selectors] of [
      [
        '/',
        [
          '#landing-title',
          '#join [data-submit]',
          '#join .signup-marketing',
          '#join-close [data-submit]',
          '#join-close .close__line',
          '#signup-email-error',
          '.site-name',
          '.footer-links a',
        ],
      ],
      [
        '/verify?token=audit',
        [
          '.verification-confirm p',
          '.verification-confirm button',
          '.site-name',
          '.footer-links a',
        ],
      ],
      [
        '/verify',
        ['.verification-invalid p', '.verification-invalid a[href="/#join"]'],
      ],
    ]) {
      const rendered =
        route === '/verify?token=audit' ? confirmationPage : page;
      if (route === '/') {
        await openEmailStep(rendered);
        await waitForJoinBlock(rendered);
        await rendered.locator('#join [data-submit]').click();
        await rendered.locator('#signup-email-error:not([hidden])').waitFor();
      } else {
        await rendered.goto(`${browserOrigin}${route}`);
      }
      let lowestRatio = Infinity;
      let lowestSelector = '';
      for (const selector of selectors) {
        const colors = await rendered
          .locator(selector)
          .first()
          .evaluate((element) => {
            const style = globalThis.getComputedStyle(element);
            // E11.5-11q (named rewrite, founder-authorised 2026-11-10): a
            // translucent background is composited over the next opaque
            // one behind it, as the browser paints it, rather than read as
            // if it were opaque.
            const layers = [];
            for (
              let parent = element;
              parent !== null;
              parent = parent.parentElement
            ) {
              const candidate =
                globalThis.getComputedStyle(parent).backgroundColor;
              if (
                candidate === 'rgba(0, 0, 0, 0)' ||
                candidate === 'transparent'
              )
                continue;
              const [red, green, blue, alpha = 1] = candidate
                .match(/[\d.]+/gu)
                .map(Number);
              layers.push({ red, green, blue, alpha });
              if (alpha === 1) break;
            }
            let background = '';
            if (layers.length > 0) {
              const painted = layers.reduceRight((under, over) => ({
                red: over.red * over.alpha + under.red * (1 - over.alpha),
                green: over.green * over.alpha + under.green * (1 - over.alpha),
                blue: over.blue * over.alpha + under.blue * (1 - over.alpha),
                alpha: 1,
              }));
              background =
                layers.at(-1).alpha === 1
                  ? `rgb(${painted.red}, ${painted.green}, ${painted.blue})`
                  : '';
            }
            return {
              background,
              color: style.color,
              fontSize: Number.parseFloat(style.fontSize),
              fontWeight: Number.parseInt(style.fontWeight, 10),
            };
          });
        assert.ok(
          colors.background,
          `${route} ${selector} has an opaque background`,
        );
        const large =
          colors.fontSize >= 24 ||
          (colors.fontSize >= 18.66 && colors.fontWeight >= 700);
        const minimum = large ? 3 : 4.5;
        const actual = contrastRatio(colors.color, colors.background);
        if (actual < lowestRatio) {
          lowestRatio = actual;
          lowestSelector = selector;
        }
        assert.ok(
          actual >= minimum,
          `${colorScheme} ${route} ${selector}: ${actual.toFixed(2)}:1 at ${colors.fontSize}px/${colors.fontWeight}, needs ${minimum}:1`,
        );
      }
      process.stdout.write(
        `# ${colorScheme} ${route}: lowest rendered text contrast ${lowestRatio.toFixed(2)}:1 (${lowestSelector})\n`,
      );
    }
    await verification.close();
    await context.close();
  }
});

// E11.5-12: the E11-03 keyboard-only journey re-run through the mobile sticky
// bar. A keyboard user tabs past the hero, the bar appears, and one step back
// (Shift+Tab) from the first control below the hero is the bar's Join button,
// because the bar follows the hero form in the document. The signup is real:
// the server validates the always-pass Turnstile token and writes the row.
// E11.5-12 (finding A1): the bar's keyboard stop exists only where the bar
// can open. At 48rem and up, and without JavaScript, Tab from the hero
// form's last control leaves the island.
test('the sticky bar is never a tab stop at 48rem and up, or without JavaScript', async () => {
  for (const [width, javaScriptEnabled] of [
    [768, true],
    [1440, true],
    [390, false],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
      javaScriptEnabled,
    });
    await context.route('https://challenges.cloudflare.com/**', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: '' }),
    );
    const page = await context.newPage();
    try {
      await openEmailStep(page);
      if (javaScriptEnabled) await waitForJoinBlock(page);
      await page.evaluate(() => {
        const controls = [
          ...globalThis.document.querySelectorAll(
            '#join velskins-join-block form input, #join velskins-join-block form button',
          ),
        ].filter(
          (control) =>
            control.type !== 'hidden' && control.closest('[hidden]') === null,
        );
        controls.at(-1).setAttribute('data-audit-last', '');
      });
      await page.focus('[data-audit-last]');
      await page.keyboard.press('Tab');
      const after = await page.evaluate(() => {
        const { document } = globalThis;
        const active = document.activeElement;
        return {
          inIsland:
            document
              .querySelector('#join velskins-join-block')
              ?.contains(active) ?? false,
          barShown: document.querySelector('[data-dock]')?.hidden === false,
        };
      });
      assert.deepEqual(
        after,
        { inIsland: false, barShown: false },
        `${width}px, JavaScript ${javaScriptEnabled ? 'on' : 'off'}`,
      );
    } finally {
      await context.close();
    }
  }
});

test('keyboard-only signup through the sticky bar exposes its error and reaches the confirmation', async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  await context.addInitScript(() => {
    globalThis.turnstile = {
      render(_element, options) {
        globalThis.setTimeout(
          () => options.callback('XXXX.DUMMY.TOKEN.XXXX'),
          0,
        );
        return 'audit-widget';
      },
      reset() {},
    };
  });
  const page = await context.newPage();
  try {
    await openEmailStep(page);
    await waitForJoinBlock(page);
    const focusState = () =>
      page.evaluate(() => {
        const { document } = globalThis;
        const active = document.activeElement;
        const bar = document.querySelector('[data-dock]');
        const form = document.querySelector('#join velskins-join-block form');
        return {
          id: active?.id ?? '',
          inBar: bar.contains(active),
          barShown: !bar.hidden,
          belowHero:
            active !== null &&
            active !== document.body &&
            !bar.contains(active) &&
            (form.compareDocumentPosition(active) &
              globalThis.Node.DOCUMENT_POSITION_FOLLOWING) !==
              0,
        };
      });
    // E11.5-12 (founder decision 2026-11-13, finding A1): the bar is in the
    // tab order right after the hero form. Tab from the hero form's last
    // control opens it with focus in its field, even with the hero in view.
    await page.locator('#signup-marketing').focus();
    await page.keyboard.press('Tab');
    let state = await focusState();
    assert.deepEqual(
      { id: state.id, inBar: state.inBar, barShown: state.barShown },
      { id: 'signup-dock-email', inBar: true, barShown: true },
      'Tab from the hero form opens the bar at its field',
    );
    await page.keyboard.press('Tab');
    assert.equal(
      await page.evaluate(() =>
        globalThis.document.activeElement?.hasAttribute('data-dock-submit'),
      ),
      true,
      'Tab moves on to the bar Join',
    );
    // Tab leaves the bar for the content after the hero, never the stop again.
    await page.keyboard.press('Tab');
    state = await focusState();
    assert.ok(state.belowHero, 'Tab from the bar moves on past it');
    // Shift+Tab from the first control after the hero reaches the bar's
    // Join, whether the scroll shows the bar or not, then its field.
    await page.keyboard.press('Shift+Tab');
    state = await focusState();
    assert.equal(
      await page.evaluate(() =>
        globalThis.document.activeElement?.hasAttribute('data-dock-submit'),
      ),
      true,
      'Shift+Tab from below the hero reaches the bar',
    );
    assert.equal(state.barShown, true, 'the bar is open while focused');
    await page.keyboard.press('Shift+Tab');
    state = await focusState();
    assert.deepEqual(
      { id: state.id, inBar: state.inBar, barShown: state.barShown },
      { id: 'signup-dock-email', inBar: true, barShown: true },
    );

    // The bar has no form of its own, so Join submits it, as built: Tab to
    // Join and press Enter with the field empty. The error is announced,
    // linked to the field, and focus returns to the field.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.locator('[data-dock-error]:not([hidden])').waitFor();
    assert.equal(
      await page.locator('[data-dock-error]').getAttribute('role'),
      'alert',
    );
    assert.equal(
      await page.locator('#signup-dock-email').getAttribute('aria-invalid'),
      'true',
    );
    assert.ok(
      (
        await page
          .locator('#signup-dock-email')
          .getAttribute('aria-describedby')
      )
        .split(' ')
        .includes('signup-dock-error'),
    );
    assert.equal(
      await page.evaluate(() => globalThis.document.activeElement?.id),
      'signup-dock-email',
    );
    assert.deepEqual(await axeViolations(page), []);

    const email = `a11ydock${randomUUID().replaceAll('-', '')}@gmail.com`;
    await page.keyboard.type(email);
    // Join, by keyboard: Tab to the button and press Enter. Tab and Enter
    // land inside one frame here, as they can for a fast keyboard user: the
    // frames queued by the Tab are held until Join is disabled in flight and
    // focus has dropped to the body, then released. The bar must stay open
    // through its own submission and show its own confirmation.
    await page.evaluate(() => {
      const held = [];
      const request = globalThis.requestAnimationFrame;
      globalThis.requestAnimationFrame = (callback) => {
        held.push(callback);
        return 0;
      };
      globalThis.releaseAuditFrames = () => {
        globalThis.requestAnimationFrame = request;
        for (const callback of held.splice(0)) request(callback);
      };
    });
    await page.keyboard.press('Tab');
    assert.equal(
      await page.evaluate(() =>
        globalThis.document.activeElement?.hasAttribute('data-dock-submit'),
      ),
      true,
    );
    await page.keyboard.press('Enter');
    await page.evaluate(() => globalThis.releaseAuditFrames());
    await page.locator('[data-dock-confirmation]:not([hidden])').waitFor();
    assert.equal(
      await page.locator('[data-dock-confirmation]').getAttribute('role'),
      'status',
    );
    assert.equal(
      await page.evaluate(() =>
        globalThis.document.activeElement?.hasAttribute('data-dock-close'),
      ),
      true,
      'focus moves into the confirmation row',
    );
    // Focus on Close interrupts the polite status, so Close carries the
    // confirmation as its description (E11.5-12 spoken pass).
    assert.equal(
      await page.evaluate(() => {
        const { document } = globalThis;
        const close = document.querySelector('[data-dock-close]');
        return close
          .getAttribute('aria-describedby')
          .split(' ')
          .map((id) => document.getElementById(id)?.textContent?.trim())
          .join(' ');
      }),
      signupFormCopy.barConfirmation,
      'Close is described by the confirmation',
    );
    assert.deepEqual(await axeViolations(page), []);
    const stored = await databaseFixture.database.query(
      'SELECT status FROM subscriber WHERE email_normalised = $1',
      [email],
    );
    assert.deepEqual(
      stored.rows.map(({ status }) => status),
      ['pending'],
    );
    // Close, by keyboard: the bar goes and focus is not lost to the body.
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () => globalThis.document.querySelector('[data-dock]').hidden,
    );
  } finally {
    await context.close();
  }
});

// E11.5-12: the E11-03 contrast check re-run at real sizes on the redesign's
// own surfaces, the midnight bands, the hero and closing banners and Products.
// Every visible text run is read where it is painted: the colours
// beneath its centre are composited from the browser's own stack at that
// point, and a translucent text colour is composited over that background.
// Colours are resolved through a canvas, so any CSS colour syntax reads.
async function paintedTextContrast(page, scopes) {
  return page.evaluate((selectors) => {
    const { document } = globalThis;
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const paint = canvas.getContext('2d', { willReadFrequently: true });
    const rgba = (color) => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = '#000';
      paint.fillStyle = color;
      paint.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = paint.getImageData(0, 0, 1, 1).data;
      // A fully transparent fill reads back as zero alpha.
      return { red, green, blue, alpha: alpha / 255 };
    };
    const over = (top, under) => ({
      red: top.red * top.alpha + under.red * (1 - top.alpha),
      green: top.green * top.alpha + under.green * (1 - top.alpha),
      blue: top.blue * top.alpha + under.blue * (1 - top.alpha),
      alpha: 1,
    });
    const luminance = ({ red, green, blue }) => {
      const channel = (value) => {
        const unit = value / 255;
        return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
      };
      return (
        channel(red) * 0.2126 + channel(green) * 0.7152 + channel(blue) * 0.0722
      );
    };
    const hidden = (element) => {
      for (let node = element; node !== null; node = node.parentElement) {
        const style = globalThis.getComputedStyle(node);
        if (
          style.clip !== 'auto' ||
          style.clipPath.startsWith('inset(50%') ||
          (node.getAttribute('aria-hidden') === 'true' && node.closest('svg'))
        )
          return true;
      }
      return false;
    };
    const results = [];
    for (const scope of selectors) {
      for (const [index, root] of [
        ...document.querySelectorAll(scope),
      ].entries()) {
        const walker = document.createTreeWalker(
          root,
          globalThis.NodeFilter.SHOW_TEXT,
        );
        for (
          let text = walker.nextNode();
          text !== null;
          text = walker.nextNode()
        ) {
          if (text.textContent.trim() === '') continue;
          const element = text.parentElement;
          if (
            !element.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            }) ||
            hidden(element)
          )
            continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          const box = [...range.getClientRects()].find(
            (rectangle) => rectangle.width > 1 && rectangle.height > 1,
          );
          if (box === undefined) continue;
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          if (
            x < 0 ||
            y < 0 ||
            x >= globalThis.innerWidth ||
            y >= globalThis.innerHeight
          )
            continue;
          const stack = document.elementsFromPoint(x, y);
          const start = stack.indexOf(element);
          // Text a scrolling track clips away is not painted at this point;
          // it is read when the track brings it into view.
          if (start < 0) continue;
          const layers = [];
          let image = null;
          for (const layer of stack.slice(start)) {
            const style = globalThis.getComputedStyle(layer);
            if (style.backgroundImage !== 'none') {
              image = layer.className || layer.tagName;
              break;
            }
            const fill = rgba(style.backgroundColor);
            if (fill.alpha === 0) continue;
            layers.push(fill);
            if (fill.alpha === 1) break;
          }
          const style = globalThis.getComputedStyle(element);
          const base = layers.at(-1);
          const background =
            base?.alpha === 1
              ? layers
                  .slice(0, -1)
                  .reduceRight((under, top) => over(top, under), base)
              : null;
          const foreground = background && over(rgba(style.color), background);
          const ratio =
            background &&
            (Math.max(luminance(foreground), luminance(background)) + 0.05) /
              (Math.min(luminance(foreground), luminance(background)) + 0.05);
          const size = Number.parseFloat(style.fontSize);
          const weight = Number.parseInt(style.fontWeight, 10);
          results.push({
            root: index,
            text: text.textContent.trim().slice(0, 40),
            scope,
            image,
            ratio,
            size,
            weight,
            minimum: size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5,
          });
        }
      }
    }
    return results;
  }, scopes);
}

test('E11.5-12: text on midnight bands and the closing form clears AA contrast at rendered sizes in both themes', async () => {
  const scopes = ['body > footer', '#join-close'];
  for (const colorScheme of themes) {
    for (const width of [390, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      await stubTurnstileScript(page);
      try {
        await page.goto(browserOrigin);
        await page.evaluate(() => globalThis.document.fonts.ready);
        const height = await page.evaluate(
          () => globalThis.document.documentElement.scrollHeight,
        );
        // Text is read where it is on screen, one viewport at a time.
        const read = new Map();
        for (let y = 0; y < height; y += 600) {
          await page.evaluate(
            (top) => globalThis.scrollTo({ top, behavior: 'instant' }),
            y,
          );
          await entranceEnded(page);
          for (const result of await paintedTextContrast(page, scopes))
            read.set(`${result.scope}#${result.root} ${result.text}`, result);
        }
        const where = `${colorScheme} ${width}px`;
        const results = [...read.values()];
        for (const scope of scopes)
          assert.ok(
            results.some((result) => result.scope === scope),
            `${where}: ${scope} text was read`,
          );
        assert.deepEqual(
          results.filter(
            (result) => result.image !== null || result.ratio === null,
          ),
          [],
          `${where}: every text run has a solid painted background`,
        );
        assert.deepEqual(
          results
            .filter((result) => result.ratio < result.minimum)
            .map(
              ({ scope, text, ratio, size, weight, minimum }) =>
                `${scope} "${text}" ${ratio.toFixed(2)}:1 at ${size}px/${weight}, needs ${minimum}:1`,
            ),
          [],
          where,
        );
        const lowest = results.reduce((low, result) =>
          result.ratio < low.ratio ? result : low,
        );
        process.stdout.write(
          `# ${where}: ${results.length} text runs, lowest ${lowest.ratio.toFixed(2)}:1 (${lowest.scope} "${lowest.text}")\n`,
        );
      } finally {
        await context.close();
      }
    }
  }
});
