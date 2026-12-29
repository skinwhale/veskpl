import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

import { DomUtils, parseDocument } from 'htmlparser2';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { comparisonPriceSchema } from '../src/islands/comparison.ts';
import { createComparisonEngine } from '../src/server/comparison/index.ts';
import { parseComparisonData } from '../src/server/comparison/schema.ts';
import { campaignSettingsSchema } from '../src/server/settings/schema.ts';
import campaign from '../config/campaign.json' with { type: 'json' };
import fixture from './fixtures/comparison.json' with { type: 'json' };
import { containerOwnerArguments } from './helpers/container-owner.mjs';
import { publishedPort } from './helpers/listen-port.mjs';
import {
  projectRoot,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const exec = promisify(execFile);
const image =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const checkedOn = '2026-01-01';
const clock = () => new Date(`${checkedOn}T00:00:00Z`);
const marketplaces = [
  ...fixture.map((market) => ({ ...market, checkedOn })),
  {
    ...fixture[0],
    id: 'equal-fixture',
    displayName: 'Equal fixture',
    sellerFeeTiers: [{ fromMinor: '100', bps: campaign.fees.sellerFeeBps }],
    withdrawal: { bps: campaign.fees.withdrawalFeeBps },
    conversion: {},
    checkedOn,
  },
  { ...fixture[0], id: 'stale-fixture', checkedOn: '2010-01-01' },
];
const settings = {
  ...campaign,
  comparison: {
    ...campaign.comparison,
    defaultCompetitor: fixture[0].id,
    maxAgeDays: 3650,
  },
};
const fractional = {
  ...settings,
  comparison: {
    ...settings.comparison,
    pricePresetsMinor: [...settings.comparison.pricePresetsMinor, '1250'],
    defaultPriceMinor: '2375',
    minPriceMinor: '101',
    maxPriceMinor: '1000001',
  },
};
const section = '#comparison';
const payoutRows = [
  'listPriceMinor',
  'sellerFeeMinor',
  'netMinor',
  'withdrawalFeeMinor',
];

before(async () => {
  await ensureAppBuild();
});

async function serve(t, settings, enabled = true) {
  const root = await mkdtemp(join(tmpdir(), 'velskins-landing-comparison-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'config'));
  await symlink(join(projectRoot, 'dist'), join(root, 'dist'));
  await writeFile(join(root, 'config/campaign.json'), JSON.stringify(settings));
  await writeFile(
    join(root, 'config/comparison.json'),
    JSON.stringify(marketplaces),
  );

  const site = await startRenderedSiteServer({
    label: 'Landing comparison',
    host: '0.0.0.0',
    root,
    flags: { 'comparison.enabled': enabled, 'payout.figures': true },
  });
  t.after(site.dispose);
  const engine = createComparisonEngine({
    settings: campaignSettingsSchema.parse(settings),
    marketplaces: parseComparisonData(marketplaces),
    isEnabled: async () => enabled,
    fresh: (rows, maxAgeDays) =>
      rows.filter(
        (row) =>
          Date.parse(row.checkedOn) >=
          clock().getTime() - maxAgeDays * 86_400_000,
      ),
  });
  return {
    engine,
    browserUrl: `http://host.docker.internal:${site.port}/`,
    async render(query = {}) {
      const url = new URL(`http://127.0.0.1:${site.port}/`);
      url.search = new globalThis.URLSearchParams(query).toString();
      const response = await globalThis.fetch(url);
      assert.equal(response.status, 200);
      if (Object.keys(query).length)
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
      const document = parseDocument(await response.text());
      return find(document, (element) => element.attribs.id === 'comparison');
    },
  };
}

function find(root, match) {
  const element = DomUtils.findOne(match, root.children);
  assert.ok(element, 'the comparison element renders');
  return element;
}

function renderedResult(root) {
  return find(root, (element) =>
    Object.hasOwn(element.attribs, 'data-comparison-result'),
  );
}

function serverRows(result, panel) {
  const element = find(result, (element) =>
    Object.hasOwn(element.attribs, panel),
  );
  return DomUtils.findAll((node) => node.name === 'dd', element.children).map(
    DomUtils.textContent,
  );
}

function money(amount, currency) {
  const decimal = `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(
    decimal,
  );
}

function expectedRows(payout, currency) {
  const values = payoutRows.map(
    (key) =>
      `${key === 'sellerFeeMinor' || key === 'withdrawalFeeMinor' ? '−' : ''}${money(payout[key], currency)}`,
  );
  if (payout.conversionFeeMinor > 0n)
    values.push(`−${money(payout.conversionFeeMinor, currency)}`);
  return [...values, money(payout.landedMinor, currency)];
}

function expectedDifference({ currency, velskins, competitors }, id) {
  const market = competitors.find((competitor) => competitor.id === id);
  assert.ok(market, id);
  const diff = velskins.landedMinor - market.landedMinor;
  const at = money(velskins.listPriceMinor, currency);
  return diff > 0n
    ? `At ${at}, you keep ${money(diff, currency)} more on Velskins than on ${market.displayName}.`
    : `At ${at}, ${market.displayName} pays out ${money(-diff, currency)} more.`;
}

function assertResult(root, { currency, velskins, competitors }, competitor) {
  const result = renderedResult(root);
  assert.deepEqual(
    serverRows(result, 'data-velskins'),
    expectedRows(velskins, currency),
  );
  if (competitor) {
    const market = competitors.find(({ id }) => id === competitor);
    assert.ok(market, competitor);
    assert.deepEqual(
      serverRows(result, 'data-market-panel'),
      expectedRows(market, currency),
    );
    const source = find(
      result,
      (node) => node.attribs.href === market.sourceUrl,
    );
    assert.equal(source.attribs.rel, 'nofollow noopener');
    assert.equal(source.attribs.target, '_blank');
    assert.match(
      DomUtils.textContent(source.parent),
      new RegExp(market.checkedOn, 'u'),
    );
    assert.equal(DomUtils.textContent(source), market.sourceLabel);
  } else {
    assert.equal(
      DomUtils.existsOne(
        (node) => Object.hasOwn(node.attribs, 'data-competitor'),
        result.children,
      ),
      false,
    );
  }
}

test('the shared parser rounds the bounds inward and accepts only configured fractional amounts', () => {
  const schema = comparisonPriceSchema(101n, 1001n, [125n, 975n]);
  for (const [value, minor] of [
    ['1.25', 125n],
    ['2', 200n],
    ['9.75', 975n],
    ['10', 1000n],
  ]) {
    assert.equal(schema.parse(value), minor);
  }
  for (const value of ['1', '11', '2.01', '1.250', '', 'foo', '2e0', null]) {
    assert.equal(schema.safeParse(value).success, false, String(value));
  }
});

test('every native preset and a typed price match the engine; changed fees move the €500 figures', async (t) => {
  const original = await serve(t, settings);
  const { pricePresetsMinor } = settings.comparison;
  for (const minor of [...pricePresetsMinor, '34700']) {
    const root = await original.render({
      price: String(BigInt(minor) / 100n),
      competitor: fixture[0].id,
    });
    assertResult(
      root,
      await original.engine.atPrice(BigInt(minor)),
      fixture[0].id,
    );
    const select = find(renderedResult(root), (node) => node.name === 'select');
    assert.ok(
      !select.children.some((node) => node.attribs?.value === 'stale-fixture'),
    );
  }
  const current = await original.render({ price: '500' });
  const changed = await serve(t, {
    ...settings,
    fees: { ...settings.fees, sellerFeeBps: 230, withdrawalFeeBps: 75 },
  });
  const updated = await changed.render({ price: '500' });
  assertResult(updated, await changed.engine.atPrice(50_000n), fixture[0].id);
  assert.notDeepEqual(
    serverRows(renderedResult(updated), 'data-velskins'),
    serverRows(renderedResult(current), 'data-velskins'),
  );
  assert.deepEqual(
    serverRows(renderedResult(updated), 'data-market-panel'),
    serverRows(renderedResult(current), 'data-market-panel'),
  );

  for (const market of fixture) {
    const compared = await original.engine.atPrice(30_000n);
    const body = await original.render({ price: '300', competitor: market.id });
    const line = find(renderedResult(body), (node) =>
      Object.hasOwn(node.attribs, 'data-difference'),
    );
    assert.equal(
      DomUtils.textContent(line),
      expectedDifference(compared, market.id),
    );
  }

  const tie = await original.render({
    price: '300',
    competitor: 'equal-fixture',
  });
  assertResult(tie, await original.engine.atPrice(30_000n), 'equal-fixture');
  assert.equal(
    DomUtils.textContent(
      find(renderedResult(tie), (node) =>
        Object.hasOwn(node.attribs, 'data-difference'),
      ),
    ),
    `At ${money(30_000n, 'EUR')}, you keep the same on Velskins as on Equal fixture.`,
  );
  const disabled = await serve(t, settings, false);
  assertResult(await disabled.render(), await disabled.engine.atPrice());
});

test('native invalid prices retain their input and use valid shown, or fall back to the fractional default', async (t) => {
  const site = await serve(t, fractional);
  for (const [query, displayed, valid = false] of [
    [{ price: '12.50' }, 1250n, true],
    [{ price: '23.75', shown: '12.50' }, 2375n, true],
    [{ price: 'invalid', shown: '12.50' }, 1250n],
    [{ price: '12.51', shown: '300' }, 30_000n],
    [{ price: 'invalid', shown: '12.51' }, 2375n],
    [{ price: 'invalid' }, 2375n],
  ]) {
    const root = await site.render(query);
    assertResult(root, await site.engine.atPrice(displayed), fixture[0].id);
    const price = find(root, (node) => node.attribs.id === 'comparison-price');
    assert.equal(price.attribs.value, query.price);
    assert.equal(price.attribs['aria-invalid'], String(!valid));
    const error = find(root, (node) => node.attribs.id === 'comparison-error');
    assert.equal(Object.hasOwn(error.attribs, 'hidden'), valid);
  }
});

async function startBrowser(t) {
  const name = `velskins-comparison-playwright-${process.pid}`;
  await exec('docker', [
    'run',
    '-d',
    '--rm',
    '--name',
    name,
    ...containerOwnerArguments(),
    '--add-host',
    'host.docker.internal:host-gateway',
    '--publish',
    '127.0.0.1::3000',
    '--volume',
    `${projectRoot}:/work:ro`,
    '--workdir',
    '/work',
    image,
    '/work/node_modules/.bin/playwright',
    'run-server',
    '--host',
    '0.0.0.0',
    '--port',
    '3000',
  ]);
  t.after(() => exec('docker', ['stop', name]));
  const port = await publishedPort(name, 3000);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { stdout } = await exec('docker', ['logs', name]);
    if (stdout.includes('Listening on')) break;
    await delay(100);
  }
  const browser = await connectBrowser(`ws://127.0.0.1:${port}/`, {
    timeout: 15_000,
  });
  t.after(() => browser.close());
  return browser;
}

async function assertBrowserRows(page, result, id) {
  const output = page.locator(`${section} [data-comparison-result]`);
  const selected = result.competitors.find((market) => market.id === id);
  assert.deepEqual(
    await output.locator('[data-velskins] dd').allTextContents(),
    expectedRows(result.velskins, result.currency),
  );
  assert.deepEqual(
    await output.locator('[data-competitor] dd').allTextContents(),
    expectedRows(selected, result.currency),
  );
}

test('all presets submit natively and the island is keyboard operable without storage or competitor requests', async (t) => {
  const { browserUrl, engine } = await serve(t, fractional);
  const browser = await startBrowser(t);
  const native = await browser.newContext({ javaScriptEnabled: false });
  const nativePage = await native.newPage();
  for (const minor of fractional.comparison.pricePresetsMinor) {
    const amount = BigInt(minor);
    const cents = amount % 100n;
    const euros = amount / 100n;
    const price =
      cents === 0n
        ? String(euros)
        : `${euros}.${String(cents).padStart(2, '0')}`;
    await nativePage.goto(browserUrl);
    const preset = nativePage.locator(
      `${section} button[name="price"][value="${price}"]`,
    );
    assert.equal(await preset.count(), 1, `preset button for ${price}`);
    await preset.press('Enter');
    await nativePage.waitForURL(
      (url) => url.searchParams.get('price') === price,
    );
    const query = new URL(nativePage.url()).searchParams;
    assert.equal(query.get('price'), price);
    assert.equal(query.get('shown'), '23.75');
    assert.equal(query.get('competitor'), fixture[0].id);
    await assertBrowserRows(
      nativePage,
      await engine.atPrice(amount),
      fixture[0].id,
    );
  }
  const nativeSelect = nativePage.getByLabel('Marketplace to compare');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await nativePage.setViewportSize({ width, height: 900 });
    assert.equal(
      await nativeSelect.evaluate((select) => {
        const text = select.labels?.[0]?.firstElementChild;
        if (!text) return false;
        const range = text.ownerDocument.createRange();
        range.selectNodeContents(text);
        const bounds = range.getBoundingClientRect();
        const label = text.getBoundingClientRect();
        const style = globalThis.getComputedStyle(text);
        return (
          style.visibility === 'visible' &&
          style.clipPath === 'none' &&
          bounds.width > 0 &&
          bounds.height > 0 &&
          bounds.left >= label.left &&
          bounds.right <= label.right &&
          bounds.left >= 0 &&
          bounds.right <= globalThis.innerWidth
        );
      }),
      true,
      `marketplace select label is visible at ${width}px`,
    );
  }
  await native.close();

  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTurnstileScript(page);
  const offOrigin = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      url.origin !== new URL(browserUrl).origin &&
      url.hostname !== 'challenges.cloudflare.com'
    )
      offOrigin.push(request.url());
  });
  await page.goto(browserUrl);
  await page.waitForFunction(
    () => !!globalThis.customElements.get('velskins-comparison'),
  );
  const preset = page.locator(`${section} button[value="12.50"]`);
  await preset.press('Enter');
  assert.equal(page.url(), browserUrl);
  assert.equal(await preset.getAttribute('aria-pressed'), 'true');
  const result = await engine.atPrice(1250n);
  await assertBrowserRows(page, result, fixture[0].id);

  const left = await page.locator(`${section} [data-velskins]`).elementHandle();
  const select = page.getByLabel('Marketplace to compare');
  await select.press('ArrowDown');
  await assertBrowserRows(page, result, fixture[1].id);
  assert.equal(
    await page.locator(`${section} [data-difference]`).textContent(),
    expectedDifference(result, fixture[1].id),
  );
  assert.equal(await left.evaluate((element) => element.isConnected), true);
  assert.equal(
    await select.evaluate((node) => node.matches(':focus-visible')),
    true,
  );
  await select.evaluate((node) =>
    node.scrollIntoView({ block: 'end', behavior: 'instant' }),
  );
  await page.keyboard.press('Tab');
  await delay(60);
  const source = page.locator(`${section} [data-market-panel] a`);
  assert.equal(
    await source.evaluate(
      (node) =>
        node.matches(':focus-visible') &&
        globalThis.getComputedStyle(node).outlineStyle === 'solid',
    ),
    true,
  );
  const sourcePosition = await source.evaluate((node) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return {
      top,
      bottom,
      viewportHeight: globalThis.innerHeight,
      unobscured: node.contains(
        node.ownerDocument.elementFromPoint(
          (left + right) / 2,
          (top + bottom) / 2,
        ),
      ),
    };
  });
  assert.ok(
    sourcePosition.top >= 0 &&
      sourcePosition.bottom <= sourcePosition.viewportHeight &&
      sourcePosition.unobscured,
    `fee-source link is visible 60 ms after Tab: ${JSON.stringify(sourcePosition)}`,
  );
  const price = page.locator('#comparison-price');
  await price.fill('12.51');
  await price.press('Enter');
  assert.equal(await price.getAttribute('aria-invalid'), 'true');
  assert.equal(await price.inputValue(), '12.51');
  assert.ok(await page.locator('#comparison-error').isVisible());
  assert.equal(
    await page
      .locator(`${section} [data-comparison-form] [name=shown]`)
      .inputValue(),
    '12.50',
  );
  await assertBrowserRows(page, result, fixture[1].id);

  await price.fill('347');
  await price.press('Enter');
  await page.waitForURL((url) => url.searchParams.get('price') === '347');
  assert.equal(await price.getAttribute('aria-invalid'), 'false');
  await assertBrowserRows(page, await engine.atPrice(34_700n), fixture[1].id);
  assert.deepEqual(offOrigin, []);
  assert.deepEqual(
    await page.evaluate(() => [
      globalThis.localStorage.length,
      globalThis.sessionStorage.length,
    ]),
    [0, 0],
  );
  await context.close();
});

