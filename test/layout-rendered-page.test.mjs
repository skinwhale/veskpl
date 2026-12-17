import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { firefox } from 'playwright';
import axe from 'axe-core';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { checkShellLayout } from '../scripts/design/layout-checks.mjs';
import { pricesPausedRetryAfterSeconds } from '../src/server/prices/route.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const execFileAsync = promisify(execFile);
const browserContainer = `velskins-layout-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const permanentFooterUrls = [
  '/legit',
  '/guarantee',
  '/about',
  '/terms',
  '/privacy',
];
// E11.8-01: the footer links the Trust Ledger after Guarantee exactly once an
// entry is committed (D-076 Q1); the repository commits none before
// December 2026.
const trustLedgerPublished = (
  await readdir(new URL('../src/content/trust-ledger/', import.meta.url))
).some((name) => name.endsWith('.json'));
const products = [
  ['/#ai', 'AI tools', ['chatgpt', 'gemini', 'cursor']],
  [
    '/#streaming',
    'Streaming and subscriptions',
    ['spotify', 'youtube-premium', 'prime-video'],
  ],
  ['/#creative', 'Design and productivity', ['figma', 'canva', 'capcut']],
  [
    '/#microsoft-security',
    'Microsoft, security and VPN',
    ['microsoft', 'nordvpn', 'norton'],
  ],
];
const landingProducts = products.map(([href, label, logos]) => [
  href.slice(1),
  label,
  logos,
]);
const company = [
  ['/guarantee', 'Guarantee'],
  ['/about', 'About'],
  ['/legit', 'Is Valstara legit?'],
  ...(trustLedgerPublished ? [['/trust-ledger', 'Trust Ledger']] : []),
  ['/prices', 'Price index'],
  ['/partners', 'Partners'],
  ['mailto:support@valstara.com', 'Contact'],
];
const legal = [
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
  ['/privacy/storage', 'Storage'],
  ['/giveaway/rules', 'Giveaway rules'],
];
const footerUrls = [
  '/',
  ...[...products, ...company, ...legal].map(([href]) => href),
];
const designWidths = [320, 360, 390, 768, 1024, 1280, 1440, 1920];
const sectionLinks = [
  ['#products', 'Products'],
  ['#guarantee', 'Triple Guarantee'],
  ['#how', 'How to join'],
  ['#rewards', 'Rewards'],
  ['#faq', 'Questions'],
];

let app;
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
  app = await startAppServer({
    label: 'Layout rendered-page test',
    env: () => ({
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
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'layout-rendered-page-turnstile-secret',
    }),
  });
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
  await app?.stop();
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

test('the landing page ships only the theme toggle and signup form islands', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin);

  // The shell itself adds only the theme toggle; the landing page adds the one
  // signup form island (E3-05), the first-party page-view emitter (E10-01)
  // and Cloudflare's Turnstile loader. Every script must fit an approved
  // source — a stray script or a third island fails.
  const scripts = await page.locator('script').evaluateAll((elements) =>
    elements.map((element) => ({
      content: element.textContent ?? '',
      src: element.getAttribute('src') ?? '',
      type: element.getAttribute('type') ?? '',
    })),
  );
  const theme = scripts.filter((script) =>
    script.content.includes('valstara-theme'),
  );
  const signupIsland = scripts.filter((script) =>
    /SignupForm\.astro[^"']*\.js/u.test(script.src),
  );
  const turnstileLoader = scripts.filter((script) =>
    script.src.includes('challenges.cloudflare.com/turnstile'),
  );
  const pageView = scripts.filter((script) => script.src === '/page-view.js');
  const structuredData = scripts.filter(
    (script) => script.type === 'application/ld+json',
  );

  assert.equal(theme.length, 2, 'the toggle bootstrap and island scripts ship');
  assert.equal(signupIsland.length, 1, 'exactly one signup form island ships');
  assert.equal(turnstileLoader.length, 1, 'the Turnstile loader ships once');
  assert.equal(
    pageView.length,
    1,
    'the first-party page-view emitter ships once',
  );
  assert.equal(
    structuredData.length,
    1,
    'one inert Organisation JSON-LD block ships',
  );
  assert.equal(JSON.parse(structuredData[0].content)['@type'], 'Organization');
  assert.equal(
    scripts.length,
    theme.length +
      signupIsland.length +
      turnstileLoader.length +
      pageView.length +
      structuredData.length,
    'no other script ships (no third island)',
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

test('the midnight footer carries Products, Company and the legal row', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await openSettled(1280, colorScheme);
    const footer = page.getByRole('contentinfo');
    const hrefs = (await linkInventory(footer)).map(([href]) => href);
    assert.deepEqual(hrefs, [
      '/',
      ...[...landingProducts, ...company, ...legal].map(([href]) => href),
    ]);
    for (const permanent of permanentFooterUrls) {
      assert.ok(hrefs.includes(permanent), `footer links ${permanent}`);
    }
    for (const [heading, expected] of [
      ['Products', landingProducts],
      ['Company', company],
    ]) {
      const list = footer.getByRole('list', { name: heading });
      assert.deepEqual(
        await linkInventory(list),
        expected.map(([href, label]) => [href, label]),
      );
    }
    assert.deepEqual(
      await linkInventory(footer.getByRole('navigation', { name: 'Legal' })),
      legal,
    );
    assert.equal(
      await footer.getByRole('link', { exact: true, name: 'Valstara' }).count(),
      1,
    );
    assert.equal(
      await footer.getByRole('link', { exact: true, name: 'Contact' }).count(),
      1,
    );
    assert.match(
      await footer.locator('.site-footer__legal-row p').textContent(),
      /^© \d{4} 3NITY Digital Limited$/u,
    );
    assert.equal(
      (await footer.locator('.site-footer__legal').textContent()).trim(),
      'Valstara is a trading brand of 3NITY Digital Limited, registered in Hong Kong.',
    );
    const tokens = await tokenStyles(page, {
      backgroundColor: 'var(--midnight)',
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
            ['/', 'Valstara'],
            ...(width >= 1024
              ? sectionLinks.map(([href, label]) => [`${prefix}${href}`, label])
              : []),
            [`${prefix}#join`, 'Join the waitlist'],
          ],
          where,
        );
        if (width >= 1024) {
          await header
            .getByRole('button', {
              name:
                colorScheme === 'dark' ? 'Use light theme' : 'Use dark theme',
            })
            .waitFor();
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

  // The only script inside the header belongs to the theme toggle island.
  const headerScripts = await header.locator('script').evaluateAll((scripts) =>
    scripts.map((script) => ({
      inToggle: script.closest('valstara-theme-toggle') !== null,
      toggleCode: (script.getAttribute('src') ?? script.textContent).includes(
        'valstara-theme-toggle',
      ),
    })),
  );
  assert.ok(headerScripts.length <= 1, JSON.stringify(headerScripts));
  for (const script of headerScripts) {
    assert.ok(script.inToggle || script.toggleCode, JSON.stringify(script));
  }

  const menu = header.locator('#site-mobile-menu');
  assert.equal(await menu.isVisible(), false);
  await header
    .getByRole('button', { name: 'Menu', exact: true })
    .press('Enter');
  assert.equal(await menu.isVisible(), true);
  assert.equal(await menu.locator('img').count(), 0);
  assert.deepEqual(
    await linkInventory(menu.getByRole('list')),
    landingProducts.map(([href, label]) => [href, label]),
  );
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

async function assertProductCards(menu) {
  assert.deepEqual(
    await menu
      .locator('a')
      .evaluateAll((cards) =>
        cards.map((card) => [
          card.getAttribute('href'),
          card.querySelector('strong').textContent.trim(),
          [...card.querySelectorAll('img')].map((image) => ({
            src: image.getAttribute('src'),
            intrinsic:
              image.hasAttribute('width') && image.hasAttribute('height'),
            alt: image.getAttribute('alt'),
          })),
          card.querySelector(':scope > span:last-child').textContent.trim(),
        ]),
      )
      .then((cards) =>
        cards.map(([href, label, logos, description]) => {
          assert.ok(description, label);
          for (const logo of logos) {
            assert.ok(logo.intrinsic && logo.alt === '', logo.src);
          }
          return [href, label, logos.map(({ src }) => src)];
        }),
      ),
    landingProducts.map(([href, label, files]) => [
      href,
      label,
      files.map((file) => `/images/providers/${file}.svg`),
    ]),
  );
}

async function assertProductDestinations(page, trigger, menu) {
  for (const [href] of products) {
    await page.goto(`${browserOrigin}/terms`);
    await trigger();
    await menu.locator(`a[href="${href}"]`).click();
    assert.equal(new URL(page.url()).hash, href.slice(1));
    assert.equal(new URL(page.url()).pathname, '/');
    assert.equal(await page.locator(href.slice(1)).count(), 1);
  }
}

test('native Products interest opens after its pointer delay and retains keyboard access with JavaScript off', async () => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    javaScriptEnabled: false,
    reducedMotion: 'reduce',
  });
  try {
    const page = await context.newPage();
    await page.goto(browserOrigin);
    const link = page
      .getByRole('banner')
      .getByRole('link', { name: 'Products', exact: true });
    const menu = page.locator('#site-products-menu');
    assert.equal(
      await link.evaluate((element) => 'interestForElement' in element),
      true,
    );
    assert.equal(
      await link.evaluate(
        (element) => globalThis.getComputedStyle(element).interestDelayStart,
      ),
      '0.15s',
    );
    assert.equal(await page.locator('.site-nav__fallback').isVisible(), false);
    assert.equal(await menu.isVisible(), false);
    await link.hover();
    assert.equal(await menu.isVisible(), false);
    await menu.waitFor();
    await assertProductCards(menu);
    await menu.locator('a').last().hover();
    assert.equal(await menu.isVisible(), true);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });

    await page.mouse.move(0, 0);
    await page.reload();
    for (let step = 0; step < 3; step += 1) await page.keyboard.press('Tab');
    assert.equal(
      await link.evaluate((element) => element.matches(':focus-visible')),
      true,
    );
    await menu.waitFor();
    for (const [href] of landingProducts) {
      await page.keyboard.press('Tab');
      assert.equal(
        await menu.locator(`a[href="${href}"]:focus-visible`).count(),
        1,
      );
      assert.equal(await menu.isVisible(), true);
    }
    await page.keyboard.press('Tab');
    assert.equal(
      await page.getByRole('banner').locator('a:focus-visible').textContent(),
      'Triple Guarantee',
    );
    await menu.waitFor({ state: 'hidden' });
    await page.reload();
    for (let step = 0; step < 3; step += 1) await page.keyboard.press('Tab');
    await menu.waitFor();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.equal(
      await link.evaluate((element) => element.matches(':focus-visible')),
      true,
    );
    await link.press('Enter');
    assert.equal(new URL(page.url()).hash, '#products');
    await assertProductDestinations(
      page,
      async () => {
        // Start each hover outside the fixed header, including after navigation.
        await page.mouse.move(0, 0);
        await link.hover();
        await menu.waitFor();
      },
      menu,
    );
  } finally {
    await context.close();
  }
});

