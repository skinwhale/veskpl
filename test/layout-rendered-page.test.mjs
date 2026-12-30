import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import {
  copyFile,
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

import axe from 'axe-core';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild, inputPaths } from '../scripts/ci/app-build.mjs';
import { checkShellLayout } from '../scripts/design/layout-checks.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;

const execFileAsync = promisify(execFile);
const browserContainer = `velskins-layout-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const contactEmail = 'support@example.test';
const permanentFooterUrls = ['/terms', '/privacy'];
// Design spec §4.14, as the copy layer gives it: the links whose targets
// exist today, in their columns (E5-01 item 4, E5-06 item 8). The giveaway is
// hidden by default, so no link names it (test/giveaway-hidden.test.mjs).
// A section anchor leads back to the landing page from every other page.
// Contact shows only while it is set.
// E5-18 item 2 (named rewrite D-265): these servers run on the registry
// defaults, where payout.figures is off, so no Fees link shows;
// test/layout-shell.test.mjs proves the on state.
function footerColumns(prefix, contact = false) {
  return [
    [['/partners', 'Partner program']],
    [
      [`${prefix}#faq`, 'FAQ'],
      ...(contact ? [[`mailto:${contactEmail}`, 'Contact']] : []),
    ],
    [
      ['/terms', 'Terms'],
      ['/privacy', 'Privacy'],
    ],
  ];
}
const footerUrls = [
  '/',
  ...footerColumns('/')
    .flat()
    .map(([href]) => href),
];
const designWidths = [320, 360, 390, 768, 1024, 1280, 1440, 1920];
// Design spec §4.1, the links whose targets exist (E5-01 item 4, E5-06 item 8;
// E5-04 named rewrite, founder-authorised 2026-12-27; E5-08 named rewrite,
// founder-authorised 2026-12-28: #referrals).
const sectionLinks = [
  ['#how-joining', 'How it works'],
  ['#referrals', 'Referrals'],
  ['/partners', 'Partners'],
  // E5-18 item 2 (named rewrite D-265): no Fees link while payout.figures
  // is off, as it is on these servers.
  ['#faq', 'FAQ'],
];
const sectionHref = (href, prefix) =>
  href.startsWith('#') ? `${prefix}${href}` : href;
const wordmarkName = 'Velskins CS2 P2P marketplace';

let app;
let contactApp;
let contactRoot;
// E4-03 ships `contact.email`, so every check with the address unset runs
// against a test copy whose `contact.email` is null.
let emptyContactRoot;
let contactOrigin;
let browser;
let browserOrigin;
let browserServerEndpoint;
let browserServer;
let browserServerError;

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
      return `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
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

before(async () => {
  await ensureAppBuild();
  // A reserved port below the kernel's ephemeral range; only a lost bind
  // race is retried (test/helpers/listen-port.mjs).
  const env = () => ({
    ADMIN_CREDENTIAL: 'layout-rendered-admin-credential-32-chars',
    ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    DATABASE_URL:
      'postgresql://unused:unused@127.0.0.1:55432/unused-layout-test',
    HOST: '0.0.0.0',
    IP_PREFIX_PEPPER: 'layout-rendered-page-prefix-pepper',
    REFERRAL_SIGNING_SECRET: 'layout-rendered-page-referral-secret',
    RESEND_API_KEY: 'layout-rendered-page-resend-key',
    RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
    RESEND_KEY_MODE: 'test',
    RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
    RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
    TURNSTILE_SECRET_KEY: 'layout-rendered-page-turnstile-secret',
  });
  const { stdout } = await execFileAsync(
    'git',
    ['ls-files', '-z', '--', ...inputPaths],
    { cwd: projectRoot },
  );
  // A built copy of the app whose config/campaign.json names `email`.
  const rootWithContactEmail = async (email) => {
    const root = await mkdtemp(join(tmpdir(), 'velskins-layout-contact-'));
    for (const path of stdout.split('\0').filter(Boolean)) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(projectRoot, path), target);
    }
    await symlink(
      join(projectRoot, 'node_modules'),
      join(root, 'node_modules'),
    );
    const configPath = join(root, 'config/campaign.json');
    const campaign = JSON.parse(await readFile(configPath, 'utf8'));
    campaign.contact.email = email;
    await writeFile(configPath, JSON.stringify(campaign));
    await execFileAsync('npm', ['run', 'build'], {
      cwd: root,
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    return root;
  };
  // One build at a time: the copies share node_modules and its caches.
  emptyContactRoot = await rootWithContactEmail(null);
  contactRoot = await rootWithContactEmail(contactEmail);
  app = await startAppServer({
    label: 'Layout rendered-page test',
    cwd: emptyContactRoot,
    env,
  });
  contactApp = await startAppServer({
    label: 'Layout configured Contact test',
    cwd: contactRoot,
    env,
  });
  contactOrigin = `http://host.docker.internal:${contactApp.port}`;
  browserOrigin = `http://host.docker.internal:${app.port}`;
  browserServerEndpoint = await startBrowserServer();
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
  await Promise.all([app?.stop(), contactApp?.stop()]);
  if (contactRoot) await rm(contactRoot, { recursive: true, force: true });
  if (emptyContactRoot)
    await rm(emptyContactRoot, { recursive: true, force: true });
});

test('the shell exposes one main landmark and a skip link as the first focusable element', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin);

  // Exactly one main, and the banner/contentinfo landmarks are present.
  assert.equal(await page.getByRole('main').count(), 1);
  assert.equal(await page.getByRole('banner').count(), 1);
  assert.equal(await page.getByRole('contentinfo').count(), 1);
  // E11.5-11b: the skip link targets #main, as the wireframe frames draw it.
  assert.equal(await page.locator('main').getAttribute('id'), 'main');

  // The very first Tab lands on the skip link, and it points at the main.
  await page.keyboard.press('Tab');
  const skipLink = page.locator('a.skip-link');
  assert.equal(
    await skipLink.evaluate((element) => element.matches(':focus')),
    true,
    'the skip link is the first focusable element',
  );
  assert.equal(await skipLink.getAttribute('href'), '#main');

  // Hidden off-screen by default, it becomes visible within the viewport once
  // focused, so a keyboard visitor can see and use it. The reveal is instant
  // (E11.5-11k); wait for the focused position before sampling the box.
  await page.waitForFunction(() => {
    const link = globalThis.document.querySelector('a.skip-link');
    return link !== null && link.getBoundingClientRect().top >= 0;
  });
  const focusedBox = await skipLink.boundingBox();
  assert.ok(
    focusedBox !== null && focusedBox.y >= 0,
    'skip link is visible on focus',
  );

  // Following it moves the document to the main content.
  await skipLink.press('Enter');
  assert.equal(new URL(page.url()).hash, '#main');

  await context.close();
});

