import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { Buffer } from 'node:buffer';
import { fileURLToPath, URLSearchParams } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';

import { landingCopy } from '../src/copy/landing.ts';
import { signupFormCopy } from '../src/copy/signup.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { entranceEnded } from './helpers/motion.mjs';
import { renderLanding } from './helpers/landing-render.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  checkRegionLayout,
  designWidths,
} from '../scripts/design/layout-checks.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// The centred hero (founder, 2026-12-03), measured at rest in this file's
// pinned browser: the H1 straight under the navigation, the lead, the note,
// the form (no visible label, no hint, no card), and the midnight frame with
// its three cards of three products. The sizes follow the tokens; the order,
// the alignment, the gaps and the behaviour are asserted, not a table of
// boxes, because the copy sets the height of every block.

const execFileAsync = promisify(execFile);
const browserContainer = `velskins-landing-hero-playwright-${process.pid}`;
const appServerStartupTimeoutMilliseconds = 30_000;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const themes = ['light', 'dark'];
const tolerance = 1;

let app;
let browser;
let browserOrigin;
let hostOrigin;
let browserServer;
let browserServerError;
let giveawayOpenPage;
let signupsPausedPage;
let referralsOffPage;
let referralsOnPage;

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
      `Landing hero browser could not reach the app server. ${String(lastError)}\n${app.output() || '(no server output)'}`,
    );
  } finally {
    await context.close();
  }
}

