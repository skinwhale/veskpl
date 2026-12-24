import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';

import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { checkRegionLayout } from '../scripts/design/layout-checks.mjs';
import { entranceEnded } from './helpers/motion.mjs';
import { renderLanding } from './helpers/landing-render.mjs';
import { loopIssues } from './helpers/redesign-motion.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// Steps follows E11.9-09 and D-121.
const execFileAsync = promisify(execFile);
const browserContainer = `velskins-landing-catalogue-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const themes = ['light', 'dark'];
const tolerance = 1;

const stepWidths = [1440, 1024, 1023, 768, 390, 320];
let app;
let browser;
let browserOrigin;
let browserServer;

function near(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} is not ${expected}`,
  );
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
  // No reachable database: every flag falls back to its registered default.
  app = await startAppServer({
    label: 'Landing catalogue test',
    env: () => ({
      ADMIN_CREDENTIAL: 'landing-catalogue-admin-credential-32',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL:
        'postgresql://unused:unused@127.0.0.1:55432/unused-catalogue',
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'landing-catalogue-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'landing-catalogue-referral-secret',
      RESEND_API_KEY: 'landing-catalogue-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'landing-catalogue-turnstile-secret',
    }),
  });
  browserOrigin = `http://host.docker.internal:${app.port}`;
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
});

// Geometry is read at rest: in a reduced-motion context, which by design
// rule 12 is the at-rest layout (E11.5-11i). Motion tests open with motion
// allowed and wait for the hero's entrance to end.
async function openLanding({
  width,
  height = 900,
  colorScheme = 'light',
  motion = false,
  javaScriptEnabled = true,
}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme,
    javaScriptEnabled,
    reducedMotion: motion ? 'no-preference' : 'reduce',
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.abort(),
  );
  const page = await context.newPage();
  await page.goto(browserOrigin);
  await page.evaluate(() => globalThis.document.fonts.ready);
  if (motion) await entranceEnded(page);
  return { context, page };
}

function measureSteps(page) {
  return page.locator('#how').evaluate((section) => {
    const { document, getComputedStyle } = globalThis;
    const rect = (node) => {
      const { x, y, width, height, right, bottom } =
        node.getBoundingClientRect();
      return { x, y, width, height, right, bottom };
    };
    const surface = (node) => {
      const style = getComputedStyle(node);
      return {
        background: style.backgroundColor,
        ground: style.backgroundImage,
        color: style.color,
        radius: style.borderTopLeftRadius,
        shadow: style.boxShadow,
      };
    };
    const token = (name, property) => {
      const probe = document.createElement('span');
      probe.style[property] = `var(--${name})`;
      section.append(probe);
      const value = getComputedStyle(probe)[property];
      probe.remove();
      return value;
    };
    const heading = section.querySelector('h2');
    return {
      viewport: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      section: rect(section),
      heading: rect(heading),
      titleSize: getComputedStyle(heading).fontSize,
      list: rect(section.querySelector('ol')),
      cards: [...section.querySelectorAll('li')].map((card) => {
        const disc = card.querySelector('.steps__disc');
        const title = card.querySelector('h3');
        const line = card.querySelector('p');
        const panel = card.querySelector('.steps__panel');
        const mock = card.querySelector('.steps__mock');
        return {
          box: rect(card),
          disc: rect(disc),
          title: rect(title),
          line: rect(line),
          panel: rect(panel),
          mock: rect(mock),
          discText: disc.textContent.trim(),
          discStyle: surface(disc),
          discFont: getComputedStyle(disc).fontFamily,
          titleWeight: getComputedStyle(title).fontWeight,
          lineColor: getComputedStyle(line).color,
          panelHidden: panel.getAttribute('aria-hidden'),
          panelStyle: surface(panel),
          mockStyle: surface(mock),
          arrows: card
            .querySelector('.steps__track')
            .querySelectorAll('svg, .steps__arrow').length,
        };
      }),
      tokens: {
        ink: token('ink-700', 'color'),
        muted: token('ash-300', 'color'),
        outline: token('ash-500', 'color'),
        paper: token('bone-50', 'color'),
        coral: token('ash-300', 'color'),
        surface: token('ink-800', 'color'),
        ground: token('panel-ground', 'backgroundImage'),
        mock: token('shadow-mock', 'boxShadow'),
        mono: token('font-mono', 'fontFamily'),
        display: token('text-display-2', 'fontSize'),
      },
    };
  });
}

