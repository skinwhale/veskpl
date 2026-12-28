import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { firefox } from 'playwright';
import axe from 'axe-core';
import { entranceEnded, scrollSettled } from './helpers/motion.mjs';

import { landingCopy } from '../src/copy/landing.ts';
import { layoutCopy } from '../src/copy/layout.ts';
import {
  checkPageLayout,
  designWidths,
  enforcedPages,
} from '../scripts/design/layout-checks.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

const execFileAsync = promisify(execFile);
const browserContainer = `velskins-landing-playwright-${process.pid}`;
const appServerStartupTimeoutMilliseconds = 30_000;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';

let app;
let browser;
let browserOrigin;
let browserServer;
let browserServerEndpoint;
let browserServerError;
let hostOrigin;
let signedInLanding;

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

async function waitForBrowserAppServer() {
  const deadline =
    globalThis.performance.now() + appServerStartupTimeoutMilliseconds;
  const context = await browser.newContext();
  await stubTurnstileScript(context);
  const page = await context.newPage();
  let lastError;
  try {
    while (globalThis.performance.now() < deadline) {
      try {
        const response = await page.goto(browserOrigin, { timeout: 2_000 });
        if (response?.ok()) return;
      } catch (error) {
        lastError = error;
      }
      if (app.server.exitCode !== null) break;
      await new Promise((resolve) => globalThis.setTimeout(resolve, 100));
    }
    throw new Error(
      `Landing theme browser could not reach the app server. ${String(lastError)}\n${app.output() || '(no server output)'}`,
    );
  } finally {
    await context.close();
  }
}