before(async () => {
  await ensureAppBuild();
  // The flag variants are rendered by a server reading real campaign_flag
  // rows; the browser then loads that HTML at this app's origin, so its
  // stylesheets and island come from the same build.
  const referralsOff = { key: 'referral.enabled', enabled: false };
  [giveawayOpenPage, signupsPausedPage, referralsOffPage, referralsOnPage] = [
    (
      await renderLanding({
        flags: [{ key: 'giveaway.open', enabled: true }, referralsOff],
      })
    ).body,
    (
      await renderLanding({
        flags: [{ key: 'signup.enabled', enabled: false }],
      })
    ).body,
    (await renderLanding({ flags: [referralsOff] })).body,
    (await renderLanding()).body,
  ];
  // No reachable database: every flag falls back to its registered default
  // (signup on, giveaway off).
  app = await startAppServer({
    label: 'Landing hero test',
    env: () => ({
      ADMIN_CREDENTIAL: 'landing-hero-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:55432/unused-hero',
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'landing-hero-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'landing-hero-referral-secret',
      RESEND_API_KEY: 'landing-hero-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'landing-hero-turnstile-secret',
    }),
  });
  hostOrigin = `http://127.0.0.1:${app.port}`;
  browserOrigin = `http://host.docker.internal:${app.port}`;
  browser = await connectBrowser(await startBrowserServer());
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

// Opens the landing page, or a flag variant's HTML served at the app origin.
async function openHero({
  width,
  height = 900,
  colorScheme = 'light',
  html,
  reducedMotion,
}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme,
    reducedMotion,
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.abort(),
  );
  if (html !== undefined) {
    // A document fulfilled by the test cannot load unrouted subresources in
    // the connected browser, so its same-origin requests are answered from
    // the running app server (as openRoute does for the built 500 page).
    await context.route(`${browserOrigin}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/')
        return route.fulfill({
          body: html,
          contentType: 'text/html; charset=utf-8',
        });
      if (route.request().method() !== 'GET')
        return route.fulfill({ status: 204 });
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
  const page = await context.newPage();
  await page.goto(browserOrigin);
  await page.evaluate(() => globalThis.document.fonts.ready);
  // Geometry is read at rest, after the hero entrance (E11.5-11l).
  await entranceEnded(page);
  return { context, page };
}

// Every box and style the assertions read, measured once per page.
function measureHero(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const box = (element) => {
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top + globalThis.scrollY,
        right: rect.right,
        bottom: rect.bottom + globalThis.scrollY,
        width: rect.width,
        height: rect.height,
      };
    };
    const pick = (selector) => box(document.querySelector(selector));
    const style = (selector) => {
      const element = document.querySelector(selector);
      if (element === null) return null;
      const computed = getComputedStyle(element);
      return {
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        fontWeight: computed.fontWeight,
        letterSpacing: computed.letterSpacing,
        paddingLeft: Number.parseFloat(computed.paddingLeft),
        display: computed.display,
        textAlign: computed.textAlign,
      };
    };
    const cards = [...document.querySelectorAll('#join .hero-card')].map(
      (card) => ({
        position: Number(card.dataset.heroCard),
        visible: card.getClientRects().length > 0,
        box: box(card),
        products: [...card.querySelectorAll('.hero-product')].map(box),
      }),
    );
    return {
      viewport: document.documentElement.clientWidth,
      viewportHeight: globalThis.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      header: pick('body > header'),
      hero: pick('#join'),
      heroStyle: style('#join'),
      container: pick('#join [data-design-container]'),
      h1: pick('#landing-title'),
      h1Style: style('#landing-title'),
      lead: pick('.landing-hero__body'),
      leadStyle: style('.landing-hero__body'),
      form: pick('#join valstara-signup-form'),
      card: pick('#join valstara-signup-form form'),
      input: pick('#signup-email'),
      submit: pick('#join [data-submit]'),
      submitStyle: style('#join [data-submit]'),
      micro: pick('#join form > .signup-age'),
      consent: pick('#join .signup-marketing'),
      note: pick('.landing-hero__note'),
      noteStyle: style('.landing-hero__note'),
      frame: pick('.landing-hero__frame'),
      cards,
      moreLine: pick('#join .hero-offers__more'),
      guaranteeLine: pick('#join .hero-offers__guarantee'),
      productsHeading: pick('#products h2'),
    };
  });
}

function near(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} is not within ${tolerance}px of ${expected}`,
  );
}

// A box's horizontal centre.
const centre = (box) => box.left + box.width / 2;

// Three cards of three products, all on screen at every width: side by side
// from 1024px, one under the other below, each whole inside the frame.
function assertCards(hero, width, where) {
  assert.equal(hero.cards.length, 3, where);
  assert.deepEqual(
    hero.cards.map(({ position }) => position),
    [1, 2, 3],
    where,
  );
  const inside = (inner, outer) =>
    inner.left >= outer.left - 0.5 &&
    inner.right <= outer.right + 0.5 &&
    inner.top >= outer.top - 0.5 &&
    inner.bottom <= outer.bottom + 0.5;
  for (const card of hero.cards) {
    assert.ok(card.visible, `card ${card.position} shows, ${where}`);
    assert.ok(inside(card.box, hero.frame), `${card.position}, ${where}`);
    assert.equal(card.products.length, 3, `${card.position}, ${where}`);
    for (const product of card.products)
      assert.ok(inside(product, card.box), `${card.position}, ${where}`);
  }
  hero.cards.slice(1).forEach((card, index) => {
    const before = hero.cards[index];
    if (width >= 1024) {
      near(card.box.top, before.box.top, `one row, ${where}`);
      near(card.box.width, before.box.width, `equal widths, ${where}`);
      near(card.box.height, before.box.height, `equal heights, ${where}`);
      assert.ok(card.box.left > before.box.right, `left to right, ${where}`);
    } else {
      near(card.box.left, before.box.left, `one column, ${where}`);
      assert.ok(card.box.top > before.box.bottom, `stacked, ${where}`);
    }
  });
  // The brands line above the cards, the guarantee line under them
  // (founder, 2026-12-04).
  const firstCard = Math.min(...hero.cards.map(({ box }) => box.top));
  const lastCard = Math.max(...hero.cards.map(({ box }) => box.bottom));
  assert.ok(hero.moreLine.bottom <= firstCard, `the line above them, ${where}`);
  assert.ok(
    hero.guaranteeLine.top >= lastCard,
    `the guarantee under them, ${where}`,
  );
  assert.ok(inside(hero.moreLine, hero.frame), where);
  assert.ok(inside(hero.guaranteeLine, hero.frame), where);
}

// The form and its button are on the first screen.
test('the field and its button are above the fold on desktop, tablet and phone, in both themes and both giveaway states', async () => {
  for (const colorScheme of themes) {
    for (const html of [referralsOffPage, giveawayOpenPage]) {
      for (const [width, height] of [
        [1920, 1080],
        [1440, 900],
        [1280, 720],
        [1024, 768],
        [820, 1180],
        [768, 1024],
        [390, 844],
        [360, 640],
      ]) {
        const { context, page } = await openHero({
          width,
          height,
          colorScheme,
          html,
        });
        const hero = await measureHero(page);
        const where = `${width} × ${height}, ${colorScheme}`;
        near(hero.hero.top, hero.header.bottom, `under the header, ${where}`);
        for (const key of ['h1', 'lead', 'note', 'input', 'submit'])
          assert.ok(
            hero[key].top >= hero.header.bottom - tolerance &&
              hero[key].bottom <= height,
            `${key} on the first screen, ${where}: ${hero[key].bottom}`,
          );
        await context.close();
      }
    }
  }
});

test('the hero reads H1, lead, note, form, cards in one centred column, at every test width in both themes', async () => {
  for (const colorScheme of themes) {
    for (const width of heroWidths) {
      const { context, page } = await openHero({
        width,
        colorScheme,
        html: referralsOffPage,
      });
      const hero = await measureHero(page);
      const where = `${width}px, ${colorScheme}`;
      const middle = centre(hero.container);
      assert.equal(hero.heroStyle.textAlign, 'center', where);
      for (const key of ['h1', 'lead', 'note', 'card', 'frame'])
        near(centre(hero[key]), middle, `${key} centred, ${where}`);
      // The founder's rhythm (2026-12-04), larger from 48rem: 24px section
      // padding and the H1's own margin, then a step to each part.
      const wide = width >= 768;
      near(
        hero.h1.top - hero.header.bottom,
        wide ? 56 : 40,
        `H1 at the top, ${where}`,
      );
      near(hero.lead.top - hero.h1.bottom, wide ? 24 : 16, `lead, ${where}`);
      near(hero.note.top - hero.lead.bottom, wide ? 40 : 32, `note, ${where}`);
      // S-02 (founder, 2026-12-08): the note is the form's label, 8px above.
      near(hero.card.top - hero.note.bottom, 8, `form, ${where}`);
      near(hero.input.top, hero.card.top, `the field opens the form, ${where}`);
      // S-02 (founder, 2026-12-08): the cards stand on the hero's ground,
      // --space-8 under the form from 48rem and --space-5 below.
      near(
        hero.frame.top - hero.card.bottom,
        width >= 768 ? 64 : 40,
        `frame, ${where}`,
      );
      near(hero.hero.bottom - hero.frame.bottom, 24, `the end, ${where}`);
      near(hero.frame.left, hero.container.left, where);
      near(hero.frame.width, hero.container.width, where);
      assert.ok(hero.lead.width <= 720 + tolerance, where);
      assert.ok(hero.card.width <= 560 + tolerance, where);
      assert.deepEqual(
        [hero.leadStyle.fontSize, hero.leadStyle.lineHeight],
        width >= 768 ? ['20px', '28px'] : ['16px', '24px'],
        where,
      );
      assert.deepEqual(
        [hero.noteStyle.fontSize, hero.noteStyle.lineHeight],
        ['14px', '20px'],
        where,
      );
      near(hero.input.height, 48, where);
      near(hero.submit.height, 48, where);
      if (width >= 768) {
        near(hero.submit.top, hero.input.top, `one row, ${where}`);
        near(hero.submit.left - hero.input.right, 8, `row gap, ${where}`);
      } else {
        near(hero.submit.top - hero.input.bottom, 12, `button, ${where}`);
        near(hero.input.width, hero.card.width, where);
        near(hero.submit.width, hero.card.width, where);
      }
      assert.equal(hero.micro, null, `no age line, ${where}`);
      assert.ok(hero.scrollWidth <= width, `no overflow, ${where}`);
      await context.close();
    }
  }
});

// A stand-in for Cloudflare's api.js, served at its real URL, so the island's
// own render call mounts it. Like the real widget with appearance:
// 'interaction-only', it mounts a 0px child on the first keystroke and grows
// to its drawn size (300 × 65, or 150 × 140 compact) only between its before- and after-interactive
// callbacks.
const turnstileStandIn = `
  globalThis.turnstile = {
    render(container, options) {
      const widget = globalThis.document.createElement('div');
      widget.style.cssText = 'width: 0; height: 0';
      container.append(widget);
      globalThis.turnstileStandIn = {
        size: options.size,
        open() {
          options['before-interactive-callback']?.();
          // Cloudflare's sizes: normal 300 × 65, compact 150 × 140.
          widget.style.cssText =
            options.size === 'compact'
              ? 'width: 150px; height: 140px'
              : 'width: 300px; height: 65px';
        },
        close() {
          widget.style.cssText = 'width: 0; height: 0';
          options['after-interactive-callback']?.();
        },
      };
      return 'stand-in';
    },
    reset() {},
  };
`;

test('the Turnstile slot sits 12px under the button only while Cloudflare shows the widget', async () => {
  for (const colorScheme of themes) {
    for (const [width, consentGap] of [
      [1440, 16],
      [390, 16],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme,
      });
      await context.route('https://challenges.cloudflare.com/**', (route) =>
        route.fulfill({
          body: turnstileStandIn,
          contentType: 'text/javascript',
        }),
      );
      const page = await context.newPage();
      await page.goto(browserOrigin);
      const slot = () =>
        page.evaluate(() => {
          const { document } = globalThis;
          const bottom = (selector) =>
            document.querySelector(selector).getBoundingClientRect().bottom;
          const top = (selector) =>
            document.querySelector(selector).getBoundingClientRect().top;
          return {
            micro: bottom('#join [data-submit]'),
            slotTop: top('#join [data-turnstile-container]'),
            slotBottom: bottom('#join [data-turnstile-container]'),
            consent: top('#join .signup-marketing'),
          };
        });
      const label = `${width}px, ${colorScheme}`;

      // The first keystroke mounts the hidden widget: no gap appears.
      await page.locator('#signup-email').fill('a');
      await page.waitForFunction(
        () => globalThis.turnstileStandIn !== undefined,
      );
      const hidden = await slot();
      near(
        hidden.consent - hidden.micro,
        consentGap,
        `hidden widget, ${label}`,
      );

      // Cloudflare needs interaction: the widget opens under the button.
      await page.evaluate(() => globalThis.turnstileStandIn.open());
      const open = await slot();
      near(open.slotTop - open.micro, 12, `widget under the button, ${label}`);
      near(open.slotBottom - open.slotTop, 65, `widget height, ${label}`);
      near(
        open.consent - open.slotBottom,
        consentGap,
        `checkbox below, ${label}`,
      );

      // The challenge is done: the slot gives its space back.
      await page.evaluate(() => globalThis.turnstileStandIn.close());
      const closed = await slot();
      near(
        closed.consent - closed.micro,
        consentGap,
        `widget closed, ${label}`,
      );
      await context.close();
    }
  }
});

// E11.5-12: Cloudflare's normal widget is a fixed 300px wide. On a screen
// too narrow for it (320px), the island asks for the compact widget, so the
// open check never overflows the page. E11.9-03 named rewrite: the form has
// no card padding, so its content box is 312px at 360 and the normal widget
// fits there; the rule (compact below a 300px content box) is unchanged.
test('the open Turnstile widget fits the form card at every design width', async () => {
  for (const width of designWidths) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    await context.route('https://challenges.cloudflare.com/**', (route) =>
      route.fulfill({ body: turnstileStandIn, contentType: 'text/javascript' }),
    );
    const page = await context.newPage();
    await page.goto(browserOrigin);
    await page.locator('#signup-email').fill('a');
    await page.waitForFunction(() => globalThis.turnstileStandIn !== undefined);
    await page.evaluate(() => globalThis.turnstileStandIn.open());
    const fit = await page.evaluate(() => {
      const { document } = globalThis;
      const form = document.querySelector('#join form');
      const widget = document.querySelector(
        '#join [data-turnstile-container] > div',
      );
      const box = form.getBoundingClientRect();
      const style = globalThis.getComputedStyle(form);
      return {
        size: globalThis.turnstileStandIn.size,
        contentWidth:
          box.width -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight),
        contentRight: box.right - Number.parseFloat(style.paddingRight),
        widgetRight: widget.getBoundingClientRect().right,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });
    assert.equal(
      fit.size,
      width < 360 ? 'compact' : 'normal',
      `widget size at ${width}px`,
    );
    assert.equal(
      fit.size,
      fit.contentWidth < 300 ? 'compact' : 'normal',
      `widget size follows the form's content box at ${width}px`,
    );
    assert.ok(
      fit.widgetRight <= fit.contentRight + 0.5,
      `widget inside the form at ${width}px`,
    );
    assert.ok(
      fit.scrollWidth <= fit.clientWidth,
      `no horizontal overflow at ${width}px`,
    );
    assert.deepEqual(
      await checkRegionLayout(page, ['#join']),
      [],
      `open-widget hero layout at ${width}px`,
    );
    await context.close();
  }
});

