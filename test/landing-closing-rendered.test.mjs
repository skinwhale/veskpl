import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';

import { landingCopy } from '../src/copy/landing.ts';
import { layoutCopy } from '../src/copy/layout.ts';
import {
  landingCloseHeading,
  landingFaq,
} from '../src/server/referral/landing-presentation.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { renderLanding } from './helpers/landing-render.mjs';
import { entranceEnded, scrollSettled } from './helpers/motion.mjs';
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

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;
const LegacyName = legacyName[0].toUpperCase() + legacyName.slice(1);

const execFileAsync = promisify(execFile);
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const browserContainer = `velskins-landing-closing-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const themes = ['light', 'dark'];
const tolerance = 1;
const closingWidths = [1440, 1024, 768, 390, 320];
const closeCopy = {
  heading: landingCloseHeading(),
  line: landingCopy.close.line,
  action: 'Join the waitlist',
};

// The support line shows only while contact.email is set (E5-12); this
// suite's server reads a copy of the campaign settings that names this one.
const contactEmail = 'support@example.test';

const frameCopy = {
  // E11.9-11: the questions section, from the copy layer.
  faqHeading: 'Questions before you join',
  faqLine: "Can't find your answer? Email us. We read every message.",
  faqEmail: [`mailto:${contactEmail}`, 'Email support'],
  // E5-12: the seven questions of design spec §4.12, from the copy layer.
  faqQuestions: Object.values(landingCopy.faq.questions),
};

// The FAQ shows the same seven questions in every flag state (E5-12).
const renderedFaq = landingFaq();

let contactRoot;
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
  contactRoot = await mkdtemp(join(tmpdir(), 'velskins-closing-contact-'));
  await cp(join(projectRoot, 'config'), join(contactRoot, 'config'), {
    recursive: true,
  });
  for (const linked of ['dist', 'node_modules', 'package.json']) {
    await symlink(join(projectRoot, linked), join(contactRoot, linked));
  }
  const configPath = join(contactRoot, 'config/campaign.json');
  const campaign = JSON.parse(await readFile(configPath, 'utf8'));
  campaign.contact.email = contactEmail;
  await writeFile(configPath, JSON.stringify(campaign));
  // No reachable database: every flag falls back to its registered default.
  app = await startAppServer({
    label: 'Landing closing sections test',
    cwd: contactRoot,
    env: () => ({
      ADMIN_CREDENTIAL: 'landing-closing-admin-credential-32-ch',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:55432/unused-closing',
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'landing-closing-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'landing-closing-referral-secret',
      RESEND_API_KEY: 'landing-closing-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'landing-closing-turnstile-secret',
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
  if (contactRoot) await rm(contactRoot, { recursive: true, force: true });
});

// With `supported: false` the page and every stylesheet are served with
// their `(animation-timeline: view())` feature query renamed to a property
// no browser has, so the page renders as a browser without scroll-driven
// animations would: each `@supports` branch for them is false, and each
// `@supports not` branch true.
const scrollTimelineQuery = /\(\s*animation-timeline\s*:\s*view\(\)\s*\)/gu;
const unsupportedQuery = '(-x-unsupported-timeline: view())';
const withoutScrollTimelines = (text) =>
  text.replace(scrollTimelineQuery, unsupportedQuery);

// Opens the landing page. With `motion: true` the page allows motion and the
// hero entrance is let end; otherwise it is at rest (reduced motion, design
// rule 12).
async function openLanding({
  width,
  height = 900,
  colorScheme = 'light',
  javaScriptEnabled = true,
  motion = false,
  supported = true,
  landingHtml,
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
  if (!supported)
    await context.route(`${browserOrigin}/**`, async (route) => {
      const response = await route.fetch();
      const type = response.headers()['content-type'] ?? '';
      if (!/text\/(?:html|css)/u.test(type)) return route.fulfill({ response });
      return route.fulfill({
        response,
        body: withoutScrollTimelines(await response.text()),
      });
    });
  if (landingHtml !== undefined)
    await context.route(`${browserOrigin}/**`, async (route) => {
      if (new URL(route.request().url()).pathname === '/')
        return route.fulfill({ contentType: 'text/html', body: landingHtml });
      // Serve the assets with the fixture document so Chromium applies the
      // same styles and runs the island at this database-free origin.
      return route.fulfill({ response: await route.fetch() });
    });
  const page = await context.newPage();
  await page.goto(browserOrigin);
  await page.evaluate(() => globalThis.document.fonts.ready);
  if (motion) await entranceEnded(page);
  return { context, page };
}

// Measure the relationships in the redesign at rest. Box heights that grow
// with wrapping copy are measured rather than fixed to one font render.
function measureFaq(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const box = (element) => {
      if (!element || element.getClientRects().length === 0) return null;
      const rect = element.getBoundingClientRect();
      return {
        x: rect.left,
        y: rect.top + globalThis.scrollY,
        w: rect.width,
        h: rect.height,
      };
    };
    const faq = document.querySelector('#faq');
    const section = box(faq);
    const gap = Number.parseFloat(getComputedStyle(faq).marginTop);
    return {
      viewport: globalThis.innerHeight,
      gap,
      section,
      container: box(faq.querySelector('[data-design-container]')),
      shell: box(
        document.querySelector('body > header [data-design-container]'),
      ),
      support: box(faq.querySelector('.faq__support')),
      heading: box(faq.querySelector('h2')),
      line: box(faq.querySelector('.faq__line')),
      email: box(faq.querySelector('.faq__email')),
      list: box(faq.querySelector('.faq__list')),
      items: [...faq.querySelectorAll('details')].map(box),
      summaries: [...faq.querySelectorAll('summary')].map(box),
      footer: box(document.querySelector('body > footer')),
    };
  });
}

// The split line: the start of column 7 of the 12-column grid with 24px
// gutters, which is half the container plus half a gutter.
const gutter = 24;
function faqGeometryIssues(m, width) {
  const issues = [];
  const check = (ok, label) => {
    if (!ok) issues.push(label);
  };
  const close = (actual, expected, label) =>
    check(
      Math.abs(actual - expected) <= tolerance,
      `${label}: ${Math.round(actual * 100) / 100} is not ${Math.round(expected * 100) / 100}`,
    );
  const left = m.container.x;
  const right = m.container.x + m.container.w;
  // On the shell's container: the same edges as the header's.
  close(left, m.shell.x, 'container left');
  close(m.container.w, m.shell.w, 'container width');
  // The left column starts on the container's left line, with the heading
  // first at its top.
  close(m.support.x, left, 'support column x');
  close(m.heading.x, left, 'heading x');
  close(m.heading.y, m.support.y, 'heading at the column top');
  check(m.line.y >= m.heading.y + m.heading.h, 'line below heading');
  check(m.email.y >= m.line.y + m.line.h, 'email below line');
  close(m.email.x, left, 'email action x');
  check(m.email.h >= 44 - tolerance, 'email action is a 44px target');
  // The questions, one under another, each as wide as the list.
  for (const [index, item] of m.items.entries()) {
    close(item.x, m.list.x, `item ${index + 1} x`);
    close(item.w, m.list.w, `item ${index + 1} width`);
    check(item.h >= 44 - tolerance, `item ${index + 1} height`);
    if (index > 0)
      close(
        item.y,
        m.items[index - 1].y + m.items[index - 1].h,
        `item ${index + 1} follows`,
      );
  }
  close(m.items[0].y, m.list.y, 'first item at the list top');
  if (width >= 1024) {
    // The split: the support column in columns 1-6, the questions from the
    // start of column 7 to the right line, both top-aligned.
    const split = left + (m.container.w + gutter) / 2;
    const column = (m.container.w - gutter) / 2;
    close(m.support.w, column, 'support column width');
    close(m.list.x, split, 'list on the split line');
    close(m.list.x + m.list.w, right, 'list on the right line');
    close(m.list.y, m.support.y, 'columns top-aligned');
    // At least one screen tall, with the heading at its top.
    check(m.section.h >= m.viewport - tolerance, 'one screen tall');
    close(m.heading.y, m.section.y, 'heading at the section top');
  } else {
    // Stacked: the questions follow the support column, full width.
    close(m.support.w, m.container.w, 'support column width');
    close(m.list.x, left, 'list x');
    close(m.list.w, m.container.w, 'list width');
    check(m.list.y >= m.support.y + m.support.h, 'list below the support');
  }
  // Nothing past the right line, and the footer below the section.
  for (const [label, element] of Object.entries({
    heading: m.heading,
    line: m.line,
    list: m.list,
  }))
    check(element.x + element.w <= right + tolerance, `${label} inside`);
  check(m.footer.y >= m.section.y + m.section.h, 'footer below #faq');
  return issues;
}

// A token resolved the way the browser resolves it, through a probe element.
function resolveTokens(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const probe = document.createElement('div');
    document.body.append(probe);
    const colour = (token) => {
      probe.style.color = `var(--${token})`;
      return getComputedStyle(probe).color;
    };
    const shadow = (value) => {
      probe.style.boxShadow = value;
      return getComputedStyle(probe).boxShadow;
    };
    const image = (value) => {
      probe.style.backgroundImage = value;
      return getComputedStyle(probe).backgroundImage;
    };
    const length = (value) => {
      probe.style.fontSize = value;
      return getComputedStyle(probe).fontSize;
    };
    const tokens = {
      panelGround: image('var(--panel-ground)'),
      display2: length('var(--text-display-2)'),
      midnight: colour('ink-900'),
      midnightDeep: colour('ink-900'),
      onMidnight: colour('bone-50'),
      onMidnight600: colour('bone-50-alpha-74'),
      coral: colour('crimson-600'),
      focus: colour('crimson-rose-400'),
      coralLift: colour('crimson-rose-400'),
      ink: colour('bone-50'),
      ink600: colour('ash-300'),
      surface: colour('ink-800'),
      card: shadow('var(--shadow-1)'),
      cardRaised: shadow('var(--shadow-2)'),
      shadowMock: shadow('var(--shadow-mock)'),
    };
    probe.remove();
    return tokens;
  });
}

function styles(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const read = (selector) => {
      const element = document.querySelector(selector);
      const css = getComputedStyle(element);
      return {
        font: `${css.fontSize}/${css.lineHeight} ${css.fontWeight}`,
        letterSpacing: css.letterSpacing,
        color: css.color,
        background: css.backgroundColor,
        shadow: css.boxShadow,
        radius: css.borderTopLeftRadius,
        padding: [
          css.paddingTop,
          css.paddingRight,
          css.paddingBottom,
          css.paddingLeft,
        ].map(Number.parseFloat),
        decorationColor: css.textDecorationColor,
        decorationLine: css.textDecorationLine,
        image: css.backgroundImage,
        fontSize: css.fontSize,
      };
    };
    return {
      faqHeading: read('#faq h2'),
      faqLine: read('#faq .faq__line'),
      summary: read('#faq summary'),
      answer: read('#faq .accordion__content'),
      footer: read('.site-footer'),
      close: read('#join-close'),
      ctaHeading: read('#close-title'),
      ctaLine: read('#join-close .close__line'),
      ctaButton: read('#join-close #signup-close-steam'),
    };
  });
}

test('the closing sections and footer close match their designs at 1440, 1024, 768, 390 and 320, in both themes, at rest', async () => {
  for (const colorScheme of themes) {
    for (const width of closingWidths) {
      const { context, page } = await openLanding({ width, colorScheme });
      const where = `${width} ${colorScheme}`;

      const tokens = await resolveTokens(page);
      const css = await styles(page);
      assert.equal(
        await page.locator('#trust-links-title, .landing-trust-card').count(),
        0,
        where,
      );
      assert.deepEqual(
        faqGeometryIssues(await measureFaq(page), width),
        [],
        where,
      );
      // The heading is Display 2, semibold; the line ink-600.
      assert.equal(css.faqHeading.fontSize, tokens.display2, where);
      assert.match(css.faqHeading.font, / 600$/u, where);
      assert.equal(css.faqHeading.color, tokens.ink, where);
      assert.equal(css.faqLine.color, tokens.ink600, where);
      assert.equal(css.faqLine.font, '16px/24px 400', where);
      assert.equal(css.summary.font, '16px/24px 500', where);
      assert.equal(css.answer.color, tokens.ink600, where);
      assert.equal(css.footer.background, tokens.midnight, where);
      // E5-13 item 3: the close is an Ink-800 panel with Crimson left and
      // right edges (design spec §4.13), above the midnight footer.
      const panel = await page
        .locator('#join-close .close__panel')
        .evaluate((element) => {
          const style = globalThis.getComputedStyle(element);
          return {
            background: style.backgroundColor,
            left: [style.borderLeftStyle, style.borderLeftColor],
            right: [style.borderRightStyle, style.borderRightColor],
            leftWidth: Number.parseFloat(style.borderLeftWidth),
            rightWidth: Number.parseFloat(style.borderRightWidth),
          };
        });
      assert.equal(panel.background, tokens.surface, where);
      assert.deepEqual(panel.left, ['solid', tokens.coral], where);
      assert.deepEqual(panel.right, ['solid', tokens.coral], where);
      assert.ok(panel.leftWidth > 0 && panel.rightWidth > 0, where);
      assert.equal(css.ctaHeading.color, tokens.ink, where);
      assert.equal(css.ctaHeading.fontSize, tokens.display2, where);
      assert.equal(css.ctaLine.color, tokens.ink600, where);
      assert.equal(css.ctaButton.background, tokens.coral, where);
      await context.close();
    }
  }
});

test('the landing closes with one form section above the footer, and the footer has no close of its own', async () => {
  for (const width of [1440, 768, 390]) {
    const { context, page } = await openLanding({ width });
    assert.equal(
      await page
        .locator('.landing-final, [data-final-banner], .site-footer__close')
        .count(),
      0,
    );
    const close = page.locator('#join-close');
    assert.equal(await close.count(), 1);
    assert.equal(await close.locator('form').count(), 1);
    assert.equal(
      await close
        .getByRole('button', { name: landingCopy.close.steam, exact: true })
        .count(),
      1,
    );
    assert.equal(await close.getByRole('img').count(), 0);
    const bottom = await close.evaluate(
      (section) => section.getBoundingClientRect().bottom,
    );
    const footerTop = await page
      .locator('.site-footer')
      .evaluate((footer) => footer.getBoundingClientRect().top);
    assert.ok(bottom <= footerTop);
    await context.close();
  }
});

test('the trust row is absent and the FAQ email link has a visible focus state', async () => {
  const expected = [frameCopy.faqEmail];
  for (const colorScheme of themes) {
    for (const width of [1440, 768, 390]) {
      const { context, page } = await openLanding({
        width,
        colorScheme,
        motion: true,
      });
      const tokens = await resolveTokens(page);
      assert.equal(
        await page
          .locator(
            '#trust-links-title, .landing-trust-links, .landing-trust-card',
          )
          .count(),
        0,
      );
      assert.equal(
        await page
          .getByRole('heading', { name: `Get to know ${LegacyName}` })
          .count(),
        0,
      );
      const support = page.locator('#faq .faq__support');
      const links = support.getByRole('link');
      assert.equal(await links.count(), expected.length);
      for (const [index, [href, label]] of expected.entries()) {
        const link = links.nth(index);
        const where = `${label} at ${width} ${colorScheme}`;
        // One native anchor, named by its label, with no link inside it.
        assert.equal(
          await link.evaluate((element) => element.tagName),
          'A',
          where,
        );
        assert.equal(await link.getAttribute('href'), href, where);
        assert.equal(await link.locator('a').count(), 0, where);
        assert.equal(
          await page.getByRole('link', { name: label, exact: true }).count(),
          1,
          where,
        );
        // The coral focus outline from the keyboard.
        await link.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const focused = await link.evaluate((element) => {
          const css = globalThis.getComputedStyle(element);
          return {
            active: globalThis.document.activeElement === element,
            outline: `${css.outlineStyle} ${css.outlineWidth} ${css.outlineColor}`,
            offset: css.outlineOffset,
          };
        });
        assert.equal(focused.active, true, where);
        assert.equal(focused.outline, `solid 2px ${tokens.focus}`, where);
        assert.equal(focused.offset, '2px', where);
        await page.evaluate(() => globalThis.document.activeElement.blur());
      }
      await context.close();
    }
  }
});

// E11.9-11 named rewrite (founder-authorised 2026-12-01): every item is
// closed on load, the count follows the flag states rendered, and each item
// opens on its own, by pointer and by keyboard.
test('every FAQ item is closed on load, the count follows the flags, each opens on its own, and every answer is at most 68ch wide', async () => {
  for (const colorScheme of themes) {
    for (const width of [1440, 768, 390]) {
      const { context, page } = await openLanding({ width, colorScheme });
      const where = `${width} ${colorScheme}`;
      const items = page.locator('#faq details');
      const openState = () =>
        items.evaluateAll((details) => details.map((element) => element.open));
      assert.equal(await items.count(), renderedFaq.length, where);
      assert.deepEqual(
        await openState(),
        renderedFaq.map(() => false),
        where,
      );
      // The second opens by pointer, alone.
      await items.nth(1).locator('summary').click();
      assert.deepEqual(
        await openState(),
        renderedFaq.map((_, index) => index === 1),
        where,
      );
      // The fourth opens by keyboard, and the second stays open: each item
      // opens and closes on its own.
      await items.nth(3).locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.deepEqual(
        await openState(),
        renderedFaq.map((_, index) => index === 1 || index === 3),
        where,
      );
      await page.keyboard.press('Space');
      assert.deepEqual(
        await openState(),
        renderedFaq.map((_, index) => index === 1),
        where,
      );
      // Open every item, then measure each answer against 68ch of its own
      // font.
      await items.evaluateAll((details) => {
        for (const element of details) element.open = true;
      });
      const measures = await page.$$eval(
        '#faq .accordion__content',
        (answers) =>
          answers.map((answer) => {
            const css = globalThis.getComputedStyle(answer);
            const zero = globalThis.document.createElement('span');
            zero.textContent = '0';
            zero.style.cssText = 'position:absolute;white-space:pre';
            answer.append(zero);
            const ch = zero.getBoundingClientRect().width;
            zero.remove();
            return {
              maxWidth: Number.parseFloat(css.maxWidth),
              width: answer.getBoundingClientRect().width,
              ch,
            };
          }),
      );
      assert.equal(measures.length, renderedFaq.length, where);
      for (const { maxWidth, width: answerWidth, ch } of measures) {
        near(maxWidth, ch * 68, `68ch at ${where}`);
        assert.ok(answerWidth <= ch * 68 + tolerance, where);
      }
      await context.close();
    }
  }
});

// E5-02 named rewrite (2026-12-26): the hero's "Join the waitlist" is a
// primary button (design spec §4.2), and the join block after the hero keeps
// its own.
test('primary coral appears five times at small widths and four times at medium and large widths', async () => {
  const { body: landingHtml } = await renderLanding({
    signedIn: true,
    flags: [{ key: 'signup.enabled', enabled: true }],
  });
  const expected = { 320: 5, 360: 5, 390: 5, 768: 4, 1024: 4, 1440: 4 };
  for (const colorScheme of themes) {
    for (const [width, count] of Object.entries(expected)) {
      const { context, page } = await openLanding({
        width: Number(width),
        height: 844,
        colorScheme,
        landingHtml,
      });
      // Past the hero and short of the footer, where the small layout's
      // sticky bar shows.
      await scrollToTop(page, '#faq', 0.8);
      if (count === 5) await page.locator('[data-dock]').waitFor();
      const tokens = await resolveTokens(page);
      const primaries = await page.$$eval('.button--primary', (buttons) =>
        buttons
          .filter((button) => button.checkVisibility())
          .map((button) => ({
            where: button.closest('[data-dock]')
              ? 'sticky bar'
              : button.closest('body > header')
                ? 'header'
                : button.closest('.landing-hero')
                  ? 'hero'
                  : button.closest('#join')
                    ? 'join'
                    : button.closest('#join-close')
                      ? 'final'
                      : 'other',
            background: globalThis.getComputedStyle(button).backgroundColor,
          })),
      );
      const where = `${width} ${colorScheme}`;
      assert.deepEqual(
        primaries.map((primary) => primary.where).sort(),
        (count === 5
          ? ['final', 'header', 'hero', 'join', 'sticky bar']
          : ['final', 'header', 'hero', 'join']
        ).sort(),
        where,
      );
      for (const primary of primaries)
        assert.equal(primary.background, tokens.coral, where);
      await context.close();
    }
  }
});

test('the header Join scrolls up to #join and focuses the Steam button, and works as an anchor without JavaScript', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openLanding({ width, motion: true });
    const action = page.locator('.site-header__join');
    assert.equal(await action.getAttribute('href'), '#join');
    assert.equal((await action.textContent()).trim(), layoutCopy.joinLabel);
    await scrollToEnd(page);
    await action.click();
    await page.waitForFunction(
      () => globalThis.document.activeElement?.id === 'signup-steam',
    );
    const inView = await page.evaluate(() => {
      const rect = globalThis.document
        .querySelector('#signup-steam')
        .getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= globalThis.innerHeight;
    });
    assert.equal(inView, true, `field in view at ${width}`);
    await context.close();
  }
  const { context, page } = await openLanding({
    width: 390,
    javaScriptEnabled: false,
  });
  await page.evaluate(() =>
    globalThis.scrollTo({
      top: globalThis.document.documentElement.scrollHeight,
      behavior: 'instant',
    }),
  );
  await page.locator('.site-header__join').click();
  // E11.5-11i named rewrite: anchors scroll smoothly, so the read waits for
  // the scroll to end (polled from outside: JavaScript is disabled here).
  await scrollSettled(page);
  assert.equal(new URL(page.url()).hash, '#join');
  const top = await page.evaluate(() =>
    Math.round(
      globalThis.document.querySelector('#join').getBoundingClientRect().top,
    ),
  );
  const header = await page.getByRole('banner').boundingBox();
  assert.ok(
    Math.abs(top - header.height) <= tolerance,
    `#join below the fixed header: ${top}`,
  );
  await context.close();
});

test('the header Join waits for a delayed anchor scroll and focuses immediately when already at the form', async () => {
  const { context, page } = await openLanding({ width: 390, motion: true });
  try {
    const action = page.locator('.site-header__join');
    const email = page.locator('#signup-steam');
    const emailState = () =>
      email.evaluate((field) => {
        const { top, bottom } = field.getBoundingClientRect();
        return {
          focused: globalThis.document.activeElement === field,
          inView: top >= 0 && bottom <= globalThis.innerHeight,
        };
      });

    await scrollToEnd(page);
    await scrollSettled(page);
    await action.evaluate((link) =>
      link.addEventListener('click', (event) => event.preventDefault(), {
        once: true,
      }),
    );
    await action.click();
    await page.evaluate(async () => {
      // The former no-scroll fallback fired after three frame callbacks.
      for (let frame = 0; frame < 5; frame += 1) {
        await new Promise((resolve) =>
          globalThis.requestAnimationFrame(resolve),
        );
      }
    });
    assert.deepEqual(await emailState(), { focused: false, inView: false });

    // Release the native fragment scroll that the test held back.
    await page.evaluate(() => {
      globalThis.location.hash = '#join';
    });
    await page.waitForFunction(
      () => globalThis.document.activeElement?.id === 'signup-steam',
    );
    assert.deepEqual(await emailState(), { focused: true, inView: true });

    await email.evaluate((field) => field.blur());
    assert.deepEqual(await emailState(), { focused: false, inView: true });
    // Activate the same link without Playwright scrolling it into view.
    await action.evaluate((link) => link.click());
    await page.waitForFunction(
      () => globalThis.document.activeElement?.id === 'signup-steam',
    );
    assert.deepEqual(await emailState(), { focused: true, inView: true });
  } finally {
    await context.close();
  }
});

test('the header Join ignores a wheel scrollend before the fragment reaches #join', async () => {
  const { context, page } = await openLanding({ width: 390, motion: true });
  try {
    const action = page.locator('.site-header__join');
    // Above the page's end, so the wheel can still scroll down.
    await scrollToTop(page, '#faq', 0);
    await scrollSettled(page);
    const trace = await page.evaluateHandle(() => {
      const { document } = globalThis;
      const email = document.querySelector('#signup-steam');
      const events = [];
      // Make the wheel interrupt the smooth scroll even on Chromium builds
      // that coalesce the wheel and fragment into a single scroll sequence.
      globalThis.addEventListener(
        'wheel',
        (event) => {
          event.preventDefault();
          globalThis.scrollBy({ top: event.deltaY, behavior: 'instant' });
        },
        { once: true, passive: false },
      );
      globalThis.addEventListener('scrollend', () => {
        events.push({ type: 'scrollend', y: globalThis.scrollY });
      });
      email.addEventListener('focus', () => {
        const { top, bottom } = email.getBoundingClientRect();
        events.push({
          type: 'focus',
          inView: top >= 0 && bottom <= globalThis.innerHeight,
        });
      });
      return events;
    });
    // E5-02 named rewrite (2026-12-26): #join follows the hero, so the
    // fragment rests where #join meets the sticky header's scroll padding,
    // no longer at the top of the page.
    const rest = await page.evaluate(() => {
      const { document, getComputedStyle, scrollY } = globalThis;
      const padding = Number.parseFloat(
        getComputedStyle(document.documentElement).scrollPaddingTop,
      );
      return (
        document.querySelector('#join').getBoundingClientRect().top +
        scrollY -
        (Number.isFinite(padding) ? padding : 0)
      );
    });
    const from = await page.evaluate(() => globalThis.scrollY);
    await action.click();
    await page.waitForFunction(
      (start) => globalThis.scrollY < start - 20,
      from,
    );
    await page.mouse.wheel(0, 150);
    await page.waitForFunction(
      ([events, start, end]) =>
        events.some(
          ({ type, y }) =>
            type === 'scrollend' && Math.abs(y - end) > 1 && y !== start,
        ),
      [trace, from, rest],
    );
    const interrupted = await trace.jsonValue();
    assert.equal(new URL(page.url()).hash, '#join');
    assert.ok(
      interrupted.every(({ type }) => type !== 'focus'),
      `the wheel scrollend moved focus: ${JSON.stringify(interrupted)}`,
    );

    // Resume the fragment navigation without running the click handler again.
    await page.evaluate(() => {
      const { history, location } = globalThis;
      history.replaceState(null, '', location.pathname);
      location.hash = '#join';
    });
    await page.waitForFunction(
      () => globalThis.document.activeElement?.id === 'signup-steam',
    );

    const events = await trace.jsonValue();
    const fragmentEnd = events.findIndex(
      ({ type, y }) => type === 'scrollend' && Math.abs(y - rest) <= 1,
    );
    const focus = events.findIndex(({ type }) => type === 'focus');
    assert.ok(fragmentEnd >= 0 && focus > fragmentEnd);
    assert.equal(events[focus].inView, true);
  } finally {
    await context.close();
  }
});

test('the header Join focuses the Steam button after scrolling to #join on a short viewport', async () => {
  for (const motion of [true, false]) {
    // E5-02 named rewrite (2026-12-26, founder decision 6): 160px, as the
    // Steam button now opens #join.
    const { context, page } = await openLanding({
      width: 390,
      height: 160,
      motion,
    });
    try {
      const action = page.locator('.site-header__join');
      await scrollToEnd(page);
      await scrollSettled(page);
      const from = await page.evaluate(() => globalThis.scrollY);
      await action.click();
      await page.waitForFunction((start) => globalThis.scrollY < start, from);
      await scrollSettled(page);

      const state = await page.locator('#signup-steam').evaluate((field) => ({
        active: globalThis.document.activeElement?.id,
        bottom: field.getBoundingClientRect().bottom,
        viewport: globalThis.innerHeight,
        joinTop: globalThis.document
          .querySelector('#join')
          .getBoundingClientRect().top,
        headerHeight: globalThis.document
          .querySelector('.site-header')
          .getBoundingClientRect().height,
      }));
      assert.equal(new URL(page.url()).hash, '#join');
      assert.ok(state.bottom > state.viewport, 'the field is below the fold');
      assert.ok(
        Math.abs(state.joinTop - state.headerHeight) <= tolerance,
        'focus must preserve the fragment scroll position',
      );
      assert.equal(state.active, 'signup-steam', motion ? 'smooth' : 'instant');
    } finally {
      await context.close();
    }
  }
});

test('every closing string matches the approved designs and comes from the copy layer', async () => {
  // The copy layer holds the canvas's strings.
  assert.equal('trustLinks' in landingCopy, false);
  assert.equal(landingCopy.faq.heading, frameCopy.faqHeading);
  assert.equal(landingCopy.faq.line, frameCopy.faqLine);
  assert.equal(landingCopy.faq.emailAction, frameCopy.faqEmail[1]);
  assert.deepEqual(
    Object.values(landingCopy.faq.questions),
    frameCopy.faqQuestions,
  );
  assert.deepEqual(
    landingFaq(true).map((item) => item.question),
    frameCopy.faqQuestions,
  );
  // E5-13 item 3: design spec §4.13's heading, with the suite's launch.month.
  const { launch } = JSON.parse(
    await readFile(join(projectRoot, 'config/campaign.json'), 'utf8'),
  );
  const month = new Intl.DateTimeFormat('en', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${launch.month}-01`));
  assert.equal(closeCopy.heading, `Know what you keep. Launching ${month}.`);
  assert.equal(landingCopy.form.submit, closeCopy.action);
  assert.equal(
    landingCopy.close.line,
    'We will never ask for your Steam API key · No gambling, ever.',
  );

  // The page renders the approved legacy copy and the configured footer copy.
  const { context, page } = await openLanding({ width: 1440 });
  const rendered = await page.evaluate(() => {
    const { document } = globalThis;
    const text = (element) => element.textContent.replace(/\s+/gu, ' ').trim();
    const all = (selector) =>
      [...document.querySelectorAll(selector)].map(text);
    return {
      faqHeading: text(document.querySelector('#faq h2')),
      faqLine: text(document.querySelector('#faq .faq__line')),
      faqEmail: text(document.querySelector('#faq .faq__email')),
      questions: all('#faq summary'),
      answers: all('#faq .accordion__content'),
      closeText: all('#join-close :is(#close-title, .close__line)'),
    };
  });
  assert.deepEqual(rendered, {
    faqHeading: frameCopy.faqHeading,
    faqLine: frameCopy.faqLine,
    faqEmail: frameCopy.faqEmail[1],
    questions: renderedFaq.map(({ question }) => question),
    answers: renderedFaq.map(({ answer }) => answer),
    closeText: [closeCopy.heading, closeCopy.line],
  });
  await context.close();
});

// Scrolls so the element's top sits at the given fraction of the viewport
// height, then lets the scroll-driven animations update.
async function scrollToTop(page, selector, fraction) {
  await page.locator(selector).evaluate((element, at) => {
    const top = element.getBoundingClientRect().top + globalThis.scrollY;
    globalThis.scrollTo({
      top: top - globalThis.innerHeight * at,
      behavior: 'instant',
    });
  }, fraction);
  await frames(page);
}

async function scrollToEnd(page) {
  await page.evaluate(() =>
    globalThis.scrollTo({
      top: globalThis.document.documentElement.scrollHeight,
      behavior: 'instant',
    }),
  );
  await frames(page);
}

function frames(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) =>
        globalThis.requestAnimationFrame(() =>
          globalThis.requestAnimationFrame(resolve),
        ),
      ),
  );
}

// Scope motion probes to the Guarantee, FAQ and footer close. Steps has
// its own loop and its own motion suite.
function readMotion(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const state = (element) => {
      const css = getComputedStyle(element);
      return {
        opacity: Number(css.opacity),
        transform: css.transform,
        translate: css.translate,
        rotate: css.rotate,
      };
    };
    const all = (selector) =>
      [...document.querySelectorAll(selector)].map(state);
    return {
      faq: all('#faq h2, #faq .faq__list'),
      close: all('#join-close, #join-close :is(h2, p)'),
    };
  });
}

const still = (element) =>
  element.opacity === 1 &&
  element.transform === 'none' &&
  ['none', '0px', '0px 0px'].includes(element.translate) &&
  ['none', '0deg'].includes(element.rotate);

function assertAtRest(m, label) {
  for (const key of ['faq', 'close'])
    m[key].forEach((element, index) =>
      assert.ok(still(element), `${label}: ${key} ${index + 1} at rest`),
    );
}

test('the FAQ and the close carry no scroll reveal and stay still', async () => {
  const { context, page } = await openLanding({ width: 1440, motion: true });
  const reveals = await page.evaluate(() => {
    const { document } = globalThis;
    const read = (selector) =>
      [...document.querySelectorAll(selector)].map((element) => [
        element.hasAttribute('data-reveal'),
        element.style.getPropertyValue('--reveal-index').trim(),
        element
          .getAnimations()
          .map((animation) => animation.animationName)
          .join(),
      ]);
    return {
      faq: document.querySelectorAll('#faq[data-reveal], #faq [data-reveal]')
        .length,
      faqAnimations: document
        .getAnimations()
        .filter((animation) => animation.effect.target.closest('#faq'))
        .map((animation) => animation.animationName),
      close: read('#join-close, #join-close :is(h2, p, form)'),
    };
  });
  assert.deepEqual(reveals, {
    faq: 0,
    faqAnimations: [],
    close: reveals.close.map(() => [false, '', '']),
  });
  assert.ok(reveals.close.length >= 4);

  // #faq is at rest as it enters, as well as at 70%.
  await scrollToTop(page, '#faq', 0.95);
  const entering = (await readMotion(page)).faq;
  assert.equal(entering.length, 2);
  assert.ok(entering.every(still), 'the FAQ stays at rest when entering');
  await scrollToTop(page, '#join-close', 0.92);
  assert.ok(
    (await readMotion(page)).close.every(still),
    'the close stays at rest when entering',
  );
  await context.close();
});

test('the FAQ and close are at rest by 70% and at the page end at every design width in both themes', async () => {
  for (const colorScheme of themes) {
    for (const width of designWidths) {
      const { context, page } = await openLanding({
        width,
        colorScheme,
        motion: true,
      });
      const where = `${width} ${colorScheme}`;
      for (const [index, owner] of ['#faq h2', '#faq .faq__list'].entries()) {
        await scrollToTop(page, owner, 0.7);
        assert.ok(
          still((await readMotion(page)).faq[index]),
          `${owner} at 70%, ${where}`,
        );
      }
      await scrollToTop(page, '#join-close', 0.7);
      assert.ok(
        (await readMotion(page)).close.every(still),
        `close at 70%, ${where}`,
      );
      await scrollToEnd(page);
      assertAtRest(await readMotion(page), `page end, ${where}`);
      await context.close();
    }
  }
});

test('the sticky bar shows over the questions, and hides once the closing form comes into view', async () => {
  const { body: landingHtml } = await renderLanding({
    signedIn: true,
    flags: [{ key: 'signup.enabled', enabled: true }],
  });
  const { context, page } = await openLanding({
    width: 390,
    height: 844,
    motion: true,
    landingHtml,
  });
  const dockShown = () =>
    page.evaluate(() =>
      globalThis.document.querySelector('[data-dock]').checkVisibility(),
    );
  await scrollToTop(page, '#faq', 0.85);
  const { faqTop, faqBottom, formBottom, footerTop, height } =
    await page.evaluate(() => {
      const faq = globalThis.document
        .querySelector('#faq')
        .getBoundingClientRect();
      return {
        faqTop: faq.top,
        faqBottom: faq.bottom,
        formBottom: globalThis.document
          .querySelector('#join form')
          .getBoundingClientRect().bottom,
        footerTop: globalThis.document
          .querySelector('.site-footer')
          .getBoundingClientRect().top,
        height: globalThis.innerHeight,
      };
    });
  assert.ok(faqTop < height && faqBottom > 0, 'the FAQ is in view');
  assert.ok(formBottom <= 0, 'the hero form is above the viewport');
  assert.ok(footerTop >= height, 'the footer has yet to enter the viewport');
  await page.waitForFunction(() =>
    globalThis.document.querySelector('[data-dock]').checkVisibility(),
  );
  assert.equal(await dockShown(), true, 'shown over the FAQ');
  await scrollToEnd(page);
  assert.equal(
    await page.locator('.site-footer').evaluate((footer) => {
      const box = footer.getBoundingClientRect();
      return box.top < globalThis.innerHeight && box.bottom > 0;
    }),
    true,
    'the footer is in view at the end of the page',
  );
  await page.waitForFunction(
    () => !globalThis.document.querySelector('[data-dock]').checkVisibility(),
  );
  assert.equal(await dockShown(), false, 'hidden with the footer in view');
  await context.close();
});

test('with reduced motion the FAQ and footer close are still', async () => {
  for (const colorScheme of themes) {
    for (const width of [1440, 390]) {
      const { context, page } = await openLanding({ width, colorScheme });
      const where = `${width} ${colorScheme}`;
      for (const at of [0.95, 0.85, 0.7]) {
        await scrollToTop(page, '#faq', at);
        assertAtRest(await readMotion(page), `${where} at ${at}`);
        await scrollToTop(page, '#join-close', at);
        assertAtRest(await readMotion(page), `${where} at ${at}`);
      }
      const animations = await page.evaluate(
        () =>
          globalThis.document
            .getAnimations()
            .filter((animation) =>
              animation.effect.target.closest('#faq, #join-close'),
            ).length,
      );
      assert.equal(animations, 0, where);
      await context.close();
    }
  }
});

test('without scroll-driven animation support the FAQ and footer close are still', async () => {
  for (const colorScheme of themes) {
    for (const width of [1440, 390]) {
      const { context, page } = await openLanding({
        width,
        colorScheme,
        motion: true,
        supported: false,
      });
      // No live feature query is left for scroll-driven animations.
      const live = await page.evaluate(() =>
        [...globalThis.document.styleSheets].some((sheet) =>
          [...sheet.cssRules].some((rule) =>
            /animation-timeline:\s*view\(\)/u.test(rule.conditionText ?? ''),
          ),
        ),
      );
      assert.equal(live, false, `${width}`);
      for (const at of [0.95, 0.85, 0.7]) {
        await scrollToTop(page, '#faq', at);
        assertAtRest(await readMotion(page), `${width} at ${at}`);
        await scrollToTop(page, '#join-close', at);
        assertAtRest(await readMotion(page), `${width} at ${at}`);
      }
      const animated = await page.evaluate(() =>
        globalThis.document
          .getAnimations()
          .filter((animation) =>
            animation.effect.target.closest('#faq, #join-close'),
          )
          .map((animation) => animation.animationName),
      );
      assert.deepEqual(animated, [], `${width}`);
      await context.close();
    }
  }
});

test('the closing sections pass the layout checks at every design width, in both themes', async () => {
  for (const colorScheme of themes) {
    for (const width of designWidths) {
      const { context, page } = await openLanding({ width, colorScheme });
      assert.deepEqual(
        await checkRegionLayout(page, ['#faq', 'body > footer']),
        [],
        `layout, ${colorScheme}, ${width}px`,
      );
      await context.close();
    }
  }
});

async function closingAxe(page) {
  await page.addScriptTag({ content: axe.source });
  const violations = [];
  for (const selector of ['#faq', '#join-close']) {
    const found = await page.evaluate(
      async (scope) =>
        (
          await globalThis.axe.run(globalThis.document.querySelector(scope), {
            runOnly: {
              type: 'tag',
              values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
            },
          })
        ).violations.map((violation) => ({
          id: violation.id,
          nodes: violation.nodes.map((node) => node.target.join(' ')),
        })),
      selector,
    );
    violations.push(...found.map((item) => ({ selector, ...item })));
  }
  return violations;
}

test('the closing sections pass WCAG axe in both themes, at rest and once the motion is over', async () => {
  for (const colorScheme of themes) {
    for (const width of [1440, 768, 390]) {
      for (const motion of [false, true]) {
        const { context, page } = await openLanding({
          width,
          colorScheme,
          motion,
        });
        if (motion) await scrollToEnd(page);
        assert.deepEqual(
          await closingAxe(page),
          [],
          `${width} ${colorScheme}${motion ? ' after the motion' : ''}`,
        );
        await context.close();
      }
    }
  }
});