test('the Products activation fallback toggles and light-dismisses with JavaScript off', async () => {
  const fallbackBrowser = await firefox.connect(browserServerEndpoint);
  try {
    const context = await fallbackBrowser.newContext({
      viewport: { width: 1024, height: 900 },
      javaScriptEnabled: false,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(browserOrigin);
    const menu = page.locator('#site-products-menu');
    const link = page
      .getByRole('banner')
      .getByRole('link', { name: 'Products', exact: true });
    const trigger = page.getByRole('button', { name: 'Browse product groups' });
    assert.equal(
      await link.evaluate((element) => 'interestForElement' in element),
      false,
    );
    await trigger.focus();
    assert.equal(await menu.isVisible(), false);
    await page.keyboard.press('Enter');
    await menu.waitFor();
    await assertProductCards(menu);
    await page.keyboard.press('Tab');
    assert.equal(
      await menu.locator('a:focus-visible').getAttribute('href'),
      '#ai',
    );
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.equal(
      await trigger.evaluate((element) => element.matches(':focus-visible')),
      true,
    );
    await trigger.click();
    await menu.waitFor();
    await page.mouse.click(5, 500);
    await menu.waitFor({ state: 'hidden' });
    await trigger.click();
    await menu.waitFor();
    await trigger.click();
    await menu.waitFor({ state: 'hidden' });
    await link.click();
    assert.equal(new URL(page.url()).hash, '#products');
    for (const [href, label] of landingProducts) {
      await page.goto(browserOrigin);
      await trigger.press('Enter');
      await menu.waitFor();
      await menu.locator(`a[href="${href}"]`).press('Enter');
      assert.equal(new URL(page.url()).hash, href);
      const heading = page.locator(href).getByRole('heading', { name: label });
      assert.equal(
        await heading.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const header = element.ownerDocument.querySelector('.site-header');
          return (
            box.top >= header.getBoundingClientRect().bottom &&
            box.bottom <= globalThis.innerHeight &&
            element.contains(
              element.ownerDocument.elementFromPoint(
                box.left + box.width / 2,
                box.top + box.height / 2,
              ),
            )
          );
        }),
        true,
        `${href}: the destination heading is visible below the fixed shell`,
      );
    }
    await assertProductDestinations(page, () => trigger.click(), menu);
  } finally {
    await fallbackBrowser.close();
  }
});