test('the three cards of three products stand whole inside the frame at every design width', async () => {
  for (const width of designWidths) {
    const { context, page } = await openHero({ width });
    const hero = await measureHero(page);
    assertCards(hero, width, `${width}px`);
    assert.ok(
      hero.frame.left >= hero.container.left - 0.5 &&
        hero.frame.right <= hero.container.right + 0.5,
      `the frame stays on the container at ${width}`,
    );
    await context.close();
  }
});

test('the products are lists of live text with loaded, same-origin, decorative logos', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openHero({ width });
    const frame = page.locator('.landing-hero__frame');
    assert.equal(await frame.getAttribute('aria-hidden'), null);
    assert.equal(await frame.locator('[aria-hidden]').count(), 0);
    const accessible = await frame.ariaSnapshot({ timeout: 5_000 });
    assert.match(accessible, /^- list:/mu, 'the cards are a list');
    const names = await frame
      .locator('.hero-product__name')
      .evaluateAll((items) => items.map((item) => item.textContent.trim()));
    assert.equal(names.length, 9);
    for (const name of names) assert.ok(accessible.includes(name), name);
    const logos = await frame.locator('img').evaluateAll((images) =>
      images.map((image) => ({
        alt: image.getAttribute('alt'),
        loaded: image.complete && image.naturalWidth > 0,
        sameOrigin:
          new URL(image.currentSrc).origin === globalThis.location.origin,
        ratio:
          image.getBoundingClientRect().width /
          image.getBoundingClientRect().height,
        natural: image.naturalWidth / image.naturalHeight,
      })),
    );
    assert.equal(logos.length, 9);
    for (const logo of logos) {
      assert.equal(logo.alt, '');
      assert.ok(logo.loaded, 'the same-origin logo loads');
      assert.ok(logo.sameOrigin, 'the logo is same-origin');
      assert.ok(Math.abs(logo.ratio - logo.natural) < 0.05);
    }
    await context.close();
  }
});

