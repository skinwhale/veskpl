import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import { Pool } from 'pg';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  designThemes,
  designWidths,
  settlePage,
} from '../scripts/design/layout-checks.mjs';
import { landingCopy } from '../src/copy/landing.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { renderLanding } from './helpers/landing-render.mjs';
import { publishedPort } from './helpers/listen-port.mjs';
import { entranceEnded } from './helpers/motion.mjs';
import { startPriceAuditServer } from './helpers/price-audit.mjs';
import { priceFixtureSite } from './helpers/price-fixture-site.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// The hero's three cards of three products as the landing page renders them
// (founder, 2026-12-03), over the price-page fixture dataset and its own
// landing-hero.json (test/fixtures/price-index/pages/). With `landing.offers`
// off no price, percentage or range renders anywhere on the page. Axe's WCAG
// 2.2 AA rules run on both forms at every design width in both themes.

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const browserContainer = `valstara-hero-cards-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const wcag22aaTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const offersOff = { key: 'landing.offers', enabled: false };

let fixtureRoot;
let withOffers;
let withoutOffers;

before(async () => {
  ({ root: fixtureRoot } = await priceFixtureSite());
  withOffers = (await renderLanding({ root: fixtureRoot })).body;
  withoutOffers = (
    await renderLanding({ root: fixtureRoot, flags: [offersOff] })
  ).body;
});

const decode = (text) =>
  text
    .replace(/<[^>]+>/gu, ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&#39;', "'")
    .replace(/\s+/gu, ' ')
    .trim();

/** The text of the first element of `className` in `html`, or null. */
function textOf(html, className) {
  const match = new RegExp(
    `<(\\w+)\\b[^>]*\\bclass="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)</\\1>`,
    'u',
  ).exec(html);
  return match === null ? null : decode(match[2]);
}

function attribute(tag, name) {
  return new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(tag)?.[1] ?? null;
}

// The price span holds its own hidden label span.
const pricePattern =
  /<span\b[^>]*class="hero-product__price"[^>]*>([\s\S]*?<\/span>[\s\S]*?)<\/span>/u;

/** Each rendered product, in source order, as a reader sees it. */
function renderedProducts(body) {
  return [
    ...body.matchAll(/(<li\b[^>]*\bhero-product\b[^>]*>)([\s\S]*?)<\/li>/gu),
  ].map(([, tag, html]) => ({
    provider: attribute(tag, 'data-hero-product'),
    percent: attribute(tag, 'data-hero-percent'),
    logo: attribute(/<img\b[^>]*>/u.exec(html)[0], 'src'),
    alt: attribute(/<img\b[^>]*>/u.exec(html)[0], 'alt'),
    name: textOf(html, 'hero-product__name'),
    term: textOf(html, 'hero-product__term'),
    discount: textOf(html, 'hero-product__discount'),
    list: decode(/<s\b[^>]*>([\s\S]*?)<\/s>/u.exec(html)?.[1] ?? ''),
    price: pricePattern.test(html) ? decode(pricePattern.exec(html)[1]) : null,
  }));
}

/** The visible text of the page, with scripts and styles left out. */
function pageText(body) {
  return decode(
    body
      .replace(/<script\b[\s\S]*?<\/script>/gu, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gu, ' '),
  );
}