test('the landing page ships only the JoinBlock and Comparison islands', async () => {
  const { body } = await renderLanding({
    root: emptyContactRoot,
    signedIn: true,
    // E5-18 named rewrite (D-265): the Comparison island renders only while
    // payout.figures is on.
    flags: [
      { key: 'signup.enabled', enabled: true },
      { key: 'payout.figures', enabled: true },
    ],
  });
  const hostOrigin = `http://127.0.0.1:${app.port}`;
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTurnstileScript(page);
  // The fixture fetch authenticated the HTML, so the browser stays cookie-free.
  await context.route(`${browserOrigin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/' && url.search === '') {
      return route.fulfill({ body, contentType: 'text/html; charset=utf-8' });
    }
    const response = await globalThis.fetch(
      `${hostOrigin}${url.pathname}${url.search}`,
    );
    return route.fulfill({
      status: response.status,
      contentType: response.headers.get('content-type') ?? undefined,
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  await page.goto(browserOrigin);

  // The landing page ships the JoinBlock, the first-party page-view emitter
  // (E10-01), and the Turnstile loader and initializer for the protected form.
  const scripts = await page.locator('script').evaluateAll((elements) =>
    elements.map((element) => ({
      content: element.textContent ?? '',
      src: element.getAttribute('src') ?? '',
      type: element.getAttribute('type') ?? '',
    })),
  );
  const theme = scripts.filter((script) =>
    script.content.includes(`${legacyName}-theme`),
  );
  const signupIsland = scripts.filter((script) =>
    /JoinBlock\.astro[^"']*\.js/u.test(script.src),
  );
  const comparisonIsland = scripts.filter((script) =>
    /Comparison\.astro[^"']*\.js/u.test(script.src),
  );
  const turnstileLoader = scripts.filter((script) =>
    script.src.includes('challenges.cloudflare.com/turnstile'),
  );
  const nativeWidgets = scripts.filter(
    (script) =>
      /\bconst nativeWidgets = (?:true|false);/u.test(script.content) &&
      script.content.includes('window.turnstile.render('),
  );
  const pageView = scripts.filter((script) => script.src === '/page-view.js');
  const structuredData = scripts.filter(
    (script) => script.type === 'application/ld+json',
  );

  assert.equal(theme.length, 0, 'no theme script ships');
  assert.equal(signupIsland.length, 1, 'exactly one JoinBlock island ships');
  assert.equal(
    comparisonIsland.length,
    1,
    'exactly one Comparison island ships',
  );
  assert.equal(turnstileLoader.length, 1, 'the Turnstile loader ships once');
  assert.deepEqual(
    nativeWidgets.map(
      (script) =>
        /\bconst nativeWidgets = (true|false);/u.exec(script.content)?.[1],
    ),
    ['true'],
    'one native widget initializer ships for the hero’s protected form',
  );
  assert.equal(
    pageView.length,
    1,
    'the first-party page-view emitter ships once',
  );
  assert.equal(
    structuredData.length,
    2,
    'the inert Organisation and FAQPage JSON-LD blocks ship',
  );
  assert.deepEqual(
    structuredData.map((script) => JSON.parse(script.content)['@type']),
    ['Organization', 'FAQPage'],
  );
  assert.equal(
    scripts.length,
    theme.length +
      signupIsland.length +
      comparisonIsland.length +
      turnstileLoader.length +
      nativeWidgets.length +
      pageView.length +
      structuredData.length,
    'no other script ships',
  );

  await context.close();
});

async function linkInventory(locator) {
  return locator
    .locator('a[href]')
    .evaluateAll((links) =>
      links.map((link) => [link.getAttribute('href'), link.textContent.trim()]),
    );
}

test('the midnight footer carries the design spec columns and the bottom line', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await openSettled(1280, colorScheme);
    const footer = page.getByRole('contentinfo');
    const hrefs = (await linkInventory(footer)).map(([href]) => href);
    assert.deepEqual(hrefs, [
      '/',
      ...footerColumns('')
        .flat()
        .map(([href]) => href),
    ]);
    for (const permanent of permanentFooterUrls) {
      assert.ok(hrefs.includes(permanent), `footer links ${permanent}`);
    }
    const nav = footer.getByRole('navigation', { name: 'Site links' });
    const lists = await nav.getByRole('list').all();
    assert.equal(lists.length, footerColumns('').length);
    for (const [index, list] of lists.entries()) {
      assert.deepEqual(await linkInventory(list), footerColumns('')[index]);
    }
    assert.equal(
      await footer.getByRole('link', { exact: true, name: 'Velskins' }).count(),
      1,
    );
    assert.equal(
      await footer.getByRole('link', { exact: true, name: 'Contact' }).count(),
      0,
    );
    // No social or Trustpilot setting is set, so no icon row renders.
    assert.equal(await footer.locator('.site-footer__social').count(), 0);
    assert.match(
      await footer.locator('.site-footer__lines p').textContent(),
      /^© \d{4} Velskins · Verify the exact URL: velskins\.com$/u,
    );
    assert.match(
      await footer.locator('.site-footer__brand').textContent(),
      /Peer-to-peer CS2 skins marketplace\. 1\.8% to sell, payout times published, no gambling\.Fee figures are targets until confirmed with our payment providers\.We will never ask for your Steam API key\./u,
    );
    assert.equal(await footer.locator('.site-footer__legal').count(), 0);
    const tokens = await tokenStyles(page, {
      backgroundColor: 'var(--ink-900)',
    });
    assert.equal(
      await footer.evaluate(
        (element) => globalThis.getComputedStyle(element).backgroundColor,
      ),
      tokens.backgroundColor,
    );
    const box = await footer.boundingBox();
    near(box.x, 0, 'footer starts at viewport edge');
    near(box.width, 1280, 'footer spans viewport');
    await context.close();
  }
});

test('the header shows the correct controls and section links at each breakpoint', async () => {
  for (const width of designWidths) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({
        colorScheme,
        viewport: { width, height: 900 },
      });
      const page = await context.newPage();
      await stubTurnstileScript(page);
      for (const [path, prefix] of [
        ['/', ''],
        ['/verify', '/'],
      ]) {
        await page.goto(`${browserOrigin}${path}`);
        const header = page.getByRole('banner');
        const where = `${path} at ${width}px ${colorScheme}`;
        const links = await header
          .getByRole('link')
          .evaluateAll((anchors) =>
            anchors.map((anchor) => [
              anchor.getAttribute('href'),
              anchor.textContent.trim(),
            ]),
          );
        assert.deepEqual(
          links,
          [
            ['/', wordmarkName],
            ...(width >= 1024
              ? sectionLinks.map(([href, label]) => [
                  sectionHref(href, prefix),
                  label,
                ])
              : []),
            [`${prefix}#join`, 'Join the waitlist'],
          ],
          where,
        );
        if (width >= 1024) {
          assert.equal(
            await header
              .getByRole('button', { name: 'Menu', exact: true })
              .count(),
            0,
          );
        } else {
          assert.equal(
            await header
              .getByRole('button', { name: 'Menu', exact: true })
              .count(),
            1,
          );
        }
        // S-02 (founder, 2026-12-08): below 64rem, under the landing page's
        // early-access banner, the header sticks once the banner scrolls
        // away; everywhere else it is fixed.
        const banner = (await page.locator('.site-banner').count()) > 0;
        assert.equal(
          await header.evaluate(
            (element) => globalThis.getComputedStyle(element).position,
          ),
          banner && width < 1024 ? 'sticky' : 'fixed',
          where,
        );
        assert.equal(
          await header.evaluate(
            (element) => element.scrollWidth > element.clientWidth,
          ),
          false,
          where,
        );
      }
      await context.close();
    }
  }
});

