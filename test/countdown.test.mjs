import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer } from 'astro/container';
import { DomUtils, parseDocument } from 'htmlparser2';
import { build, createRunnableDevEnvironment, createServer } from 'vite';

import { countdownParts } from '../src/islands/countdown.ts';

const islandPath = fileURLToPath(
  new URL('../src/islands/Countdown.astro', import.meta.url),
);
const launchAt = '2027-07-08T12:00:00Z';
const marketplaceUrl = 'https://market.example/';
const target = Date.parse(launchAt);
const find = (root, attribute) =>
  DomUtils.findOne(
    (element) => Object.hasOwn(element.attribs, attribute),
    root.children,
  );

let campaign;

before(async () => {
  campaign = JSON.parse(
    await readFile(new URL('../config/campaign.json', import.meta.url), 'utf8'),
  );
  // The dev module runner evaluates Astro in memory. Run compiled SSR as
  // native modules so Node can attribute execution to the Astro source map.
  const buildConfig = await getViteConfig(
    {
      logLevel: 'silent',
      build: {
        outDir: fileURLToPath(
          new URL('../.astro/countdown-test', import.meta.url),
        ),
        copyPublicDir: false,
        ssr: true,
        sourcemap: true,
        rolldownOptions: {
          input: { countdown: `${islandPath}?container` },
          preserveEntrySignatures: 'strict',
        },
      },
    },
    { configFile: false, logLevel: 'silent' },
  )({ mode: 'test', command: 'build' });
  await build(buildConfig);
});

// Separate module instances keep each configuration's settings cache isolated.
const scenarios = {
  empty: {
    at: null,
    url: null,
    load: () => import('../.astro/countdown-test/countdown.js?empty'),
  },
  running: {
    at: launchAt,
    url: null,
    load: () => import('../.astro/countdown-test/countdown.js?running'),
  },
  marketplace: {
    at: launchAt,
    url: marketplaceUrl,
    load: () => import('../.astro/countdown-test/countdown.js?marketplace'),
  },
};

async function countdownRenderer(t, { at, url, load }) {
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-countdown-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await mkdir(join(fixture, 'config'));
  await writeFile(
    join(fixture, 'config/campaign.json'),
    JSON.stringify({
      ...campaign,
      launch: { month: '2027-07', at },
      site: { ...campaign.site, marketplaceUrl: url },
      campaign: {
        ...campaign.campaign,
        giveaway1: {
          ...campaign.campaign.giveaway1,
          drawAt: '2027-09-01T00:00:00Z',
        },
      },
    }),
  );

  const { default: Countdown } = await load();
  const container = await experimental_AstroContainer.create();
  const render = async (now, props = {}) => {
    const cwd = process.cwd();
    try {
      process.chdir(fixture);
      return await container.renderToString(Countdown, {
        props: { ...props, clock: () => now },
      });
    } finally {
      process.chdir(cwd);
    }
  };
  return { render };
}

test('an empty launch.at renders no countdown markup', async (t) => {
  const { render } = await countdownRenderer(t, scenarios.empty);
  const document = parseDocument(await render(target));
  assert.equal(
    DomUtils.getElementsByTagName('velskins-countdown', document.children)
      .length,
    0,
  );
  assert.equal(find(document, 'data-countdown-live'), null);
  assert.equal(find(document, 'data-countdown-running'), null);
});

test('the server renders the remaining units, their labels and a static launch date', async (t) => {
  const { render } = await countdownRenderer(t, scenarios.running);
  const now = Date.parse('2027-07-06T08:55:55Z');
  const document = parseDocument(await render(now));
  const running = find(document, 'data-countdown-running');
  assert.ok(running);
  assert.ok(!Object.hasOwn(running.attribs, 'hidden'));
  const labels = DomUtils.getElementsByTagName('dt', running.children);
  const values = DomUtils.getElementsByTagName('dd', running.children);
  assert.deepEqual(labels.map(DomUtils.textContent), [
    'Days',
    'Hours',
    'Minutes',
    'Seconds',
  ]);
  assert.deepEqual(values.map(DomUtils.textContent), ['2', '3', '4', '5']);
  const alternative = find(running, 'datetime');
  assert.equal(alternative.attribs.datetime, launchAt);
  const date = DomUtils.textContent(alternative);
  assert.match(date, /^Launching on .*July 8, 2027.*12:00 UTC$/u);
  assert.equal(find(document, 'aria-live'), null);
  assert.ok(
    Object.hasOwn(find(document, 'data-countdown-live').attribs, 'hidden'),
  );
  assert.deepEqual(countdownParts(1), {
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 1,
  });
  assert.equal(countdownParts(0), null);
});