test('the giveaway line stands under the button with the giveaway open, and no age line shows without it', async () => {
  const full = `${signupFormCopy.giveawayAgeStatement} ${signupFormCopy.freeEntryDisclosure} ${signupFormCopy.giveawayRulesLink}${signupFormCopy.giveawayRulesLinkEnd}`;
  assert.equal(
    full,
    'The giveaway is for people aged 18 and over. No purchase necessary. See the giveaway rules.',
  );
  for (const width of [1440, 390]) {
    const open = await openHero({ width, html: giveawayOpenPage });
    const line = open.page.locator('#join form > .signup-age');
    assert.equal(await line.textContent(), full);
    const link = line.locator('a');
    assert.equal(await link.getAttribute('href'), '/giveaway/rules');
    assert.equal(await link.textContent(), signupFormCopy.giveawayRulesLink);
    const order = await open.page.evaluate(() => {
      const form = globalThis.document.querySelector(
        '#join valstara-signup-form form',
      );
      const at = (selector) =>
        form.querySelector(selector).getBoundingClientRect().top;
      return [at('[data-submit]'), at('.signup-age'), at('.signup-marketing')];
    });
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    await open.context.close();

    const closed = await openHero({ width });
    assert.equal(await closed.page.locator('.signup-age').count(), 0);
    await closed.context.close();
  }
});

test('with signups paused the panel replaces the form, and no closing form shows, and the header Join scrolls to it', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openHero({
      width,
      height: width === 1440 ? 900 : 844,
      html: signupsPausedPage,
    });
    assert.equal(await page.locator('#join valstara-signup-form').count(), 0);
    assert.equal(await page.locator('input[name="email"]').count(), 0);
    assert.equal(await page.locator('.landing-facts').count(), 0);
    assert.equal(
      await page.locator('#join [name="marketing_opt_in"]').count(),
      0,
    );
    const panel = page.locator('#join .landing-paused');
    assert.equal(
      await panel.getByRole('heading', { level: 2 }).textContent(),
      landingCopy.paused.heading,
    );
    // The frame stays; the note over the form leaves with it.
    assert.ok(await page.locator('#join .landing-hero__frame').isVisible());
    assert.equal(await page.locator('.landing-hero__note').count(), 0);

    assert.equal(await page.locator('#join-close').count(), 0);
    for (const trigger of ['body > header a[href="#join"]']) {
      await page.evaluate(() =>
        globalThis.scrollTo(0, globalThis.document.body.scrollHeight),
      );
      await page.locator(trigger).click();
      await page.waitForFunction(() => {
        const rect = globalThis.document
          .querySelector('#join .landing-paused')
          .getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= globalThis.innerHeight;
      });
      assert.equal(new URL(page.url()).hash, '#join');
    }
    await context.close();
  }
});