test('the hero lists nine products in three cards, with their names, terms and discounts', () => {
  assert.equal([...withOffers.matchAll(/data-hero-card="/gu)].length, 3);
  assert.deepEqual(
    renderedProducts(withOffers).map(({ provider, name, term, discount }) => [
      provider,
      name,
      term,
      discount,
    ]),
    [
      ['ChatGPT', 'ChatGPT Plus', '1 month', '40% off'],
      ['Netflix', 'Netflix Standard', '1 month', '44% off'],
      ['Spotify', 'Spotify Premium Individual', '3 months', '48% off'],
      ['Netflix', 'Netflix Standard', '12 months', '58% off'],
      ['Spotify', 'Spotify Premium Individual', '12 months', '62% off'],
      ['Apple Music', 'Apple Music Individual', '12 months', '66% off'],
      ['Duolingo', 'Duolingo Max', '12 months', '71% off'],
      ['Duolingo', 'Duolingo Super', '12 months', '73% off'],
      ['ChatGPT', 'ChatGPT Plus', '24 months', '78% off'],
    ],
  );
  for (const product of renderedProducts(withOffers)) {
    assert.match(product.logo, /^\/images\/providers\/[a-z0-9-]+\.svg$/u);
    assert.equal(product.alt, '', 'the name is in text');
  }
  // A card carries no range of its own.
  assert.doesNotMatch(pageText(withOffers), /40–48%|58–66%|71–78%/u);
});

test('every product shows its discount only, never a price (founder, 2026-12-04)', () => {
  const products = renderedProducts(withOffers);
  assert.equal(products.length, 9);
  for (const { name, discount, list, price } of products) {
    assert.match(discount ?? '', /^\d+% off$/u, name);
    assert.deepEqual([list, price], ['', null], name);
  }
  // A product with a founder price keeps the discount computed from it.
  assert.deepEqual(
    products
      .filter(({ name, term }) =>
        [
          'Netflix Standard 1 month',
          'Spotify Premium Individual 3 months',
        ].includes(`${name} ${term}`),
      )
      .map(({ discount }) => discount),
    ['44% off', '48% off'],
  );
  const hero = /<section\b[^>]*id="join"[\s\S]*?<\/section>/u.exec(
    withOffers,
  )?.[0];
  assert.doesNotMatch(
    pageText(hero ?? ''),
    /\$\d|Retail price|Valstara price/u,
  );
});

test('with landing.offers off no price, percentage or range renders in the hero, and every product stays', () => {
  const on = renderedProducts(withOffers);
  const off = renderedProducts(withoutOffers);
  assert.deepEqual(
    off.map(({ name, term }) => [name, term]),
    on.map(({ name, term }) => [name, term]),
  );
  for (const { percent, discount, list, price } of off)
    assert.deepEqual([percent, discount, list, price], [null, null, '', null]);
  const hero = /<section\b[^>]*id="join"[\s\S]*?<\/section>/u.exec(
    withoutOffers,
  )?.[0];
  assert.ok(hero, 'the hero renders');
  assert.doesNotMatch(pageText(hero), /\d% off|\d–\d+%|\$\d/u);
  assert.doesNotMatch(
    pageText(withoutOffers),
    /40–\u2060?80%|Retail price \$/u,
  );
});

test('the repository’s own landing page shows the founder’s nine products', async () => {
  await ensureAppBuild();
  const { body } = await renderLanding();
  const products = renderedProducts(body);
  assert.equal(products.length, 9);
  for (const { name, percent } of products)
    assert.ok(Number(percent) >= 40 && Number(percent) <= 80, name);
  assert.ok(
    decode(body).includes(
      landingCopy.hero.heading({ minimum: 40, maximum: 80 }),
    ),
  );
});

// The browser: axe on both forms in both themes at every design width, with
// every product shown and the page never wider than the screen.

let browser;
let browserServer;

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
  for (let attempt = 0; attempt < 720; attempt += 1) {
    if (output.includes('Listening on'))
      return `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
    if (browserServer.exitCode !== null)
      throw new Error(`The Playwright server exited.\n${output}`);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  throw new Error(`The Playwright server did not start.\n${output}`);
}

after(async () => {
  await browser?.close();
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
});

async function axeViolations(page) {
  await entranceEnded(page);
  await settlePage(page);
  if (!(await page.evaluate(() => 'axe' in globalThis)))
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
        nodes: violation.nodes.map((node) => node.target.join(' ')),
      })),
    wcag22aaTags,
  );
}

/** Axe and the cards' layout at every design width, in one theme. */
async function checkWidths(origin, colorScheme, offers) {
  const context = await browser.newContext({
    colorScheme,
    viewport: { width: designWidths[0], height: 900 },
  });
  try {
    const page = await context.newPage();
    await page.route('https://challenges.cloudflare.com/**', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: '' }),
    );
    const response = await page.goto(origin, { waitUntil: 'load' });
    assert.equal(response?.status(), 200);
    const found = [];
    for (const width of designWidths) {
      await page.setViewportSize({ width, height: 900 });
      const where = `${width}px, ${colorScheme}, ${offers ? 'offers on' : 'offers off'}`;
      const shown = await page.evaluate(() => {
        const { document } = globalThis;
        const visible = (selector) =>
          [...document.querySelectorAll(selector)].filter(
            (element) => element.getClientRects().length > 0,
          );
        return {
          products: visible('.hero-product').length,
          discounts: visible('.hero-product__discount').length,
          // Side by side, the cards share a top edge; stacked, none does.
          tops: new Set(
            visible('.hero-card').map((card) =>
              Math.round(card.getBoundingClientRect().top),
            ),
          ).size,
          clipped: visible('.hero-product').some(
            (row) => row.scrollWidth > row.clientWidth + 1,
          ),
          wide:
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth,
        };
      });
      assert.deepEqual(
        shown,
        {
          products: 9,
          discounts: offers ? 9 : 0,
          tops: width >= 1024 ? 1 : 3,
          clipped: false,
          wide: false,
        },
        where,
      );
      const violations = await axeViolations(page);
      if (violations.length > 0) found.push({ where, violations });
    }
    return found;
  } finally {
    await context.close();
  }
}

test(
  'both forms show all nine products and pass WCAG 2.2 AA axe at every design width in both themes',
  { timeout: 600_000 },
  async () => {
    const server = await startPriceAuditServer({
      label: 'hero price cards',
      host: '0.0.0.0',
      root: fixtureRoot,
    });
    try {
      browser = await connectBrowser(await startBrowserServer());
      const origin = `http://host.docker.internal:${server.port}/`;
      const found = [];
      for (const colorScheme of designThemes)
        found.push(...(await checkWidths(origin, colorScheme, true)));
      const database = new Pool({ connectionString: server.ownerDatabaseUrl });
      try {
        await database.query(
          "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('landing.offers', false, 'hero-price-cards-rendered-test')",
        );
      } finally {
        await database.end();
      }
      // The server has read the flags already: let its cache expire.
      await new Promise((resolve) =>
        globalThis.setTimeout(resolve, flagCacheTtlMilliseconds + 250),
      );
      for (const colorScheme of designThemes)
        found.push(...(await checkWidths(origin, colorScheme, false)));
      assert.deepEqual(found, [], JSON.stringify(found));
    } finally {
      await server.dispose();
    }
  },
);
