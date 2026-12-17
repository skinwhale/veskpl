import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { atRestContext } from '../scripts/design/layout-checks.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort } from './helpers/listen-port.mjs';
import {
  committedPriceData,
  startPriceAuditServer,
} from './helpers/price-audit.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// S-02: the price pages laid out for scanning, served from the committed
// data. Every service shows its logo and every market its flag, each a
// same-origin file; a hub's plans (or categories) and a page's comparison
// are tabs of one card, switched by CSS alone, with every panel in the HTML;
// a page's links to its two hubs sit in its head.

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const browserContainer = `valstara-s-02-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';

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
    label: 'S-02 price scan',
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

async function html(path) {
  const response = await globalThis.fetch(
    `http://127.0.0.1:${server.port}${path}`,
  );
  assert.equal(response.status, 200, path);
  return response.text();
}

/** The opening tags of the elements carrying an attribute. */
function tags(body, attribute) {
  return [
    ...body.matchAll(
      new RegExp(`<[a-z]+\\b[^>]*\\s${attribute}\\b[^>]*>`, 'gu'),
    ),
  ].map((match) => match[0]);
}

/** The radio inputs of one tab group. */
function radioTags(body, group) {
  return [
    ...body.matchAll(
      new RegExp(`<input\\b[^>]*\\sname="${group}"[^>]*>`, 'gu'),
    ),
  ].map((match) => match[0]);
}

function attribute(tag, name) {
  return new RegExp(`\\s${name}="([^"]*)"`, 'u').exec(tag)?.[1] ?? null;
}

/** Each link carrying the attribute, from its tag to its close. */
function blocks(body, name) {
  return [
    ...body.matchAll(
      new RegExp(`<a\\b[^>]*\\s${name}\\b[^>]*>[\\s\\S]*?</a>`, 'gu'),
    ),
  ].map((match) => match[0]);
}

test('/prices shows every service by its logo and every country by its flag, side by side, each tile one link to its hub', async () => {
  const body = await html('/prices');
  const services = body.slice(
    body.indexOf('data-hub-services'),
    body.indexOf('data-hub-markets'),
  );
  const markets = body.slice(body.indexOf('data-hub-markets'));
  const serviceLinks = blocks(services, 'data-hub-link');
  const marketLinks = blocks(markets, 'data-hub-link');
  const live = data.routes.filter((route) => route.kind === 'service-hub');
  assert.equal(serviceLinks.length, live.length, 'every service hub is a tile');
  for (const link of serviceLinks) {
    const path = attribute(link, 'data-hub-link');
    const serviceId = path.split('/').at(-1);
    assert.equal(
      tags(link, 'data-service-mark').map((tag) =>
        attribute(tag, 'data-service-mark'),
      )[0],
      serviceId,
      `${path} shows its logo`,
    );
    assert.match(link, /<img [^>]*src="\/images\/providers\/[a-z0-9-]+\.svg"/u);
    assert.match(link, /alt=""/u, `${path}'s logo is decorative`);
    assert.match(link, /class="price-tile__name[^"]*"[^>]*>[^<]+</u);
  }
  assert.equal(
    marketLinks.length,
    data.routes.filter((route) => route.kind === 'market-hub').length,
  );
  for (const link of marketLinks) {
    const flag = tags(link, 'data-market-flag')[0];
    assert.ok(flag, `${attribute(link, 'data-hub-link')} shows its flag`);
    const code = attribute(flag, 'data-market-flag');
    assert.equal(
      attribute(flag, 'src'),
      `/images/flags/${code.toLowerCase()}.svg`,
    );
    assert.equal(attribute(flag, 'alt'), '');
  }

  const context = await browser.newContext({
    ...atRestContext,
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/prices`, { waitUntil: 'load' });
    const [left, right] = await page.evaluate(() =>
      ['[data-hub-services]', '[data-hub-markets]'].map((selector) => {
        const rect = globalThis.document
          .querySelector(selector)
          .getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top };
      }),
    );
    assert.ok(
      right.left >= left.right,
      'the countries sit beside the services',
    );
    assert.ok(Math.abs(right.top - left.top) <= 1, 'top-aligned');
    // Every mark draws: a logo or flag that failed to load has no width.
    const broken = await page.evaluate(() =>
      [
        ...globalThis.document.querySelectorAll(
          '[data-service-mark] img, [data-market-flag]',
        ),
      ]
        .filter((image) => !image.complete || image.naturalWidth === 0)
        .map((image) => image.getAttribute('src')),
    );
    assert.deepEqual(broken, []);
  } finally {
    await context.close();
  }
});

test('every mark is a same-origin SVG the app serves', async () => {
  const sources = new Set();
  for (const path of ['/prices', '/prices/netflix', '/price-index'])
    for (const tag of [
      ...tags(await html(path), 'data-market-flag'),
      ...(await html(path)).matchAll(
        /<img [^>]*src="(\/images\/providers\/[^"]+)"/gu,
      ),
    ])
      sources.add(typeof tag === 'string' ? attribute(tag, 'src') : tag[1]);
  assert.ok(sources.size > 10);
  for (const source of sources) {
    assert.match(source, /^\/images\/(?:flags|providers)\/[a-z0-9-]+\.svg$/u);
    const response = await globalThis.fetch(
      `http://127.0.0.1:${server.port}${source}`,
    );
    assert.equal(response.status, 200, source);
    assert.match(response.headers.get('content-type'), /^image\/svg\+xml/u);
  }
});