test('the small-width menu uses plain rows and adds no script', async () => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 900 },
  });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin);
  const header = page.getByRole('banner');

  assert.equal(await header.locator('script').count(), 0);

  const menu = header.locator('#site-mobile-menu');
  assert.equal(await menu.isVisible(), false);
  await header
    .getByRole('button', { name: 'Menu', exact: true })
    .press('Enter');
  assert.equal(await menu.isVisible(), true);
  assert.equal(await menu.locator('img').count(), 0);
  await page.keyboard.press('Escape');
  assert.equal(await menu.isVisible(), false);

  // The page ships the same scripts at small and large widths: nothing loads
  // to drive a small-screen menu.
  const scripts = async () =>
    page
      .locator('script')
      .evaluateAll((elements) =>
        elements.map(
          (element) => element.getAttribute('src') ?? element.textContent,
        ),
      );
  const small = await scripts();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  assert.deepEqual(await scripts(), small);

  await context.close();
});

test('the mobile menu keeps keyboard access to its controls with JavaScript off', async () => {
  for (const width of [320, 390, 768]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      javaScriptEnabled: false,
      reducedMotion: 'reduce',
    });
    try {
      const page = await context.newPage();
      await page.goto(browserOrigin);
      const menu = page.locator('#site-mobile-menu');
      const trigger = page.getByRole('button', { name: 'Menu', exact: true });
      assert.equal(await menu.isVisible(), false);
      await trigger.press('Enter');
      await menu.waitFor();
      assert.equal(await menu.locator('img').count(), 0);
      // Opening moves focus into the menu (a modal, design spec §4.1); Tab
      // then reaches each of its controls in order, each a 44px target.
      const controls = await menu
        .locator('a[href], button:not([disabled])')
        .all();
      assert.ok(controls.length > 0, `${width}: the menu has controls`);
      for (const [index, control] of controls.entries()) {
        const box = await control.boundingBox();
        assert.ok(
          box.width >= 44 && box.height >= 44,
          `${width}: ${await control.textContent()}`,
        );
        if (index > 0) await page.keyboard.press('Tab');
        assert.equal(
          await control.evaluate((element) =>
            element.matches(':focus-visible'),
          ),
          true,
          `${width}: control ${index} takes visible focus`,
        );
      }
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      assert.equal(
        await trigger.evaluate((element) => element.matches(':focus-visible')),
        true,
      );
    } finally {
      await context.close();
    }
  }
});

const referralQuery = '?ref=ABCDEF123456&utm_source=launch';
const referralLandingPath = `/${referralQuery}`;
const landingViewports = [
  { surface: 'desktop', width: 1440 },
  { surface: 'compact', width: 390 },
];

async function clickFaq(page, surface) {
  const header = page.getByRole('banner');
  if (surface === 'compact') {
    await header.getByRole('button', { name: 'Menu', exact: true }).click();
  }
  const link = header.getByRole('link', { name: 'FAQ', exact: true });

  let documentRequests = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documentRequests += 1;
    }
  });
  await link.click();
  const url = new URL(page.url());
  assert.equal(documentRequests, 0, 'no new document request');
  assert.equal(url.hash, '#faq');
  assert.equal(url.search, referralQuery);
}