before(async () => {
  await ensureAppBuild();
  // A reserved port below the kernel's ephemeral range; only a lost bind
  // race is retried (test/helpers/listen-port.mjs).
  // The signed-out cases use the flag registry's defaults without a database.
  app = await startAppServer({
    label: 'Landing theme test',
    env: () => ({
      ADMIN_CREDENTIAL: 'landing-theme-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:55432/unused-landing',
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'landing-theme-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'landing-theme-referral-secret',
      RESEND_API_KEY: 'landing-theme-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'landing-theme-turnstile-secret',
    }),
  });
  hostOrigin = `http://127.0.0.1:${app.port}`;
  browserOrigin = `http://host.docker.internal:${app.port}`;
  browserServerEndpoint = await startBrowserServer();
  browser = await connectBrowser(browserServerEndpoint);
  await waitForBrowserAppServer();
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

async function pageBackground(page) {
  return page.evaluate(
    () => globalThis.getComputedStyle(globalThis.document.body).backgroundColor,
  );
}

async function serveSignedInLanding(page) {
  signedInLanding ??= await renderLanding({
    signedIn: true,
    flags: [{ key: 'signup.enabled', enabled: true }],
  });
  // The app-side fetch authenticates the HTML. The browser needs no cookie.
  await page.route(`${browserOrigin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/' && url.search === '') {
      return route.fulfill({
        body: signedInLanding.body,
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
}

test('the landing page renders every section, under a light and a dark browser preference, at both extremes', async () => {
  const backgroundsByTheme = {};

  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();

    await stubTurnstileScript(page);
    await serveSignedInLanding(page);
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(browserOrigin);

      // The hero and FAQ sections are all
      // present and their copy is on the page.
      await assert.doesNotReject(
        page
          .getByRole('heading', {
            level: 1,
            name: landingCopy.hero.heading,
          })
          .waitFor({ state: 'visible' }),
        `hero heading in ${colorScheme} at ${width}px`,
      );
      // The FAQ is a native disclosure: the second item opens on the page
      // (E11.5-11f, founder-authorised 2026-10-29). E11.9-11 named rewrite
      // (founder-authorised 2026-12-01): the first item is closed on load
      // like the others.
      const faqItems = page.locator('#faq details');
      assert.equal(await faqItems.nth(0).getAttribute('open'), null);
      const secondFaq = faqItems.nth(1);
      assert.equal(await secondFaq.getAttribute('open'), null);
      await secondFaq.locator('summary').click();
      assert.equal(await secondFaq.getAttribute('open'), '');

      // The signed-in visitor has an e-mail field in the join block after the
      // hero and at the end.
      assert.equal(await page.locator('form input[name="email"]').count(), 2);

      // No horizontal overflow at either extreme, in either theme.
      const scrollWidth = await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      );
      assert.ok(
        scrollWidth <= width,
        `no horizontal overflow in ${colorScheme} at ${width}px (content ${scrollWidth})`,
      );
    }

    backgroundsByTheme[colorScheme] = await pageBackground(page);
    await context.close();
  }

  // The site is dark-only (ADR-010): the browser preference does not change the ground.
  assert.equal(backgroundsByTheme.light, backgroundsByTheme.dark);
});

test('rendered landing, leaderboard and document headings use display tracking', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await stubTurnstileScript(page);
    // E4-12 named rewrite (founder-authorised 2026-12-28, D-243): the
    // leaderboard is off by default, so /leaderboard is rendered once with
    // leaderboard.public on, and the island's poll is aborted so it keeps both
    // panels through its unavailable state. Every other request goes to the
    // file's server through the fetch-and-fulfil route below (D-244): in the
    // containerised Firefox, a fulfilled document loads no subresource the
    // test does not also fulfil. The two specific routes are registered after
    // it, so they take precedence.
    await page.route(`${browserOrigin}/**`, async (route) => {
      const url = new URL(route.request().url());
      const response = await globalThis.fetch(
        `${hostOrigin}${url.pathname}${url.search}`,
      );
      return route.fulfill({
        status: response.status,
        contentType: response.headers.get('content-type') ?? undefined,
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    const leaderboardPage = await renderLanding({
      flags: [{ key: 'leaderboard.public', enabled: true }],
      paths: ['/leaderboard'],
    });
    await page.route(`${browserOrigin}/leaderboard`, (route) =>
      route.fulfill({
        body: leaderboardPage.body,
        contentType: 'text/html; charset=utf-8',
      }),
    );
    await page.route(`${browserOrigin}/api/leaderboard**`, (route) =>
      route.abort(),
    );
    for (const [path, selector] of [
      ['/', '#landing-title'],
      ['/leaderboard', '.leaderboard-panel h2'],
      ['/giveaway/rules', '.document__prose h2'],
    ]) {
      const response = await page.goto(browserOrigin + path);
      assert.ok(response?.ok(), path);
      const headings = page.locator(selector);
      assert.ok((await headings.count()) > 0, `${path} ${selector}`);
      for (const heading of await headings.all()) {
        const { size, spacing, label } = await heading.evaluate((node) => {
          const style = globalThis.getComputedStyle(node);
          return {
            size: Number.parseFloat(style.fontSize),
            spacing: Number.parseFloat(style.letterSpacing),
            label: node.textContent.trim(),
          };
        });
        assert.ok(
          Math.abs(spacing - size * -0.025) < 0.001,
          `${path} ${label}: expected ${size * -0.025}px, got ${spacing}px`,
        );
      }
    }
  } finally {
    await context.close();
  }
});

test('the ref-less landing response varies only by flag generation while ref bypasses', async () => {
  const cacheable = await globalThis.fetch(hostOrigin, {
    headers: { 'CF-IPCountry': 'SE' },
  });
  assert.equal(
    cacheable.headers.get('cache-control'),
    'public, max-age=0, s-maxage=10',
  );
  assert.equal(cacheable.headers.get('vary'), 'X-Velskins-Flag-Generation');
  assert.match(
    cacheable.headers.get('x-velskins-flag-generation') ?? '',
    /^[a-f0-9]{16}$/u,
  );

  const referred = await globalThis.fetch(`${hostOrigin}/?ref=signed-ref`);
  assert.equal(referred.headers.get('cache-control'), 'private, no-store');
});

// E5-02 named rewrite (2026-12-26): the above-the-fold case points at the
// hero's call to action; the email field and its button left the hero for
// the join block after it.
test('the landing hero keeps its positioning and its Join visible above the fold', async () => {
  for (const { width, height } of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await stubTurnstileScript(page);
    await serveSignedInLanding(page);
    await page.goto(browserOrigin);
    for (const selector of [
      '#landing-title',
      '.landing-hero a[href="#join"]',
    ]) {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box, `${selector} exists at ${width}px`);
      assert.ok(
        box.y >= 0 && box.y + box.height <= height,
        `${selector} is inside ${width}×${height}: ${JSON.stringify(box)}`,
      );
    }
    await context.close();
  }
});

test('header Join retains the signup email focus from below the hero', async () => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await stubTurnstileScript(page);
    await serveSignedInLanding(page);
    await page.goto(browserOrigin);
    await page.evaluate(() =>
      globalThis.customElements.whenDefined('velskins-join-block'),
    );
    await page.locator('#faq').scrollIntoViewIfNeeded();
    await page.locator('header a[href="#join"]').press('Enter');
    await page.locator('#signup-email:focus-visible').waitFor();
    const field = await page.locator('#signup-email').boundingBox();
    const header = await page.getByRole('banner').boundingBox();
    assert.ok(field.y > header.height);
    assert.ok(field.y + field.height <= page.viewportSize().height);
  } finally {
    await context.close();
  }

  const firefoxBrowser = await firefox.connect(browserServerEndpoint);
  try {
    for (const compactBrowser of [browser, firefoxBrowser]) {
      const compactContext = await compactBrowser.newContext({
        reducedMotion: 'reduce',
        viewport: { width: 390, height: 640 },
      });
      try {
        const page = await compactContext.newPage();
        await page.route('https://challenges.cloudflare.com/**', (route) =>
          route.abort(),
        );
        await serveSignedInLanding(page);
        await page.goto(browserOrigin);
        await page.evaluate(() =>
          globalThis.customElements.whenDefined('velskins-join-block'),
        );
        await page.locator('#faq').scrollIntoViewIfNeeded();
        // The compact bar keeps Join beside the menu button (E5-01 item 8).
        const menu = page.locator('#site-mobile-menu');
        const join = page.locator('header a[href="#join"]');
        await page
          .getByRole('banner')
          .getByRole('button', { name: layoutCopy.menuLabel, exact: true })
          .focus();
        await page.keyboard.press('Tab');
        assert.equal(
          await join.evaluate((link) => link.matches(':focus-visible')),
          true,
        );
        await page.keyboard.press('Enter');
        await page.waitForURL('**/#join');
        await scrollSettled(page);
        const active = await page.evaluate(() => {
          const element = globalThis.document.activeElement;
          return {
            element: element?.id || element?.localName,
            focusVisible: element?.matches(':focus-visible'),
          };
        });
        assert.deepEqual(
          active,
          { element: 'signup-email', focusVisible: true },
          `compact header Join retains visible email focus after scrolling in ${compactBrowser.browserType().name()}`,
        );
        const focusedEmail = page.locator('#signup-email:focus-visible');
        const compactField = await focusedEmail.boundingBox();
        const compactHeader = await page.getByRole('banner').boundingBox();
        assert.ok(compactField.y > compactHeader.height);
        assert.ok(
          compactField.y + compactField.height <= page.viewportSize().height,
          `the focused email fits in the compact viewport: y=${compactField.y}, height=${compactField.height}`,
        );
        assert.equal(await menu.isVisible(), false);
      } finally {
        await compactContext.close();
      }
    }
  } finally {
    await firefoxBrowser.close();
  }
});