test('the mobile Products rows link to all four destinations with JavaScript off', async () => {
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
      assert.deepEqual(
        await linkInventory(menu.getByRole('list')),
        landingProducts.map(([href, label]) => [href, label]),
      );
      for (const link of await menu.getByRole('link').all()) {
        const box = await link.boundingBox();
        assert.ok(
          box.width >= 44 && box.height >= 44,
          `${width}: ${await link.textContent()}`,
        );
        await page.keyboard.press('Tab');
        assert.equal(
          await link.evaluate((element) => element.matches(':focus-visible')),
          true,
        );
      }
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      assert.equal(
        await trigger.evaluate((element) => element.matches(':focus-visible')),
        true,
      );
      await trigger.press('Enter');
      // The menu's links, then the guarantee link in the hero lead.
      for (let stop = 0; stop < 12; stop += 1) {
        await page.keyboard.press('Tab');
      }
      await menu.waitFor();
      assert.equal(
        await page.locator('#signup-email').evaluate((field) => {
          const box = field.getBoundingClientRect();
          return (
            field.matches(':focus-visible') &&
            field.ownerDocument.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            ) === field
          );
        }),
        true,
        `${width}: tabbing out of the open menu leaves the signup field visible`,
      );
      await assertProductDestinations(page, () => trigger.press('Enter'), menu);
    } finally {
      await context.close();
    }
  }
});