test('signed out, landing section clicks preserve the referral query and signed field', async (t) => {
  const { body } = await renderLanding({
    root: emptyContactRoot,
    flags: [{ key: 'referral.enabled', enabled: true }],
    paths: [referralLandingPath],
  });
  const hostOrigin = `http://127.0.0.1:${app.port}`;

  for (const { surface, width } of landingViewports) {
    await t.test(`${surface}: FAQ`, async () => {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        reducedMotion: 'reduce',
      });
      try {
        const page = await context.newPage();
        await stubTurnstileScript(page);
        await context.route(`${browserOrigin}/**`, async (route) => {
          const url = new URL(route.request().url());
          if (`${url.pathname}${url.search}` === referralLandingPath) {
            return route.fulfill({
              body,
              contentType: 'text/html; charset=utf-8',
            });
          }
          const response = await globalThis.fetch(
            `${hostOrigin}${url.pathname}${url.search}`,
          );
          return route.fulfill({
            status: response.status,
            contentType: response.headers.get('content-type') ?? undefined,
            body: Buffer.from(await response.arrayBuffer()),
          });
        });
        await page.goto(`${browserOrigin}${referralLandingPath}`);
        const signedField = page.locator(
          '#join input[name="referral_capture"]',
        );
        const signed = await signedField.inputValue();
        assert.ok(signed, 'the server rendered a signed referral field');

        await clickFaq(page, surface);
        assert.equal(await signedField.inputValue(), signed);
      } finally {
        await context.close();
      }
    });
  }
});

test('signed in, landing section clicks preserve the referral query and typed email', async (t) => {
  const address = 'guest@example.com';
  const { body } = await renderLanding({
    root: emptyContactRoot,
    signedIn: true,
    flags: [{ key: 'signup.enabled', enabled: true }],
    paths: [referralLandingPath],
  });
  const hostOrigin = `http://127.0.0.1:${app.port}`;

  for (const { surface, width } of landingViewports) {
    await t.test(`${surface}: FAQ`, async () => {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        reducedMotion: 'reduce',
      });
      try {
        const page = await context.newPage();
        await stubTurnstileScript(page);
        // The fixture fetch authenticated the HTML, so the browser stays cookie-free.
        await context.route(`${browserOrigin}/**`, async (route) => {
          const url = new URL(route.request().url());
          if (`${url.pathname}${url.search}` === referralLandingPath) {
            return route.fulfill({
              body,
              contentType: 'text/html; charset=utf-8',
            });
          }
          const response = await globalThis.fetch(
            `${hostOrigin}${url.pathname}${url.search}`,
          );
          return route.fulfill({
            status: response.status,
            contentType: response.headers.get('content-type') ?? undefined,
            body: Buffer.from(await response.arrayBuffer()),
          });
        });
        await page.goto(`${browserOrigin}${referralLandingPath}`);
        const email = page.locator('#signup-email');
        await email.fill(address);

        await clickFaq(page, surface);
        assert.equal(await email.inputValue(), address);
      } finally {
        await context.close();
      }
    });
  }
});

test('resizing an open compact menu to desktop width keeps it open and modal until it is closed', async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  try {
    const page = await context.newPage();
    await stubTurnstileScript(page);
    await page.goto(browserOrigin);
    const header = page.getByRole('banner');
    const menu = header.locator('#site-mobile-menu');
    await header
      .getByRole('button', { name: 'Menu', exact: true })
      .press('Enter');
    await menu.waitFor();
    assert.equal(
      await menu.evaluate((element) => element.matches(':modal')),
      true,
    );

    await page.setViewportSize({ width: 1024, height: 844 });
    assert.equal(await menu.isVisible(), true);
    assert.equal(
      await menu.evaluate((element) => element.matches(':modal')),
      true,
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => {
        const header = globalThis.document.querySelector('.site-header');
        const nav = header.querySelector('.site-nav');
        const box = nav.getBoundingClientRect();
        return (
          box.height > 0 &&
          box.top >= header.getBoundingClientRect().top &&
          box.bottom <= header.getBoundingClientRect().bottom
        );
      },
      null,
      { timeout: 3000 },
    );
    assert.equal(await menu.isVisible(), false);
  } finally {
    await context.close();
  }
});

test('the shell passes axe in both themes, with the mobile menu open at small width', async () => {
  for (const width of [390, 1440]) {
    for (const colorScheme of ['light', 'dark']) {
      const { context, page } = await openSettled(width, colorScheme);
      try {
        if (width < 1024) {
          await page.getByRole('button', { name: 'Menu', exact: true }).click();
          await page.locator('#site-mobile-menu').waitFor();
        }
        await page.addScriptTag({ content: axe.source });
        const violations = await page.evaluate(async () =>
          (
            await globalThis.axe.run(['body > header', 'body > footer'], {
              runOnly: {
                type: 'tag',
                values: [
                  'wcag2a',
                  'wcag2aa',
                  'wcag21a',
                  'wcag21aa',
                  'wcag22aa',
                ],
              },
            })
          ).violations.map(({ id, nodes }) => [
            id,
            nodes.map(({ target }) => target),
          ]),
        );
        assert.deepEqual(violations, [], `${width}px ${colorScheme}`);
      } finally {
        await context.close();
      }
    }
  }
});

test('legal pages render the same shell without any script', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(`${browserOrigin}/privacy`);
  assert.equal(await page.getByRole('main').count(), 1);
  const footerHrefs = await page
    .getByRole('contentinfo')
    .locator('a')
    .evaluateAll((anchors) =>
      anchors.map((anchor) => anchor.getAttribute('href')),
    );
  assert.deepEqual(footerHrefs, footerUrls);
  assert.equal(
    await page
      .getByRole('banner')
      .getByRole('link', { name: 'Join the waitlist' })
      .getAttribute('href'),
    '/#join',
  );
  await page.keyboard.press('Tab');
  assert.equal(
    await page
      .locator('a.skip-link')
      .evaluate((element) => element.matches(':focus')),
    true,
  );
  await context.close();
});

test('the page never scrolls horizontally from 320px upward', async () => {
  const breakpoints = [320, 375, 414, 768, 1024, 1440];
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTurnstileScript(page);

  for (const width of breakpoints) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(browserOrigin);
    const overflow = await page.evaluate(
      () => globalThis.document.documentElement.scrollWidth,
    );
    assert.ok(
      overflow <= width,
      `no horizontal overflow at ${width}px (content width ${overflow})`,
    );
  }

  await context.close();
});

// E11.5-11k: the header and footer geometry from the final-design canvas
// (Header.dc.html and Footer.dc.html as placed on Main, Landing1024, Landing768,
// Landing390 and Landing320), plus 360 for the 22.5rem Join step, in both
// themes. Every value is a canvas value, measured with a 1px tolerance, at
// rest: each context reduces motion, as the shell check does (design rule 12).
const canvasWidths = [1440, 1024, 768, 390, 360, 320];