test('the header Join focuses the hero email with the island and remains an anchor without script', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await serveSignedInLanding(page);
  await page.goto(browserOrigin);
  await page.evaluate(() =>
    globalThis.customElements.whenDefined('velskins-join-block'),
  );
  await page.locator('.site-header__join').click();
  await page.waitForFunction(
    () => globalThis.document.activeElement?.id === 'signup-email',
  );
  await context.close();

  const noScript = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = await noScript.newPage();
  await staticPage.goto(browserOrigin);
  assert.equal(
    await staticPage.locator('.site-header__join').getAttribute('href'),
    '#join',
  );
  await staticPage.locator('.site-header__join').click();
  assert.equal(new URL(staticPage.url()).hash, '#join');
  await noScript.close();
});

test('the landing joins layout enforcement and passes WCAG axe in both themes', async () => {
  assert.ok(enforcedPages.includes('/'));
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    await stubTurnstileScript(page);
    for (const width of designWidths) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(browserOrigin);
      assert.deepEqual(
        await checkPageLayout(page),
        [],
        `landing layout ${colorScheme} at ${width}px`,
      );
    }
    // axe reads text at rest, after the hero entrance (E11.5-11l): text
    // that is still fading in has no settled contrast to measure.
    await entranceEnded(page);
    await page.addScriptTag({ content: axe.source });
    const violations = await page.evaluate(async () => {
      const result = await globalThis.axe.run(globalThis.document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
        },
      });
      return result.violations.map((violation) => ({
        id: violation.id,
        targets: violation.nodes.map((node) => node.target),
      }));
    });
    assert.deepEqual(violations, [], `landing axe ${colorScheme}`);
    await context.close();
  }
});