test('landing section clicks preserve the referral query, signed field and typed email', async (t) => {
  const query = '?ref=ABCDEF123456&utm_source=launch';
  const address = 'guest@example.com';
  const targets = [
    { surface: 'desktop', label: 'Products', fragment: '#products' },
    { surface: 'compact', label: 'Products', fragment: '#products' },
    ...['cards', 'compact', 'footer'].flatMap((surface) =>
      landingProducts.map(([fragment, label]) => ({
        surface,
        label,
        fragment,
      })),
    ),
  ];

  for (const { surface, label, fragment } of targets) {
    await t.test(`${surface}: ${label}`, async () => {
      const context = await browser.newContext({
        viewport: { width: surface === 'compact' ? 390 : 1440, height: 900 },
        reducedMotion: 'reduce',
      });
      try {
        const page = await context.newPage();
        await stubTurnstileScript(page);
        await page.goto(`${browserOrigin}/${query}`);
        const email = page.locator('#signup-email');
        const signedField = page.locator(
          '#join input[name="referral_capture"]',
        );
        const signed = await signedField.inputValue();
        assert.ok(signed, 'the server rendered a signed referral field');
        await email.fill(address);

        const header = page.getByRole('banner');
        const productsLink = header.getByRole('link', {
          name: 'Products',
          exact: true,
        });
        let link;
        if (surface === 'desktop') {
          link = productsLink;
        } else if (surface === 'cards') {
          await productsLink.hover();
          link = header
            .locator('#site-products-menu')
            .getByRole('link', { name: label });
        } else if (surface === 'compact') {
          await header
            .getByRole('button', { name: 'Menu', exact: true })
            .click();
          link = header
            .locator('#site-mobile-menu')
            .getByRole('link', { name: label, exact: true });
        } else {
          link = page
            .getByRole('contentinfo')
            .getByRole('list', { name: 'Products' })
            .getByRole('link', { name: label, exact: true });
        }

        let documentRequests = 0;
        page.on('request', (request) => {
          if (
            request.isNavigationRequest() &&
            request.frame() === page.mainFrame()
          ) {
            documentRequests += 1;
          }
        });
        await link.click();
        const url = new URL(page.url());
        assert.equal(documentRequests, 0, 'no new document request');
        assert.equal(url.hash, fragment);
        assert.equal(url.search, query);
        assert.equal(await signedField.inputValue(), signed);
        assert.equal(await email.inputValue(), address);
      } finally {
        await context.close();
      }
    });
  }
});