// The header Join's box (founder, 2026-12-12): below 64rem the bar also holds
// the language button, so Join is compact, drawn 36px high inside a 44px
// target: 124px at 14/18 with 4px padding, and 120px at 13px below 22.5rem.
// From 64rem it is the canvas's 160px.
function headerJoinBox(width) {
  if (width < 360)
    return { width: 120, padding: '4px', fontSize: '13px', lineHeight: '18px' };
  if (width < 1024)
    return { width: 124, padding: '4px', fontSize: '14px', lineHeight: '18px' };
  return null;
}

function near(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) <= 1,
    `${message}: ${actual} is not ${expected} ± 1`,
  );
}

async function openSettled(
  width,
  colorScheme,
  path = '/',
  reducedMotion = 'reduce',
  origin = browserOrigin,
) {
  const context = await browser.newContext({
    colorScheme,
    reducedMotion,
    viewport: { width, height: 900 },
  });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(`${origin}${path}`);
  await page.evaluate(() => globalThis.document.fonts.ready);
  return { context, page };
}

function openWithContact(width, colorScheme, path, reducedMotion) {
  return openSettled(width, colorScheme, path, reducedMotion, contactOrigin);
}

function containerEdges(width) {
  const content = Math.min(width - 48, 1280);
  const left = (width - content) / 2;
  return { left, right: left + content, width: content };
}

test('the fixed header follows the redesign grid at every frame width in both themes', async () => {
  for (const width of designWidths) {
    for (const colorScheme of ['light', 'dark']) {
      const { context, page } = await openSettled(width, colorScheme);
      const label = `${width}px ${colorScheme}`;
      const header = page.getByRole('banner');
      const row = await header.locator('.site-header__inner').boundingBox();
      const { left, right } = containerEdges(width);
      const height = width >= 768 ? 80 : 72;
      assert.equal(await page.locator('.site-banner').count(), 0, label);
      near(row.x, left, label);
      near(row.x + row.width, right, label);
      near(row.y, 0, label);
      near(row.height, height, label);
      const wordmark = await header.locator('.site-name').boundingBox();
      const join = await header.locator('.site-header__join').boundingBox();
      near(wordmark.x, left, label);
      near(join.x + join.width, right, label);
      near(join.width, headerJoinBox(width)?.width ?? 160, label);
      near(join.height, 44, label);
      near(wordmark.y + wordmark.height / 2, height / 2, label);
      if (width < 1024) {
        near(join.y + join.height / 2, height / 2, label);
      } else {
        // Design spec §4.1: from lg the Sign in button stands beside Join,
        // and the URL line with its lock icon sits under the buttons, all
        // inside the bar.
        const account = await header
          .locator('.site-header__account')
          .boundingBox();
        const verify = await header.locator('.site-verify--bar').boundingBox();
        near(account.y + account.height / 2, join.y + join.height / 2, label);
        near(account.height, 44, label);
        assert.ok(account.x + account.width < join.x, label);
        assert.ok(verify.y >= join.y + join.height, label);
        near(verify.x + verify.width, right, label);
        assert.ok(join.y >= 0 && verify.y + verify.height <= height, label);
      }
      if (width < 1024) {
        const menuButton = await header
          .locator('.site-menu-toggle--mobile')
          .boundingBox();
        near(menuButton.width, 44, label);
        near(menuButton.height, 44, label);
        near(menuButton.y + menuButton.height / 2, height / 2, label);
      }
      const colour = await tokenStyles(page, {
        backgroundColor: 'var(--ink-900)',
        color: 'var(--ink-600)',
      });
      assert.deepEqual(
        await header.evaluate((element) => {
          const style = globalThis.getComputedStyle(element);
          return [style.backgroundColor, style.boxShadow];
        }),
        [colour.backgroundColor, `${colour.color} 0px 1px 0px 0px`],
        label,
      );
      await page.evaluate(() =>
        globalThis.scrollTo({ top: 500, behavior: 'instant' }),
      );
      near((await header.boundingBox()).y, 0, label);
      await context.close();
    }
  }
});

test('the header Join button steps through its compact sizes below 64rem', async () => {
  for (const [width, padding] of [
    [359, '4px'],
    [360, '4px'],
    [1023, '4px'],
    [1024, '20px'],
  ]) {
    const { context, page } = await openSettled(width, 'light');
    const join = page.locator('.site-header__join');
    assert.equal(
      await join.evaluate(
        (element) => globalThis.getComputedStyle(element).paddingLeft,
      ),
      padding,
      `${width}px`,
    );
    assert.equal(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.document.documentElement.clientWidth,
      ),
      true,
      `${width}px has no horizontal overflow`,
    );
    await context.close();
  }
});

test('the midnight footer follows the redesign grid at every width in both themes', async () => {
  for (const width of designWidths) {
    for (const colorScheme of ['light', 'dark']) {
      const { context, page } = await openSettled(width, colorScheme);
      const footer = page.getByRole('contentinfo');
      const where = `${width}px ${colorScheme}`;
      const { left, width: content } = containerEdges(width);
      const box = await footer.boundingBox();
      const brand = await footer.locator('.site-footer__brand').boundingBox();
      const nav = await footer.locator('.site-footer__nav').boundingBox();
      const columns = footer.locator('.site-footer__column');
      assert.equal(await columns.count(), footerColumns('').length, where);
      const columnBoxes = await Promise.all(
        (await columns.all()).map((column) => column.boundingBox()),
      );
      const legalRow = await footer
        .locator('.site-footer__lines')
        .boundingBox();
      near(box.x, 0, where);
      near(box.width, width, where);
      near(brand.y - box.y, 64, where);
      for (const item of [brand, legalRow]) near(item.x, left, where);
      near(legalRow.width, content, where);
      near(columnBoxes[0].x, nav.x, where);
      if (width >= 1024) {
        // Twelve tracks: the brand takes four, the link columns six.
        const track = (content - 11 * 24) / 12;
        near(brand.width, 4 * track + 3 * 24, where);
        near(nav.x, left + 4 * track + 4 * 24, where);
        near(nav.width, 6 * track + 5 * 24, where);
        near(nav.y, brand.y, where);
      } else {
        near(nav.x, left, where);
        near(nav.width, content, where);
        assert.ok(nav.y >= brand.y + brand.height, where);
      }
      const perRow = width >= 768 ? 3 : 2;
      const columnWidth = (nav.width - (perRow - 1) * 24) / perRow;
      for (const [index, column] of columnBoxes.entries()) {
        near(column.width, columnWidth, `${where}: column ${index}`);
        if (index > 0 && index < perRow) {
          near(column.x, columnBoxes[index - 1].x + columnWidth + 24, where);
          near(column.y, columnBoxes[0].y, where);
        }
      }
      for (const column of columnBoxes) {
        assert.ok(legalRow.y > column.y + column.height, where);
      }
      assert.deepEqual(await checkShellLayout(page), [], where);
      await context.close();
    }
  }
});