test('a hub puts every plan in the HTML as a tab of one card, the first selected; a single-plan hub has no tab row', async () => {
  const netflix = data.routes.find((route) => route.path === '/prices/netflix');
  assert.ok(netflix, 'the committed data has a Netflix hub');
  const body = await html('/prices/netflix');
  const radios = radioTags(body, 'price-hub-plans');
  assert.equal(radios.length, 3, 'one tab per plan');
  assert.deepEqual(
    radios.map((tag) => /\schecked\b/u.test(tag)),
    [true, false, false],
  );
  assert.deepEqual(
    tags(body, 'data-hub-plan').map((tag) => attribute(tag, 'data-hub-plan')),
    ['basic', 'standard', 'premium'],
    'every plan panel is served',
  );
  assert.match(body, /role="radiogroup" aria-labelledby="price-hub-title"/u);
  for (const tag of tags(body, 'data-hub-row'))
    assert.ok(attribute(tag, 'data-hub-market'));
  assert.equal(
    tags(body, 'data-hub-row').length,
    tags(body, 'data-market-flag').length,
    'every market row shows its flag',
  );

  const spotify = await html('/prices/spotify');
  assert.equal(tags(spotify, 'data-hub-plan').length, 1);
  assert.doesNotMatch(spotify, /role="radiogroup"|type="radio"/u);

  const sweden = await html('/prices/countries/sweden');
  const categories = tags(sweden, 'data-hub-category');
  assert.ok(categories.length > 1, 'Sweden has more than one category');
  assert.equal(
    radioTags(sweden, 'price-hub-categories').length,
    categories.length,
  );
  assert.equal(
    tags(sweden, 'data-hub-row').length,
    tags(sweden, 'data-service-mark').length,
    'every plan row shows its service logo',
  );
});

/** Which tab panels are visible, by their data attribute, in order. */
function visiblePanels(page, selector) {
  return page.evaluate(
    (panelSelector) =>
      [...globalThis.document.querySelectorAll(panelSelector)].map(
        (panel) => globalThis.getComputedStyle(panel).visibility === 'visible',
      ),
    selector,
  );
}

