/* global getComputedStyle */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';
import axe from 'axe-core';
import sharp from 'sharp';
import providers from '../src/content/provider-showcase.json' with { type: 'json' };
import { readFile } from 'node:fs/promises';
import { svgIntrinsicSize } from '../src/components/provider-banner.ts';
import productsShowcase from './fixtures/products-showcase.json' with { type: 'json' };
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import {
  checkPageLayout,
  designWidths,
  designThemes,
} from '../scripts/design/layout-checks.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const execFileAsync = promisify(execFile);
const browserContainer = `valstara-provider-browser-${process.pid}`;
const image =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
let server;
let browserServer;
let browser;
let origin;

async function awaitOutput(processHandle, pattern, label) {
  let output = '';
  processHandle.stdout.on('data', (chunk) => {
    output += chunk;
  });
  processHandle.stderr.on('data', (chunk) => {
    output += chunk;
  });
  for (let attempt = 0; attempt < 160; attempt += 1) {
    const found = pattern.exec(output);
    if (found) return found;
    if (processHandle.exitCode !== null)
      throw new Error(`${label} exited: ${output}`);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  throw new Error(`${label} timed out: ${output}`);
}

before(async () => {
  await execFileAsync(
    process.execPath,
    [
      `${root}/node_modules/astro/bin/astro.mjs`,
      'build',
      '--root',
      'test/fixtures/provider-showcase',
      '--config',
      '../../../scripts/fixtures/provider-showcase.astro.config.mjs',
    ],
    { cwd: root },
  );
  // On a reserved port, below the ephemeral range and on WSL also free on the
  // Windows side, because the browser container reaches it through
  // host.docker.internal (docs/testing/strategy.md#c-the-browser-container-cannot-reach-the-app).
  server = await startAppServer({
    label: 'Provider showcase fixture',
    entry: `${root}/scripts/fixtures/run-provider-showcase-server.mjs`,
    cwd: root,
    env: () => ({ HOST: '0.0.0.0' }),
  });
  origin = `http://host.docker.internal:${server.port}`;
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
      image,
      '/work/node_modules/.bin/playwright',
      'run-server',
      '--host',
      '0.0.0.0',
      '--port',
      '3000',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  await awaitOutput(browserServer, /Listening on/u, 'browser');
  browser = await connectBrowser(
    `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`,
  );
});

after(async () => {
  await browser?.close();
  if (browserServer && browserServer.exitCode === null) {
    await execFileAsync('docker', ['stop', browserContainer]);
    await once(browserServer, 'exit');
  }
  await server?.stop();
});

async function paintedLogoHeight(image, deviceScaleFactor) {
  const background = await image.evaluate((element) =>
    getComputedStyle(element.parentElement)
      .backgroundColor.match(/\d+/gu)
      .map(Number),
  );
  const { data, info } = await sharp(await image.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let top = info.height;
  let bottom = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const offset = (y * info.width + x) * info.channels;
      // Ignore faint antialiasing at the edges of the painted mark.
      if (
        background.some(
          (channel, index) => Math.abs(data[offset + index] - channel) >= 32,
        )
      ) {
        top = Math.min(top, y);
        bottom = y;
        break;
      }
    }
  }
  return bottom < top ? 0 : (bottom - top + 1) / deviceScaleFactor;
}

