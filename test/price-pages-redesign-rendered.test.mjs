import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { Pool } from 'pg';

import {
  atRestContext,
  designThemes,
  designWidths,
  settlePage,
} from '../scripts/design/layout-checks.mjs';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import { createPriceSite } from '../src/server/prices/site.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort } from './helpers/listen-port.mjs';
import {
  committedPriceData,
  startPriceAuditServer,
} from './helpers/price-audit.mjs';
import {
  priceFixtureInputs,
  priceFixtureSite,
} from './helpers/price-fixture-site.mjs';
import { scrollRevealCount } from './helpers/redesigned-routes.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// E11.9-16: the price pages on the redesign (docs/brand/page-design.md, "Price
// pages and the price index"), measured in a real browser at every design
// width, 320 included, in both themes, at rest, with a 1px tolerance:
// - the shell's 1280px container with 24px gutters, the content 32, 48 or
//   64px below the fixed header;
// - a left-aligned Display 2 H1 on the container's left line;
// - every split's text on the left line and its card from the split line at
//   column 7 to the right line, top-aligned, from 1024px; stacked text first,
//   full width, below it; the Valstara comparison's card full width under
//   its text at every width;
// - S-02: every pair of blocks (/prices' services and countries, a page's
//   comparison and history) side by side from 1024px, the first on the left
//   line and the second from the split line to the right line, top-aligned,
//   a lone one the full width; stacked below, each the full width; every
//   full-width row (related services, questions) on both lines; in each,
//   its H2 first and its content under it;
// - the call to action's form from the split line to the right line from
//   1024px, and below 1024px on the left line under its text, at most the
//   landing hero form's 560px wide;
// - E11.9-04's card style (surface, radius 12, padded 16px, --shadow-2);
// - every published price in the monospace token with tabular figures; with
//   prices.valstara_comparison on, the list price struck in ink-600 beside
//   the Valstara price in ink and the saving in the coral pill, and nothing
//   struck anywhere else on any price page;
// - no sideways scroll and no scroll reveal;
// - the paused card is the redesigned task card.
// Every token is resolved from the page in each theme, never written here.
// The committed data gives one page of each kind it makes; the price
// fixture site gives the unavailable state, the Valstara comparison and the
// paused card, which the committed data cannot.

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const browserContainer = `valstara-e11-9-16-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const tolerance = 1;

const data = await committedPriceData();

let server;
let browser;
let browserServer;
let origin;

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
      `${root}:/work:ro`,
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
  try {
    for (let attempt = 0; attempt < 720; attempt += 1) {
      if (output.includes('Listening on'))
        return `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
      if (browserServer.exitCode !== null)
        throw new Error(`The Playwright server exited.\n${output}`);
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
    throw new Error(`The Playwright server did not start.\n${output}`);
  } catch (error) {
    await stopBrowserServer();
    throw error;
  }
}

async function stopBrowserServer() {
  await execFileAsync('docker', ['rm', '--force', browserContainer]).catch(
    (error) => {
      if (!String(error.stderr).includes('No such container')) throw error;
    },
  );
  if (browserServer !== undefined && browserServer.exitCode === null) {
    const exited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await exited;
  }
}

before(async () => {
  server = await startPriceAuditServer({
    label: 'E11.9-16 price redesign',
    host: '0.0.0.0',
  });
  origin = `http://host.docker.internal:${server.port}`;
  browser = await connectBrowser(await startBrowserServer());
});

after(async () => {
  await browser?.close();
  await stopBrowserServer();
  await server?.dispose();
});

