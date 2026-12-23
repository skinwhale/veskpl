import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';

import { landingCopy } from '../src/copy/landing.ts';
import { joinCopy, signupCopy, signupFormCopy } from '../src/copy/join.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { maskPendingEmail } from '../src/server/subscriber/member-email.ts';
import { renderLanding } from './helpers/landing-render.mjs';
import { checkPageLayout } from '../scripts/design/layout-checks.mjs';
import {
  entranceEnded,
  focusMotionIssues,
  readStateMotion,
  recordStateMotion,
  scrollSettled,
  transitionsEnded,
} from './helpers/motion.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// E11.5-11h: the mobile sticky signup bar of Sticky.dc.html (seven frames)
// and its placement in Phone.dc.html, at 390 × 844 in both themes. The boxes
// below are the frame's: the bar markup and CSS of each frame were rendered on
// the previous self-hosted sans font at 390px with the annotation layer off, and
// read relative to the bar's top-left. The frame's own `.v p` reset drops the
// field error's stated 8px top margin (its `.emsg` rule; the component sheet
// draws the message 8px under the field), so that margin was restored before
// reading, as E11.5-11g did for the hero. The frames draw a phone with a home
// indicator, so the frame tests emulate its 34px bottom safe area; the
// safe-area test checks the 12px minimum without one. A null is left to the
// page; every other number is asserted with a 1px tolerance. The frames draw
// the giveaway open.
//
// E11.5-11m: the final canvas's frames (docs/design/final-ui, Sticky.dc.html)
// were rendered the same way, with the label as its 13/18 block (the frame
// sets it inline on a 24px line). Frames 2, 4 and 6 are unchanged; frame 5
// takes the busy rows.
//
// E11.9-05 named rewrite: the bar takes the redesign header's look, opaque on
// paper with the header's 1px line hairline along its top edge and no shadow,
// on the header's 24px gutters. So every box inside the bar starts at 24px
// and the rows are 342px wide. The hairline is a 1px top border, so the bar
// is 1px taller and everything in it 1px lower; its padding, the vertical
// rhythm, the safe area and every behaviour, visibility and focus assertion
// are unchanged.

const execFileAsync = promisify(execFile);
const browserContainer = `velskins-sticky-bar-playwright-${process.pid}`;
const appServerStartupTimeoutMilliseconds = 30_000;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const themes = ['light', 'dark'];
const phone = { width: 390, height: 844 };
const homeIndicator = 34;
const clearance = 16;
const tolerance = 1;

const selectors = {
  bar: '[data-dock]',
  input: '#signup-dock-email',
  button: '[data-dock-submit]',
  spinner: '[data-dock-spinner]',
  error: '[data-dock-error]',
  errorIcon: '[data-dock-error] .icon',
  micro: '[data-dock] .signup-age',
  row: '[data-dock-confirmation]',
  done: '[data-dock-confirmation] p',
  doneIcon: '[data-dock-confirmation] p .icon',
  close: '[data-dock-close]',
};

// [x, y, width, height] relative to the bar's top-left, per frame. The
// microline holds its link's lower 12px hit area in its own padding, with a
// matching negative margin, so its box is 12px taller than its two 18px
// lines; nothing below it moves.
// E3-02 re-read the submitting spinner and confirmation text width on the
// approved fonts. All other boxes use the earlier reading.
// E4-02 item 101 re-read the field width and submit button width and x
// from the submit label. Item 102's error-icon and consent remeasurement
// affects the hero. Item 103 re-read the frame 4 bar and error heights
// and the microline y after the neutral rejection gained a line.
const frames = {
  2: {
    bar: [0, null, 390, 137],
    input: [24, 13, 127, 48],
    button: [159, 13, 207, 48],
    micro: [24, 67, 342, 36 + 12],
  },
  4: {
    bar: [0, null, 390, 185],
    input: [24, 13, 127, 48],
    button: [159, 13, 207, 48],
    error: [24, 69, 342, 40],
    errorIcon: [24, 69, 20, 20],
    micro: [24, 115, 342, 36 + 12],
  },
  // E11.5-11m, rule-7 rewrite: in flight the field and the button each take
  // a full row (the final canvas, Sticky.dc.html frame 5, `is-busy`).
  5: {
    bar: [0, null, 390, 193],
    input: [24, 13, 342, 48],
    button: [24, 69, 342, 48],
    spinner: [81.5, 85, 16, 16],
    micro: [24, 123, 342, 36 + 12],
  },
  6: {
    bar: [0, null, 390, 91],
    row: [24, 13, 342, 44],
    done: [24, 23, 159, 24],
    doneIcon: [24, 25, 20, 20],
    close: [297, 13, 69, 44],
  },
};