test('every header and footer link reaches a real route, and footer targets are 44px at small widths', async () => {
  const landing = await openWithContact(390, 'light');
  const landingIds = await landing.page.evaluate(() =>
    [...globalThis.document.querySelectorAll('[id]')].map(
      (element) => element.id,
    ),
  );
  await landing.context.close();

  for (const path of ['/', '/verify', '/terms']) {
    const { context, page } = await openWithContact(1440, 'light', path);
    // The skip link targets the page's one main.
    assert.equal(
      await page.locator('a.skip-link').getAttribute('href'),
      '#main',
    );
    assert.equal(await page.locator('main#main').count(), 1, path);

    const hrefs = await page
      .locator('body > header a[href], body > footer a[href]')
      .evaluateAll((anchors) =>
        anchors.map((anchor) => anchor.getAttribute('href')),
      );
    // The wordmark, the section links in the bar and again in the menu,
    // Join, then the footer's wordmark and columns (design spec §4.1, §4.14).
    const prefix = path === '/' ? '' : '/';
    assert.deepEqual(
      hrefs,
      [
        '/',
        ...sectionLinks.map(([href]) => sectionHref(href, prefix)),
        `${prefix}#join`,
        ...sectionLinks.map(([href]) => sectionHref(href, prefix)),
        '/',
        ...footerColumns(prefix, true)
          .flat()
          .map(([href]) => href),
      ],
      path,
    );
    assert.equal(
      await page
        .getByRole('contentinfo')
        .getByRole('link', { exact: true, name: 'Contact' })
        .getAttribute('href'),
      `mailto:${contactEmail}`,
    );
    for (const href of hrefs) {
      if (href.startsWith('mailto:')) {
        assert.equal(href, `mailto:${contactEmail}`, path);
        continue;
      }
      const target = new URL(href, `${contactOrigin}${path}`);
      if (target.hash !== '') {
        // Section anchors live on the landing page; elsewhere they lead back.
        assert.equal(target.pathname, '/', `${path}: ${href}`);
        assert.ok(
          landingIds.includes(target.hash.slice(1)),
          `${path}: ${href} resolves on the landing page`,
        );
        if (path !== '/') assert.ok(href.startsWith('/#'), `${path}: ${href}`);
        continue;
      }
      const response = await page.request.get(target.href, {
        maxRedirects: 0,
      });
      assert.equal(response.status(), 200, `${path}: ${href}`);
    }
    await context.close();
  }

  for (const width of [320, 360, 390]) {
    for (const colorScheme of ['light', 'dark']) {
      const { context, page } = await openWithContact(width, colorScheme);
      const targets = await page
        .locator('body > footer a[href]')
        .evaluateAll((anchors) =>
          anchors.map((anchor) => {
            const rect = anchor.getBoundingClientRect();
            return {
              href: anchor.getAttribute('href'),
              height: rect.height,
              width: rect.width,
            };
          }),
        );
      for (const target of targets) {
        assert.ok(
          target.height >= 44 && target.width >= 44,
          `${width}px ${colorScheme}: ${target.href} is ${target.width}x${target.height}`,
        );
      }
      await context.close();
    }
  }
});

// E11.5-11k: off the landing page the header Join is secondary. Its box is the
// landing page's (headerJoinBox): compact below 64rem (founder, 2026-12-12),
// 44 × 160 at 16/24 from 64rem. Every page with a toggle lays out as the
// landing page does.
test('the header Join is primary only on the landing page, and secondary at the canvas size elsewhere', async () => {
  for (const [path, primary] of [
    ['/', true],
    ['/verify', false],
    ['/terms', false],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      for (const width of canvasWidths) {
        const { context, page } = await openSettled(width, colorScheme, path);
        const label = `${path} ${width}px ${colorScheme}`;
        const join = await page
          .locator('.site-header__join')
          .evaluate((element) => {
            const style = globalThis.getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return {
              classes: [...element.classList],
              fontSize: style.fontSize,
              height: rect.height,
              lineHeight: style.lineHeight,
              paddingLeft: style.paddingLeft,
              width: rect.width,
            };
          });
        assert.equal(join.classes.includes('button--primary'), primary, label);
        assert.equal(
          join.classes.includes('button--secondary'),
          !primary,
          label,
        );
        const compact = headerJoinBox(width);
        near(join.height, 44, `${label}: height`);
        near(join.width, compact?.width ?? 160, `${label}: width`);
        assert.equal(join.fontSize, compact?.fontSize ?? '16px', label);
        assert.equal(join.lineHeight, compact?.lineHeight ?? '24px', label);
        assert.equal(join.paddingLeft, compact?.padding ?? '20px', label);
        assert.equal(
          await page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.document.documentElement.clientWidth,
          ),
          true,
          `${label}: no horizontal overflow`,
        );
        await context.close();
      }
    }
  }
});