// Loads the landing page with every font delayed 350ms and measures the
// layout shift its arrival causes. A probe of mono figures with markers
// beside and below them is added to the page: a marker moves if the mono face
// arrives with metrics its fallback did not reserve.
// `withoutFallback` plants the stylesheet with the metric-matched IBM Plex
// Mono fallback removed.
async function fontSwap({ withoutFallback = false } = {}) {
  let plantedOut = false;
  const context = await browser.newContext({
    viewport: { width: 375, height: 900 },
  });
  await context.addInitScript(() => {
    globalThis.__fontLayoutShift = 0;
    globalThis.__fontLayoutShiftSources = [];
    new globalThis.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) {
          globalThis.__fontLayoutShift += entry.value;
          globalThis.__fontLayoutShiftSources.push(
            ...entry.sources.map((source) => ({
              currentRect: source.currentRect.toJSON(),
              node: source.node?.outerHTML,
              previousRect: source.previousRect.toJSON(),
            })),
          );
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.abort(),
  );
  await context.route('**/fonts/*.woff2', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => globalThis.setTimeout(resolve, 350));
    await route.fulfill({ response });
  });
  // The probe goes in as the body opens, before the first paint.
  await context.addInitScript(() => {
    const { document } = globalThis;
    new globalThis.MutationObserver((records, observer) => {
      if (!document.body) return;
      observer.disconnect();
      // Mono figures at the normal line height, with a marker after them on
      // the line and another below: a different advance width moves the
      // first, a different line height the second.
      const probe = document.createElement('p');
      probe.dataset.fontProbe = '';
      probe.textContent = '0123456789'.repeat(2);
      Object.assign(probe.style, {
        margin: '0',
        font: '400 1rem/normal var(--font-mono)',
      });
      const marker = () => {
        const element = document.createElement('span');
        element.dataset.fontProbe = 'marker';
        Object.assign(element.style, {
          display: 'inline-block',
          width: '2rem',
          height: '1rem',
          background: 'currentColor',
        });
        return element;
      };
      probe.append(marker());
      const below = document.createElement('div');
      below.append(marker());
      document.body.prepend(probe, below);
    }).observe(document, { childList: true, subtree: true });
  });
  if (withoutFallback)
    await context.route('**/*.css', async (route) => {
      const response = await route.fetch();
      const css = await response.text();
      const planted = css.replace(
        /@font-face\s*\{[^}]*IBM Plex Mono Fallback[^}]*\}/gu,
        '',
      );
      if (planted !== css) plantedOut = true;
      await route.fulfill({ response, body: planted });
    });

  const page = await context.newPage();
  await page.goto(browserOrigin, { waitUntil: 'domcontentloaded' });
  // The step badges request the mono face on their own; wait for its arrival
  // without loading it from the test.
  await page.waitForFunction(() =>
    globalThis.performance
      .getEntriesByType('resource')
      .some((entry) => entry.name.includes('/fonts/ibm-plex-mono')),
  );
  await page.evaluate(() => globalThis.document.fonts.ready);
  await page.waitForTimeout(100);

  const result = await page.evaluate(() => ({
    cls: globalThis.__fontLayoutShift,
    layoutShiftSources: globalThis.__fontLayoutShiftSources,
    fonts: globalThis.performance
      .getEntriesByType('resource')
      .map((entry) => new URL(entry.name).pathname)
      .filter((name) => name.includes('/fonts/')),
    preloads: [
      ...globalThis.document.querySelectorAll('link[rel="preload"][as="font"]'),
    ].map((link) => link.getAttribute('href')),
  }));
  await context.close();
  assert.equal(plantedOut, withoutFallback, 'the fallback is planted out');
  return result;
}

test('the delayed self-hosted fonts swap with zero rendered CLS and selective preload', async () => {
  const result = await fontSwap();
  assert.equal(result.cls, 0, JSON.stringify(result.layoutShiftSources));
  assert.deepEqual(result.preloads, [
    '/fonts/schibsted-grotesk-latin-wght-normal.woff2',
  ]);
  assert.ok(result.fonts.some((url) => url.includes('schibsted-grotesk')));
  // E11.5-11d (founder-authorised 2026-10-28): the step badges, and later the
  // reward figures, set in IBM Plex Mono. It is requested only as the
  // self-hosted WOFF2, is never preloaded, and arrives with no layout shift.
  assert.deepEqual(
    result.fonts.filter((url) => url.includes('ibm-plex-mono')),
    ['/fonts/ibm-plex-mono-latin-wght-normal.woff2'],
  );
  assert.ok(result.preloads.every((href) => !href.includes('ibm-plex-mono')));
});

test('without the metric-matched IBM Plex Mono fallback, the mono swap shifts the layout', async () => {
  // The planted fixture: the same page with the fallback face removed. The
  // zero-shift assertion above must fail on it.
  const result = await fontSwap({ withoutFallback: true });
  assert.ok(
    result.fonts.includes('/fonts/ibm-plex-mono-latin-wght-normal.woff2'),
  );
  assert.throws(() =>
    assert.equal(result.cls, 0, JSON.stringify(result.layoutShiftSources)),
  );
  assert.ok(
    result.layoutShiftSources.some((source) =>
      source.node?.includes('data-font-probe'),
    ),
    JSON.stringify(result.layoutShiftSources),
  );
});