test('keyboard traversal reaches the footer, with no stop in Steps', async () => {
  for (const [width, motion] of [
    [1440, true],
    [1440, false],
    [390, true],
    [390, false],
  ]) {
    const { context, page } = await openLanding({ width, motion });
    const stops = [];
    for (let press = 0; press < 200; press += 1) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => {
        const { body, activeElement } = globalThis.document;
        if (!activeElement || activeElement === body) return null;
        return {
          inSteps: activeElement.closest('#how') !== null,
          inFooter: activeElement.closest('footer') !== null,
          id: activeElement.id,
        };
      });
      if (stop === null) break;
      stops.push(stop);
      if (stop.inFooter) break;
    }
    assert.ok(stops.at(-1)?.inFooter, `${width}px reaches the footer`);
    assert.ok(
      stops.every(({ inSteps }) => !inSteps),
      `${width}px Steps has no tab stop with motion ${motion}`,
    );
    await context.close();
  }
});

test('Steps uses the redesign grid at every ticket width in both themes', async () => {
  for (const width of stepWidths) {
    for (const colorScheme of themes) {
      const { context, page } = await openLanding({ width, colorScheme });
      const { viewport, scrollWidth, section, heading, list, cards } =
        await measureSteps(page);
      const where = `${width}px ${colorScheme}`;
      const desktop = width >= 1024;
      const content = Math.min(width - 48, 1280);
      const cardWidth = desktop ? (content - 48) / 3 : content;
      assert.equal(scrollWidth, viewport, `${where} overflow`);
      assert.equal(cards.length, 2, where);
      near(heading.x, (width - content) / 2, where);
      near(heading.y, section.y, where);
      near(list.x, heading.x, where);
      near(list.y, heading.bottom + 32, where);
      near(list.width, content, where);
      for (const [index, card] of cards.entries()) {
        const label = `${where} card ${index + 1}`;
        near(
          card.box.x,
          list.x + (desktop ? index * (cardWidth + 24) : 0),
          label,
        );
        near(
          card.box.y,
          desktop || index === 0 ? list.y : cards[index - 1].box.bottom + 24,
          label,
        );
        near(card.box.width, cardWidth, label);
        near(card.disc.x, card.box.x, label);
        near(card.disc.width, 32, label);
        near(card.disc.height, 32, label);
        near(card.title.y, card.disc.bottom + 8, label);
        assert.ok(card.line.y >= card.title.bottom + 7, label);
        assert.ok(card.panel.y >= card.line.bottom + 15, label);
        near(card.panel.x, card.box.x, label);
        near(card.panel.width, cardWidth, label);
        near(card.panel.height, 220, label);
        near(
          card.mock.x + card.mock.width / 2,
          card.panel.x + cardWidth / 2,
          label,
        );
        near(
          card.mock.y + card.mock.height / 2,
          card.panel.y + card.panel.height / 2,
          label,
        );
        if (desktop) near(card.panel.y, cards[0].panel.y, label);
        // The number alone, with no arrow (founder, 2026-12-04).
        assert.equal(card.arrows, 0, label);
      }
      assert.deepEqual(await checkRegionLayout(page, ['#how']), [], where);
      await context.close();
    }
  }
});