let app;
let browser;
let browserOrigin;
let hostOrigin;
let browserServer;
let browserServerError;
let giveawayOpenPage;
let giveawayOffPage;
let signupsPausedPage;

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
      `Sticky bar browser could not reach the app server. ${String(lastError)}\n${app.output() || '(no server output)'}`,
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
  [giveawayOpenPage, giveawayOffPage, signupsPausedPage] = [
    (
      await renderLanding({
        signedIn: true,
        flags: [
          { key: 'signup.enabled', enabled: true },
          { key: 'giveaway.open', enabled: true },
        ],
      })
    ).body,
    (
      await renderLanding({
        signedIn: true,
        flags: [
          { key: 'signup.enabled', enabled: true },
          { key: 'giveaway.open', enabled: false },
        ],
      })
    ).body,
    (
      await renderLanding({
        signedIn: true,
        flags: [{ key: 'signup.enabled', enabled: false }],
      })
    ).body,
  ];
  app = await startAppServer({
    label: 'Sticky bar test',
    env: () => ({
      ADMIN_CREDENTIAL: 'sticky-bar-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:55432/unused-sticky',
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'sticky-bar-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'sticky-bar-referral-secret',
      RESEND_API_KEY: 'sticky-bar-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'sticky-bar-turnstile-secret',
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

// A Turnstile stand-in: `success` resolves at once and `pending` never does,
// holding the button on "Completing the security check…".
function installTurnstile(mode) {
  globalThis.turnstile = {
    render(_element, options) {
      if (mode === 'success')
        globalThis.setTimeout(() => options.callback('sticky-token'), 0);
      return 'sticky-widget';
    },
    reset() {},
  };
}

// Opens a landing variant's HTML at the app origin, with its same-origin
// requests answered from the running app server. `safeArea` emulates a
// bottom safe-area inset through the DevTools protocol, as a phone with a
// home indicator reports it.
async function openPage({
  html = giveawayOpenPage,
  viewport = phone,
  colorScheme = 'light',
  reducedMotion = 'no-preference',
  javaScriptEnabled = true,
  safeArea = homeIndicator,
  turnstile = 'success',
}) {
  const context = await browser.newContext({
    viewport,
    colorScheme,
    reducedMotion,
    javaScriptEnabled,
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  if (javaScriptEnabled)
    await context.addInitScript(installTurnstile, turnstile);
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
  const page = await context.newPage();
  if (safeArea > 0) {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { bottom: safeArea },
    });
  }
  await page.goto(browserOrigin);
  await page.evaluate(() => globalThis.document.fonts.ready);
  if (javaScriptEnabled && html !== signupsPausedPage) {
    await page.evaluate(() =>
      globalThis.customElements.whenDefined('velskins-join-block'),
    );
  }
  return { context, page };
}

function json(route, status, body) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

const barShown = () => {
  const bar = globalThis.document.querySelector('[data-dock]');
  return bar !== null && !bar.hidden;
};

// Scrolls the hero form just out of view, onto the catalogue, as frame 2.
async function scrollPastHero(page) {
  await page.evaluate(() => {
    const form = globalThis.document.querySelector(
      '#join velskins-join-block form',
    );
    globalThis.scrollTo(
      0,
      form.getBoundingClientRect().bottom + globalThis.scrollY + 20,
    );
  });
}

async function revealBar(page) {
  await scrollPastHero(page);
  await page.waitForFunction(barShown);
  await settle(page);
}

// Lets the reveal and every state-change transition finish, so boxes and
// colours read at rest, and holds the spinner at its first frame, so its box
// is the drawn 16px square rather than the bounds of a turned one.
async function settle(page) {
  // A pointer or focus change can cancel a transition and start another.
  // Check the live animations each frame so the replacement settles too.
  // The catalogue's scroll-driven reveals and the looping spinner never end.
  await page.waitForFunction(() => {
    const running = globalThis.document
      .getAnimations()
      .some(
        (animation) =>
          animation.timeline instanceof globalThis.DocumentTimeline &&
          animation.playState === 'running' &&
          (animation instanceof globalThis.CSSTransition ||
            animation.effect?.getComputedTiming().iterations === 1),
      );
    return !running;
  });
  await page.evaluate(() => {
    for (const animation of globalThis.document.getAnimations()) {
      if (
        animation instanceof globalThis.CSSAnimation &&
        animation.timeline instanceof globalThis.DocumentTimeline
      ) {
        animation.pause();
        animation.currentTime = 0;
      }
    }
  });
}

function near(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} is not within ${tolerance}px of ${expected}`,
  );
}

// The boxes of every displayed element each selector names, relative to the
// bar's top-left, with the bar's own box in viewport coordinates.
function measure(page) {
  return page.evaluate((entries) => {
    const { document } = globalThis;
    const base = document.querySelector('[data-dock]').getBoundingClientRect();
    const boxes = {};
    for (const [key, selector] of Object.entries(entries)) {
      boxes[key] = [...document.querySelectorAll(selector)]
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return key === 'bar'
            ? [rect.left, rect.top, rect.width, rect.height]
            : [
                rect.left - base.left,
                rect.top - base.top,
                rect.width,
                rect.height,
              ];
        });
    }
    return boxes;
  }, selectors);
}

function assertBoxes(boxes, frame, where) {
  for (const key of Object.keys(selectors)) {
    const expected = frame[key] === undefined ? [] : [frame[key]];
    assert.equal(boxes[key].length, expected.length, `${where}: ${key} count`);
    expected.forEach((box, index) => {
      box.forEach((value, axis) => {
        if (value !== null)
          near(
            boxes[key][index][axis],
            value,
            `${where}: ${key}[${index}] ${'xywh'[axis]}`,
          );
      });
    });
  }
  // Docked: the bar's bottom edge is the viewport's.
  const [, top, , height] = boxes.bar[0];
  near(top + height, phone.height, `${where}: bar bottom`);
}

// The tokens as the browser resolves them in the page's theme.
function resolveTokens(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const probe = document.createElement('div');
    document.body.append(probe);
    const colour = (token) => {
      probe.style.color = `var(--${token})`;
      return getComputedStyle(probe).color;
    };
    const tokens = {
      ink: colour('bone-50'),
      ash300: colour('ash-300'),
      paper: colour('ink-900'),
      coral: colour('crimson-600'),
      coralTint: colour('bone-50-alpha-16'),
      onCoral: colour('bone-50'),
      successIcon: colour('teal-400'),
      error: colour('rose-400'),
      errorText: colour('bone-50'),
      line: colour('ink-600'),
    };
    probe.remove();
    return tokens;
  });
}

function styles(page) {
  return page.evaluate((entries) => {
    const { document, getComputedStyle } = globalThis;
    const read = (selector) => {
      const element = [...document.querySelectorAll(selector)].find(
        (candidate) => candidate.getClientRects().length > 0,
      );
      if (element === undefined) return null;
      const css = getComputedStyle(element);
      return {
        font: `${css.fontSize}/${css.lineHeight} ${css.fontWeight}`,
        color: css.color,
        background: css.backgroundColor,
        shadow: css.boxShadow,
        border: `${css.borderTopWidth} ${css.borderTopColor}`,
        padding: `${css.paddingTop} ${css.paddingRight} ${css.paddingBottom} ${css.paddingLeft}`,
        position: css.position,
        disabled: element.disabled ?? null,
      };
    };
    return Object.fromEntries(
      Object.entries(entries).map(([key, selector]) => [key, read(selector)]),
    );
  }, selectors);
}

// The bar's colours, type and frame, common to every frame that shows it.
async function assertBarStyle(page, where) {
  const tokens = await resolveTokens(page);
  const css = await styles(page);
  assert.equal(css.bar.position, 'fixed', `${where}: docked`);
  // E11.9-05 named rewrite: the header's paper ground and 1px line hairline
  // along the top edge, with no shadow, and its 24px gutters.
  assert.equal(css.bar.background, tokens.paper, `${where}: bar paper`);
  assert.equal(css.bar.border, `1px ${tokens.line}`, `${where}: top hairline`);
  assert.equal(css.bar.shadow, 'none', `${where}: no shadow`);
  assert.equal(
    css.bar.padding,
    `12px 24px ${homeIndicator}px 24px`,
    `${where}: bar padding`,
  );
  return { tokens, css };
}

async function assertMicroline(page, where) {
  const micro = await page.locator(selectors.micro).evaluate((element) => ({
    text: element.textContent,
    link: element.querySelector('a')?.getAttribute('href') ?? null,
    color: globalThis.getComputedStyle(element).color,
    font: `${globalThis.getComputedStyle(element).fontSize}/${globalThis.getComputedStyle(element).lineHeight}`,
  }));
  assert.equal(
    micro.text,
    `${signupFormCopy.giveawayAgeStatement} ${signupFormCopy.freeEntryDisclosure} ${signupFormCopy.giveawayRulesLink}${signupFormCopy.giveawayRulesLinkEnd}`,
    `${where}: microline copy`,
  );
  assert.equal(micro.link, '/giveaway/rules', `${where}: rules link`);
  assert.equal(micro.font, '13px/18px', `${where}: microline 13/18`);
  return micro;
}

async function assertEntryCopy(page, where) {
  assert.equal(
    await page.locator(selectors.bar).getAttribute('aria-label'),
    signupFormCopy.barLabel,
    `${where}: labelled region`,
  );
  assert.equal(
    await page.locator(selectors.bar).getAttribute('role'),
    'region',
    `${where}: region role`,
  );
  assert.equal(
    await page.locator('[data-dock] .signup-dock__label').textContent(),
    signupFormCopy.barEmailLabel,
    `${where}: label`,
  );
  assert.equal(
    await page.locator(selectors.input).getAttribute('placeholder'),
    landingCopy.form.placeholder,
    `${where}: placeholder`,
  );
}

test('frame 1, hero in view: the bar stays hidden while the hero form is on screen', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await openPage({ colorScheme });
    try {
      await page.locator('#signup-email').fill('alex@example.com');
      await page.evaluate(() => new Promise(globalThis.requestAnimationFrame));
      assert.equal(await page.evaluate(barShown), false, colorScheme);
      assert.equal(await page.locator(selectors.bar).isVisible(), false);
      // Scrolled until only the form's last pixel is on screen: still hidden.
      await page.evaluate(() => {
        const form = globalThis.document.querySelector(
          '#join velskins-join-block form',
        );
        globalThis.scrollTo(
          0,
          form.getBoundingClientRect().bottom + globalThis.scrollY - 1,
        );
      });
      await page.evaluate(() => new Promise(globalThis.requestAnimationFrame));
      await page.evaluate(() => new Promise(globalThis.requestAnimationFrame));
      assert.equal(await page.evaluate(barShown), false, colorScheme);
      assert.equal(
        await page.evaluate(
          () => globalThis.document.documentElement.dataset.signupDock,
        ),
        undefined,
        `${colorScheme}: no space reserved`,
      );
    } finally {
      await context.close();
    }
  }
});

test('scrolled through every later section, no content paints over the bar', async () => {
  // Founder report, 2026-12-12: the Triple Guarantee cards and text and the
  // referral progress bar scrolled over the bar. The bar is fixed inside the
  // hero's stacking context, so the hero must sit at the bar's layer.
  const { context, page } = await openPage({ reducedMotion: 'reduce' });
  try {
    await scrollPastHero(page);
    await page.waitForFunction(barShown);
    const covered = await page.evaluate(async () => {
      const bar = globalThis.document.querySelector('[data-dock]');
      const frame = () => new Promise(globalThis.requestAnimationFrame);
      const found = [];
      let checked = 0;
      const end =
        globalThis.document.documentElement.scrollHeight -
        globalThis.innerHeight;
      for (let y = globalThis.scrollY; y <= end; y += 10) {
        globalThis.scrollTo(0, y);
        await frame();
        // Near the footer the bar hides by design (frame 7).
        if (bar.hidden) continue;
        checked += 1;
        const box = bar.getBoundingClientRect();
        for (const x of [8, box.width * 0.25, box.width * 0.5, box.width - 8]) {
          for (const top of [box.top + 2, box.top + box.height / 2]) {
            const element = globalThis.document.elementFromPoint(x, top);
            if (element !== null && !bar.contains(element))
              found.push(`${y}: ${element.tagName}.${element.className}`);
          }
        }
      }
      return { found, checked };
    });
    assert.ok(covered.checked > 100, `checked ${covered.checked} positions`);
    assert.deepEqual(covered.found, []);
  } finally {
    await context.close();
  }
});

test('frame 2, scrolled past the hero: the bar slides in as drawn and the page reserves its height', async () => {
  for (const colorScheme of themes) {
    const where = `frame 2, ${colorScheme}`;
    const { context, page } = await openPage({ colorScheme });
    try {
      await scrollPastHero(page);
      await page.waitForFunction(barShown);
      const reveal = await page.evaluate(() => {
        const [animation] = globalThis.document
          .querySelector('[data-dock]')
          .getAnimations();
        return animation === undefined
          ? null
          : {
              name: animation.animationName,
              duration: animation.effect.getComputedTiming().duration,
              from: animation.effect.getKeyframes()[0].transform,
            };
      });
      assert.ok(reveal !== null, `${where}: the bar slides in`);
      assert.equal(reveal.name, 'signup-dock-in');
      assert.ok(
        reveal.duration >= 150 && reveal.duration <= 200,
        `${where}: slide is 150–200ms, got ${reveal.duration}`,
      );
      assert.equal(reveal.from, 'translateY(100%)', `${where}: from below`);
      await settle(page);
      const boxes = await measure(page);
      assertBoxes(boxes, frames[2], where);
      const { tokens, css } = await assertBarStyle(page, where);
      await assertEntryCopy(page, where);
      // The label is read, not drawn.
      assert.equal(
        await page
          .locator('[data-dock] .signup-dock__label')
          .evaluate((label) => globalThis.getComputedStyle(label).clipPath),
        'inset(50%)',
        where,
      );
      assert.equal(css.button.background, tokens.coral, `${where}: primary`);
      assert.equal(css.button.color, tokens.onCoral, `${where}: on-coral`);
      assert.equal(css.button.font, '16px/24px 600', `${where}: Join 16/24`);
      assert.equal(css.button.padding, '0px 16px 0px 16px', `${where}: 0 16`);
      assert.equal(
        await page.locator(selectors.button).textContent(),
        joinCopy.submit,
      );
      assert.equal(css.input.font, '16px/24px 400', `${where}: field 16/24`);
      const micro = await assertMicroline(page, where);
      assert.equal(micro.color, tokens.ash300, `${where}: microline ink-600`);
      // The page gains bottom padding equal to the bar's height.
      const reserved = await page.evaluate(() =>
        Number.parseFloat(
          globalThis.getComputedStyle(globalThis.document.body).paddingBottom,
        ),
      );
      near(reserved, boxes.bar[0][3], `${where}: body padding = bar height`);
    } finally {
      await context.close();
    }
  }
});

test('frame 3, focus while tabbing: the scroll padding is the bar height plus 16px and focus lands clear of the bar', async () => {
  for (const colorScheme of themes) {
    const where = `frame 3, ${colorScheme}`;
    const { context, page } = await openPage({ colorScheme });
    try {
      await revealBar(page);
      const { bar } = await measure(page);
      const padding = await page.evaluate(() =>
        Number.parseFloat(
          globalThis.getComputedStyle(globalThis.document.documentElement)
            .scrollPaddingBottom,
        ),
      );
      near(padding, bar[0][3] + clearance, `${where}: scroll padding`);
      // Start at the FAQ while the footer is still below the viewport.
      const { summaryTop, summaryBottom, footerTop, height } = await page
        .locator('#faq summary')
        .first()
        .evaluate((summary, gap) => {
          // The closing form: the bar hides once it comes into view.
          const footer = globalThis.document.querySelector('#join-close');
          const height = globalThis.innerHeight;
          globalThis.scrollTo({
            top:
              globalThis.scrollY +
              footer.getBoundingClientRect().top -
              height -
              gap,
            behavior: 'instant',
          });
          const { top, bottom } = summary.getBoundingClientRect();
          return {
            summaryTop: top,
            summaryBottom: bottom,
            footerTop: footer.getBoundingClientRect().top,
            height,
          };
        }, clearance);
      assert.ok(
        summaryTop >= 0 && summaryBottom <= height,
        `${where}: the first FAQ summary is in view`,
      );
      assert.ok(
        footerTop >= height,
        `${where}: the closing form is below view`,
      );
      await page
        .locator('#faq summary')
        .first()
        .evaluate((summary) => summary.focus({ preventScroll: true }));
      await page.waitForFunction(barShown);
      let checked = 0;
      const count = await page.locator('#faq summary').count();
      for (let index = 1; index < count; index += 1) {
        do {
          await page.keyboard.press('Tab');
        } while (
          !(await page.evaluate(() =>
            globalThis.document.activeElement?.matches('#faq summary'),
          ))
        );
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              globalThis.requestAnimationFrame(() =>
                globalThis.requestAnimationFrame(resolve),
              ),
            ),
        );
        // E11.5-11i named rewrite: focus scrolls smoothly, so the read waits
        // for the scroll to end.
        await scrollSettled(page);
        const gap = await page.evaluate(() => {
          const bar = globalThis.document.querySelector('[data-dock]');
          if (bar.hidden) return null;
          return (
            bar.getBoundingClientRect().top -
            globalThis.document.activeElement.getBoundingClientRect().bottom
          );
        });
        if (gap === null) continue;
        checked += 1;
        assert.ok(
          gap >= clearance,
          `${where}: FAQ item ${index + 1} sits ${gap}px above the bar`,
        );
      }
      assert.ok(checked > 0, `${where}: an FAQ item was focused over the bar`);
    } finally {
      await context.close();
    }
  }
});

test('frame 4, inline error: the bar grows upward with the field error linked to the field', async () => {
  for (const colorScheme of themes) {
    const where = `frame 4, ${colorScheme}`;
    const { context, page } = await openPage({ colorScheme });
    try {
      await revealBar(page);
      const before = (await measure(page)).bar[0];
      await page.route('**/api/signup', (route) =>
        json(route, 400, {
          error: { code: 'invalid_email', message: signupCopy.invalidEmail },
        }),
      );
      await page.locator(selectors.input).fill('alex.morgan@example');
      await page.locator(selectors.button).click();
      await page.waitForSelector('[data-dock-error]:visible');
      await settle(page);
      const boxes = await measure(page);
      assertBoxes(boxes, frames[4], where);
      assert.ok(
        boxes.bar[0][1] < before[1],
        `${where}: the bar grows upward (${before[1]} → ${boxes.bar[0][1]})`,
      );
      const { tokens, css } = await assertBarStyle(page, where);
      assert.equal(
        await page.locator('[data-dock-error] [data-message]').textContent(),
        joinCopy.error['error-rejected'],
      );
      assert.equal(
        await page.locator(selectors.input).getAttribute('aria-invalid'),
        'true',
      );
      assert.ok(
        (await page.locator(selectors.input).getAttribute('aria-describedby'))
          .split(' ')
          .includes(await page.locator(selectors.error).getAttribute('id')),
        `${where}: aria-describedby names the message`,
      );
      assert.equal(
        css.input.border,
        `2px ${tokens.error}`,
        `${where}: input error style`,
      );
      assert.equal(css.error.font, '14px/20px 600', `${where}: message 14/20`);
      assert.equal(css.error.color, tokens.errorText, `${where}: error text`);
      assert.equal(css.errorIcon.color, tokens.error, `${where}: error icon`);
      await assertMicroline(page, where);
      // The reserved space follows the taller bar.
      const reserved = await page.evaluate(() =>
        Number.parseFloat(
          globalThis.getComputedStyle(globalThis.document.body).paddingBottom,
        ),
      );
      near(reserved, boxes.bar[0][3], `${where}: body padding follows`);
      // A corrected resubmission clears the error, and the bar shrinks back
      // to frame 2's height. The hero's matching field error clears too, and
      // Chromium's scroll anchoring answers that with a scroll event, which
      // re-measures the bar. Without scroll anchoring, nothing re-measures it
      // on that path but the resize observer, so anchoring is switched off
      // here: the reserved space and the scroll padding must follow the bar
      // down without a scroll.
      await page.evaluate(() => {
        const { document } = globalThis;
        document.documentElement.style.overflowAnchor = 'none';
        document.body.style.overflowAnchor = 'none';
      });
      const scrolled = await page.evaluate(() => globalThis.scrollY);
      await page.unroute('**/api/signup');
      await page.route('**/api/signup', () => undefined);
      await page.locator(selectors.input).fill('alex@example.com');
      await page.locator(selectors.button).click();
      await page.waitForFunction(() => {
        const { document } = globalThis;
        return (
          document.querySelector('[data-dock-error]').hidden &&
          document.querySelector('[data-dock-submit]').disabled
        );
      });
      await settle(page);
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            globalThis.requestAnimationFrame(() =>
              globalThis.requestAnimationFrame(resolve),
            ),
          ),
      );
      assert.equal(
        await page.evaluate(() => globalThis.scrollY),
        scrolled,
        `${where}: no scroll on the way down`,
      );
      const shrunk = (await measure(page)).bar[0];
      // E11.5-11m, rule-7 rewrite: the resubmission is in flight, so the bar
      // is frame 5's height (the canvas's busy rows), not frame 2's.
      near(shrunk[3], frames[5].bar[3], `${where}: the bar shrinks back`);
      const space = await page.evaluate(() => {
        const { document, getComputedStyle } = globalThis;
        return {
          body: Number.parseFloat(
            getComputedStyle(document.body).paddingBottom,
          ),
          scroll: Number.parseFloat(
            getComputedStyle(document.documentElement).scrollPaddingBottom,
          ),
        };
      });
      near(space.body, shrunk[3], `${where}: body padding shrinks with it`);
      near(
        space.scroll,
        shrunk[3] + clearance,
        `${where}: scroll padding shrinks with it`,
      );
    } finally {
      await context.close();
    }
  }
});

test('frame 5, submitting: the button is disabled with the spinner and the in-flight label, and the field stays readable', async () => {
  for (const colorScheme of themes) {
    const where = `frame 5, ${colorScheme}`;
    const { context, page } = await openPage({ colorScheme });
    try {
      await revealBar(page);
      await page.route('**/api/signup', () => undefined);
      await page.locator(selectors.input).fill('alex@example.com');
      await page.locator(selectors.button).click();
      await page.waitForFunction(
        (label) =>
          globalThis.document.querySelector('[data-dock-submit-label]')
            ?.textContent === label,
        signupFormCopy.submitting,
      );
      await settle(page);
      assertBoxes(await measure(page), frames[5], where);
      const { tokens, css } = await assertBarStyle(page, where);
      assert.equal(css.button.disabled, true, `${where}: disabled`);
      assert.equal(css.button.background, tokens.coralTint, `${where}: tint`);
      assert.equal(css.button.color, tokens.ash300, `${where}: ink-600 label`);
      assert.equal(
        await page.locator(selectors.button).textContent(),
        signupFormCopy.submitting,
      );
      assert.equal(css.input.disabled, false, `${where}: field not disabled`);
      assert.equal(css.input.color, tokens.ink, `${where}: field ink`);
      assert.equal(
        await page.locator(selectors.input).inputValue(),
        'alex@example.com',
      );
      await assertMicroline(page, where);
    } finally {
      await context.close();
    }
  }
});

test('frame 6, success: the bar collapses to one status row with no position, count or rank', async () => {
  for (const colorScheme of themes) {
    const where = `frame 6, ${colorScheme}`;
    const { context, page } = await openPage({ colorScheme });
    try {
      await revealBar(page);
      await page.route('**/api/signup', (route) =>
        json(route, 200, {
          status: 'pending',
          message: signupCopy.pending,
          maskedEmail: maskPendingEmail('alex@example.com'),
        }),
      );
      await page.locator(selectors.input).fill('alex@example.com');
      await page.locator(selectors.button).click();
      await page.waitForSelector('[data-dock-confirmation]:visible');
      await settle(page);
      assertBoxes(await measure(page), frames[6], where);
      const { tokens, css } = await assertBarStyle(page, where);
      assert.equal(
        await page.locator(selectors.row).getAttribute('role'),
        'status',
      );
      assert.equal(
        await page.locator(selectors.done).textContent(),
        signupFormCopy.barConfirmation,
      );
      assert.equal(css.done.font, '16px/24px 600', `${where}: 16/24 600`);
      assert.equal(css.done.color, tokens.ink, `${where}: ink`);
      // E11.5-11m named rewrite (founder-authorised 2026-11-07): the final
      // canvas draws the check-circle (Sticky.dc.html frame 6), replacing the
      // wireframe's mail icon (founder decision 2026-10-29), in --teal-400.
      assert.match(
        await page.locator(selectors.doneIcon).getAttribute('class'),
        /\bicon--check-circle\b/u,
        `${where}: check-circle icon, as drawn`,
      );
      assert.equal(css.doneIcon.color, tokens.successIcon, `${where}: icon`);
      assert.equal(
        await page.locator(selectors.close).textContent(),
        signupFormCopy.barClose,
      );
      assert.equal(css.close.font, '14px/20px 600', `${where}: Close 14/20`);
      assert.equal(
        css.close.background,
        'rgba(0, 0, 0, 0)',
        `${where}: transparent secondary`,
      );
      assert.doesNotMatch(
        await page.locator(selectors.bar).innerText(),
        /\d/u,
        `${where}: no position, count or rank`,
      );
      assert.ok(
        await page
          .locator(selectors.close)
          .evaluate((element) => element === globalThis.document.activeElement),
        `${where}: focus moves to Close`,
      );
      // Focus never drops to the page when the bar hides from under it: it
      // moves to the hero's confirmation, which stays above the viewport.
      const focusAfterHiding = () =>
        page.evaluate(() => {
          const { document } = globalThis;
          const success = document.querySelector('#join [data-success]');
          return {
            onConfirmation: document.activeElement === success,
            scrolledThere: success.getBoundingClientRect().bottom > 0,
          };
        });
      // Back between the hero and the footer, the bar returns once the
      // hero confirmation has left the viewport, as scrollPastHero leaves
      // the form: the confirmation can end lower than the form did (S-02's
      // founder amendment moved the note above the form).
      const resting = await page.evaluate(
        () =>
          globalThis.document
            .querySelector('#join [data-success]')
            .getBoundingClientRect().bottom +
          globalThis.scrollY +
          20,
      );
      await page.evaluate(() =>
        globalThis.document
          .querySelector('body > footer')
          .scrollIntoView({ block: 'start' }),
      );
      await page.waitForFunction(
        () => globalThis.document.querySelector('[data-dock]').hidden,
      );
      assert.deepEqual(
        await focusAfterHiding(),
        { onConfirmation: true, scrolledThere: false },
        `${where}: footer in view moves focus to the hero confirmation`,
      );
      await page.evaluate((y) => globalThis.scrollTo(0, y), resting);
      await page.waitForFunction(barShown);
      await settle(page);
      // Close dismisses the bar and releases the reserved space.
      await page.locator(selectors.close).click();
      assert.equal(await page.evaluate(barShown), false);
      assert.deepEqual(
        await focusAfterHiding(),
        { onConfirmation: true, scrolledThere: false },
        `${where}: Close moves focus to the hero confirmation`,
      );
      assert.equal(
        await page.evaluate(
          () => globalThis.document.documentElement.dataset.signupDock,
        ),
        undefined,
      );
      await page.evaluate(() => globalThis.scrollBy(0, 40));
      await page.evaluate(() => new Promise(globalThis.requestAnimationFrame));
      assert.equal(
        await page.evaluate(barShown),
        false,
        `${where}: stays shut`,
      );
    } finally {
      await context.close();
    }
  }
});

test('frame 7, footer in view: the bar hides so the footer links and legal lines are never covered', async () => {
  for (const colorScheme of themes) {
    const where = `frame 7, ${colorScheme}`;
    const { context, page } = await openPage({ colorScheme });
    try {
      await revealBar(page);
      await page.evaluate(() =>
        globalThis.document
          .querySelector('body > footer')
          .scrollIntoView({ block: 'start' }),
      );
      await page.waitForFunction(
        () => globalThis.document.querySelector('[data-dock]').hidden,
      );
      assert.equal(await page.locator(selectors.bar).isVisible(), false);
      const covered = await page.evaluate(() => {
        globalThis.scrollTo(
          0,
          globalThis.document.documentElement.scrollHeight,
        );
        return [
          ...globalThis.document.querySelectorAll(
            'body > footer a, body > footer p',
          ),
        ]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            if (rect.bottom <= 0 || rect.top >= globalThis.innerHeight)
              return false;
            const top = globalThis.document.elementFromPoint(
              rect.left + rect.width / 2,
              Math.min(rect.top + rect.height / 2, globalThis.innerHeight - 1),
            );
            return top !== element && !element.contains(top);
          })
          .map((element) => element.textContent);
      });
      assert.deepEqual(covered, [], `${where}: nothing covers the footer`);
      await page.evaluate(() => new Promise(globalThis.requestAnimationFrame));
      assert.equal(await page.evaluate(barShown), false, where);
    } finally {
      await context.close();
    }
  }
});

test('the visibility matrix: small widths only, never over the hero form or with the closing form in view, never paused or without JavaScript', async () => {
  for (const width of [320, 360, 390, 767, 768, 1024, 1440]) {
    const { context, page } = await openPage({
      viewport: { width, height: 844 },
      safeArea: 0,
    });
    try {
      // The sweep reads the page at rest, after the hero entrance
      // (E11.5-11l), so the form the island measures is where it stays.
      await entranceEnded(page);
      // A sweep from top to bottom in 200px steps: wherever the bar shows,
      // the hero form is wholly above the viewport and the closing form below.
      const rows = await page.evaluate(async () => {
        const { document } = globalThis;
        const frame = () =>
          new Promise((resolve) =>
            globalThis.requestAnimationFrame(() =>
              globalThis.requestAnimationFrame(resolve),
            ),
          );
        const form = document.querySelector('#join velskins-join-block form');
        const footer = document.querySelector('#join-close');
        const bar = document.querySelector('[data-dock]');
        const states = [];
        const end = document.documentElement.scrollHeight;
        for (let y = 0; y <= end; y += 200) {
          // E11.5-11i named rewrite: a setup scroll is instant.
          globalThis.scrollTo({ top: y, behavior: 'instant' });
          await frame();
          const rendered = bar.getClientRects().length > 0;
          states.push({
            y: globalThis.scrollY,
            rendered,
            hidden: bar.hidden,
            heroBottom: form.getBoundingClientRect().bottom,
            footerTop: footer.getBoundingClientRect().top,
            height: globalThis.innerHeight,
          });
        }
        return states;
      });
      const shown = rows.filter((row) => row.rendered);
      if (width < 768) {
        assert.ok(shown.length > 0, `${width}px: the bar shows past the hero`);
      } else {
        assert.deepEqual(shown, [], `${width}px: never at 48rem or wider`);
      }
      for (const row of shown) {
        assert.ok(row.heroBottom <= 0, `${width}px at ${row.y}: over the hero`);
        assert.ok(
          row.footerTop >= row.height,
          `${width}px at ${row.y}: closing form in view`,
        );
      }
      for (const row of rows.filter(
        (entry) =>
          width < 768 &&
          entry.heroBottom <= 0 &&
          entry.footerTop >= entry.height,
      ))
        assert.equal(row.rendered, true, `${width}px at ${row.y}: shows`);
    } finally {
      await context.close();
    }
  }

  // Signups paused: no bar or extra fixed elements at any scroll position.
  const paused = await openPage({ html: signupsPausedPage, safeArea: 0 });
  try {
    assert.equal(await paused.page.locator('[data-dock]').count(), 0);
    assert.equal(
      await paused.page.locator('#join velskins-join-block').count(),
      0,
    );
    for (const fraction of [0.25, 0.5, 0.75]) {
      const docked = await paused.page.evaluate((share) => {
        globalThis.scrollTo(
          0,
          globalThis.document.documentElement.scrollHeight * share,
        );
        return [...globalThis.document.querySelectorAll('body *')].filter(
          (element) =>
            globalThis.getComputedStyle(element).position === 'fixed' &&
            element.getClientRects().length > 0 &&
            !element.matches('.skip-link, body > header.site-header'),
        ).length;
      }, fraction);
      assert.equal(docked, 0, `paused at ${fraction}: nothing docked`);
    }
  } finally {
    await paused.context.close();
  }

  // Without JavaScript the bar is server-hidden and never appears.
  const noScript = await openPage({ javaScriptEnabled: false, safeArea: 0 });
  try {
    await scrollPastHero(noScript.page);
    assert.equal(
      await noScript.page.locator('[data-dock]').getAttribute('hidden'),
      '',
    );
    assert.equal(await noScript.page.locator('[data-dock]').isVisible(), false);
  } finally {
    await noScript.context.close();
  }

  // Resizing from small to medium hides a showing bar.
  const resized = await openPage({ safeArea: 0 });
  try {
    await revealBar(resized.page);
    await resized.page.setViewportSize({ width: 768, height: 844 });
    await resized.page.waitForFunction(
      () => globalThis.document.querySelector('[data-dock]').hidden,
    );
    assert.equal(await resized.page.locator('[data-dock]').isVisible(), false);
  } finally {
    await resized.context.close();
  }
});

test('the focus walk: tabbing through the whole page, every focused element sits at least 16px above the bar', async () => {
  // E11.5-11m: each width is walked twice, with the bar in its entry state
  // and with a bar submission in flight, when its busy rows make it taller
  // (frame 5).
  for (const [width, busy] of [320, 360, 390].flatMap((size) => [
    [size, false],
    [size, true],
  ])) {
    const where = `${width}px${busy ? ', in flight' : ''}`;
    const { context, page } = await openPage({
      viewport: { width, height: 844 },
      safeArea: 0,
    });
    try {
      if (busy) {
        await revealBar(page);
        await page.route('**/api/signup', () => undefined);
        await page.locator(selectors.input).fill('alex@example.com');
        await page.locator(selectors.button).click();
        await page.waitForFunction(() =>
          globalThis.document
            .querySelector('[data-dock-row]')
            .hasAttribute('data-busy'),
        );
        // The walk starts again from the top of the page.
        await page.evaluate(() => {
          const { body } = globalThis.document;
          body.tabIndex = -1;
          body.focus({ preventScroll: true });
          body.removeAttribute('tabindex');
        });
      }
      const total = await page.evaluate(
        () =>
          globalThis.document.querySelectorAll(
            'a[href], button, input:not([type="hidden"]), summary, [tabindex="0"]',
          ).length,
      );
      let barSeen = 0;
      let last = null;
      for (let index = 0; index < total + 20; index += 1) {
        await page.keyboard.press('Tab');
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              globalThis.requestAnimationFrame(() =>
                globalThis.requestAnimationFrame(resolve),
              ),
            ),
        );
        // E11.5-11i (founder decisions 2026-10-31): focus is never
        // mid-motion, checked as focus lands; then, because focus scrolls
        // smoothly with motion allowed, the position is read once the
        // scroll has ended.
        const moving = await focusMotionIssues(page);
        await scrollSettled(page);
        const state = await page.evaluate(() => {
          const { document } = globalThis;
          const active = document.activeElement;
          const bar = document.querySelector('[data-dock]');
          if (active === null || active === document.body)
            return { done: true };
          const target = active.getBoundingClientRect();
          return {
            done: false,
            name: `${active.tagName.toLowerCase()} ${active.textContent?.trim().slice(0, 30) ?? ''}`,
            inFooter: active.closest('body > footer') !== null,
            inBar: bar.contains(active),
            barShown: !bar.hidden,
            barBusy: bar
              .querySelector('[data-dock-row]')
              .hasAttribute('data-busy'),
            gap: bar.hidden
              ? null
              : bar.getBoundingClientRect().top - target.bottom,
            size: target.width * target.height,
          };
        });
        if (state.done) break;
        last = state;
        assert.deepEqual(
          moving,
          [],
          `${where}: "${state.name}" is focused mid-motion`,
        );
        if (state.barShown && !state.inBar && state.size > 0) {
          barSeen += 1;
          assert.equal(
            state.barBusy,
            busy,
            `${where}: "${state.name}" is walked with the bar ${busy ? 'in flight' : 'in its entry state'}`,
          );
          assert.ok(
            state.gap >= clearance,
            `${where}: "${state.name}" sits ${state.gap}px above the bar`,
          );
        }
      }
      assert.ok(barSeen > 0, `${where}: the walk ran with the bar shown`);
      assert.equal(last?.inFooter, true, `${where}: the walk reached the end`);
    } finally {
      await context.close();
    }
  }
});

test('the safe area: a 34px inset pads the bar 34px at the bottom, and without one it is 12px', async () => {
  for (const [safeArea, expected] of [
    [homeIndicator, homeIndicator],
    [0, 12],
    [8, 12],
  ]) {
    const { context, page } = await openPage({ safeArea });
    try {
      await revealBar(page);
      const geometry = await page.evaluate(() => {
        const bar = globalThis.document.querySelector('[data-dock]');
        const micro = bar.querySelector('.signup-age');
        const style = globalThis.getComputedStyle(bar);
        return {
          padding: Number.parseFloat(style.paddingBottom),
          top: Number.parseFloat(style.paddingTop),
          // The microline's text ends where the bottom padding starts.
          below:
            bar.getBoundingClientRect().bottom -
            (micro.getBoundingClientRect().bottom -
              Number.parseFloat(
                globalThis.getComputedStyle(micro).paddingBottom,
              )),
        };
      });
      assert.equal(geometry.padding, expected, `inset ${safeArea}`);
      assert.equal(geometry.top, 12, `inset ${safeArea}: top padding`);
      near(geometry.below, expected, `inset ${safeArea}: space under the text`);
    } finally {
      await context.close();
    }
  }
});

test('the giveaway off: the bar has no line under its row', async () => {
  const { context, page } = await openPage({ html: giveawayOffPage });
  try {
    await revealBar(page);
    assert.equal(await page.locator(selectors.micro).count(), 0);
  } finally {
    await context.close();
  }
});

test('reduced motion: the bar appears without sliding', async () => {
  for (const reducedMotion of ['reduce', 'no-preference']) {
    const { context, page } = await openPage({ reducedMotion });
    try {
      await scrollPastHero(page);
      await page.waitForFunction(barShown);
      const motion = await page.evaluate(() => {
        const bar = globalThis.document.querySelector('[data-dock]');
        return {
          name: globalThis.getComputedStyle(bar).animationName,
          running: bar.getAnimations().length,
          top: bar.getBoundingClientRect().bottom,
        };
      });
      if (reducedMotion === 'reduce') {
        assert.deepEqual(
          { name: motion.name, running: motion.running },
          { name: 'none', running: 0 },
        );
        // Already at rest on its first frame.
        near(motion.top, phone.height, 'reduced motion: at rest at once');
      } else {
        assert.equal(motion.name, 'signup-dock-in');
        assert.equal(motion.running, 1);
      }
    } finally {
      await context.close();
    }
  }
});

// E11.5-11m: the bar slides in over --duration-base, from translateY(100%),
// replacing E11.5-11h's 150ms. Its growth for an error and its collapse to
// the success row animate no layout property: the height snaps and the new
// content fades in over --duration-base, with focus where E11.5-11h says.
test('the bar slides in over --duration-base and its growth and collapse only cross-fade', async () => {
  const layout =
    /^(width|height|inline-size|block-size|inset|top|right|bottom|left|margin|padding)/u;
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const where = reducedMotion;
    const { context, page } = await openPage({ reducedMotion });
    try {
      await scrollPastHero(page);
      await page.waitForFunction(barShown);
      const slide = await page.evaluate(() =>
        globalThis.document
          .querySelector('[data-dock]')
          .getAnimations()
          .map((animation) => ({
            name: animation.animationName,
            duration: animation.effect.getComputedTiming().duration,
            easing: animation.effect.getKeyframes()[0].easing,
            from: animation.effect.getKeyframes()[0].transform,
          })),
      );
      // --ease-out, the value the token test pins.
      const easing = 'cubic-bezier(0.16, 1, 0.3, 1)';
      assert.deepEqual(
        slide,
        reducedMotion === 'reduce'
          ? []
          : [
              {
                name: 'signup-dock-in',
                duration: 200,
                easing,
                from: 'translateY(100%)',
              },
            ],
        `${where}: the slide`,
      );
      await settle(page);
      await recordStateMotion(page);
      await page.route('**/api/signup', (route) =>
        json(route, 400, {
          error: { code: 'invalid_email', message: signupCopy.invalidEmail },
        }),
      );
      await page.locator(selectors.input).fill('alex.morgan@example');
      await page.locator(selectors.button).click();
      await page.waitForSelector('[data-dock-error]:visible');
      await transitionsEnded(page);
      await page.unroute('**/api/signup');
      await page.route('**/api/signup', (route) =>
        json(route, 200, {
          status: 'pending',
          message: signupCopy.pending,
          maskedEmail: maskPendingEmail('alex@example.com'),
        }),
      );
      await page.locator(selectors.input).fill('alex@example.com');
      await page.locator(selectors.button).click();
      await page.waitForSelector('[data-dock-confirmation]:visible');
      await transitionsEnded(page);
      const notes = await readStateMotion(page);
      for (const entry of notes)
        assert.deepEqual(
          entry.transitions.filter((transition) =>
            layout.test(transition.property),
          ),
          [],
          `${where}: ${entry.event} ${entry.target} animates no layout property`,
        );
      const grown = notes.find(
        (entry) =>
          entry.event === 'shown' && entry.target === '#signup-dock-error',
      );
      const collapsed = notes.find(
        (entry) =>
          entry.event === 'shown' &&
          entry.target === '[data-dock-confirmation]',
      );
      assert.ok(grown && collapsed, `${where}: both changes noted`);
      const fades = (entry, target) =>
        entry.transitions
          .filter((transition) => transition.target === target)
          .map((transition) => [
            transition.property,
            transition.duration,
            transition.from,
          ])
          .sort();
      if (reducedMotion === 'reduce') {
        for (const entry of notes)
          assert.deepEqual(entry.transitions, [], `${where}: ${entry.event}`);
      } else {
        assert.deepEqual(
          fades(grown, '#signup-dock-error'),
          [
            ['opacity', 200, '0'],
            ['translate', 200, '0px 4px'],
          ],
          `${where}: the error fades in`,
        );
        assert.deepEqual(
          fades(collapsed, '[data-dock-confirmation]'),
          [['opacity', 200, '0']],
          `${where}: the success row fades in`,
        );
      }
      // Focus lands where E11.5-11h says: the bar's field for its error, and
      // Close for its success, after the transition as well as before it.
      assert.equal(grown.focus, '#signup-dock-email', `${where}: error focus`);
      assert.equal(collapsed.focus, '[data-dock-close]', `${where}: focus`);
      assert.equal(
        await page.evaluate(() =>
          globalThis.document.activeElement?.hasAttribute('data-dock-close'),
        ),
        true,
        `${where}: focus after the transition`,
      );
      assert.deepEqual(await focusMotionIssues(page), [], where);
    } finally {
      await context.close();
    }
  }
});

test('with the bar visible, the page passes WCAG axe and the layout checks in both themes', async () => {
  for (const colorScheme of themes) {
    for (const width of [320, 360, 390]) {
      for (const state of [
        'entry',
        'error',
        'checking',
        'submitting',
        'success',
      ]) {
        const where = `${state} at ${width}, ${colorScheme}`;
        const { context, page } = await openPage({
          viewport: { width, height: 844 },
          colorScheme,
          turnstile: state === 'checking' ? 'pending' : 'success',
        });
        try {
          await revealBar(page);
          if (state !== 'entry') {
            await page.route('**/api/signup', (route) => {
              if (state === 'submitting') return undefined;
              return state === 'error'
                ? json(route, 400, {
                    error: {
                      code: 'invalid_email',
                      message: signupCopy.invalidEmail,
                    },
                  })
                : json(route, 200, {
                    status: 'pending',
                    message: signupCopy.pending,
                    maskedEmail: maskPendingEmail('alex@example.com'),
                  });
            });
            await page
              .locator(selectors.input)
              .fill(
                state === 'error' ? 'alex.morgan@example' : 'alex@example.com',
              );
            await page.locator(selectors.button).click();
            if (state === 'checking' || state === 'submitting')
              await page.waitForFunction(
                (label) =>
                  globalThis.document.querySelector('[data-dock-submit-label]')
                    ?.textContent === label,
                state === 'checking'
                  ? signupFormCopy.challengePending
                  : signupFormCopy.submitting,
              );
            else
              await page.waitForSelector(
                state === 'error'
                  ? '[data-dock-error]:visible'
                  : '[data-dock-confirmation]:visible',
              );
          }
          await settle(page);
          assert.equal(await page.evaluate(barShown), true, where);
          await page.addScriptTag({ content: axe.source });
          const violations = await page.evaluate(async () => {
            const result = await globalThis.axe.run(globalThis.document, {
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
            });
            return result.violations.map((violation) => ({
              id: violation.id,
              targets: violation.nodes.map((node) => node.target),
            }));
          });
          assert.deepEqual(violations, [], `${where}: axe`);
          assert.deepEqual(
            await checkPageLayout(page),
            [],
            `${where}: layout checks`,
          );
        } finally {
          await context.close();
        }
      }
    }
  }
});