test('the live state replaces the countdown at and after launch.at', async (t) => {
  const { render } = await countdownRenderer(t, scenarios.marketplace);
  for (const now of [target, target + 1]) {
    const document = parseDocument(await render(now));
    assert.equal(find(document, 'data-countdown-running'), null);
    const live = find(document, 'data-countdown-live');
    assert.ok(!Object.hasOwn(live.attribs, 'hidden'));
    assert.equal(DomUtils.textContent(live).trim(), 'Velskins is live');
    assert.equal(find(live, 'href').attribs.href, marketplaceUrl);
  }
});

test('launch.at is the only target supplied to the browser', async (t) => {
  const { render } = await countdownRenderer(t, scenarios.running);
  const document = parseDocument(
    await render(target - 1_000, {
      date: '2027-12-01',
      launchAt: '2027-12-01',
    }),
  );
  const island = DomUtils.getElementsByTagName(
    'velskins-countdown',
    document.children,
  )[0];
  const dataAttributes = Object.entries(island.attribs).filter(
    ([key]) => key.startsWith('data-') && !key.startsWith('data-astro-'),
  );
  assert.deepEqual(dataAttributes, [['data-launch-at', launchAt]]);
  assert.equal(DomUtils.textContent(find(island, 'data-countdown-value')), '0');
  assert.match(
    DomUtils.textContent(find(island, 'data-countdown-running')),
    /Seconds1/u,
  );
  assert.equal(find(find(island, 'data-countdown-live'), 'href'), null);
});

test('the client waits for visibility, stops on disconnect and switches to live', async (t) => {
  let now = target - 4_000;
  const { render } = await countdownRenderer(t, scenarios.running);
  const document = parseDocument(await render(now));
  const script = DomUtils.getElementsByTagName(
    'script',
    document.children,
  ).find(({ attribs }) => attribs.type === 'module' && attribs.src);
  assert.ok(script, 'the rendered countdown must include its client module');
  assert.equal(
    script.attribs.src,
    `${islandPath}?astro&type=script&index=0&lang.ts`,
  );

  const viteConfig = await getViteConfig(
    {
      server: { middlewareMode: true },
      logLevel: 'silent',
      environments: {
        client: {
          dev: {
            // Astro only serves executable component scripts to client consumers.
            createEnvironment: createRunnableDevEnvironment,
            moduleRunnerTransform: true,
          },
        },
      },
    },
    { logLevel: 'silent' },
  )({ mode: 'test', command: 'serve' });
  const server = await createServer(viteConfig);
  t.after(() => server.close());

  let Element;
  let reportIntersection;
  let tick;
  const seconds = { textContent: '6' };
  const running = {
    hidden: false,
    querySelector: (selector) =>
      selector === '[data-countdown-value="seconds"]' ? seconds : null,
  };
  const live = { hidden: true };

  t.after(() => {
    delete globalThis.HTMLElement;
    delete globalThis.IntersectionObserver;
    delete globalThis.customElements;
  });
  globalThis.HTMLElement = class {
    dataset = { launchAt };
    querySelector(selector) {
      return selector === '[data-countdown-running]' ? running : live;
    }
  };
  globalThis.customElements = {
    get: () => Element,
    define(name, constructor) {
      assert.equal(name, 'velskins-countdown');
      Element = constructor;
    },
  };
  const stopObserving = t.mock.fn();
  globalThis.IntersectionObserver = class {
    constructor(callback) {
      reportIntersection = (isIntersecting) => callback([{ isIntersecting }]);
    }
    observe() {}
    disconnect = stopObserving;
  };
  const startInterval = t.mock.method(
    globalThis,
    'setInterval',
    (callback, delay) => {
      assert.equal(delay, 1_000);
      tick = callback;
      return 1;
    },
  );
  const stopInterval = t.mock.method(globalThis, 'clearInterval', (handle) => {
    assert.equal(handle, 1);
    tick = undefined;
  });

  t.mock.method(Date, 'now', () => now);
  const { runner } = server.environments.client;
  await runner.import('/src/islands/Countdown.astro?astro&type=script&index=0');
  assert.ok(Element, 'the countdown client module must register its element');
  const element = new Element();
  element.connectedCallback();
  reportIntersection(false);
  assert.equal(seconds.textContent, '6');
  assert.equal(startInterval.mock.callCount(), 0);

  now += 1_000;
  reportIntersection(true);
  reportIntersection(true);
  assert.equal(stopObserving.mock.callCount(), 1);
  assert.equal(startInterval.mock.callCount(), 1);
  assert.equal(seconds.textContent, '3');
  now += 1_000;
  tick();
  assert.equal(seconds.textContent, '2');

  element.disconnectedCallback();
  assert.equal(stopInterval.mock.callCount(), 1);
  assert.equal(tick, undefined);
  delete globalThis.IntersectionObserver;

  now += 1_000;
  element.connectedCallback();
  assert.equal(seconds.textContent, '1');
  now += 1_000;
  tick();
  assert.equal(running.hidden, true);
  assert.equal(live.hidden, false);
  assert.equal(stopInterval.mock.callCount(), 2);
});