test('the skip link is above the viewport at rest, and a raised surface with a coral outline on focus', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await openSettled(390, colorScheme);
    const skipLink = page.locator('a.skip-link');
    const rest = await skipLink.boundingBox();
    assert.ok(rest.y + rest.height <= 0, `${colorScheme}: above the viewport`);
    await page.keyboard.press('Tab');
    const focused = await skipLink.evaluate((element) => {
      const style = globalThis.getComputedStyle(element);
      const probe = globalThis.document.createElement('span');
      probe.style.color = 'var(--bone-50)';
      probe.style.backgroundColor = 'var(--ink-800)';
      probe.style.outlineColor = 'var(--crimson-rose-400)';
      probe.style.boxShadow = 'var(--shadow-2), var(--edge)';
      globalThis.document.body.append(probe);
      const expected = globalThis.getComputedStyle(probe);
      const tokens = {
        background: expected.backgroundColor,
        boxShadow: expected.boxShadow,
        color: expected.color,
        outlineColor: expected.outlineColor,
      };
      probe.remove();
      return {
        background: style.backgroundColor,
        boxShadow: style.boxShadow,
        color: style.color,
        left: element.getBoundingClientRect().left,
        outlineColor: style.outlineColor,
        outlineWidth: style.outlineWidth,
        padding: `${style.paddingTop} ${style.paddingLeft}`,
        tokens,
        top: element.getBoundingClientRect().top,
        transition: style.transitionProperty,
      };
    });
    assert.equal(focused.top, 8, colorScheme);
    assert.equal(focused.left, 16, colorScheme);
    assert.equal(focused.padding, '12px 16px', colorScheme);
    assert.equal(focused.background, focused.tokens.background, colorScheme);
    assert.equal(focused.color, focused.tokens.color, colorScheme);
    assert.equal(focused.boxShadow, focused.tokens.boxShadow, colorScheme);
    assert.equal(
      focused.outlineColor,
      focused.tokens.outlineColor,
      colorScheme,
    );
    assert.equal(focused.outlineWidth, '2px', colorScheme);

    await page.locator('#faq summary').first().click();
    await skipLink.focus();
    assert.equal(
      await skipLink.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return (
          element.ownerDocument.elementFromPoint(
            left + width / 2,
            top + height / 2,
          ) === element
        );
      }),
      true,
      `${colorScheme}: the skip link also appears above the header after pointer input`,
    );
    await context.close();
  }
});

// What transitions run on an element right after a state change, by property.
const runningTransitions = (element) =>
  element
    .getAnimations()
    .filter((animation) => 'transitionProperty' in animation)
    .map((animation) => animation.transitionProperty)
    .sort();

const finishTransitions = (element) =>
  Promise.all(element.getAnimations().map((animation) => animation.finished));

const tokenStyles = (page, styles) =>
  page.evaluate((declared) => {
    const probe = globalThis.document.createElement('span');
    Object.assign(probe.style, declared);
    globalThis.document.body.append(probe);
    const computed = globalThis.getComputedStyle(probe);
    const resolved = Object.fromEntries(
      Object.keys(declared).map((key) => [key, computed[key]]),
    );
    probe.remove();
    return resolved;
  }, styles);

const shellLinkState = (element) => {
  const style = globalThis.getComputedStyle(element);
  return {
    background: style.backgroundColor,
    color: style.color,
    decoration: style.textDecorationLine,
    decorationColor: style.textDecorationColor,
    delay: style.transitionDelay,
    duration: style.transitionDuration,
    easing: style.transitionTimingFunction,
    property: style.transitionProperty,
    transform: style.transform,
  };
};

test('section links fill on hover and press with no underline, and the transition stops under reduced motion', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await openSettled(
      1440,
      colorScheme,
      '/',
      'no-preference',
    );
    const tokens = await tokenStyles(page, {
      animationTimingFunction: 'var(--ease-out)',
      backgroundColor: 'var(--bone-50-alpha-06)',
      color: 'var(--bone-50)',
      outlineColor: 'var(--bone-50-alpha-10)',
    });
    const link = page.locator('.site-nav__links a').first();
    const rest = await link.evaluate(shellLinkState);
    assert.equal(rest.property, 'background-color, color', colorScheme);
    assert.equal(rest.duration, '0.15s', colorScheme);
    assert.equal(rest.delay, '0s', colorScheme);
    assert.equal(rest.easing, tokens.animationTimingFunction, colorScheme);
    assert.equal(rest.background, 'rgba(0, 0, 0, 0)', colorScheme);
    assert.equal(rest.decoration, 'none', colorScheme);

    await link.hover();
    assert.deepEqual(
      await link.evaluate(runningTransitions),
      ['background-color', 'color'],
      `${colorScheme}: the fill and the text colour both run on hover`,
    );
    await link.evaluate(finishTransitions);
    const hovered = await link.evaluate(shellLinkState);
    assert.equal(hovered.background, tokens.backgroundColor, colorScheme);
    assert.equal(hovered.color, tokens.color, colorScheme);
    assert.equal(hovered.decoration, 'none', `${colorScheme}: no underline`);

    await page.mouse.down();
    assert.deepEqual(
      await link.evaluate(runningTransitions),
      ['background-color'],
      `${colorScheme}: the fill runs on press`,
    );
    await link.evaluate(finishTransitions);
    const pressed = await link.evaluate(shellLinkState);
    assert.equal(pressed.background, tokens.outlineColor, colorScheme);
    assert.equal(pressed.color, tokens.color, colorScheme);
    assert.equal(pressed.transform, 'none', `${colorScheme}: nothing moves`);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await context.close();

    // Reduced motion: the states still apply, at once.
    const reduced = await openSettled(1440, colorScheme);
    const still = reduced.page.locator('.site-nav__links a').first();
    assert.equal((await still.evaluate(shellLinkState)).property, 'none');
    await still.hover();
    assert.deepEqual(await still.evaluate(runningTransitions), []);
    assert.equal(
      (await still.evaluate(shellLinkState)).background,
      tokens.backgroundColor,
      `${colorScheme}: the fill applies instantly`,
    );
    await reduced.context.close();
  }
});