test('the tabs switch by click and by the arrow keys with scripts turned off, and the card fits the selected panel', async () => {
  const context = await browser.newContext({
    ...atRestContext,
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/prices/netflix`, { waitUntil: 'load' });
    const panels = '[data-hub-plan]';
    assert.deepEqual(await visiblePanels(page, panels), [true, false, false]);
    const cardHeight = () =>
      page.evaluate(
        () =>
          globalThis.document
            .querySelector('.price-head > .price-card')
            .getBoundingClientRect().height,
      );
    const basicHeight = await cardHeight();
    await page.locator('[data-price-tab="standard-month"]').click();
    assert.deepEqual(await visiblePanels(page, panels), [false, true, false]);
    // Standard lists more markets than Basic, and the card grows to it.
    assert.ok((await cardHeight()) > basicHeight);
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await visiblePanels(page, panels), [false, false, true]);
    assert.equal(
      await page.evaluate(() => globalThis.document.activeElement?.value),
      'premium-month',
      'the keyboard moves the selection',
    );
    // A hidden panel's links are out of the tab order.
    const hiddenLinkFocusable = await page.evaluate(() => {
      const link = globalThis.document.querySelector(
        '[data-hub-plan="basic"] a',
      );
      link.focus();
      return globalThis.document.activeElement === link;
    });
    assert.equal(hiddenLinkFocusable, false);

    await page.goto(`${origin}/prices/netflix/sweden`, { waitUntil: 'load' });
    const comparison = '[data-comparison-plan]';
    assert.deepEqual(await visiblePanels(page, comparison), [
      true,
      false,
      false,
    ]);
    await page.locator('[data-price-tab="premium-month"]').click();
    assert.deepEqual(await visiblePanels(page, comparison), [
      false,
      false,
      true,
    ]);
  } finally {
    await context.close();
  }
});

// Founder pass (2026-12-08): the hub links and the related services are not
// rendered; the breadcrumb runs through /prices and the service hub.
test('a service × market page shows its logo and flag in the head, its breadcrumb runs through its service hub, and the More prices and related blocks are gone', async () => {
  const body = await html('/prices/netflix/sweden');
  const head = body.slice(
    body.indexOf('class="price-head'),
    body.indexOf('data-price-table'),
  );
  assert.match(head, /data-service-mark="netflix"/u);
  assert.match(head, /data-market-flag="SE"/u);
  const breadcrumb = /<nav class="price-breadcrumbs"[\s\S]*?<\/nav>/u.exec(
    head,
  )?.[0];
  assert.deepEqual(
    [...breadcrumb.matchAll(/<a href="([^"]+)"/gu)].map((match) => match[1]),
    ['/', '/prices', '/prices/netflix'],
  );
  assert.doesNotMatch(body, /data-price-hubs|data-hub-link/u);
  assert.doesNotMatch(body, /More prices/u);
  // The rank scale repeats the rank sentence, so it is hidden from
  // assistive technology, and it marks this market's rank alone.
  for (const scale of tags(body, 'data-rank-scale'))
    assert.match(scale, /aria-hidden="true"/u);
  const sentence = /data-rank-sentence[^>]*>([^<]+)</u.exec(body)?.[1];
  assert.match(sentence, /4th most expensive of our 11 markets/u);
  const firstScale = body.slice(body.indexOf('data-rank-scale'));
  const marks = [
    ...firstScale
      .slice(0, firstScale.indexOf('</ol>'))
      .matchAll(/class="rank-scale__mark( rank-scale__mark--here)?(?=[\s"])/gu),
  ].map((match) => match[1] !== undefined);
  assert.equal(marks.length, 11);
  assert.equal(marks.indexOf(true), 3);
  assert.equal(marks.filter(Boolean).length, 1);
  assert.doesNotMatch(body, /data-related-service|data-price-related/u);
});

test('/price-index shows the services and countries it covers beside the methodology, each linking to its hub', async () => {
  const body = await html('/price-index');
  const coverage = body.slice(body.indexOf('data-price-coverage'));
  const links = [...coverage.matchAll(/data-coverage-link="([^"]+)"/gu)].map(
    (match) => match[1],
  );
  const hubs = data.routes
    .filter(
      (route) => route.kind === 'service-hub' || route.kind === 'market-hub',
    )
    .map((route) => route.path)
    .sort();
  assert.deepEqual([...links].sort(), hubs);
  for (const path of ['/prices/netflix', '/prices/countries/sweden'])
    assert.ok(links.includes(path));
  assert.match(coverage, /data-report-link="\/price-index\/\d{4}-\d{2}"/u);
});