// The enforced landing check renders the default flags, where the microline
// has no link. With the giveaway open, the rules link's 44px hit area must
// neither fall short nor stick out of the microline at any design width.
test('with the giveaway open, the hero passes the layout checks at every design width, in both themes', async () => {
  for (const colorScheme of themes) {
    for (const width of designWidths) {
      const { context, page } = await openHero({
        width,
        colorScheme,
        html: giveawayOpenPage,
      });
      assert.deepEqual(
        await checkRegionLayout(page, ['#join']),
        [],
        `giveaway-open hero layout, ${colorScheme}, ${width}px`,
      );
      if (width < 768) {
        const link = await page
          .locator('#join form .signup-age a[href="/giveaway/rules"]')
          .boundingBox();
        assert.ok(link.height >= 44, `rules link target ${link.height}px`);
      }
      await context.close();
    }
  }
});

async function heroAxeViolations(page) {
  return page.evaluate(async () => {
    const result = await globalThis.axe.run(
      globalThis.document.querySelector('#join'),
      {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
        },
      },
    );
    return result.violations.map((violation) => ({
      id: violation.id,
      targets: violation.nodes.map((node) => node.target),
    }));
  });
}

test('the hero and its flag variants pass WCAG axe in both themes', async () => {
  for (const [variant, html] of [
    ['default', undefined],
    ['giveaway open', giveawayOpenPage],
    ['signups paused', signupsPausedPage],
  ]) {
    for (const colorScheme of themes) {
      for (const width of [1440, 390]) {
        const { context, page } = await openHero({ width, colorScheme, html });
        await page.addScriptTag({ content: axe.source });
        assert.deepEqual(
          await heroAxeViolations(page),
          [],
          `hero axe, ${variant}, ${colorScheme}, ${width}px`,
        );
        await context.close();
      }
    }
  }
});

const heroWidths = [1440, 1024, 768, 390, 320];