test('resizing an open compact menu keeps the theme toggle inside the desktop header', async () => {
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
    const theme = header.locator('valstara-theme-toggle button');
    await page.waitForFunction(
      () =>
        globalThis.customElements.get('valstara-theme-toggle') !== undefined,
    );
    await header
      .getByRole('button', { name: 'Menu', exact: true })
      .press('Enter');
    await menu.waitFor();
    assert.equal(
      await menu.evaluate((element) => element.matches(':popover-open')),
      true,
    );

    await page.setViewportSize({ width: 1024, height: 844 });
    await page.waitForFunction(
      () => {
        const header = globalThis.document.querySelector('.site-header');
        const theme = header.querySelector('valstara-theme-toggle button');
        const box = theme.getBoundingClientRect();
        return (
          box.height > 0 &&
          box.top >= header.getBoundingClientRect().top &&
          box.bottom <= header.getBoundingClientRect().bottom
        );
      },
      null,
      { timeout: 3000 },
    );
    assert.equal(
      await menu.evaluate((element) => element.matches(':popover-open')),
      false,
    );
    await theme.press('Space');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  } finally {
    await context.close();
  }
});

test('the shell passes axe with its menus open in both themes', async () => {
  for (const width of [390, 1440]) {
    for (const colorScheme of ['light', 'dark']) {
      const { context, page } = await openSettled(width, colorScheme);
      try {
        if (width < 1024) {
          await page.getByRole('button', { name: 'Menu', exact: true }).click();
          await page.locator('#site-mobile-menu').waitFor();
        } else {
          await page.locator('[interestfor]').hover();
          await page.locator('#site-products-menu').waitFor();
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

test('trust pages render the same shell without the toggle or any script', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(`${browserOrigin}/legit`);
  assert.equal(await page.getByRole('main').count(), 1);
  assert.equal(await page.locator('valstara-theme-toggle').count(), 0);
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
) {
  const context = await browser.newContext({
    colorScheme,
    reducedMotion,
    viewport: { width, height: 900 },
  });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(`${browserOrigin}${path}`);
  await page.evaluate(() => globalThis.document.fonts.ready);
  return { context, page };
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
      // S-02 (founder, 2026-12-08): the landing page's early-access banner
      // sits above the header.
      const banner = await page.locator('.site-banner').boundingBox();
      const bannerHeight = banner?.height ?? 0;
      near(row.x, left, label);
      near(row.x + row.width, right, label);
      near(row.y, bannerHeight, label);
      near(row.height, height, label);
      const wordmark = await header.locator('.site-name').boundingBox();
      const join = await header.locator('.site-header__join').boundingBox();
      const toggle = await header
        .locator(
          width >= 1024
            ? 'valstara-theme-toggle button'
            : '.site-menu-toggle--mobile',
        )
        .boundingBox();
      near(wordmark.x, left, label);
      near(join.x + join.width, right, label);
      near(toggle.width, 44, label);
      near(toggle.height, 44, label);
      near(join.width, headerJoinBox(width)?.width ?? 160, label);
      near(join.height, 44, label);
      for (const control of [wordmark, join, toggle]) {
        near(control.y + control.height / 2, bannerHeight + height / 2, label);
      }
      const colour = await tokenStyles(page, {
        backgroundColor: 'var(--paper)',
        color: 'var(--line)',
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
      // Scrolled, the header stays at the top: below the fixed banner from
      // 64rem, and at the very top once the in-flow banner has gone.
      near(
        (await header.boundingBox()).y,
        width >= 1024 ? bannerHeight : 0,
        label,
      );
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
      const { left, right, width: content } = containerEdges(width);
      const box = await footer.boundingBox();
      const brand = await footer.locator('.site-footer__brand').boundingBox();
      const [productColumn, companyColumn] = await Promise.all(
        (await footer.locator('.site-footer__column').all()).map((column) =>
          column.boundingBox(),
        ),
      );
      const legalRow = await footer
        .locator('.site-footer__lines')
        .boundingBox();
      near(box.x, 0, where);
      near(box.width, width, where);
      near(brand.y - box.y, 64, where);
      for (const item of [brand, legalRow]) near(item.x, left, where);
      const columnWidth =
        width >= 1024 ? (content - 24) / 4 - 12 : (content - 24) / 2;
      near(productColumn.width, columnWidth, where);
      near(companyColumn.width, columnWidth, where);
      near(
        companyColumn.x - (productColumn.x + productColumn.width),
        24,
        where,
      );
      near(productColumn.y, companyColumn.y, where);
      near(companyColumn.x + companyColumn.width, right, where);
      if (width >= 1024) near(productColumn.y, brand.y, where);
      else assert.ok(productColumn.y >= brand.y + brand.height, where);
      assert.ok(legalRow.y > companyColumn.y + companyColumn.height, where);
      assert.deepEqual(await checkShellLayout(page), [], where);
      await context.close();
    }
  }
});

test('every header and footer link reaches a real route, and footer targets are 44px at small widths', async () => {
  const landing = await openSettled(390, 'light');
  const landingIds = await landing.page.evaluate(() =>
    [...globalThis.document.querySelectorAll('[id]')].map(
      (element) => element.id,
    ),
  );
  await landing.context.close();

  for (const path of ['/', '/legit', '/verify', '/terms']) {
    const { context, page } = await openSettled(1440, 'light', path);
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
    assert.ok(hrefs.length >= 14, `${path}: ${hrefs.length} shell links`);
    for (const href of hrefs) {
      if (href.startsWith('mailto:')) {
        assert.equal(href, 'mailto:support@valstara.com', path);
        continue;
      }
      const target = new URL(href, `${browserOrigin}${path}`);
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
      if (target.pathname === '/prices') {
        // This suite has no flag store, so flags take the lookup-failure
        // fallback, where prices.pages reads off (D-092 Q1 B): /prices
        // answers the documented paused response.
        const headers = response.headers();
        assert.equal(response.status(), 503, `${path}: ${href}`);
        assert.equal(
          headers['retry-after'],
          String(pricesPausedRetryAfterSeconds),
          `${path}: ${href} Retry-After`,
        );
        assert.equal(
          headers['x-robots-tag'],
          'noindex',
          `${path}: ${href} noindex`,
        );
        continue;
      }
      assert.equal(response.status(), 200, `${path}: ${href}`);
    }
    await context.close();
  }

  for (const width of [320, 360, 390]) {
    for (const colorScheme of ['light', 'dark']) {
      const { context, page } = await openSettled(width, colorScheme);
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
    ['/legit', false],
    ['/guarantee', false],
    ['/about', false],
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
      probe.style.color = 'var(--ink)';
      probe.style.backgroundColor = 'var(--surface)';
      probe.style.outlineColor = 'var(--coral)';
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
      backgroundColor: 'var(--wash)',
      color: 'var(--ink)',
      outlineColor: 'var(--wash-strong)',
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
      color: 'var(--ink)',
      outlineColor: 'var(--coral)',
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
    const { context, page } = await openSettled(
      1440,
      colorScheme,
      '/',
      'no-preference',
    );
    const tokens = await tokenStyles(page, {
      animationTimingFunction: 'var(--ease-out)',
      color: 'var(--on-midnight-600)',
      outlineColor: 'var(--on-midnight)',
      textDecorationColor: 'var(--coral-lift)',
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

    const reduced = await openSettled(1440, colorScheme);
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
    const { context, page } = await openSettled(1440, colorScheme);
    const tokens = await tokenStyles(page, {
      color: 'var(--on-midnight)',
      outlineColor: 'var(--coral-lift)',
    });
    // D-102: the legal row follows Company, with Contact last in Company.
    for (const name of [
      'Giveaway rules',
      'Storage',
      'Terms',
      'Privacy',
      'Contact',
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

test('the theme toggle and the secondary Join take the button transitions', async () => {
  for (const [path, selector] of [
    ['/', 'valstara-theme-toggle button'],
    ['/verify', '.site-header__join'],
  ]) {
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
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector('valstara-theme-toggle button')
          ?.disabled === false,
    );
    const rest = await control.evaluate(shellLinkState);
    assert.match(rest.property, /box-shadow/u, selector);
    assert.match(rest.property, /transform/u, selector);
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