test('section links take the coral focus outline and the ink text', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await openSettled(1440, colorScheme);
    const tokens = await tokenStyles(page, {
      color: 'var(--bone-50)',
      outlineColor: 'var(--crimson-rose-400)',
    });
    const link = page.locator('.site-nav__links a').first();
    // The skip link, the wordmark, then the first section link.
    for (let press = 0; press < 3; press += 1) {
      await page.keyboard.press('Tab');
    }
    const focused = await link.evaluate((element) => {
      const style = globalThis.getComputedStyle(element);
      return {
        color: style.color,
        matches: element.matches(':focus-visible'),
        outlineColor: style.outlineColor,
        outlineWidth: style.outlineWidth,
      };
    });
    assert.equal(focused.matches, true, colorScheme);
    assert.equal(focused.color, tokens.color, colorScheme);
    assert.equal(focused.outlineColor, tokens.outlineColor, colorScheme);
    assert.equal(focused.outlineWidth, '2px', colorScheme);
    await context.close();
  }
});

test('footer links change colour on hover, and the transition stops under reduced motion', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await openWithContact(
      1440,
      colorScheme,
      '/',
      'no-preference',
    );
    const tokens = await tokenStyles(page, {
      animationTimingFunction: 'var(--ease-out)',
      color: 'var(--bone-50-alpha-74)',
      outlineColor: 'var(--bone-50)',
      textDecorationColor: 'var(--crimson-rose-400)',
    });
    for (const selector of ['.footer-links a', '.site-footer__contact']) {
      const link = page.locator(selector).first();
      await link.scrollIntoViewIfNeeded();
      const rest = await link.evaluate(shellLinkState);
      assert.equal(rest.property, 'color, text-decoration-color', selector);
      assert.equal(rest.duration, '0.15s', selector);
      assert.equal(rest.easing, tokens.animationTimingFunction, selector);
      assert.equal(rest.color, tokens.color, selector);
      assert.equal(rest.decoration, 'none', selector);

      await link.hover();
      assert.deepEqual(
        await link.evaluate(runningTransitions),
        ['color', 'text-decoration-color'],
        `${colorScheme} ${selector}: the colour and underline colour run on hover`,
      );
      await link.evaluate(finishTransitions);
      const hovered = await link.evaluate(shellLinkState);
      assert.equal(hovered.color, tokens.outlineColor, selector);
      assert.equal(hovered.decoration, 'underline', selector);
      assert.equal(
        hovered.decorationColor,
        tokens.textDecorationColor,
        selector,
      );
      await page.mouse.move(0, 0);
    }
    await context.close();

    const reduced = await openWithContact(1440, colorScheme);
    for (const selector of ['.footer-links a', '.site-footer__contact']) {
      const still = reduced.page.locator(selector).first();
      await still.scrollIntoViewIfNeeded();
      assert.equal((await still.evaluate(shellLinkState)).property, 'none');
      await still.hover();
      assert.deepEqual(await still.evaluate(runningTransitions), []);
      assert.equal(
        (await still.evaluate(shellLinkState)).color,
        tokens.outlineColor,
        `${colorScheme} ${selector}: the colour applies instantly`,
      );
    }
    await reduced.context.close();
  }
});

test('footer links take the coral-lift focus outline and the on-midnight text', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await openWithContact(1440, colorScheme);
    const tokens = await tokenStyles(page, {
      color: 'var(--bone-50)',
      outlineColor: 'var(--crimson-rose-400)',
    });
    // Shift+Tab from the top walks the footer's columns backwards (design
    // spec §4.14 and E5-06 item 8), with Contact after FAQ. E5-18 item 2
    // (named rewrite D-265): no Fees link while payout.figures is off.
    for (const name of [
      'Privacy',
      'Terms',
      'Contact',
      'FAQ',
      'Partner program',
    ]) {
      const link = page
        .getByRole('contentinfo')
        .getByRole('link', { name, exact: true });
      await page.keyboard.press('Shift+Tab');
      const focused = await link.evaluate((element) => {
        const style = globalThis.getComputedStyle(element);
        return {
          color: style.color,
          matches: element.matches(':focus-visible'),
          outlineColor: style.outlineColor,
          outlineWidth: style.outlineWidth,
        };
      });
      assert.equal(focused.matches, true, colorScheme);
      assert.equal(focused.color, tokens.color, colorScheme);
      assert.equal(focused.outlineColor, tokens.outlineColor, colorScheme);
      assert.equal(focused.outlineWidth, '2px', colorScheme);
    }
    await context.close();
  }
});

test('the secondary Join takes the button transitions', async () => {
  for (const [path, selector] of [['/verify', '.site-header__join']]) {
    const { context, page } = await openSettled(
      1440,
      'light',
      path,
      'no-preference',
    );
    const tokens = await tokenStyles(page, {
      boxShadow: 'var(--shadow-1)',
    });
    const control = page.locator(selector);
    const rest = await control.evaluate(shellLinkState);
    assert.equal(rest.property, 'transform', selector);
    assert.equal(rest.duration, '0.15s', selector);
    await control.hover();
    await control.evaluate(finishTransitions);
    assert.equal(
      await control.evaluate(
        (element) => globalThis.getComputedStyle(element).boxShadow,
      ),
      tokens.boxShadow,
      `${selector}: the hover shadow`,
    );
    await page.mouse.down();
    await control.evaluate(finishTransitions);
    const pressed = await control.evaluate(shellLinkState);
    assert.equal(pressed.transform, 'matrix(1, 0, 0, 1, 0, 1)', selector);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await context.close();
  }
});

test('the header and footer take no entrance and no scroll reveal', async () => {
  for (const path of ['/', '/terms']) {
    const { context, page } = await openSettled(
      390,
      'light',
      path,
      'no-preference',
    );
    const moving = await page.evaluate(() =>
      [
        ...globalThis.document.querySelectorAll(
          'body > header, body > header *, body > footer, body > footer *',
        ),
      ]
        .filter((element) => {
          const style = globalThis.getComputedStyle(element);
          return (
            element.hasAttribute('data-enter') ||
            element.hasAttribute('data-reveal') ||
            style.animationName !== 'none' ||
            style.opacity !== '1' ||
            element.getAnimations().length > 0
          );
        })
        .map((element) => element.outerHTML.slice(0, 80)),
    );
    assert.deepEqual(moving, [], path);
    await context.close();
  }
});