// The hero's boxes relative to the H1, and its finish.
function measureTextColumn(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const base = document
      .querySelector('#landing-title')
      .getBoundingClientRect();
    const box = (selector) => {
      const element = document.querySelector(selector);
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      return [
        rect.left - base.left,
        rect.top - base.top,
        rect.width,
        rect.height,
      ];
    };
    // The tokens as this theme resolves them, through a probe element.
    const probe = document.createElement('div');
    document.body.append(probe);
    const resolve = (property, value) => {
      probe.style.setProperty(property, value);
      return getComputedStyle(probe).getPropertyValue(property);
    };
    const tokens = {
      midnight: resolve('color', 'var(--midnight)'),
      shadowMock: resolve('box-shadow', 'var(--shadow-mock)'),
      focusOutline: resolve('outline', 'var(--focus-width) solid var(--coral)'),
    };
    probe.remove();
    const form = getComputedStyle(
      document.querySelector('#join valstara-signup-form form'),
    );
    const frame = getComputedStyle(
      document.querySelector('.landing-hero__frame'),
    );
    return {
      top:
        base.top -
        document.querySelector('body > header').getBoundingClientRect().bottom,
      h1: box('#landing-title'),
      lead: box('.landing-hero__body'),
      form: box('#join valstara-signup-form form'),
      input: box('#signup-email'),
      button: box('#join [data-submit]'),
      consent: box('#join label.signup-marketing'),
      note: box('.landing-hero__note'),
      frame: box('.landing-hero__frame'),
      finish: {
        formBackground: form.backgroundColor,
        formShadow: form.boxShadow,
        formPadding: form.paddingTop,
        frameBackground: frame.backgroundColor,
        frameImage: frame.backgroundImage,
        frameRadius: frame.borderTopLeftRadius,
        frameShadow: frame.boxShadow,
        h1Wrap: getComputedStyle(document.querySelector('#landing-title'))
          .textWrapStyle,
        heroAlign: getComputedStyle(document.querySelector('#join')).textAlign,
      },
      tokens,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
}

// S-02 (founder, 2026-12-08): the product cards stand on the hero's own
// ground; the frame is no longer a midnight panel.
test('the form and the product cards stand on the hero ground, in both themes', async () => {
  for (const colorScheme of themes) {
    for (const width of heroWidths) {
      const { context, page } = await openHero({
        width,
        colorScheme,
        html: referralsOffPage,
      });
      assert.equal(await page.locator('.signup-referral').count(), 0);
      const where = `${width}px, ${colorScheme}`;
      const { finish, scrollWidth } = await measureTextColumn(page);
      assert.equal(finish.formBackground, 'rgba(0, 0, 0, 0)', where);
      assert.equal(finish.formShadow, 'none', where);
      assert.equal(finish.formPadding, '0px', where);
      assert.equal(finish.frameBackground, 'rgba(0, 0, 0, 0)', where);
      assert.equal(finish.frameImage, 'none', where);
      assert.equal(finish.frameShadow, 'none', where);
      assert.equal(finish.h1Wrap, 'balance', where);
      assert.equal(finish.heroAlign, 'center', where);
      assert.ok(scrollWidth <= width, `no overflow, ${where}`);
      await context.close();
    }
  }
});

// The disclosure adds its height to the form, and the frame and the Products
// heading move down by exactly that.
test('the enabled referral disclosure fits the hero collapsed and expanded at all five canvas widths in both themes', async () => {
  for (const colorScheme of themes) {
    for (const width of heroWidths) {
      const options = { width, colorScheme, reducedMotion: 'reduce' };
      const off = await openHero({ ...options, html: referralsOffPage });
      const baseline = await measureHero(off.page);
      await off.context.close();
      const { context, page } = await openHero({
        ...options,
        html: referralsOnPage,
      });
      try {
        const summary = page.locator('#join .signup-referral > summary');
        const disclosure = page.locator('#join .signup-referral');
        const field = page.getByRole('textbox', {
          name: signupFormCopy.referralLabel,
          exact: true,
        });
        await page.addScriptTag({ content: axe.source });

        for (const expanded of [false, true]) {
          const where = `${width}px, ${colorScheme}, ${expanded ? 'expanded' : 'collapsed'}`;
          const column = await measureTextColumn(page);
          const hero = await measureHero(page);
          const box = await summary.boundingBox();
          const scroll = await page.evaluate(() => globalThis.scrollY);
          // --space-1, --tap-min, then (when open) --space-1 + the
          // Field label's --leading-1, --space-1 and --control-height.
          const extra = 8 + 44 + (expanded ? 8 + 20 + 8 + 48 : 0);
          // S-02 (founder, 2026-12-08): the note no longer names the
          // referral way in, but the early-access banner above the header
          // does; below 64rem it is in flow, so a longer banner moves the
          // whole hero down by its extra lines.
          const noteGrowth = hero.note.height - baseline.note.height;
          const bannerShift = hero.hero.top - baseline.hero.top;
          near(
            hero.card.height,
            baseline.card.height + extra,
            `form height, ${where}`,
          );
          near(box.x, hero.card.left, `summary alignment, ${where}`);
          near(box.width, hero.card.width, `summary width, ${where}`);
          near(box.height, 44, `summary target, ${where}`);
          near(
            box.y + scroll - hero.consent.bottom,
            8,
            `space below the marketing field, ${where}`,
          );
          const last = expanded ? await field.boundingBox() : box;
          near(
            hero.card.bottom - last.y - last.height - scroll,
            0,
            `the form ends at its last control, ${where}`,
          );
          near(hero.card.width, baseline.card.width, `form width, ${where}`);
          near(
            hero.note.top,
            baseline.note.top + bannerShift,
            `note position, ${where}`,
          );
          near(
            hero.frame.top - baseline.frame.top,
            extra + noteGrowth + bannerShift,
            `frame position, ${where}`,
          );
          near(
            hero.frame.height,
            baseline.frame.height,
            `frame height, ${where}`,
          );
          near(
            hero.productsHeading.top - baseline.productsHeading.top,
            extra + noteGrowth + bannerShift,
            `Products position, ${where}`,
          );
          assert.ok(
            column.scrollWidth <= width,
            `no horizontal overflow, ${where}`,
          );
          if (expanded) {
            const label = await page
              .locator('label[for="signup-referral"]')
              .boundingBox();
            const input = await field.boundingBox();
            near(label.x, box.x, `label alignment, ${where}`);
            near(
              label.y - box.y - box.height,
              8,
              `space above label, ${where}`,
            );
            near(input.x, box.x, `input alignment, ${where}`);
            near(input.width, box.width, `input width, ${where}`);
            near(
              input.y - label.y - label.height,
              8,
              `spacing inside Field, ${where}`,
            );
            near(input.height, 48, `input target, ${where}`);
          } else {
            assert.equal(
              await field.count(),
              0,
              `collapsed field excluded, ${where}`,
            );
          }
          assert.deepEqual(await checkRegionLayout(page, ['#join']), [], where);
          assert.deepEqual(await heroAxeViolations(page), [], where);

          await page.locator('#signup-marketing').focus();
          await page.keyboard.press('Tab');
          assert.equal(
            await summary.evaluate((node) => node.matches(':focus-visible')),
            true,
            where,
          );
          assert.equal(
            await summary.evaluate(
              (node) => globalThis.getComputedStyle(node).outline,
            ),
            column.tokens.focusOutline,
            `visible summary focus outline, ${where}`,
          );
          await page.keyboard.press(expanded ? 'Space' : 'Enter');
          assert.equal(
            await disclosure.evaluate((node) => node.open),
            !expanded,
            where,
          );
          if (!expanded) {
            await page.keyboard.press('Tab');
            assert.equal(
              await field.evaluate((node) => node.matches(':focus-visible')),
              true,
              where,
            );
            assert.notEqual(
              await field.evaluate(
                (node) => globalThis.getComputedStyle(node).boxShadow,
              ),
              'none',
              where,
            );
            await page.keyboard.press('Shift+Tab');
            assert.equal(
              await summary.evaluate((node) => node.matches(':focus-visible')),
              true,
              where,
            );
          }
        }
      } finally {
        await context.close();
      }
    }
  }
});

test('the cached hero prefills each request and the no-JS native POST reaches the real Turnstile rejection', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    await context.route('https://challenges.cloudflare.com/**', (route) =>
      route.abort(),
    );
    const page = await context.newPage();
    for (const code of ['MAYA', 'OTHER']) {
      const landing = await page.goto(`${browserOrigin}/?ref=${code}`);
      assert.ok(landing?.ok());
      assert.equal((await landing.allHeaders())['set-cookie'], undefined);
      assert.equal(
        await page.locator('#join input[name="referral_prefill"]').inputValue(),
        code,
      );
      assert.equal(await page.locator('#signup-referral').inputValue(), code);
      assert.equal(
        await page.locator('#join .signup-referral').getAttribute('open'),
        null,
      );
    }
    const notice = page.locator('#join noscript > .signup-notice');
    assert.equal(await notice.isVisible(), true);
    assert.equal(
      (await notice.textContent()).trim(),
      signupFormCopy.javaScriptRequired,
    );
    assert.equal(await page.locator('[data-dock]').isHidden(), true);
    // The form's CSS entrance moves the disclosure even with JavaScript off.
    await page.evaluate(() => globalThis.document.fonts.ready);
    await entranceEnded(page);
    await page
      .locator('#join')
      .getByText(signupFormCopy.referralToggle, { exact: true })
      .click();
    await page
      .locator('#join')
      .getByLabel(signupFormCopy.referralLabel, { exact: true })
      .fill('TYPED');
    await page.locator('#signup-email').fill('no-script@example.test');
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === `${browserOrigin}/api/signup` &&
          response.request().method() === 'POST',
      ),
      page.locator('#join [data-submit]').click(),
    ]);
    const submitted = new URLSearchParams(response.request().postData());
    assert.equal(submitted.get('referral_code'), 'TYPED');
    assert.equal(submitted.get('referral_prefill'), 'OTHER');
    assert.ok(submitted.get('referral_capture'));
    assert.equal(submitted.get('turnstile_token'), '');
    assert.equal(response.status(), 400);
    assert.equal((await response.json()).error.code, 'challenge_failed');
  } finally {
    await context.close();
  }
});