/** A context at rest in one theme, Turnstile's loader answered empty. */
async function restingPage(colorScheme) {
  const context = await browser.newContext({
    ...atRestContext,
    colorScheme,
    viewport: { width: designWidths[0], height: 900 },
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  return { context, page: await context.newPage() };
}

/**
 * Every geometry and style reading of a price page at the current width, as
 * plain numbers and strings. The tokens are resolved on a probe element in
 * the page, so each theme is read against its own values.
 */
function measure(page) {
  return page.evaluate(() => {
    const document = globalThis.document;
    const style = (element) => globalThis.getComputedStyle(element);
    const box = (element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
      };
    };
    const probe = document.createElement('div');
    probe.style.fontSize = 'var(--text-display-2)';
    probe.style.boxShadow = 'var(--shadow-2)';
    probe.style.backgroundColor = 'var(--surface)';
    probe.style.color = 'var(--ink)';
    probe.style.borderColor = 'var(--ink-600)';
    probe.style.outlineColor = 'var(--coral)';
    probe.style.fontFamily = 'var(--font-mono)';
    document.body.append(probe);
    const probed = style(probe);
    const tokens = {
      display2: probed.fontSize,
      shadow2: probed.boxShadow,
      surface: probed.backgroundColor,
      ink: probed.color,
      ink600: probed.borderTopColor,
      coral: probed.outlineColor,
      mono: probed.fontFamily,
    };
    probe.remove();

    const article = document.querySelector(
      '[data-price-page], [data-price-hub], [data-price-report]',
    );
    const container = article.querySelector('[data-design-container]');
    // On /price-index the H1 is the methodology content's own.
    const heading = article.querySelector('h1');
    const head = article.querySelector('.price-head');
    const header = document.querySelector('body > header.site-header');
    const splitPicture = ':scope > .price-card, :scope > .price-index__aside';
    const splits = [...article.querySelectorAll('.price-head, .price-block')]
      .filter((block) => block.querySelector(splitPicture) !== null)
      .map((block) => ({
        name:
          block.getAttribute('aria-labelledby') ??
          (block.classList.contains('price-head') ? 'head' : 'block'),
        wide: block.classList.contains('price-block--wide'),
        text: box(
          block.querySelector(
            ':scope > .price-head__text, :scope > .price-block__text',
          ),
        ),
        card: box(block.querySelector(splitPicture)),
      }));
    // S-02: a pair's parts, and each full-width row, as its H2 over its
    // content.
    // S-02's founder amendment: a service × market page's blocks are
    // full-width sections, whose heading may sit in a head with its note.
    const headed = (part) => ({
      name: part.getAttribute('aria-labelledby') ?? 'part',
      part: box(part),
      heading: box(
        part.querySelector(':scope > h2, :scope > .price-section__head'),
      ),
      content: box(
        part.querySelector(
          ':scope > h2 + *, :scope > .price-section__head + *',
        ),
      ),
    });
    const pairs = [...article.querySelectorAll('.price-pair')].map((pair) =>
      [
        ...pair.querySelectorAll(
          ':scope > .price-pair__part, :scope > .price-pair__half',
        ),
      ].map(headed),
    );
    const rows = [
      ...article.querySelectorAll('.price-row, .price-section'),
    ].map(headed);
    const ctaText = article.querySelector('.price-cta__text');
    const ctaForm = article.querySelector('.price-cta__form');
    const ctaInner = article.querySelector('.price-cta__inner');
    const cta =
      ctaForm === null
        ? null
        : {
            text: box(ctaText),
            form: box(ctaForm),
            inner: box(ctaInner),
            padding: Number.parseFloat(style(ctaInner).paddingLeft),
          };
    const cards = [...article.querySelectorAll('.price-card')].map((card) => {
      const cardStyle = style(card);
      return {
        // S-02's founder amendment pads a service × market page's cards,
        // and /price-index's and the monthly reports', 24px from 48rem.
        servicePage:
          card.closest('[data-price-page]') !== null ||
          globalThis.location.pathname.startsWith('/price-index'),
        background: cardStyle.backgroundColor,
        radius: cardStyle.borderTopLeftRadius,
        shadow: cardStyle.boxShadow,
        padding: [
          cardStyle.paddingTop,
          cardStyle.paddingRight,
          cardStyle.paddingBottom,
          cardStyle.paddingLeft,
        ],
      };
    });
    const amounts = [...article.querySelectorAll('.price-table__amount')].map(
      (amount) => ({
        family: style(amount).fontFamily,
        numeric: style(amount).fontVariantNumeric,
      }),
    );
    const list = article.querySelector('[data-list-amount]');
    const valstara = article.querySelector('[data-valstara-amount]');
    const below = article.querySelector('[data-below-percent]');
    // A list price is struck only beside a Valstara price: nothing outside
    // the Valstara comparison is an <s> or draws a line through its text.
    const struck = [...document.body.querySelectorAll('*')]
      .filter(
        (element) =>
          element.closest('[data-valstara-comparison]') === null &&
          (element.tagName === 'S' ||
            style(element).textDecorationLine.includes('line-through')),
      )
      .map(
        (element) =>
          `<${element.tagName.toLowerCase()}${element.className === '' ? '' : ` class="${element.className}"`}> ${element.textContent.trim().slice(0, 40)}`,
      );
    return {
      tokens,
      viewport: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      container: box(container),
      headerBottom: header.getBoundingClientRect().bottom,
      headTop: box(head).top,
      heading: {
        ...box(heading),
        size: style(heading).fontSize,
        weight: style(heading).fontWeight,
        align: style(heading).textAlign,
      },
      splits,
      pairs,
      rows,
      cta,
      cards,
      amounts,
      struck,
      valstara:
        list === null
          ? null
          : {
              listTag: list.tagName,
              listColour: style(list).color,
              listLine: style(list).textDecorationLine,
              valstaraColour: style(valstara).color,
              belowBackground: style(below).backgroundColor,
            },
    };
  });
}

/** Every redesign issue on one measurement, as readable strings. */
function issues(reading, width) {
  const found = [];
  const near = (actual, expected, what) => {
    if (Math.abs(actual - expected) > tolerance)
      found.push(
        `${what}: ${actual.toFixed(1)}, expected ${expected.toFixed(1)}`,
      );
  };
  const { container, tokens } = reading;
  const contentWidth = Math.min(1280, reading.viewport - 48);
  near(container.width, contentWidth, 'container width');
  near(container.left, (reading.viewport - contentWidth) / 2, 'container left');
  const gap = width >= 1024 ? 64 : width >= 768 ? 48 : 32;
  near(reading.headTop - reading.headerBottom, gap, 'content below the header');
  near(reading.heading.left, container.left, 'H1 left');
  if (reading.heading.size !== tokens.display2)
    found.push(
      `H1 size ${reading.heading.size}, Display 2 is ${tokens.display2}`,
    );
  if (reading.heading.weight !== '600')
    found.push(`H1 weight ${reading.heading.weight}`);
  if (!['start', 'left'].includes(reading.heading.align))
    found.push(`H1 aligned ${reading.heading.align}`);
  const column = (container.width - 11 * 24) / 12;
  const split = container.left + 6 * (column + 24);
  for (const { name, wide, text, card } of reading.splits) {
    near(text.left, container.left, `${name} text left`);
    near(card.right, container.right, `${name} card right`);
    if (width >= 1024 && !wide) {
      near(card.left, split, `${name} card on the split line`);
      near(card.top, text.top, `${name} card top-aligned with its text`);
      if (text.right > split - 24 + tolerance)
        found.push(`${name} text crosses into the split`);
    } else {
      near(card.left, container.left, `${name} card left`);
      near(
        card.top - text.bottom,
        width >= 768 ? 24 : 16,
        `${name} card under its text`,
      );
    }
  }
  const stackGap = width >= 768 ? 24 : 16;
  const headedIssues = ({ name, part, heading, content }) => {
    near(heading.left, part.left, `${name} heading left`);
    near(heading.top, part.top, `${name} heading first`);
    near(content.left, part.left, `${name} content left`);
    near(content.right, part.right, `${name} content right`);
    near(
      content.top - heading.bottom,
      stackGap,
      `${name} content under its heading`,
    );
  };
  for (const parts of reading.pairs) {
    for (const [index, item] of parts.entries()) {
      headedIssues(item);
      const { name, part } = item;
      if (width >= 1024 && parts.length === 2) {
        near(part.left, index === 0 ? container.left : split, `${name} left`);
        if (index === 1) {
          near(part.right, container.right, `${name} right`);
          near(
            part.top,
            parts[0].part.top,
            `${name} top-aligned with its pair`,
          );
        } else if (part.right > split - 24 + tolerance)
          found.push(`${name} crosses into the split`);
      } else {
        near(part.left, container.left, `${name} left`);
        near(part.right, container.right, `${name} right`);
      }
    }
  }
  for (const row of reading.rows) {
    headedIssues(row);
    near(row.part.left, container.left, `${row.name} left`);
    near(row.part.right, container.right, `${row.name} right`);
  }
  if (reading.cta !== null) {
    // S-02's founder amendment: the call to action is one well across
    // the container, padded 16px, 40px from 48rem and 48px from 64rem; its
    // text and form sit on the well's own 12 columns from 64rem.
    const { text, form, inner, padding } = reading.cta;
    near(inner.left, container.left, 'call to action well left');
    near(inner.right, container.right, 'call to action well right');
    near(
      padding,
      width >= 1024 ? 48 : width >= 768 ? 40 : 16,
      'call to action well padding',
    );
    const wellLeft = inner.left + padding;
    const wellRight = inner.right - padding;
    near(text.left, wellLeft, 'call to action text left');
    if (width >= 1024) {
      const wellColumn = (wellRight - wellLeft - 11 * 24) / 12;
      near(
        form.left,
        wellLeft + 5 * (wellColumn + 24),
        'call to action form on column 6',
      );
      near(form.right, wellRight, 'call to action form right');
      near(form.top, text.top, 'call to action form top-aligned with its text');
    } else {
      near(form.left, wellLeft, 'call to action form left');
      near(
        form.width,
        Math.min(560, wellRight - wellLeft),
        'call to action form width',
      );
      if (form.top < text.bottom - tolerance)
        found.push('call to action form above the end of its text');
    }
  }
  for (const card of reading.cards) {
    if (card.background !== tokens.surface)
      found.push(`card ground ${card.background}`);
    if (card.radius !== '12px') found.push(`card radius ${card.radius}`);
    if (card.shadow !== tokens.shadow2)
      found.push(`card shadow ${card.shadow}`);
    const cardPadding = card.servicePage && width >= 768 ? '24px' : '16px';
    if (card.padding.some((value) => value !== cardPadding))
      found.push(`card padding ${card.padding.join(' ')}`);
  }
  for (const amount of reading.amounts) {
    if (amount.family !== tokens.mono)
      found.push(`price face ${amount.family}`);
    if (!amount.numeric.includes('tabular-nums'))
      found.push(`price figures ${amount.numeric}`);
  }
  for (const element of reading.struck)
    found.push(`struck outside the Valstara comparison: ${element}`);
  if (reading.valstara !== null) {
    const v = reading.valstara;
    if (v.listTag !== 'S') found.push(`list price is a ${v.listTag}`);
    if (v.listColour !== tokens.ink600)
      found.push(`list price ${v.listColour}`);
    if (!v.listLine.includes('line-through'))
      found.push('list price not struck');
    if (v.valstaraColour !== tokens.ink)
      found.push(`Valstara price ${v.valstaraColour}`);
    if (v.belowBackground !== tokens.coral)
      found.push(`saving pill ${v.belowBackground}`);
  }
  if (reading.scrollWidth > reading.viewport + tolerance)
    found.push(`the page scrolls sideways: ${reading.scrollWidth}px`);
  return found;
}

/** Measures each path at every design width in both themes on `at`. */
async function redesignIssues(at, paths) {
  const found = [];
  const seen = [];
  for (const colorScheme of designThemes) {
    const { context, page } = await restingPage(colorScheme);
    try {
      for (const path of paths) {
        const response = await page.goto(`${at}${path}`, { waitUntil: 'load' });
        assert.equal(response?.status(), 200, `${path} answers`);
        assert.equal(
          await scrollRevealCount(page),
          0,
          `${path} reveals nothing on scroll`,
        );
        for (const width of designWidths) {
          await page.setViewportSize({ width, height: 900 });
          await settlePage(page);
          const reading = await measure(page);
          seen.push({ path, width, colorScheme, reading });
          for (const issue of issues(reading, width))
            found.push(`${path} at ${width}px, ${colorScheme}: ${issue}`);
        }
      }
    } finally {
      await context.close();
    }
  }
  return { found, seen };
}

function assertNone(found) {
  assert.equal(
    found.length,
    0,
    `${found.length} issues, the first 30:\n${found.slice(0, 30).join('\n')}`,
  );
}

test(
  'every price page kind of the committed data sits on the redesign at every design width, 320 included, in both themes',
  { timeout: 600_000 },
  async () => {
    const kinds = new Map();
    for (const route of data.routes)
      if (!kinds.has(route.kind)) kinds.set(route.kind, route.path);
    for (const kind of [
      'service-market',
      'service-hub',
      'market-hub',
      'prices',
      'price-index',
      'monthly',
    ])
      assert.ok(kinds.has(kind), `the committed data makes a ${kind} page`);
    const { found, seen } = await redesignIssues(origin, [...kinds.values()]);
    // A hub's tabbed card and /price-index's coverage are each their head's
    // picture, and /prices holds a pair, so neither rule is vacuous. Since
    // S-02's founder amendment the service × market page reads top to
    // bottom in full-width rows, with no picture beside its head.
    for (const kind of ['service-hub', 'market-hub', 'price-index'])
      assert.ok(
        seen.some(
          ({ path, reading }) =>
            path === kinds.get(kind) &&
            reading.splits.some((split) => split.name === 'head'),
        ),
        `the ${kind} head has its picture`,
      );
    for (const kind of ['prices'])
      assert.ok(
        seen.some(
          ({ path, reading }) =>
            path === kinds.get(kind) &&
            reading.pairs.some((pair) => pair.length > 0),
        ),
        `the ${kind} page has a pair`,
      );
    assert.ok(
      seen.some(
        ({ path, reading }) =>
          path === kinds.get('service-market') && reading.rows.length > 0,
      ),
      'the service × market page has full-width rows',
    );
    assert.ok(
      seen.every(({ reading }) => reading.cards.length > 0),
      'every page kind has a card',
    );
    assertNone(found);
  },
);

/** The price fixture site with one flag set, its cache allowed to expire. */
async function withFixtureFlag(key, enabled, work) {
  const { root: fixtureRoot } = await priceFixtureSite();
  const fixture = await startPriceAuditServer({
    label: `E11.9-16 price redesign (fixture data, ${key} ${enabled ? 'on' : 'off'})`,
    host: '0.0.0.0',
    root: fixtureRoot,
  });
  try {
    const database = new Pool({ connectionString: fixture.ownerDatabaseUrl });
    try {
      await database.query(
        "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ($1, $2, 'price-pages-redesign-test')",
        [key, enabled],
      );
    } finally {
      await database.end();
    }
    await new Promise((resolve) =>
      globalThis.setTimeout(resolve, flagCacheTtlMilliseconds + 250),
    );
    return await work(`http://host.docker.internal:${fixture.port}`);
  } finally {
    await fixture.dispose();
  }
}

test(
  'with prices.valstara_comparison on, the comparison card runs full width under its text, the list price struck beside the Valstara price and the coral saving; the unavailable state sits on the grid too',
  { timeout: 600_000 },
  async () => {
    const site = createPriceSite(await priceFixtureInputs());
    const valstaraPath = site.routes.find(
      (route) => route.kind === 'generated' && route.valstara !== null,
    )?.path;
    const unavailablePath = site.routes.find(
      (route) => route.kind === 'unavailable',
    )?.path;
    assert.ok(valstaraPath, 'the fixture has a Valstara page');
    assert.ok(unavailablePath, 'the fixture has an unavailable page');
    const { found, seen } = await withFixtureFlag(
      'prices.valstara_comparison',
      true,
      (at) => redesignIssues(at, [valstaraPath, unavailablePath]),
    );
    const valstara = seen.filter(({ path }) => path === valstaraPath);
    assert.ok(
      valstara.every(
        ({ reading }) =>
          reading.valstara !== null &&
          reading.rows.some(({ name }) => name === 'price-valstara-title'),
      ),
      'the Valstara comparison is measured at every width',
    );
    assertNone(found);
  },
);

test(
  'with prices.pages off the paused price card is the redesigned task card',
  { timeout: 600_000 },
  async () => {
    const site = createPriceSite(await priceFixtureInputs());
    const paths = [
      site.routes.find((route) => route.kind === 'generated').path,
      '/prices',
      '/price-index',
    ];
    await withFixtureFlag('prices.pages', false, async (at) => {
      const { context, page } = await restingPage('light');
      try {
        for (const path of paths) {
          const response = await page.goto(`${at}${path}`, {
            waitUntil: 'load',
          });
          assert.equal(response?.status(), 503, `${path} is paused`);
          assert.equal(
            await page.locator('[data-task-design="redesign"]').count(),
            1,
            `${path} shows the redesigned task card`,
          );
          assert.equal(
            await page.locator('[data-task-state="prices-paused"]').count(),
            1,
          );
        }
      } finally {
        await context.close();
      }
    });
  },
);