test('each comparison action that changes the shown result sends one cookieless comparison_changed with public context only', async (t) => {
  const { browserUrl } = await serve(t, fractional);
  const browser = await startBrowser(t);
  const context = await browser.newContext();
  // A same-origin cookie the event must not carry (credentials: 'omit').
  await context.addCookies([
    { name: 'probe', value: 'present', url: browserUrl, httpOnly: true },
  ]);
  const page = await context.newPage();
  await stubTurnstileScript(page);
  const sent = [];
  // The collector is not part of the rendered site; answer it here so a
  // navigation never waits on it.
  await context.route('**/analytics/api/send', (route) =>
    route.fulfill({ status: 204 }),
  );
  context.on('request', (request) => {
    if (new URL(request.url()).pathname !== '/analytics/api/send') return;
    const body = JSON.parse(request.postData() ?? 'null');
    if (body?.payload?.name !== 'comparison_changed') return;
    sent.push({ body, headers: request.headers(), url: request.url() });
  });
  const changed = async (count) => {
    for (let attempt = 0; attempt < 50 && sent.length < count; attempt += 1)
      await delay(50);
    await delay(150);
    assert.equal(sent.length, count);
  };

  await page.goto(`${browserUrl}?utm_source=private-source`);
  await page.waitForFunction(
    () => !!globalThis.customElements.get('velskins-comparison'),
  );
  await changed(0);

  // A preset that changes the result: one event.
  const preset = page.locator(`${section} button[value="12.50"]`);
  await preset.press('Enter');
  await changed(1);
  // The same preset again leaves the result as it is: none.
  await preset.press('Enter');
  await changed(1);
  // The competitor select: one event.
  await page.getByLabel('Marketplace to compare').press('ArrowDown');
  await changed(2);
  // An invalid price changes nothing: none.
  const price = page.locator('#comparison-price');
  await price.fill('12.51');
  await price.press('Enter');
  await changed(2);
  // A custom price submits natively; the event survives the navigation.
  await price.fill('347');
  await price.press('Enter');
  await page.waitForURL((url) => url.searchParams.get('price') === '347');
  await changed(3);

  const website = await page
    .locator('script[data-website-id]')
    .getAttribute('data-website-id');
  assert.ok(website);
  for (const { body, headers, url } of sent) {
    assert.equal(new URL(url).origin, new URL(browserUrl).origin);
    assert.deepEqual(body, {
      type: 'event',
      payload: {
        website,
        hostname: new URL(browserUrl).hostname,
        url: '/',
        name: 'comparison_changed',
      },
    });
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.referer, undefined);
  }
  assert.deepEqual(
    await page.evaluate(() => [
      globalThis.localStorage.length,
      globalThis.sessionStorage.length,
      globalThis.document.cookie,
    ]),
    [0, 0, ''],
  );
  await context.close();
});