test('the paused panel takes the form’s place, centred and at most 560px wide', async () => {
  for (const colorScheme of themes) {
    for (const width of [1440, 390]) {
      const where = `${width}px, ${colorScheme}`;
      const { context, page } = await openHero({
        width,
        colorScheme,
        html: signupsPausedPage,
      });
      const [lead, panel, frame] = await Promise.all(
        ['.landing-hero__body', '.landing-paused', '.landing-hero__frame'].map(
          (selector) => page.locator(`#join ${selector}`).boundingBox(),
        ),
      );
      near(panel.width, width === 1440 ? 560 : 342, where);
      near(panel.x + panel.width / 2, width / 2, where);
      near(panel.y - (lead.y + lead.height), 16, where);
      // S-02 (founder, 2026-12-08): the product cards stand on the hero's
      // ground, --space-8 under the form from 48rem and --space-5 below.
      near(frame.y - (panel.y + panel.height), width === 1440 ? 64 : 40, where);
      await context.close();
    }
  }
});

// The injected clock: the page's animation timeline is stopped before it
// loads, so every entrance is still at its first frame when the test reads
// it, however long the load takes. The test then sets each animation's time.
async function frozenPage(context) {
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Animation.enable');
  await session.send('Animation.setPlaybackRate', { playbackRate: 0 });
  await page.goto(browserOrigin);
  await page.evaluate(() => globalThis.document.fonts.ready);
  return page;
}

// The hero's entrance, read in the page. Every animation is held at its
// first frame (as first paint draws it), or at `time` ms, and each entering
// element reports its kind, timing, resting travel and effective opacity.
function heroEntrance(page, time = 0) {
  return page.evaluate((at) => {
    const { document, getComputedStyle } = globalThis;
    const animations = document.getAnimations();
    const rest = new Map();
    // The resting boxes, read with every animation held off.
    const hold = document.createElement('style');
    hold.textContent = '#join * { animation: none !important; }';
    document.head.append(hold);
    const watched = {
      h1: '#landing-title',
      lede: '.landing-hero__body',
      form: '#join valstara-signup-form form',
      input: '#signup-email',
      button: '#join [data-submit]',
      consent: '.signup-consent',
      note: '.landing-hero__note',
      frame: '.landing-hero__frame',
    };
    for (const [name, selector] of Object.entries(watched))
      rest.set(
        name,
        document.querySelector(selector).getBoundingClientRect().top,
      );
    hold.remove();
    // Only time-based animations hold a frame of the entrance. The
    // catalogue's scroll-driven reveals (E11.5-11n) are on a view timeline,
    // which takes no time value, and are outside the hero.
    for (const animation of document.getAnimations()) {
      if (!(animation.timeline instanceof globalThis.DocumentTimeline))
        continue;
      animation.pause();
      animation.currentTime = at;
    }
    const opacity = (element) => {
      let value = 1;
      for (let node = element; node !== null; node = node.parentElement)
        value *= Number(getComputedStyle(node).opacity);
      return value;
    };
    const entering = [...document.querySelectorAll('#join [data-enter]')].map(
      (element) => {
        const [animation] = element.getAnimations();
        if (animation === undefined)
          return { kind: element.getAttribute('data-enter'), name: null };
        const keyframes = animation.effect.getKeyframes();
        return {
          kind: element.getAttribute('data-enter'),
          name: animation.animationName,
          endTime: Math.round(animation.effect.getComputedTiming().endTime),
          properties: [
            ...new Set(
              keyframes
                .flatMap((keyframe) => Object.keys(keyframe))
                .filter(
                  (key) =>
                    ![
                      'offset',
                      'easing',
                      'composite',
                      'computedOffset',
                    ].includes(key),
                ),
            ),
          ].sort(),
          from: keyframes[0],
        };
      },
    );
    const state = {};
    for (const [name, selector] of Object.entries(watched)) {
      const element = document.querySelector(selector);
      state[name] = {
        translate: getComputedStyle(element).translate,
        travel: element.getBoundingClientRect().top - rest.get(name),
        opacity: opacity(element),
        animations: element.getAnimations().length,
      };
    }
    return { entering, state, total: animations.length };
  }, time);
}