test('Steps uses the brand tokens for its discs, cards and illustrations in both themes', async () => {
  for (const width of [1440, 1024, 768, 390]) {
    for (const colorScheme of themes) {
      const { context, page } = await openLanding({ width, colorScheme });
      const { cards, tokens, titleSize } = await measureSteps(page);
      const label = `${width}px ${colorScheme}`;
      assert.equal(titleSize, tokens.display, label);
      for (const [index, card] of cards.entries()) {
        assert.equal(card.discText, String(index + 1), label);
        assert.equal(card.discStyle.background, tokens.ink, label);
        assert.equal(card.discStyle.color, tokens.paper, label);
        assert.equal(card.discStyle.radius, '999px', label);
        assert.equal(card.discFont, tokens.mono, label);
        assert.equal(card.titleWeight, '600', label);
        assert.equal(card.lineColor, tokens.muted, label);
        assert.equal(card.panelHidden, 'true', label);
        assert.equal(card.panelStyle.ground, tokens.ground, label);
        assert.equal(card.panelStyle.radius, '12px', label);
        assert.equal(card.mockStyle.background, tokens.surface, label);
        assert.equal(card.mockStyle.radius, '12px', label);
        assert.equal(card.mockStyle.shadow, tokens.mock, label);
      }
      await context.close();
    }
  }
});

