import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import productsShowcase from './fixtures/products-showcase.json' with { type: 'json' };
import { landingCopy } from '../src/copy/landing.ts';
import { providerShowcaseCopy } from '../src/copy/provider-showcase.ts';
import { signupFormCopy } from '../src/copy/signup.ts';
import { Pool } from 'pg';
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
const authenticatedStatusTokenId = randomUUID();
const authenticatedStatusToken = deriveEmailToken(
  authenticatedStatusTokenId,
  process.env.EMAIL_TOKEN_SECRET,
);

// WCAG 2.2 AA is the standard docs/legal/compliance.md#6-accessibility commits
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
  const admin = new Pool({ connectionString: adminUrl.toString() });
  const database = new Pool({ connectionString: databaseUrl.toString() });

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
        referral_code, confirmed_referrals, access_window
      ) VALUES (
        $1, $2, $2, 'example.test', 'verified', CURRENT_TIMESTAMP,
        'A11Y23456789', 3, 'wave-1'
      )
    `,
    [subscriberId, 'dashboard-accessibility@example.test'],
  );
  await database.query(
    `
      INSERT INTO verification_token (
        id, subscriber_id, token_hash, purpose, expires_at
      ) VALUES ($1, $2, $3, 'status', '2099-01-01T00:00:00.000Z')
    `,
    [
      authenticatedStatusTokenId,
      subscriberId,
      createHash('sha256').update(authenticatedStatusToken).digest(),
    ],
  );
  await database.query(
    `
      INSERT INTO milestone_award (
        id, subscriber_id, tier, reward_kind, state, awarded_at
      ) VALUES
        ($1, $2, 1, 'wave_upgrade', 'settled', CURRENT_TIMESTAMP),
        ($3, $2, 1, 'discount', 'held', CURRENT_TIMESTAMP)
    `,
    [randomUUID(), subscriberId, randomUUID()],
  );
  const partnerDashboard = await seedPartnerDashboard(
    database,
    subscriberId,
    process.env.EMAIL_TOKEN_SECRET,
  );

  return {
    applicationUrl: applicationUrl.toString(),
    database,
    partnerDashboard,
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
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    }),
  });
  hostOrigin = `http://127.0.0.1:${app.port}`;
  browserOrigin = `http://host.docker.internal:${app.port}`;
  const authenticatedDashboard = await globalThis.fetch(
    `${hostOrigin}/me?t=${encodeURIComponent(authenticatedStatusToken)}`,
  );
  const authenticatedDashboardBody = await authenticatedDashboard.text();
  assert.ok(
    authenticatedDashboard.ok &&
      authenticatedDashboardBody.includes('data-member-dashboard'),
    `authenticated dashboard fixture did not render: ${authenticatedDashboard.status} ${authenticatedDashboardBody}`,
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

test('every built page has zero WCAG 2.2 AA violations in both themes', async () => {
  const routes = await renderedRoutes();
  // The pages built through E6-02 are present, so the gate is proving something
  // rather than passing over an empty set. This explicit inventory also fails
  // when a new route appears without joining the accessibility pass.
  assert.deepEqual(routes, [
    '/',
    '/404',
    '/500',
    '/about',
    '/dsr',
    '/giveaway/award',
    '/giveaway/rules',
    '/guarantee',
    '/leaderboard',
    '/legit',
    '/me',
    '/partners',
    '/partners/apply',
    '/partners/dashboard',
    // E11.7-11: the print flyer, behind the same private link.
    '/partners/dashboard/flyer',
    '/price-index',
    '/prices',
    '/privacy',
    '/privacy/storage',
    '/terms',
    // E11.8-01: answers the 404 page here, with no Trust Ledger entry
    // committed; its own page is checked on the Trust Ledger fixture site by
    // test/trust-ledger-browser.test.mjs.
    '/trust-ledger',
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
        await page.goto(
          `${browserOrigin}/me?t=${encodeURIComponent(authenticatedStatusToken)}`,
          { waitUntil: 'load' },
        );
      } else {
        // The built 500 page has no URL of its own (E11.5-10).
        await openRoute(page, route, browserOrigin);
      }
      if (route === '/me') {
        const dashboardCount = await page
          .locator('[data-member-dashboard]')
          .count();
        assert.equal(
          dashboardCount,
          1,
          `the accessibility gate must scan the authenticated dashboard; rendered: ${await page.locator('body').innerText()}`,
        );
        await page.locator('[data-copy-referral]').click();
        await page.waitForFunction(
          () =>
            globalThis.document.querySelector('[data-copy-status]')
              ?.textContent !== '',
        );
      }
      assert.equal(
        await page.locator('footer .site-footer__trademark').textContent(),
        providerShowcaseCopy.trademark,
        `trademark notice on ${route} in ${colorScheme}`,
      );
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

test('the authenticated partner dashboard and recovery form pass WCAG 2.2 AA in both themes', async () => {
  for (const colorScheme of themes) {
    const context = await browser.newContext({
      colorScheme,
      viewport: { width: 320, height: 800 },
    });
    try {
      const page = await context.newPage();
      const dashboard = await page.goto(
        `${browserOrigin}/partners/dashboard?t=${databaseFixture.partnerDashboard.token}`,
      );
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
      await page.getByRole('link', { name: 'Send me a new link' }).click();
      assert.equal(
        await page.getByRole('textbox', { name: 'Email address' }).count(),
        1,
      );
      assert.deepEqual(
        await axeViolations(page),
        [],
        `partner recovery in ${colorScheme}`,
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
    const dashboard = `${hostOrigin}/partners/dashboard?t=${databaseFixture.partnerDashboard.token}`;
    const initial = await page.goto(dashboard);
    assert.equal(initial?.headers()['referrer-policy'], 'no-referrer');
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
    assert.equal(headers.origin, 'null');
    assert.equal(headers['sec-fetch-site'], 'same-origin');
    assert.equal(headers.referer, undefined);
    assert.equal(posted.status(), 303);
    const saved = await databaseFixture.database.query(
      'SELECT display_name, show_on_leaderboard FROM partner WHERE id = $1',
      [databaseFixture.partnerDashboard.partnerId],
    );
    assert.deepEqual(saved.rows, [
      { display_name: 'Native Riley', show_on_leaderboard: true },
    ]);
  } finally {
    await context?.close();
    relay.kill();
  }
});

test('the site shell passes the layout checks on every rendered page', async () => {
  await assertShellLayout(browser, browserOrigin, [
    ...(await renderedRoutes()),
    '/giveaway/rules/VAL-GW-LAUNCH-20260925-r1',
  ]);
});

test('trust and legal pages fit mobile and desktop, and stay light for a dark system setting', async () => {
  const backgrounds = new Map();
  for (const colorScheme of themes) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    for (const route of [
      '/legit',
      '/guarantee',
      '/about',
      '/terms',
      '/privacy',
      '/privacy/storage',
    ]) {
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
  for (const route of [
    '/legit',
    '/guarantee',
    '/about',
    '/terms',
    '/privacy',
    '/privacy/storage',
  ]) {
    // No theme switch and no script there, so they stay on the light theme.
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

test('the dashboard copy control copies the bearer referral link', async () => {
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(value) {
          globalThis.__copiedReferralLink = value;
        },
      },
    });
  });
  await page.goto(
    `${browserOrigin}/me?t=${encodeURIComponent(authenticatedStatusToken)}`,
    { waitUntil: 'load' },
  );

  // E11.5-11r named rewrite (founder-authorised 2026-11-11, decision 2): the
  // link is a wrapping paragraph, read from its data-referral-url.
  const referralLink = await page
    .locator('[data-referral-link]')
    .getAttribute('data-referral-url');
  await page.locator('[data-copy-referral]').click();

  assert.equal(
    await page.evaluate(() => globalThis.__copiedReferralLink),
    referralLink,
  );
  assert.equal(
    await page.locator('[data-copy-status]').textContent(),
    'Referral link copied.',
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
        await page.goto(
          `${browserOrigin}/me?t=${encodeURIComponent(authenticatedStatusToken)}`,
          { waitUntil: 'load' },
        );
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
      const destination = route === '/legit' ? '/guarantee' : '/legit';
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

  // The theme toggle enables its button once hydrated; wait so the focus order
  // reflects the interactive page rather than a transient disabled state.
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector('valstara-theme-toggle button')
        ?.disabled === false,
  );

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
  const products = page.locator('a[interestfor="site-products-menu"]');
  const menu = page.locator('#site-products-menu');
  const cards = '#site-products-menu .site-products-menu__card';
  const groupLinks = ['#ai', '#streaming', '#creative', '#microsoft-security'];
  assert.equal(
    await page.evaluate(() =>
      globalThis.CSS.supports('selector(:interest-source)'),
    ),
    true,
    'the keyboard journey uses native interest invokers',
  );
  assert.equal(
    await menu.isVisible(),
    false,
    'the Products menu starts closed',
  );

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
  let productsStep = -2;
  for (let step = 0; step < layout.length; step += 1) {
    await page.keyboard.press('Tab');
    visited.push(
      await page.evaluate(() =>
        globalThis.document.activeElement?.getAttribute('data-a11y-order'),
      ),
    );
    if (
      await products.evaluate(
        (link) => link === link.ownerDocument.activeElement,
      )
    ) {
      await menu.waitFor({ state: 'visible' });
      const cardLayout = await focusLayout(page, cards);
      assert.equal(cardLayout.length, groupLinks.length);
      assert.deepEqual(visualReadingOrder(cardLayout), [0, 1, 2, 3]);
      for (const href of groupLinks) {
        await page.keyboard.press('Tab');
        const focused = page.locator(':focus');
        assert.equal(await focused.getAttribute('href'), href);
        assert.equal(
          await focused.evaluate((link) =>
            Boolean(link.closest('#site-products-menu:popover-open')),
          ),
          true,
        );
      }
      productsStep = step;
    } else if (step === productsStep + 1) {
      assert.equal(
        await page.locator(':focus').getAttribute('href'),
        '#guarantee',
      );
      await menu.waitFor({ state: 'hidden' });
    }
  }
  assert.ok(
    productsStep >= 0,
    'the keyboard walk reaches Products and its four cards',
  );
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

test('keyboard-only signup and verification expose errors and reach verified state', async () => {
  const context = await browser.newContext();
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
  await page.goto(browserOrigin);
  await page.evaluate(() =>
    globalThis.customElements.whenDefined('valstara-signup-form'),
  );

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
  assert.match(
    await page.locator('#join [data-success]').textContent(),
    /email/u,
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

  await page.goto(`${browserOrigin}/verify?token=${encodeURIComponent(token)}`);
  assert.match(
    await page.locator('main').ariaSnapshot(),
    /Confirm email address/u,
  );
  await tabTo(page, 'form.verification-confirm button');
  await page.keyboard.press('Enter');
  await page.getByText('Your email address is verified.').waitFor();
  const verified = await databaseFixture.database.query(
    'SELECT status FROM subscriber WHERE email_normalised = $1',
    [email],
  );
  assert.equal(verified.rows[0].status, 'verified');
  assert.match(await page.locator('main').ariaSnapshot(), /View your status/u);
  await context.close();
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
  for (const colorScheme of themes) {
    const context = await browser.newContext({
      colorScheme,
      reducedMotion: 'reduce',
    });
    try {
      const page = await context.newPage();
      const selector = '.rules-archived-notice a';
      await page.goto(
        `${browserOrigin}/giveaway/rules/VAL-GW-LAUNCH-20260925-r1`,
      );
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
              link.matches(':focus-visible') && style.outlineStyle === 'solid',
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
    await stubTurnstileScript(page);
    for (const [route, selectors] of [
      [
        '/',
        [
          '#landing-title',
          '.landing-hero__body',
          '#join [data-submit]',
          '#join .signup-marketing',
          '#join-close [data-submit]',
          '#join-close .close__note',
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
        [
          '.verification-invalid p',
          '.verification-invalid label',
          '.verification-invalid button',
        ],
      ],
    ]) {
      await page.goto(`${browserOrigin}${route}`);
      if (route === '/') {
        await page.evaluate(() =>
          globalThis.customElements.whenDefined('valstara-signup-form'),
        );
        await page.locator('#join [data-submit]').click();
        await page.locator('#signup-email-error:not([hidden])').waitFor();
      }
      let lowestRatio = Infinity;
      let lowestSelector = '';
      for (const selector of selectors) {
        const colors = await page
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
      await page.goto(browserOrigin);
      if (javaScriptEnabled)
        await page.evaluate(() =>
          globalThis.customElements.whenDefined('valstara-signup-form'),
        );
      await page.evaluate(() => {
        const controls = [
          ...globalThis.document.querySelectorAll(
            '#join valstara-signup-form form input, #join valstara-signup-form form button',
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
              .querySelector('#join valstara-signup-form')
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
    await page.goto(browserOrigin);
    await page.evaluate(() =>
      globalThis.customElements.whenDefined('valstara-signup-form'),
    );
    const focusState = () =>
      page.evaluate(() => {
        const { document } = globalThis;
        const active = document.activeElement;
        const bar = document.querySelector('[data-dock]');
        const form = document.querySelector('#join valstara-signup-form form');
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
    assert.equal(
      await page
        .locator('#join .signup-referral > summary')
        .evaluate((summary) => summary.matches(':focus-visible')),
      true,
      'Tab from marketing focuses the referral summary',
    );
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

test('E11.5-12: text on midnight bands, the price cards and the closing form clears AA contrast at rendered sizes in both themes', async () => {
  const scopes = [
    '#guarantee',
    'body > footer',
    '[data-hero-product]',
    '#products',
    '#join-close',
  ];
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
        assert.deepEqual(
          await page
            .locator('#products img')
            .evaluateAll((images) => images.map((image) => image.alt)),
          Object.values(productsShowcase).flat(),
        );
        const readProducts = new Set(
          [...read.values()]
            .filter(({ scope }) => scope === '#products')
            .map(({ text }) => text),
        );
        const productsText = [
          landingCopy.catalogue.heading,
          landingCopy.catalogue.body,
          ...Object.values(providerShowcaseCopy.groups).flatMap(
            ({ label, description }) => [label, description],
          ),
        ];
        for (const text of productsText)
          assert.ok(
            readProducts.has(text.slice(0, 40)),
            `${colorScheme} ${width}px: Products contrast read "${text}"`,
          );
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