test('Products renders only the approved same-origin assets with intrinsic dimensions', async () => {
  const deviceScaleFactor = 2;
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor,
  });
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto(origin);
  const section = page.locator('#products');
  assert.deepEqual(
    await section
      .locator('article')
      .evaluateAll((cards) => cards.map((card) => card.id)),
    Object.keys(productsShowcase),
  );
  assert.deepEqual(
    await section.getByRole('heading', { level: 3 }).allTextContents(),
    [
      'AI tools',
      'Streaming and subscriptions',
      'Design and productivity',
      'Microsoft, security and VPN',
    ],
  );
  assert.equal(await section.locator('img').count(), 31);
  assert.equal(await page.locator('script').count(), 0);
  const images = [];
  for (const [id, names] of Object.entries(productsShowcase)) {
    const logos = section.locator(`#${id} img`);
    assert.deepEqual(
      await logos.evaluateAll((items) => items.map((image) => image.alt)),
      names,
    );
    for (const image of await logos.all()) {
      const name = await image.getAttribute('alt');
      const provider = providers.find((entry) => entry.name === name);
      assert.ok(provider, name);
      const svg = await readFile(`${root}/public${provider.logo}`, 'utf8');
      const size = svgIntrinsicSize(svg);
      assert.ok(size, name);
      assert.equal(await image.getAttribute('src'), provider.logo, name);
      assert.equal(await image.getAttribute('width'), String(size.width), name);
      assert.equal(
        await image.getAttribute('height'),
        String(size.height),
        name,
      );
      assert.equal(await image.getAttribute('loading'), 'lazy', name);
      assert.equal(await image.getAttribute('decoding'), 'async', name);
      await image.scrollIntoViewIfNeeded();
      const rendered = await image.evaluate(async (element) => {
        await element.decode();
        return {
          width: element.getBoundingClientRect().width,
          height: element.getBoundingClientRect().height,
          naturalWidth: element.naturalWidth,
          naturalHeight: element.naturalHeight,
          fit: getComputedStyle(element).objectFit,
        };
      });
      assert.equal(rendered.naturalWidth, size.width, name);
      assert.equal(rendered.naturalHeight, size.height, name);
      assert.equal(rendered.fit, 'contain', name);
      assert.ok(
        Math.abs(
          rendered.width - (rendered.height * size.width) / size.height,
        ) < 0.05,
        name,
      );
      const paintedHeight = await paintedLogoHeight(image, deviceScaleFactor);
      assert.ok(
        Math.abs(paintedHeight - 20) <= 1,
        `${name} paints ${paintedHeight}px, expected 20px ±1px`,
      );
      images.push(provider.logo);
    }
  }
  assert.deepEqual(
    [
      ...new Set(
        requests
          .map((url) => new URL(url).pathname)
          .filter((path) => path.startsWith('/images/providers/')),
      ),
    ].sort(),
    images.toSorted(),
  );
  assert.ok(requests.every((url) => new URL(url).origin === origin));
  assert.deepEqual(
    (await section.locator('.products__tile').allTextContents()).map((text) =>
      text.trim(),
    ),
    Array.from({ length: 31 }, () => ''),
  );
  await page.close();
});

test('Products fits every width without a rail or keyboard stop and passes axe in both themes', async () => {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.goto(origin);
  await page.addScriptTag({ content: axe.source });
  for (const theme of designThemes) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of designWidths) {
      await page.setViewportSize({ width, height: 900 });
      const issues = await checkPageLayout(page);
      assert.deepEqual(issues, [], `${width}px ${theme}`);
    }
    const result = await page.evaluate(() => globalThis.axe.run('#products'));
    assert.deepEqual(result.violations, [], `${theme} Products axe`);
    const cyberGhost = page.locator('#products img[alt="CyberGhost"]');
    assert.equal(
      await cyberGhost.getAttribute('src'),
      '/images/providers/cyberghost.svg',
    );
    const colors = await cyberGhost.evaluate((image) => {
      const chip = image.parentElement;
      const tile = chip.parentElement;
      const computed = (token) => {
        const probe = globalThis.document.createElement('span');
        probe.style.backgroundColor = `var(--${token})`;
        tile.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      };
      return {
        chip: getComputedStyle(chip).backgroundColor,
        ink: computed('banner-ink'),
        tile: getComputedStyle(tile).backgroundColor,
        surface: computed('surface'),
      };
    });
    assert.equal(colors.chip, colors.ink, `${theme} CyberGhost backing`);
    assert.equal(colors.tile, colors.surface, `${theme} outer tile`);
    assert.notEqual(colors.chip, colors.tile, `${theme} backing is distinct`);
  }
  assert.equal(
    await page
      .locator('#products :is(a, button, input, [tabindex], [data-reveal])')
      .count(),
    0,
  );
  await page.close();
});