test('Steps renders the join and confirm cards with referrals on and off', async () => {
  const { body: referralOnBody } = await renderLanding({
    flags: [{ key: 'referral.enabled', enabled: true }],
  });
  const hostOrigin = `http://127.0.0.1:${app.port}`;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.abort(),
  );
  await context.route(`${browserOrigin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (`${url.pathname}${url.search}` === '/') {
      return route.fulfill({
        body: referralOnBody,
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
  const page = await context.newPage();
  await page.goto(browserOrigin);
  await page.evaluate(() => globalThis.document.fonts.ready);
  const steps = page.locator('#how');
  assert.equal(
    await steps
      .getByRole('heading', { level: 2 })
      .innerText()
      .then((text) => text.replace(/\s+/gu, ' ')),
    'Join in two steps. Then share your link to earn rewards.',
  );
  const cards = steps.locator('li');
  assert.deepEqual(await cards.locator('h3').allTextContents(), [
    'Enter your email address',
    'Confirm your email',
  ]);
  assert.deepEqual(await cards.locator('p').allTextContents(), [
    'Joining is free. No credit card and no password.',
    'Follow the link in our email to confirm your place.',
  ]);
  await context.close();

  const { body } = await renderLanding({
    flags: [
      { key: 'referral.enabled', enabled: false },
      { key: 'giveaway.open', enabled: true },
    ],
  });
  const section = /<section\b[^>]*\bid="how"[^>]*>[\s\S]*?<\/section>/u.exec(
    body,
  )?.[0];
  assert.ok(section, 'Steps renders with referrals off');
  assert.equal([...section.matchAll(/<li\b/gu)].length, 2);
  assert.match(
    section,
    /Follow the link in our email to confirm your place\./u,
  );
  assert.doesNotMatch(section, /<meter\b|friends confirmed|Share your link/u);
  // No looping motion, so no pause control (founder, 2026-12-03).
  assert.doesNotMatch(section, /pause/iu);
});

// The rest state of the Steps cards.
function readMotion(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const state = (element) => {
      const style = getComputedStyle(element);
      const animation = element
        .getAnimations()
        .find((running) => !(running instanceof globalThis.CSSTransition));
      return {
        opacity: Number(style.opacity),
        translate: style.translate,
        transform: style.transform,
        visibility: style.visibility,
        hasBox: element.getBoundingClientRect().height > 0,
        name: style.animationName,
        timeline: style.animationTimeline,
        progress: animation?.effect.getComputedTiming().progress ?? null,
        top: element.getBoundingClientRect().top,
      };
    };
    return {
      steps: [
        ...document.querySelectorAll(
          '#how :is(h2, li, h3, p, .steps__panel, .steps__mock)',
        ),
      ].map(state),
      viewport: globalThis.innerHeight,
    };
  });
}

async function scrollToTop(page, selector, fraction) {
  await page.evaluate(
    ([target, at]) => {
      const element = globalThis.document.querySelector(target);
      const top = element.getBoundingClientRect().top + globalThis.scrollY;
      globalThis.scrollTo({
        top: top - globalThis.innerHeight * at,
        behavior: 'instant',
      });
    },
    [selector, fraction],
  );
  // A scroll-driven animation updates in the next rendering frames.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        globalThis.requestAnimationFrame(() =>
          globalThis.requestAnimationFrame(resolve),
        ),
      ),
  );
}

const atRestState = (element) =>
  element.opacity === 1 && element.translate === 'none';

test('nothing in "How it works" moves, and the two cards stay at rest as the page scrolls', async () => {
  for (const width of [1440, 1024, 1023, 768, 390, 320]) {
    const { context, page } = await openLanding({ width, motion: true });
    for (const fraction of [1.1, 0.98, 0.7, 0.2, 0, -1]) {
      await scrollToTop(page, '#how', fraction);
      const { steps } = await readMotion(page);
      assert.equal(steps.length, 11);
      assert.ok(
        steps.every(
          (step) =>
            atRestState(step) &&
            step.transform === 'none' &&
            step.visibility === 'visible' &&
            step.hasBox &&
            step.name === 'none',
        ),
        `${width} at ${fraction}`,
      );
      assert.equal(await page.locator('#how [data-reveal]').count(), 0);
    }
    // No arrow and no animation (founder, 2026-12-04).
    assert.equal(
      await page
        .locator('#how')
        .evaluate((section) => section.getAnimations({ subtree: true }).length),
      0,
      `${width}`,
    );
    assert.deepEqual(await loopIssues(page), []);
    await context.close();
  }
});

test('under reduced motion nothing in "How it works" moves', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openLanding({ width });
    for (const fraction of [0.98, 0.7]) {
      await scrollToTop(page, '#how ol > li', fraction);
      const moving = await page.evaluate(
        () =>
          globalThis.document
            .getAnimations()
            .filter((animation) => animation.effect?.target?.closest?.('#how'))
            .length,
      );
      assert.equal(moving, 0, `${width} nothing animates`);
      await scrollToTop(page, '#how ol > li', 0.98);
      const motion = await readMotion(page);
      for (const element of motion.steps)
        assert.ok(atRestState(element), `${width} at rest`);
    }
    await context.close();
  }
});

test('with animations unsupported, "How it works" is at rest', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openLanding({ width, motion: true });
    await page.addStyleTag({
      content: '*, *::before, *::after { animation: none !important; }',
    });
    for (const fraction of [0.98, 0.5]) {
      await scrollToTop(page, '#how ol > li', fraction);
      const motion = await readMotion(page);
      for (const element of motion.steps)
        assert.ok(atRestState(element), `${width} at rest`);
    }
    await context.close();
  }
});

test('"How it works" passes WCAG axe in both themes', async () => {
  for (const colorScheme of themes) {
    for (const [width, motion] of [
      [1440, false],
      [390, false],
      [1440, true],
    ]) {
      const { context, page } = await openLanding({
        width,
        colorScheme,
        motion,
      });
      await page.addScriptTag({ content: axe.source });
      for (const selector of ['#how']) {
        const violations = await page.evaluate(
          async (scope) =>
            (
              await globalThis.axe.run(
                globalThis.document.querySelector(scope),
                {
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
                },
              )
            ).violations.map((violation) => ({
              id: violation.id,
              nodes: violation.nodes.map((node) => node.target.join(' ')),
            })),
          selector,
        );
        assert.deepEqual(violations, [], `${selector} ${width} ${colorScheme}`);
      }
      await context.close();
    }
  }
});