test('the entrance runs once, ends by 580ms, keeps the H1 and form usable, and travels as specified', async () => {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 1440 ? 900 : 844 },
    });
    await context.route('https://challenges.cloudflare.com/**', (route) =>
      route.abort(),
    );
    const page = await frozenPage(context);
    const first = await heroEntrance(page, 0);
    const where = `${width}px`;

    // The entering elements in document order: 0 the H1, 1 the lead, 2 the
    // note, 3 the form. The frame never waits.
    assert.deepEqual(
      first.entering.map(({ kind, name, endTime, properties }) => [
        kind,
        name,
        endTime,
        properties.join(' '),
      ]),
      [
        ['shift', 'motion-enter-shift', 400, 'translate'],
        ['', 'motion-enter', 460, 'opacity translate'],
        ['', 'motion-enter', 520, 'opacity translate'],
        ['shift', 'motion-enter-shift', 580, 'translate'],
      ],
      where,
    );
    assert.ok(
      Math.max(...first.entering.map((entry) => entry.endTime)) <= 580,
      `the hero entrance ends by 580ms, ${where}`,
    );

    // At first paint the H1, the field and the button are fully opaque.
    for (const name of ['h1', 'input', 'button'])
      assert.equal(first.state[name].opacity, 1, `${name} opaque, ${where}`);
    // Everything that enters starts --enter-distance (12px) low. The
    // checkbox rides the form, and the frame never moves.
    const travel = (name) => first.state[name].travel;
    near(travel('h1'), 12, `H1 travel, ${where}`);
    for (const name of ['lede', 'note', 'form', 'consent'])
      near(
        travel(name),
        travel('h1'),
        `${name} travels as far as the H1, ${where}`,
      );
    assert.equal(travel('frame'), 0, `the frame never waits, ${where}`);
    assert.equal(first.state.frame.opacity, 1, `the frame shows, ${where}`);
    assert.equal(first.state.frame.animations, 0, where);
    await context.close();
  }
});

test('typing into the field during the entrance works, and focus leaves nothing to replay', async () => {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    await context.route('https://challenges.cloudflare.com/**', (route) =>
      route.abort(),
    );
    const page = await frozenPage(context);
    // Held mid-entrance, after the card has started to rise.
    const mid = await heroEntrance(page, 300);
    assert.ok(mid.state.form.travel > 0, 'the card is still rising');
    await page.locator('#signup-email').click();
    await page.keyboard.type('alex@example.com');
    assert.equal(
      await page.locator('#signup-email').inputValue(),
      'alex@example.com',
    );
    // Focus put the card and everything in it at rest at once.
    const focused = await heroEntrance(page, 300);
    for (const name of ['form', 'input', 'button'])
      assert.deepEqual(
        [focused.state[name].travel, focused.state[name].animations],
        [0, 0],
        `${name} at rest while focused, ${width}px`,
      );
    // Focus leaves while the entrance would still be running: the card and
    // its field and button stay at rest, and nothing that focus entered
    // starts again.
    await page.locator('#landing-title').click();
    const left = await heroEntrance(page, 300);
    for (const name of ['form', 'input', 'button'])
      assert.deepEqual(
        [left.state[name].travel, left.state[name].animations],
        [0, 0],
        `${name} still at rest after focus leaves mid-entrance, ${width}px`,
      );
    assert.equal(
      await page.evaluate(
        () =>
          globalThis.document.querySelector('.signup-entry').getAnimations()
            .length,
      ),
      0,
      `the card's entrance does not resume, ${width}px`,
    );
    await context.close();

    // On a fresh page whose entrance has run, focus in and out of the card
    // starts nothing again.
    const fresh = await openHero({ width });
    await fresh.page.locator('#signup-email').focus();
    await fresh.page.locator('#landing-title').click();
    const after = await fresh.page.evaluate(() =>
      [...globalThis.document.querySelectorAll('#join [data-enter]')].map(
        (element) => [
          element.getAnimations().length,
          globalThis.getComputedStyle(element).opacity,
          globalThis.getComputedStyle(element).translate,
        ],
      ),
    );
    for (const entry of after)
      assert.deepEqual(entry, [0, '1', 'none'], `no replay, ${width}px`);
    await fresh.context.close();
  }
});

test('with reduced motion the hero renders at rest, with no entrance, in the same boxes', async () => {
  for (const colorScheme of themes) {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme,
        reducedMotion: 'reduce',
      });
      await context.route('https://challenges.cloudflare.com/**', (route) =>
        route.abort(),
      );
      const page = await context.newPage();
      await page.goto(browserOrigin);
      const where = `${width}px, ${colorScheme}`;
      const state = await page.evaluate(() =>
        [...globalThis.document.querySelectorAll('#join [data-enter]')].map(
          (element) => {
            const style = globalThis.getComputedStyle(element);
            return [
              element.getAnimations().length,
              style.opacity,
              style.translate,
              style.rotate,
              style.scale,
            ];
          },
        ),
      );
      assert.equal(state.length, 4, where);
      for (const entry of state)
        assert.deepEqual(entry, [0, '1', 'none', 'none', 'none'], where);
      assert.equal(
        await page.evaluate(() => globalThis.document.getAnimations().length),
        0,
        where,
      );
      await page.evaluate(() => globalThis.document.fonts.ready);
      const reduced = await measureTextColumn(page);
      await context.close();

      const moving = await openHero({ width, colorScheme });
      const rested = await measureTextColumn(moving.page);
      for (const key of [
        'lead',
        'form',
        'input',
        'button',
        'consent',
        'note',
        'frame',
      ])
        reduced[key].forEach((value, axis) =>
          near(rested[key][axis], value, `${key} at rest, ${where}`),
        );
      near(rested.top, reduced.top, `H1 at rest, ${where}`);
      await moving.context.close();
    }
  }
});
