/* global getComputedStyle */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { primitivesCopy } from '../src/copy/primitives.ts';
import { themeToggleCopy } from '../src/copy/theme-toggle.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser, markDark } from './helpers/site-theme.mjs';

const executeFile = promisify(execFile);
const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const componentsDirectory = join(projectRoot, 'src/components');
const fixtureRoot = join(projectRoot, 'test/fixtures/interface-primitives');
const fixtureConfig =
  '../../../scripts/fixtures/interface-primitives.astro.config.mjs';
const browserContainer = `velskins-prelaunch-primitives-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';

let browser;
let browserOrigin;
let fixtureOrigin;
let browserServer;
let browserServerError;
let server;

function relativeLuminance(color) {
  const channels = parseColor(color)
    .slice(0, 3)
    .map((channel) => channel / 255)
    .map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );

  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(first, second) {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
}

// A computed RGB or color(srgb) string as [r, g, b, alpha].
function parseColor(color) {
  const [red, green, blue, alpha = 1] = color.match(/[\d.]+/gu).map(Number);
  const scale = color.startsWith('color(srgb ') ? 255 : 1;
  return [red * scale, green * scale, blue * scale, alpha];
}

// A translucent fill as the opaque colour it shows over its background.
function composite(fill, background) {
  const [red, green, blue, alpha] = parseColor(fill);
  const base = parseColor(background);
  const mix = (top, bottom) => Math.round(top * alpha + bottom * (1 - alpha));
  return `rgb(${mix(red, base[0])}, ${mix(green, base[1])}, ${mix(blue, base[2])})`;
}

// The colours of a computed box-shadow list, in order.
function shadowColors(boxShadow) {
  return [...boxShadow.matchAll(/rgba?\([^)]*\)/gu)].map((match) => match[0]);
}

async function componentSources() {
  const entries = await readdir(componentsDirectory, { withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile() && extname(entry.name) === '.astro')
      .map(async (entry) => ({
        name: entry.name,
        source: await readFile(join(componentsDirectory, entry.name), 'utf8'),
      })),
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
    await new Promise((resolvePromise) =>
      globalThis.setTimeout(resolvePromise, 250),
    );
  }

  throw new Error(
    `Containerized Playwright server did not start within three minutes.\n${output}`,
  );
}

before(async () => {
  await executeFile(
    process.execPath,
    [
      join(projectRoot, 'node_modules/astro/bin/astro.mjs'),
      'build',
      '--root',
      fixtureRoot,
      '--config',
      fixtureConfig,
    ],
    { cwd: projectRoot },
  );

  // On a reserved port, below the ephemeral range and on WSL also free on the
  // Windows side, because the browser container reaches it through
  // host.docker.internal (docs/testing/strategy.md#c-the-browser-container-cannot-reach-the-app).
  server = await startAppServer({
    label: 'Interface primitive fixture',
    entry: join(
      projectRoot,
      'scripts/fixtures/run-interface-primitives-server.mjs',
    ),
    env: () => ({ HOST: '0.0.0.0' }),
  });
  browserOrigin = `http://host.docker.internal:${server.port}`;
  fixtureOrigin = `http://127.0.0.1:${server.port}`;
  const browserServerEndpoint = await startBrowserServer();
  browser = await connectBrowser(browserServerEndpoint);
  // The fixture pages have no theme script, so a dark context marks them.
  const newContext = browser.newContext;
  browser.newContext = async (options = {}) => {
    const context = await newContext(options);
    if (options.colorScheme === 'dark') await markDark(context);
    return context;
  };
});

after(async () => {
  await browser?.close();
  if (browserServerError === undefined) {
    await executeFile('docker', ['rm', '--force', browserContainer]).catch(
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
  await server?.stop();
});

test('all primitives and the icon registry are zero-JavaScript Astro components', async () => {
  const components = await componentSources();
  // E11.5-03 adds the zero-JS Container and Section layout primitives, and
  // E11.5-11a the checkbox, icon tile and text link from the component sheet.
  // E11.5-11c's hero banner became the provider banner's stack and strip
  // sizes in E11.5-11d (founder-authorised 2026-10-28). E11.7-11 adds the
  // partner kit's zero-JS files-and-videos list. S-02 adds the price pages'
  // service mark, market flag and CSS-only plan tabs, and the header's brand
  // lockup.
  assert.deepEqual(components.map(({ name }) => name).sort(), [
    'accordion.astro',
    'brand-lockup.astro',
    'button.astro',
    'card.astro',
    'checkbox.astro',
    'container.astro',
    'field.astro',
    'icon-tile.astro',
    'icon.astro',
    'input.astro',
    'market-flag.astro',
    'partner-kit-downloads.astro',
    'pill.astro',
    'price-tabs.astro',
    'provider-banner.astro',
    'provider-rail.astro',
    'section.astro',
    'select.astro',
    'service-mark.astro',
    'text-link.astro',
  ]);

  for (const { name, source } of components) {
    assert.doesNotMatch(source, /<script\b|client:/u, name);
    assert.match(source, /var\(--/u, name);
  }
});

test('icons render in currentColor at token sizes with decorative hiding', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(browserOrigin);
    const icons = await page.locator('svg.icon').evaluateAll((elements) =>
      elements.map((element) => ({
        role: element.getAttribute('role'),
        hidden: element.getAttribute('aria-hidden'),
        label: element.getAttribute('aria-label'),
        width: getComputedStyle(element).width,
        height: getComputedStyle(element).height,
        colors: [...element.querySelectorAll('path, circle, rect')].map(
          (path) => [path.getAttribute('fill'), path.getAttribute('stroke')],
        ),
      })),
    );
    // E11.5-03: the field error state adds its alert icon and the accordion
    // its chevron, after the five registry icons. E11.5-11a (founder-
    // authorised rewrite, 2026-10-26): the error icon is the 20px
    // alert-circle, the chevron is 20px and the small star is 12 × 18.
    assert.equal(icons.length, 7);
    assert.deepEqual(
      icons.map((icon) => icon.width),
      ['12px', '24px', '40px', '24px', '24px', '20px', '20px'],
    );
    assert.deepEqual(
      icons.map((icon) => icon.height),
      ['18px', '24px', '40px', '24px', '24px', '20px', '20px'],
    );
    assert.equal(icons[0].hidden, 'true');
    assert.equal(icons[1].role, 'img');
    assert.equal(icons[1].label, 'Confirmed');
    assert.equal(icons[1].hidden, null);
    for (const icon of icons) {
      for (const [fill, stroke] of icon.colors) {
        assert.ok(fill === 'currentColor' || stroke === 'currentColor');
      }
    }
  } finally {
    await context.close();
  }
});

test('the decorative star has four sharp, concave points and 1.5:1 symmetric arms', async () => {
  // E11.5-11a (founder-authorised rewrite, 2026-10-26): the wireframe's
  // star, drawn in its own 16 × 24 box with quadratic, concave sides.
  const source = await readFile(
    join(componentsDirectory, 'icon.astro'),
    'utf8',
  );
  assert.match(source, /viewBox=\{isStar \? '0 0 16 24'/u);
  const path = /isStar && \([\s\S]*?<path\s+d="([^"]+)"/u.exec(source)?.[1];
  assert.equal(path, 'M8 0Q9 11 16 12Q9 13 8 24Q7 13 0 12Q7 11 8 0Z');
  const numbers = [...path.matchAll(/-?\d+(?:\.\d+)?/gu)].map((match) =>
    Number(match[0]),
  );
  const points = [];
  for (let index = 0; index < numbers.length; index += 2)
    points.push([numbers[index], numbers[index + 1]]);
  // Tips at the box edges: top, right, bottom, left.
  const tips = [points[0], points[2], points[4], points[6], points[8]];
  assert.deepEqual(tips, [
    [8, 0],
    [16, 12],
    [8, 24],
    [0, 12],
    [8, 0],
  ]);
  // Each side's control point sits inside the box, near the centre, so the
  // sides are concave and the tips sharp.
  for (const [x, y] of [points[1], points[3], points[5], points[7]]) {
    assert.ok(Math.abs(x - 8) <= 1 && Math.abs(y - 12) <= 1, `${x},${y}`);
  }
  // Symmetric about the vertical axis x = 8.
  const mirrored = points.map(([x, y]) => `${16 - x},${y}`).sort();
  assert.deepEqual(mirrored, points.map(([x, y]) => `${x},${y}`).sort());
  assert.equal((24 - 0) / (16 - 0), 1.5);
  assert.match(path, /^M[^Z]+Z$/u);
});

test('components contain no literal colour, font, radius, spacing or duration values', async () => {
  const literalColor = /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(/iu;
  const tokenizedProperties = [
    /\b(?:background-)?color\s*:\s*([^;]+)/giu,
    /\bfont(?:-family|-size)?\s*:\s*([^;]+)/giu,
    /\bline-height\s*:\s*([^;]+)/giu,
    /\bborder-radius\s*:\s*([^;]+)/giu,
    /\b(?:margin|padding|gap|inset|top|right|bottom|left|outline-offset)(?:-[\w-]+)?\s*:\s*([^;]+)/giu,
    /\b(?:animation|transition)-duration\s*:\s*([^;]+)/giu,
  ];

  for (const { name, source } of await componentSources()) {
    assert.doesNotMatch(source, literalColor, `${name} has a literal colour`);
    for (const propertyPattern of tokenizedProperties) {
      for (const match of source.matchAll(propertyPattern)) {
        assert.match(
          match[1].trim(),
          /^(?:var\(|inherit\b|currentColor\b|transparent\b)/u,
          `${name} has a literal value in "${match[0]}"`,
        );
      }
    }
  }
});

test('native controls follow keyboard order and show contrasting focus indicators', async () => {
  const focusCases = [
    ['button', 'body'],
    ['input', '.card'],
    ['select', '.card'],
    ['summary', '.accordion'],
  ];

  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    await page.goto(browserOrigin);
    await page.locator('button').evaluate((button) => {
      globalThis.__primitiveButtonActivations = 0;
      button.addEventListener('click', () => {
        globalThis.__primitiveButtonActivations += 1;
      });
    });

    for (const [selector, backgroundSelector] of focusCases) {
      await page.keyboard.press('Tab');
      assert.equal(
        await page
          .locator(selector)
          .evaluate((element) => element.matches(':focus-visible')),
        true,
        `${selector} in ${colorScheme}`,
      );
      const colors = await page
        .locator(selector)
        .evaluate((element, containingSelector) => {
          const focusStyle = globalThis.getComputedStyle(element);
          const background = element.closest(containingSelector);
          return {
            background: globalThis.getComputedStyle(background).backgroundColor,
            boxShadow: focusStyle.boxShadow,
            outline: focusStyle.outlineColor,
            outlineStyle: focusStyle.outlineStyle,
            outlineWidth: focusStyle.outlineWidth,
          };
        }, backgroundSelector);
      assert.notEqual(colors.outlineStyle, 'none', selector);
      assert.notEqual(colors.outlineWidth, '0px', selector);
      if (selector === 'input') {
        // The ring eases in over --duration-fast; read it once it settles.
        await page
          .locator(selector)
          .evaluate((element) =>
            Promise.all(
              element.getAnimations().map((animation) => animation.finished),
            ),
          );
        colors.boxShadow = await page
          .locator(selector)
          .evaluate(
            (element) => globalThis.getComputedStyle(element).boxShadow,
          );
        // E11.5-11a (founder-authorised rewrite, 2026-10-26): the input's
        // focus indicator is the drawn ring, a 2px surface gap inside a 2px
        // coral band. Its outline is transparent, kept for forced colours.
        assert.equal(colors.outline, 'rgba(0, 0, 0, 0)', colorScheme);
        assert.equal(colors.outlineWidth, '2px', colorScheme);
        const [gap, ring] = shadowColors(colors.boxShadow);
        assert.match(
          colors.boxShadow,
          /^rgb\([^)]*\) 0px 0px 0px 2px, rgb\([^)]*\) 0px 0px 0px 4px$/u,
        );
        assert.equal(gap, colors.background, colorScheme);
        assert.ok(
          contrastRatio(ring, colors.background) >= 3,
          `input ring in ${colorScheme}`,
        );
      } else {
        assert.ok(
          contrastRatio(colors.outline, colors.background) >= 3,
          `${selector} in ${colorScheme}`,
        );
      }

      if (selector === 'button') {
        await page.keyboard.press('Enter');
        assert.equal(
          await page.evaluate(() => globalThis.__primitiveButtonActivations),
          1,
        );
      }

      if (selector === 'input') {
        await page.keyboard.type('keyboard@example.com');
        assert.equal(
          await page.locator(selector).inputValue(),
          'keyboard@example.com',
          `input accepts keyboard entry in ${colorScheme}`,
        );
      }
    }

    await context.close();
  }
});

test('field errors are invalid, associated and exposed as alerts', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(browserOrigin);

  const input = page.locator('#email');
  assert.equal(await input.getAttribute('aria-invalid'), 'true');
  assert.deepEqual((await input.getAttribute('aria-describedby')).split(' '), [
    'email-description',
    'email-error',
  ]);
  assert.equal(
    await page.locator('#email-error').getAttribute('role'),
    'alert',
  );
  assert.equal(
    await page.getByRole('alert').textContent(),
    'Enter a valid email address.',
  );

  await context.close();
});

test('the accordion opens natively and remains readable without JavaScript', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(browserOrigin);

  assert.equal(await page.locator('script').count(), 0);
  const details = page.locator('details');
  assert.equal(await details.getAttribute('open'), null);
  await page.locator('summary').press('Enter');
  assert.equal(await details.getAttribute('open'), '');
  assert.match(await details.textContent(), /We send one verification link\./u);

  await context.close();
});

test('all primitives resolve theme tokens in light and dark modes', async () => {
  const renderedThemes = [];

  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    await page.goto(browserOrigin);
    renderedThemes.push(
      await page.evaluate(() => {
        const computedTheme = (selector) => {
          const element = globalThis.document.querySelector(selector);
          const style = globalThis.getComputedStyle(element);
          return {
            background: style.backgroundColor,
            color: style.color,
            visible:
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              element.getBoundingClientRect().width > 0 &&
              element.getBoundingClientRect().height > 0,
          };
        };

        return {
          accordion: computedTheme('.accordion'),
          button: computedTheme('.button'),
          card: computedTheme('.card'),
          field: computedTheme('.field'),
          input: computedTheme('.input'),
          page: computedTheme('body'),
          pill: computedTheme('.pill'),
          select: computedTheme('.select'),
        };
      }),
    );
    await context.close();
  }

  // E11.5-11a (founder-authorised rewrite, 2026-10-26): the button label is
  // --on-coral (#101014) in both themes, the pill label is ink, the dark pill
  // is the dark coral-tint, and the FAQ item is unboxed (no background).
  assert.deepEqual(renderedThemes, [
    {
      accordion: {
        background: 'rgba(0, 0, 0, 0)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      button: {
        background: 'rgb(232, 101, 74)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      card: {
        background: 'rgb(255, 255, 255)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      field: {
        background: 'rgba(0, 0, 0, 0)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      input: {
        background: 'rgb(255, 255, 255)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      page: {
        background: 'rgb(250, 250, 250)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      pill: {
        background: 'rgb(253, 238, 233)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      select: {
        background: 'rgb(255, 255, 255)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
    },
    {
      accordion: {
        background: 'rgba(0, 0, 0, 0)',
        color: 'rgb(240, 240, 238)',
        visible: true,
      },
      button: {
        background: 'rgb(255, 138, 102)',
        color: 'rgb(16, 16, 20)',
        visible: true,
      },
      card: {
        background: 'rgb(23, 23, 51)',
        color: 'rgb(240, 240, 238)',
        visible: true,
      },
      field: {
        background: 'rgba(0, 0, 0, 0)',
        color: 'rgb(240, 240, 238)',
        visible: true,
      },
      input: {
        background: 'rgb(23, 23, 51)',
        color: 'rgb(240, 240, 238)',
        visible: true,
      },
      page: {
        background: 'rgb(15, 15, 26)',
        color: 'rgb(240, 240, 238)',
        visible: true,
      },
      pill: {
        background: 'rgba(255, 138, 102, 0.16)',
        color: 'rgb(240, 240, 238)',
        visible: true,
      },
      select: {
        background: 'rgb(23, 23, 51)',
        color: 'rgb(240, 240, 238)',
        visible: true,
      },
    },
  ]);
});

// E11.5-03 primitive states, rendered on their own fixture page so the E2-04
// fixture and its exact assertions above stay as they are.
// Reduced motion stops the state transitions, so a computed style read right
// after hover or press is the settled state rather than a frame mid-change.
async function statesPage(options = {}) {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    ...options,
  });
  const page = await context.newPage();
  await page.goto(`${browserOrigin}/states`);
  return { context, page };
}

function computed(page, selector, properties) {
  return page.locator(selector).evaluate((element, names) => {
    const style = globalThis.getComputedStyle(element);
    return Object.fromEntries(names.map((name) => [name, style[name]]));
  }, properties);
}

// Any token expression, such as a two-token shadow list, as computed.
function resolvedValue(page, property, value) {
  return page.evaluate(
    ([name, expression]) => {
      const probe = globalThis.document.createElement('div');
      // A border width computes to 0 unless the border has a style.
      probe.style.borderStyle = 'solid';
      probe.style[name] = expression;
      globalThis.document.body.append(probe);
      const resolved = globalThis.getComputedStyle(probe)[name];
      probe.remove();
      return resolved;
    },
    [property, value],
  );
}

function resolvedToken(page, property, token) {
  return page.evaluate(
    ([name, value]) => {
      const probe = globalThis.document.createElement('div');
      probe.style[name] = `var(${value})`;
      globalThis.document.body.append(probe);
      const resolved = globalThis.getComputedStyle(probe)[name];
      probe.remove();
      return resolved;
    },
    [property, token],
  );
}

test('buttons show distinct hover, active, focus-visible and disabled states at least the tap minimum', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await statesPage({ colorScheme });
    try {
      const properties = ['backgroundColor', 'boxShadow', 'color', 'cursor'];
      const coral = await resolvedToken(page, 'backgroundColor', '--coral');
      // E11.5-11a (founder-authorised rewrite, 2026-10-26): primary rests on
      // its own shadow, and hover and active darken through an inset overlay
      // over the unchanged coral fill.
      const restShadow = await resolvedToken(
        page,
        'boxShadow',
        '--shadow-button',
      );
      const hoverShadow = await resolvedValue(
        page,
        'boxShadow',
        'var(--overlay-hover), var(--shadow-1)',
      );
      const activeShadow = await resolvedToken(
        page,
        'boxShadow',
        '--overlay-active',
      );
      assert.equal(restShadow, 'rgba(16, 16, 20, 0.14) 0px 1px 2px 0px');
      // E11.5-11j, rule-7 rewrite: the token delta's dark hover overlay is .10.
      assert.match(
        hoverShadow,
        colorScheme === 'dark'
          ? /^rgba\(16, 16, 20, 0\.1\) 0px 0px 0px 100px inset, /u
          : /^rgba\(16, 16, 20, 0\.08\) 0px 0px 0px 100px inset, /u,
      );
      assert.equal(
        activeShadow,
        'rgba(16, 16, 20, 0.12) 0px 0px 0px 100px inset',
      );

      const rest = await computed(page, '#primary', properties);
      assert.equal(rest.backgroundColor, coral, colorScheme);
      assert.equal(rest.boxShadow, restShadow);

      await page.locator('#primary').hover();
      const hover = await computed(page, '#primary', properties);
      assert.equal(hover.backgroundColor, coral, colorScheme);
      assert.equal(hover.boxShadow, hoverShadow);
      assert.ok(
        contrastRatio(
          hover.color,
          composite(shadowColors(hover.boxShadow)[0], coral),
        ) >= 4.5,
      );

      await page.mouse.down();
      const active = await computed(page, '#primary', properties);
      assert.equal(active.backgroundColor, coral);
      assert.equal(active.boxShadow, activeShadow);
      assert.ok(
        contrastRatio(
          active.color,
          composite(shadowColors(active.boxShadow)[0], coral),
        ) >= 4.5,
      );
      await page.mouse.up();

      // A fresh load, so the first Tab is keyboard focus with no prior click.
      await page.reload();
      await page.keyboard.press('Tab');
      assert.equal(
        await page
          .locator('#primary')
          .evaluate((element) => element.matches(':focus-visible')),
        true,
      );
      const focus = await computed(page, '#primary', [
        'outlineStyle',
        'outlineColor',
      ]);
      assert.equal(focus.outlineStyle, 'solid');
      assert.equal(
        focus.outlineColor,
        await resolvedToken(page, 'color', '--coral'),
      );

      const disabled = await computed(page, '#disabled', properties);
      assert.equal(
        disabled.backgroundColor,
        await resolvedToken(page, 'backgroundColor', '--coral-tint'),
      );
      assert.equal(disabled.boxShadow, 'none');
      assert.equal(disabled.cursor, 'not-allowed');
      assert.equal(await page.locator('#disabled').isDisabled(), true);

      for (const selector of [
        '#primary',
        '#secondary',
        '#disabled',
        '#link-button',
        '#on-midnight',
      ]) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(box.height >= 44 && box.width >= 44, selector);
      }
    } finally {
      await context.close();
    }
  }
});

test('a button with an href is a native link, and on-midnight reads on the band', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await statesPage({ colorScheme });
    try {
      const link = page.locator('#link-button');
      assert.equal(await link.evaluate((element) => element.tagName), 'A');
      assert.equal(await link.getAttribute('href'), '/states#target');
      assert.equal(await link.getAttribute('type'), null);

      const band = await computed(page, '#midnight-section', [
        'backgroundColor',
        'color',
      ]);
      assert.equal(
        band.backgroundColor,
        await resolvedToken(page, 'backgroundColor', '--midnight'),
      );
      const onMidnight = await computed(page, '#on-midnight', [
        'backgroundColor',
        'color',
      ]);
      assert.ok(
        contrastRatio(onMidnight.color, band.backgroundColor) >= 4.5,
        colorScheme,
      );
      await page.locator('#on-midnight').hover();
      const hovered = await computed(page, '#on-midnight', [
        'backgroundColor',
        'color',
      ]);
      assert.notEqual(hovered.backgroundColor, onMidnight.backgroundColor);
      // E11.5-11a (founder-authorised rewrite, 2026-10-26): the hover fill is
      // translucent, so its contrast is read on the fill composited over the
      // midnight band it sits on.
      assert.equal(
        hovered.backgroundColor,
        await resolvedToken(page, 'backgroundColor', '--on-midnight-active'),
      );
      assert.ok(
        contrastRatio(
          hovered.color,
          composite(hovered.backgroundColor, band.backgroundColor),
        ) >= 4.5,
        colorScheme,
      );
    } finally {
      await context.close();
    }
  }
});

test('a button renders exactly one type attribute, defaulting to button', async () => {
  // The parsed DOM drops duplicate attributes, so read the server's markup.
  const html = await (await globalThis.fetch(`${fixtureOrigin}/states`)).text();
  for (const [id, type] of [
    ['primary', 'button'],
    ['submit-button', 'submit'],
  ]) {
    const tag = new RegExp(`<button[^>]*\\sid="${id}"[^>]*>`, 'u').exec(
      html,
    )?.[0];
    assert.deepEqual(
      [...(tag ?? '').matchAll(/\stype="([^"]*)"/gu)].map((match) => match[1]),
      [type],
      id,
    );
  }
});

test('input and select error states are distinguishable without colour', async () => {
  const { context, page } = await statesPage();
  try {
    for (const [valid, invalid] of [
      ['#valid-email', '#invalid-email'],
      ['#valid-select', '#invalid-select'],
    ]) {
      const width = (selector) =>
        page
          .locator(selector)
          .evaluate((element) =>
            Number.parseFloat(
              globalThis.getComputedStyle(element).borderTopWidth,
            ),
          );
      assert.ok(
        (await width(invalid)) > (await width(valid)),
        `${invalid} has a heavier border, not only a different colour`,
      );
      assert.equal(
        await page.locator(invalid).getAttribute('aria-invalid'),
        'true',
      );
      assert.equal(
        await page.locator(valid).getAttribute('aria-invalid'),
        null,
      );
    }

    // The error message carries an icon beside its text.
    const row = page.locator('.field__error-row');
    assert.equal(await row.locator('svg.icon').count(), 1);
    assert.equal(
      await row.locator('svg.icon').getAttribute('aria-hidden'),
      'true',
    );
    assert.ok((await row.locator('svg.icon').boundingBox()).width > 0);
    assert.equal(
      await row.locator('[role="alert"]').textContent(),
      'Enter a valid email address.',
    );
    assert.equal(await page.locator('.field__error-row').count(), 1);

    for (const selector of ['#valid-email', '#valid-select']) {
      assert.ok((await page.locator(selector).boundingBox()).height >= 44);
    }
  } finally {
    await context.close();
  }
});

test('cards rest on shadow-1 and only an interactive card rises to shadow-2 on hover', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { context, page } = await statesPage({ colorScheme });
    try {
      const shadow1 = await resolvedValue(page, 'boxShadow', 'var(--shadow-1)');
      const shadow2 = await resolvedValue(page, 'boxShadow', 'var(--shadow-2)');
      assert.notEqual(shadow1, shadow2);
      assert.equal(
        shadowColors(shadow1).at(-1),
        colorScheme === 'dark'
          ? 'rgba(0, 0, 0, 0.35)'
          : 'rgba(16, 16, 20, 0.06)',
      );
      for (const selector of ['#static-card', '#interactive-card']) {
        assert.equal(
          (await computed(page, selector, ['boxShadow'])).boxShadow,
          shadow1,
          `${selector} at rest in ${colorScheme}`,
        );
      }
      await page.locator('#static-card').hover();
      assert.equal(
        (await computed(page, '#static-card', ['boxShadow'])).boxShadow,
        shadow1,
      );
      await page.locator('#interactive-card').hover();
      assert.equal(
        (await computed(page, '#interactive-card', ['boxShadow'])).boxShadow,
        shadow2,
      );
    } finally {
      await context.close();
    }
  }
});

test('the pill is coral-tint, the badge is coral, and both set figures tabular', async () => {
  const { context, page } = await statesPage();
  try {
    const pill = await computed(page, '#pill', [
      'backgroundColor',
      'fontVariantNumeric',
    ]);
    const badge = await computed(page, '#badge', [
      'backgroundColor',
      'fontFamily',
      'fontVariantNumeric',
    ]);
    assert.equal(
      pill.backgroundColor,
      await resolvedToken(page, 'backgroundColor', '--coral-tint'),
    );
    assert.equal(
      badge.backgroundColor,
      await resolvedToken(page, 'backgroundColor', '--coral'),
    );
    assert.equal(pill.fontVariantNumeric, 'tabular-nums');
    assert.equal(badge.fontVariantNumeric, 'tabular-nums');
    assert.match(badge.fontFamily, /^"JetBrains Mono"/u);
  } finally {
    await context.close();
  }
});

test('the accordion summary meets the tap minimum and its chevron turns when open', async () => {
  const { context, page } = await statesPage();
  try {
    const summary = page.locator('#accordion summary');
    assert.ok((await summary.boundingBox()).height >= 44);
    const chevron = page.locator('#accordion svg.icon');
    assert.equal(await chevron.getAttribute('aria-hidden'), 'true');
    const transform = () =>
      chevron.evaluate(
        (element) => globalThis.getComputedStyle(element).transform,
      );
    assert.equal(await transform(), 'none');
    await summary.press('Enter');
    assert.equal(await page.locator('#accordion').getAttribute('open'), '');
    assert.notEqual(await transform(), 'none');
  } finally {
    await context.close();
  }
});

test('Container caps content at --container-max with gutters, and Section headings sit left', async () => {
  for (const [width, gutter, expected] of [
    [320, 16, 288],
    [768, 32, 704],
    [1920, null, 1200],
  ]) {
    const { context, page } = await statesPage({
      viewport: { width, height: 900 },
    });
    try {
      const box = await page
        .locator('#default-section [data-design-container]')
        .boundingBox();
      assert.equal(Math.round(box.width), expected, `${width}px`);
      if (gutter !== null) assert.equal(Math.round(box.x), gutter);
      else assert.equal(Math.round(box.x), (width - expected) / 2);
      assert.equal(
        await page.evaluate(
          () => globalThis.document.documentElement.scrollWidth,
        ),
        width,
      );
      const heading = await computed(
        page,
        '#default-section .section__heading',
        ['textAlign'],
      );
      assert.equal(heading.textAlign, 'start');
      const headingBox = await page.locator('#default-heading').boundingBox();
      assert.equal(Math.round(headingBox.x), Math.round(box.x));
    } finally {
      await context.close();
    }
  }
});

// E11.5-11a: the wireframe component sheet. Each primitive is measured in
// the states a visitor can put it in, at the large and small widths, in both
// themes, against the sheet's stated dimensions (1px tolerance).
async function sheetPage(options = {}) {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 2400 },
    ...options,
  });
  const page = await context.newPage();
  await page.goto(`${browserOrigin}/sheet`);
  return { context, page };
}

function box(page, selector) {
  return page.locator(selector).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    };
  });
}

function near(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) <= 1,
    `${message}: ${actual} is not ${expected}`,
  );
}

async function keyboardFocus(page, selector) {
  // Tab from the start until the element holds keyboard focus, so the
  // :focus-visible state is the one a keyboard user sees.
  await page.locator('body').evaluate((body) => body.focus());
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press('Tab');
    if (
      await page
        .locator(selector)
        .evaluate(
          (element) =>
            element === globalThis.document.activeElement &&
            element.matches(':focus-visible'),
        )
    )
      return;
  }
  throw new Error(`${selector} never took keyboard focus`);
}

const themes = ['light', 'dark'];

test('the primary button matches the sheet in every state and size, with the ink label in both themes', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await sheetPage({ colorScheme });
    try {
      const coral = await resolvedToken(page, 'backgroundColor', '--coral');
      const rest = await computed(page, '#primary', [
        'backgroundColor',
        'color',
        'fontSize',
        'fontWeight',
        'lineHeight',
        'paddingLeft',
        'paddingRight',
        'borderTopLeftRadius',
        'boxShadow',
      ]);
      assert.deepEqual(
        { ...rest, backgroundColor: rest.backgroundColor === coral },
        {
          backgroundColor: true,
          color: 'rgb(16, 16, 20)',
          fontSize: '16px',
          fontWeight: '600',
          lineHeight: '24px',
          paddingLeft: '24px',
          paddingRight: '24px',
          borderTopLeftRadius: '8px',
          boxShadow: 'rgba(16, 16, 20, 0.14) 0px 1px 2px 0px',
        },
        colorScheme,
      );
      near((await box(page, '#primary')).height, 48, 'primary height');

      await page.locator('#primary').hover();
      assert.equal(
        (await computed(page, '#primary', ['boxShadow'])).boxShadow,
        await resolvedValue(
          page,
          'boxShadow',
          'var(--overlay-hover), var(--shadow-1)',
        ),
      );
      await page.mouse.down();
      const active = await computed(page, '#primary', [
        'backgroundColor',
        'boxShadow',
      ]);
      assert.equal(active.backgroundColor, coral);
      assert.equal(
        active.boxShadow,
        'rgba(16, 16, 20, 0.12) 0px 0px 0px 100px inset',
      );
      await page.mouse.up();
      await page.mouse.move(0, 0);

      await keyboardFocus(page, '#primary');
      assert.deepEqual(
        await computed(page, '#primary', [
          'outlineStyle',
          'outlineWidth',
          'outlineOffset',
          'outlineColor',
        ]),
        {
          outlineStyle: 'solid',
          outlineWidth: '2px',
          outlineOffset: '2px',
          outlineColor: coral,
        },
      );

      const disabled = await computed(page, '#primary-disabled', [
        'backgroundColor',
        'color',
        'boxShadow',
      ]);
      assert.deepEqual(disabled, {
        backgroundColor: await resolvedToken(
          page,
          'backgroundColor',
          '--coral-tint',
        ),
        color: await resolvedToken(page, 'color', '--ink-600'),
        boxShadow: 'none',
      });

      for (const [selector, height, padding, size] of [
        ['#primary-h44', 44, '20px', ['16px', '24px']],
        ['#primary-xs', 44, '12px', ['14px', '20px']],
      ]) {
        near((await box(page, selector)).height, height, selector);
        const style = await computed(page, selector, [
          'paddingLeft',
          'fontSize',
          'lineHeight',
          'color',
        ]);
        assert.equal(style.paddingLeft, padding, selector);
        assert.deepEqual([style.fontSize, style.lineHeight], size, selector);
        assert.equal(style.color, 'rgb(16, 16, 20)', selector);
      }
      near(
        (await box(page, '#primary-full')).width,
        (await box(page, '#full-parent')).width,
        'full width',
      );
    } finally {
      await context.close();
    }
  }
});

test('the secondary button matches the sheet in every state, and is 44px with 14/20 text below 48rem', async () => {
  for (const colorScheme of themes) {
    for (const [width, height, padding, font] of [
      [1440, 48, '20px', ['16px', '24px']],
      [767, 44, '16px', ['14px', '20px']],
      [390, 44, '16px', ['14px', '20px']],
    ]) {
      const { context, page } = await sheetPage({
        colorScheme,
        viewport: { width, height: 2400 },
      });
      try {
        near((await box(page, '#secondary')).height, height, `${width}`);
        const rest = await computed(page, '#secondary', [
          'backgroundColor',
          'color',
          'paddingLeft',
          'fontSize',
          'lineHeight',
          'boxShadow',
        ]);
        assert.equal(rest.paddingLeft, padding);
        assert.deepEqual([rest.fontSize, rest.lineHeight], font);
        assert.equal(
          rest.backgroundColor,
          await resolvedToken(page, 'backgroundColor', '--button-tone'),
        );
        assert.equal(rest.color, await resolvedToken(page, 'color', '--ink'));
        assert.equal(
          rest.boxShadow,
          await resolvedToken(page, 'boxShadow', '--shadow-button'),
        );
        assert.doesNotMatch(rest.boxShadow, /inset/u);

        await page.locator('#secondary').hover();
        assert.equal(
          (await computed(page, '#secondary', ['boxShadow'])).boxShadow,
          await resolvedToken(page, 'boxShadow', '--shadow-1'),
        );
        await page.mouse.down();
        assert.equal(
          (await computed(page, '#secondary', ['boxShadow'])).boxShadow,
          'none',
        );
        await page.mouse.up();
        await page.mouse.move(0, 0);

        await keyboardFocus(page, '#secondary');
        const focus = await computed(page, '#secondary', [
          'outlineWidth',
          'outlineOffset',
          'outlineColor',
        ]);
        assert.deepEqual(focus, {
          outlineWidth: '2px',
          outlineOffset: '2px',
          outlineColor: await resolvedToken(page, 'color', '--coral'),
        });

        const disabled = await computed(page, '#secondary-disabled', [
          'color',
          'boxShadow',
        ]);
        assert.equal(
          disabled.color,
          await resolvedToken(page, 'color', '--ink-600'),
        );
        assert.equal(disabled.boxShadow, 'none');
      } finally {
        await context.close();
      }
    }
  }
});

test('the on-midnight button and the text links match the sheet, on paper and on midnight', async () => {
  for (const colorScheme of themes) {
    for (const width of [1440, 390]) {
      const { context, page } = await sheetPage({
        colorScheme,
        viewport: { width, height: 2400 },
      });
      try {
        const midnight = await resolvedToken(
          page,
          'backgroundColor',
          '--midnight',
        );
        near((await box(page, '#sheet-on-midnight')).height, 48, 'height');
        const rest = await computed(page, '#sheet-on-midnight', [
          'backgroundColor',
          'color',
          'paddingLeft',
          'boxShadow',
        ]);
        assert.deepEqual(rest, {
          backgroundColor: 'rgba(250, 250, 250, 0.08)',
          color: await resolvedToken(page, 'color', '--on-midnight'),
          paddingLeft: '20px',
          boxShadow: await resolvedToken(page, 'boxShadow', '--shadow-button'),
        });
        await page.locator('#sheet-on-midnight').hover();
        const hover = await computed(page, '#sheet-on-midnight', [
          'backgroundColor',
          'color',
        ]);
        assert.equal(hover.backgroundColor, 'rgba(250, 250, 250, 0.14)');
        assert.ok(
          contrastRatio(
            hover.color,
            composite(hover.backgroundColor, midnight),
          ) >= 4.5,
        );
        await page.mouse.down();
        assert.equal(
          (await computed(page, '#sheet-on-midnight', ['backgroundColor']))
            .backgroundColor,
          'rgba(250, 250, 250, 0.14)',
        );
        await page.mouse.up();
        await page.mouse.move(0, 0);
        await keyboardFocus(page, '#sheet-on-midnight');
        const coralLift = await resolvedToken(page, 'color', '--coral-lift');
        assert.equal(
          (await computed(page, '#sheet-on-midnight', ['outlineColor']))
            .outlineColor,
          coralLift,
        );
        assert.ok(contrastRatio(coralLift, midnight) >= 3);
        assert.deepEqual(
          await computed(page, '#sheet-on-midnight-disabled', [
            'color',
            'boxShadow',
          ]),
          {
            color: await resolvedToken(page, 'color', '--on-midnight-600'),
            boxShadow: 'none',
          },
        );

        const link = await computed(page, '#text-link', [
          'color',
          'fontWeight',
          'textDecorationLine',
          'textDecorationColor',
          'textDecorationThickness',
          'textUnderlineOffset',
          'paddingTop',
          'paddingBottom',
        ]);
        assert.deepEqual(link, {
          color: await resolvedToken(page, 'color', '--ink'),
          fontWeight: '500',
          textDecorationLine: 'underline',
          textDecorationColor: await resolvedToken(page, 'color', '--ink-600'),
          textDecorationThickness: '2px',
          textUnderlineOffset: '3px',
          paddingTop: width < 768 ? '12px' : '0px',
          paddingBottom: width < 768 ? '12px' : '0px',
        });
        // Below 48rem the 12px vertical padding gives a 44px hit area.
        if (width < 768)
          assert.ok(
            (await box(page, '#text-link')).height >= 44,
            'link hit area',
          );
        const midnightLink = await computed(page, '#text-link-midnight', [
          'color',
          'textDecorationColor',
        ]);
        assert.deepEqual(midnightLink, {
          color: await resolvedToken(page, 'color', '--on-midnight'),
          textDecorationColor: coralLift,
        });
        await keyboardFocus(page, '#text-link');
        assert.deepEqual(
          await computed(page, '#text-link', ['outlineWidth', 'outlineColor']),
          {
            outlineWidth: '2px',
            outlineColor: await resolvedToken(page, 'color', '--coral'),
          },
        );
      } finally {
        await context.close();
      }
    }
  }
});

test('the input, label, hint and error match the sheet in every state', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await sheetPage({ colorScheme });
    try {
      const field = await resolvedToken(page, 'color', '--ink-600');
      const input = await computed(page, '#sheet-email', [
        'borderTopWidth',
        'borderTopColor',
        'borderTopLeftRadius',
        'paddingLeft',
        'fontSize',
        'lineHeight',
        'boxShadow',
      ]);
      assert.deepEqual(input, {
        borderTopWidth: '1px',
        borderTopColor: field,
        borderTopLeftRadius: '8px',
        paddingLeft: '16px',
        fontSize: '16px',
        lineHeight: '24px',
        boxShadow: await resolvedToken(page, 'boxShadow', '--shadow-button'),
      });
      near((await box(page, '#sheet-email')).height, 48, 'field height');
      // The placeholder is ink-600 in both themes (founder-authorised
      // 2026-10-26); in dark that is the drawn #A0A0A8.
      const placeholder = await page
        .locator('#sheet-email')
        .evaluate(
          (element) =>
            globalThis.getComputedStyle(element, '::placeholder').color,
        );
      assert.equal(placeholder, field);
      if (colorScheme === 'dark') assert.equal(field, 'rgb(160, 160, 168)');
      const surface = await resolvedToken(page, 'backgroundColor', '--surface');
      assert.ok(contrastRatio(placeholder, surface) >= 4.5, 'placeholder');
      assert.ok(contrastRatio(field, surface) >= 3, 'field boundary');

      const label = await computed(page, '#field .field__label', [
        'fontSize',
        'lineHeight',
        'fontWeight',
      ]);
      assert.deepEqual(label, {
        fontSize: '14px',
        lineHeight: '20px',
        fontWeight: '600',
      });
      const hint = await computed(page, '#sheet-email-hint', [
        'fontSize',
        'lineHeight',
        'color',
      ]);
      assert.deepEqual(hint, {
        fontSize: '14px',
        lineHeight: '20px',
        color: field,
      });
      const labelBox = await box(page, '#field .field__label');
      const hintBox = await box(page, '#sheet-email-hint');
      const inputBox = await box(page, '#sheet-email');
      near(hintBox.top - labelBox.bottom, 4, 'hint 4px below the label');
      near(inputBox.top - hintBox.bottom, 8, 'field 8px below the hint');

      await page.locator('#sheet-email').hover();
      assert.equal(
        (await computed(page, '#sheet-email', ['borderTopColor']))
          .borderTopColor,
        await resolvedToken(page, 'color', '--ink'),
      );
      await page.mouse.move(0, 0);
      await keyboardFocus(page, '#sheet-email');
      const focus = await computed(page, '#sheet-email', [
        'borderTopColor',
        'boxShadow',
        'outlineStyle',
        'outlineWidth',
        'outlineColor',
      ]);
      assert.deepEqual(focus, {
        borderTopColor: await resolvedToken(page, 'color', '--coral'),
        boxShadow: await resolvedToken(page, 'boxShadow', '--ring-focus'),
        outlineStyle: 'solid',
        outlineWidth: '2px',
        outlineColor: 'rgba(0, 0, 0, 0)',
      });
      assert.match(
        focus.boxShadow,
        /^rgb\([^)]*\) 0px 0px 0px 2px, rgb\([^)]*\) 0px 0px 0px 4px$/u,
      );

      const error = await computed(page, '#sheet-error', [
        'borderTopWidth',
        'borderTopColor',
        'paddingLeft',
      ]);
      assert.deepEqual(error, {
        borderTopWidth: '2px',
        borderTopColor: await resolvedToken(page, 'color', '--error'),
        paddingLeft: '15px',
      });
      const errorBox = await box(page, '#field-error .field__error-row');
      near(
        errorBox.top - (await box(page, '#sheet-error')).bottom,
        8,
        'message 8px below the field',
      );
      const icon = await computed(page, '#field-error .field__error-row svg', [
        'width',
        'height',
        'color',
      ]);
      assert.deepEqual(icon, {
        width: '20px',
        height: '20px',
        color: await resolvedToken(page, 'color', '--error'),
      });
      assert.equal(
        await page.locator('#field-error .field__error-row svg circle').count(),
        1,
        'the alert-circle icon',
      );
      const message = await computed(page, '#sheet-error-message', [
        'fontSize',
        'lineHeight',
        'fontWeight',
        'color',
      ]);
      assert.deepEqual(message, {
        fontSize: '14px',
        lineHeight: '20px',
        fontWeight: '600',
        color: await resolvedToken(page, 'color', '--error-text'),
      });
      assert.equal(
        message.color,
        colorScheme === 'dark' ? 'rgb(240, 240, 238)' : 'rgb(192, 57, 43)',
      );
      assert.ok(contrastRatio(message.color, surface) >= 4.5, 'error text');
      assert.deepEqual(
        (await page.locator('#sheet-error').getAttribute('aria-describedby'))
          .split(' ')
          .sort(),
        ['sheet-error-hint', 'sheet-error-message'],
      );

      const disabled = await computed(page, '#sheet-input-disabled', [
        'backgroundColor',
        'borderTopColor',
        'boxShadow',
      ]);
      assert.deepEqual(disabled, {
        backgroundColor: await resolvedToken(
          page,
          'backgroundColor',
          '--paper',
        ),
        borderTopColor: await resolvedToken(page, 'color', '--line'),
        boxShadow: 'none',
      });
      assert.equal(
        await page.locator('#sheet-input-disabled').isDisabled(),
        true,
      );
    } finally {
      await context.close();
    }
  }
});

// The select shares the input's soft shadow at rest and drops it when
// disabled. The sheet fixture draws no select, so this reads the states page,
// and disables its select in place rather than changing the fixture.
test('the select rests on the button shadow and drops it when disabled', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await statesPage({ colorScheme });
    try {
      assert.equal(
        (await computed(page, '#valid-select', ['boxShadow'])).boxShadow,
        await resolvedToken(page, 'boxShadow', '--shadow-button'),
        `select at rest in ${colorScheme}`,
      );
      await page.locator('#valid-select').evaluate((element) => {
        element.disabled = true;
      });
      assert.equal(await page.locator('#valid-select').isDisabled(), true);
      assert.equal(
        (await computed(page, '#valid-select', ['boxShadow'])).boxShadow,
        'none',
        `disabled select in ${colorScheme}`,
      );
    } finally {
      await context.close();
    }
  }
});

test('the checkbox is 20px, never pre-ticked, ticks to ink with a paper check, and has a 44px target', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await sheetPage({ colorScheme });
    try {
      const checkbox = page.locator('#sheet-check');
      assert.equal(await checkbox.isChecked(), false);
      assert.equal(await checkbox.getAttribute('checked'), null);
      const drawn = '.checkbox:has(#sheet-check) .checkbox__box';
      const boxBox = await box(page, drawn);
      near(boxBox.width, 20, 'box width');
      near(boxBox.height, 20, 'box height');
      const rest = await computed(page, drawn, [
        'borderTopWidth',
        'borderTopColor',
        'borderTopLeftRadius',
        'backgroundColor',
        'boxShadow',
      ]);
      // Chromium snaps a 1.5px border to whole pixels, so the box is checked
      // against the token as declared and as the engine renders it.
      assert.equal(
        await page.evaluate(() =>
          globalThis
            .getComputedStyle(globalThis.document.documentElement)
            .getPropertyValue('--border-check')
            .trim(),
        ),
        '1.5px',
      );
      assert.deepEqual(rest, {
        borderTopWidth: await resolvedValue(
          page,
          'borderTopWidth',
          'var(--border-check)',
        ),
        borderTopColor: await resolvedToken(page, 'color', '--field'),
        borderTopLeftRadius: '4px',
        backgroundColor: await resolvedToken(
          page,
          'backgroundColor',
          '--surface',
        ),
        boxShadow: await resolvedToken(page, 'boxShadow', '--shadow-button'),
      });
      // The native input is a 44px target centred on the drawn box.
      const target = await box(page, '#sheet-check');
      near(target.width, 44, 'target width');
      near(target.height, 44, 'target height');
      near(target.left + 22, boxBox.left + 10, 'target centred across');
      near(target.top + 22, boxBox.top + 10, 'target centred down');

      const text = await box(
        page,
        '.checkbox:has(#sheet-check) .checkbox__text',
      );
      near(text.left - boxBox.right, 12, 'label 12px from the box');
      assert.deepEqual(
        await computed(page, '.checkbox:has(#sheet-check)', [
          'fontSize',
          'lineHeight',
          'color',
        ]),
        {
          fontSize: '14px',
          lineHeight: '20px',
          color: await resolvedToken(page, 'color', '--ink-600'),
        },
      );
      const optional = '.checkbox:has(#sheet-check) .checkbox__optional';
      assert.equal(
        (await page.locator(optional).textContent()).trim(),
        primitivesCopy.optional,
      );
      assert.deepEqual(
        await computed(page, optional, [
          'display',
          'verticalAlign',
          'paddingLeft',
          'paddingRight',
          'marginRight',
          'borderTopLeftRadius',
          'boxShadow',
          'backgroundColor',
          'fontSize',
          'lineHeight',
          'fontWeight',
        ]),
        {
          display: 'inline-flex',
          // E11.5-11j: 1px up on the checkbox's text line.
          verticalAlign: '1px',
          paddingLeft: '8px',
          paddingRight: '8px',
          marginRight: '6px',
          borderTopLeftRadius: '999px',
          boxShadow: 'none',
          backgroundColor: await resolvedToken(
            page,
            'backgroundColor',
            '--wash',
          ),
          fontSize: '13px',
          lineHeight: '18px',
          fontWeight: '600',
        },
      );

      await checkbox.hover();
      assert.equal(
        (await computed(page, drawn, ['borderTopColor'])).borderTopColor,
        await resolvedToken(page, 'color', '--ink'),
      );
      await checkbox.click();
      assert.equal(await checkbox.isChecked(), true);
      const ink = await resolvedToken(page, 'backgroundColor', '--ink');
      const ticked = await computed(page, drawn, [
        'backgroundColor',
        'borderTopColor',
        'color',
      ]);
      assert.deepEqual(ticked, {
        backgroundColor: ink,
        borderTopColor: ink,
        color: await resolvedToken(page, 'color', '--paper'),
      });
      assert.ok(contrastRatio(ticked.color, ink) >= 3, 'check mark');
      await page.mouse.move(0, 0);
      await keyboardFocus(page, '#sheet-check');
      // E11.5-11j, rule-7 rewrite: the library's ring and coral border, not
      // the wireframes' outline. The transparent outline serves forced colours.
      assert.deepEqual(
        await computed(page, drawn, [
          'outlineWidth',
          'outlineColor',
          'boxShadow',
          'borderTopColor',
        ]),
        {
          outlineWidth: '2px',
          outlineColor: 'rgba(0, 0, 0, 0)',
          boxShadow: await resolvedToken(page, 'boxShadow', '--ring-focus'),
          borderTopColor: await resolvedToken(page, 'color', '--coral'),
        },
      );
      await page.keyboard.press('Space');
      assert.equal(await checkbox.isChecked(), false, 'keyboard unticks');
      assert.deepEqual(
        await computed(
          page,
          '.checkbox:has(#sheet-check-disabled) .checkbox__box',
          ['borderTopColor', 'boxShadow'],
        ),
        {
          borderTopColor: await resolvedToken(page, 'color', '--ink-300'),
          boxShadow: 'none',
        },
      );
      assert.equal(
        await page.locator('#sheet-check-disabled').isDisabled(),
        true,
      );
    } finally {
      await context.close();
    }
  }
});

test('the pills, step badge, card and icon tile match the sheet in both themes', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await sheetPage({ colorScheme });
    try {
      const reward = await computed(page, '#reward-pill', [
        'paddingTop',
        'paddingLeft',
        'borderTopLeftRadius',
        'backgroundColor',
        'color',
        'fontSize',
        'lineHeight',
        'fontWeight',
        'columnGap',
      ]);
      assert.deepEqual(reward, {
        paddingTop: '4px',
        paddingLeft: '12px',
        borderTopLeftRadius: '999px',
        backgroundColor: await resolvedToken(
          page,
          'backgroundColor',
          '--coral-tint',
        ),
        color: await resolvedToken(page, 'color', '--ink'),
        fontSize: '13px',
        lineHeight: '18px',
        fontWeight: '600',
        columnGap: '6px',
      });
      const surface = await resolvedToken(page, 'backgroundColor', '--surface');
      assert.ok(
        contrastRatio(
          reward.color,
          composite(reward.backgroundColor, surface),
        ) >= 4.5,
        'reward pill text',
      );
      near((await box(page, '#reward-pill svg')).width, 16, 'pill icon');

      const coral = await computed(page, '#coral-pill', [
        'backgroundColor',
        'color',
        'fontFamily',
        'boxShadow',
      ]);
      assert.equal(
        coral.backgroundColor,
        await resolvedToken(page, 'backgroundColor', '--coral'),
      );
      assert.equal(coral.color, 'rgb(16, 16, 20)');
      assert.equal(
        coral.boxShadow,
        await resolvedToken(page, 'boxShadow', '--shadow-button'),
      );
      assert.doesNotMatch(coral.fontFamily, /Mono/u);
      assert.ok(contrastRatio(coral.color, coral.backgroundColor) >= 4.5);
      const figure = await computed(page, '#coral-pill .tabular-figure', [
        'fontFamily',
        'fontVariantNumeric',
      ]);
      assert.match(figure.fontFamily, /^"JetBrains Mono"/u);
      assert.equal(figure.fontVariantNumeric, 'tabular-nums');

      const step = await box(page, '#step-badge');
      near(step.width, 24, 'step width');
      near(step.height, 24, 'step height');
      const stepStyle = await computed(page, '#step-badge', [
        'backgroundColor',
        'color',
        'fontFamily',
        'fontSize',
        'lineHeight',
        'fontWeight',
      ]);
      assert.equal(
        stepStyle.backgroundColor,
        await resolvedToken(page, 'backgroundColor', '--ink'),
      );
      assert.equal(
        stepStyle.color,
        await resolvedToken(page, 'color', '--paper'),
      );
      assert.match(stepStyle.fontFamily, /^"JetBrains Mono"/u);
      assert.deepEqual(
        [stepStyle.fontSize, stepStyle.lineHeight, stepStyle.fontWeight],
        ['13px', '18px', '600'],
      );
      assert.ok(
        contrastRatio(stepStyle.color, stepStyle.backgroundColor) >= 4.5,
      );

      const card = await computed(page, '#sheet-card', [
        'backgroundColor',
        'borderTopLeftRadius',
        'paddingTop',
        'paddingLeft',
        'boxShadow',
      ]);
      assert.deepEqual(card, {
        backgroundColor: surface,
        borderTopLeftRadius: '12px',
        paddingTop: '24px',
        paddingLeft: '24px',
        boxShadow: await resolvedValue(page, 'boxShadow', 'var(--shadow-1)'),
      });
      await page.locator('#sheet-card-link').hover();
      assert.equal(
        (await computed(page, '#sheet-card-link', ['boxShadow'])).boxShadow,
        await resolvedValue(page, 'boxShadow', 'var(--shadow-2)'),
      );
      await page.mouse.move(0, 0);

      const tile = await box(page, '#sheet-tile');
      near(tile.width, 40, 'tile width');
      near(tile.height, 40, 'tile height');
      assert.deepEqual(
        await computed(page, '#sheet-tile', [
          'backgroundColor',
          'borderTopLeftRadius',
        ]),
        {
          // E11.5-11j, rule-7 rewrite: the library's tile is coral-tint.
          backgroundColor: await resolvedToken(
            page,
            'backgroundColor',
            '--coral-tint',
          ),
          borderTopLeftRadius: '8px',
        },
      );
      assert.equal(
        await page.locator('#sheet-tile').getAttribute('aria-hidden'),
        'true',
      );
      near((await box(page, '#sheet-tile svg')).width, 20, 'tile icon');
    } finally {
      await context.close();
    }
  }
});

// E11.5-11j, rule-7 rewrite: the library's 32px disc in a summary with 20px
// padding makes the summary 72px, at least its 64px minimum.
test('the FAQ item is an unboxed native disclosure with dividers, a 72px summary and a turning 20px chevron', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await sheetPage({ colorScheme });
    try {
      const summary = '#faq-closed summary';
      assert.equal(
        await page.locator('#faq-closed').getAttribute('open'),
        null,
      );
      near((await box(page, summary)).height, 72, 'summary height');
      assert.deepEqual(
        await computed(page, summary, [
          'paddingTop',
          'paddingBottom',
          'fontSize',
          'lineHeight',
          'fontWeight',
        ]),
        {
          paddingTop: '20px',
          paddingBottom: '20px',
          fontSize: '16px',
          lineHeight: '24px',
          fontWeight: '500',
        },
      );
      const chevron = await computed(page, '#faq-closed svg', [
        'width',
        'color',
        'transform',
        'transitionProperty',
      ]);
      assert.deepEqual(chevron, {
        width: '20px',
        color: await resolvedToken(page, 'color', '--ink-600'),
        transform: 'none',
        transitionProperty: 'none',
      });
      assert.equal(
        (await computed(page, '#faq-open svg', ['transform'])).transform,
        'matrix(-1, 0, 0, -1, 0, 0)',
      );
      await page.locator(summary).click();
      assert.equal(await page.locator('#faq-closed').getAttribute('open'), '');
      await page.locator(summary).click();
      assert.equal(
        await page.locator('#faq-closed').getAttribute('open'),
        null,
      );

      const answer = await page
        .locator('#faq-open .accordion__content')
        .evaluate((element) => {
          const style = globalThis.getComputedStyle(element);
          const probe = globalThis.document.createElement('div');
          probe.style.maxWidth = '68ch';
          element.append(probe);
          const measure = globalThis.getComputedStyle(probe).maxWidth;
          probe.remove();
          return {
            color: style.color,
            fontSize: style.fontSize,
            lineHeight: style.lineHeight,
            maxWidth: style.maxWidth,
            measure,
            paddingBottom: style.paddingBottom,
          };
        });
      assert.equal(
        answer.color,
        await resolvedToken(page, 'color', '--ink-600'),
      );
      assert.deepEqual(
        [answer.fontSize, answer.lineHeight, answer.paddingBottom],
        ['16px', '24px', '24px'],
      );
      assert.equal(answer.maxWidth, answer.measure);

      for (const selector of ['#faq-closed', '#faq-open']) {
        assert.equal(
          (await computed(page, selector, ['backgroundColor', 'boxShadow']))
            .backgroundColor,
          'rgba(0, 0, 0, 0)',
        );
      }
      assert.equal(
        (await computed(page, '#faq-closed', ['borderTopWidth']))
          .borderTopWidth,
        '0px',
      );
      assert.deepEqual(
        await computed(page, '#faq-open', ['borderTopWidth', 'borderTopColor']),
        {
          borderTopWidth: '1px',
          borderTopColor: await resolvedToken(page, 'color', '--line'),
        },
      );
      await keyboardFocus(page, summary);
      assert.equal(
        (await computed(page, summary, ['outlineColor'])).outlineColor,
        await resolvedToken(page, 'color', '--coral'),
      );
    } finally {
      await context.close();
    }
  }
});

test('the theme toggle is a 44px tonal icon button offering the other theme, and the stars render at 12 × 18 and 16 × 24', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await sheetPage({ colorScheme });
    try {
      const button = 'valstara-theme-toggle button';
      await page.waitForFunction(
        (selector) =>
          globalThis.document.querySelector(selector)?.disabled === false,
        button,
      );
      const toggle = await box(page, button);
      near(toggle.width, 44, 'toggle width');
      near(toggle.height, 44, 'toggle height');
      assert.deepEqual(
        await computed(page, button, [
          'borderTopWidth',
          'boxShadow',
          'borderTopLeftRadius',
          'backgroundColor',
        ]),
        {
          borderTopWidth: '0px',
          boxShadow: await resolvedToken(page, 'boxShadow', '--shadow-button'),
          borderTopLeftRadius: '8px',
          backgroundColor: await resolvedToken(
            page,
            'backgroundColor',
            '--button-tone',
          ),
        },
      );
      const visibleIcon = await page
        .locator(`${button} svg`)
        .evaluateAll((icons) =>
          icons
            .filter((icon) => icon.getClientRects().length > 0)
            .map((icon) => ({
              name: [...icon.classList].find((name) =>
                /^icon--(?:moon|sun)$/u.test(name),
              ),
              width: icon.getBoundingClientRect().width,
            })),
        );
      assert.deepEqual(visibleIcon, [
        {
          name: colorScheme === 'dark' ? 'icon--sun' : 'icon--moon',
          width: 20,
        },
      ]);
      assert.equal(
        await page
          .getByRole('button', {
            name:
              colorScheme === 'dark'
                ? themeToggleCopy.useLight
                : themeToggleCopy.useDark,
          })
          .count(),
        1,
      );
      await keyboardFocus(page, button);
      assert.deepEqual(
        await computed(page, button, [
          'outlineWidth',
          'outlineOffset',
          'outlineColor',
        ]),
        {
          outlineWidth: '2px',
          outlineOffset: '2px',
          outlineColor: await resolvedToken(page, 'color', '--coral'),
        },
      );

      for (const [selector, width, height, token] of [
        ['#star-sm svg', 12, 18, '--coral'],
        ['#star-md svg', 16, 24, '--coral-lift'],
      ]) {
        const star = await box(page, selector);
        near(star.width, width, `${selector} width`);
        near(star.height, height, `${selector} height`);
        assert.equal(
          (await computed(page, selector, ['color'])).color,
          await resolvedToken(page, 'color', token),
        );
        assert.equal(
          await page.locator(selector).getAttribute('aria-hidden'),
          'true',
        );
        assert.equal(
          await page.locator(`${selector} path`).getAttribute('fill'),
          'currentColor',
        );
      }
    } finally {
      await context.close();
    }
  }
});

// E11.5-11j: the final design's component library. Reads the real components
// in the states it draws, in both themes, at rest under reduced motion unless
// a test is about the motion itself.
async function finalPage({ path = '/final', ...options } = {}) {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 2400 },
    ...options,
  });
  const page = await context.newPage();
  await page.goto(`${browserOrigin}${path}`);
  return { context, page };
}

// With motion allowed, a read waits for the state transitions to end.
function settled(page) {
  return page.waitForFunction(
    () =>
      globalThis.document
        .getAnimations()
        .filter((animation) => animation.effect.getTiming().iterations === 1)
        .length === 0,
  );
}

const transitionOf = (page, selector) =>
  computed(page, selector, [
    'transitionProperty',
    'transitionDuration',
    'transitionTimingFunction',
  ]);

const easeOut = 'cubic-bezier(0.16, 1, 0.3, 1)';

test('the registry adds the icon sheet additions as drawn, at 16, 20 and 24px, hidden from assistive technology', async () => {
  const sprite = await readFile(
    join(projectRoot, 'test/fixtures/legacy/interface-icons.txt'),
    'utf8',
  );
  const drawn = (id) => {
    const body = new RegExp(
      `<symbol id="${id}" [^>]*>(.*?)</symbol>`,
      'su',
    ).exec(sprite);
    assert.ok(body, `${id} is on the icon sheet`);
    return [...body[1].matchAll(/<(path|rect|circle) ([^>]*?)\/>/gu)].map(
      ([, tag, attributes]) => ({
        tag,
        ...Object.fromEntries(
          [...attributes.matchAll(/([\w-]+)="([^"]*)"/gu)].map((match) => [
            match[1],
            match[2],
          ]),
        ),
      }),
    );
  };
  const { context, page } = await finalPage();
  try {
    for (const [size, pixels] of [
      ['sm', 16],
      ['base', 20],
      ['md', 24],
    ]) {
      for (const name of [
        'copy',
        'download',
        'erase',
        'history',
        'list',
        'x',
      ]) {
        const selector = `[data-icon="${name}"][data-size="${size}"] svg`;
        const icon = await page.locator(selector).evaluate((element) => ({
          hidden: element.getAttribute('aria-hidden'),
          role: element.getAttribute('role'),
          viewBox: element.getAttribute('viewBox'),
          width: element.getBoundingClientRect().width,
          height: element.getBoundingClientRect().height,
          shapes: [...element.children].map((shape) => ({
            tag: shape.tagName,
            ...Object.fromEntries(
              [...shape.attributes].map(({ name: key, value }) => [key, value]),
            ),
          })),
        }));
        assert.equal(icon.hidden, 'true', `${selector} is decorative`);
        assert.equal(icon.role, null, selector);
        assert.equal(icon.viewBox, '0 0 24 24', selector);
        near(icon.width, pixels, `${selector} width`);
        near(icon.height, pixels, `${selector} height`);
        const expected = drawn(name);
        assert.equal(icon.shapes.length, expected.length, selector);
        icon.shapes.forEach((shape, index) => {
          for (const [key, value] of Object.entries(expected[index])) {
            assert.equal(
              shape[key],
              value,
              `${selector} shape ${index} ${key}`,
            );
          }
          assert.equal(shape.fill, 'none', selector);
          assert.equal(shape.stroke, 'currentColor', selector);
          assert.equal(shape['stroke-width'], '1.75', selector);
          assert.equal(shape['stroke-linecap'], 'round', selector);
          assert.equal(shape['stroke-linejoin'], 'round', selector);
        });
      }
    }
  } finally {
    await context.close();
  }
});

test('the loading state is the disabled button with a 16px spinner, in every variant and both themes', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await finalPage({ colorScheme });
    try {
      const properties = ['backgroundColor', 'color', 'boxShadow', 'transform'];
      assert.deepEqual(await computed(page, '#primary-loading', properties), {
        backgroundColor: await resolvedToken(
          page,
          'backgroundColor',
          '--coral-tint',
        ),
        color: await resolvedToken(page, 'color', '--ink-600'),
        boxShadow: 'none',
        transform: 'none',
      });
      const secondary = await computed(page, '#secondary-loading', properties);
      assert.equal(
        secondary.color,
        await resolvedToken(page, 'color', '--ink-600'),
      );
      assert.equal(secondary.boxShadow, 'none');
      assert.deepEqual(
        await computed(page, '#midnight-loading', ['color', 'boxShadow']),
        {
          color: await resolvedToken(page, 'color', '--on-midnight-600'),
          boxShadow: 'none',
        },
      );
      for (const button of [
        '#primary-loading',
        '#secondary-loading',
        '#midnight-loading',
      ]) {
        const selector = `${button} .button__spinner`;
        const spinner = await box(page, selector);
        near(spinner.width, 16, `${selector} width`);
        near(spinner.height, 16, `${selector} height`);
        const label = (await computed(page, button, ['color'])).color;
        const style = await computed(page, selector, [
          'borderTopWidth',
          'borderTopColor',
          'borderRightColor',
          'borderTopLeftRadius',
          'opacity',
          'animationName',
        ]);
        assert.deepEqual(style, {
          borderTopWidth: '2px',
          borderTopColor: label,
          borderRightColor: 'rgba(0, 0, 0, 0)',
          borderTopLeftRadius: '999px',
          opacity: '0.8',
          animationName: 'none',
        });
      }
      // The owner shows the spinner with the hidden attribute.
      assert.equal(
        await page.locator('#spinner-hidden .button__spinner').isVisible(),
        false,
      );
    } finally {
      await context.close();
    }
    const { context: moving, page: movingPage } = await finalPage({
      colorScheme,
      reducedMotion: 'no-preference',
    });
    try {
      const turning = await computed(
        movingPage,
        '#primary-loading .button__spinner',
        [
          'animationName',
          'animationDuration',
          'animationTimingFunction',
          'animationIterationCount',
        ],
      );
      assert.deepEqual(turning, {
        animationName: 'button-spin',
        animationDuration: '0.8s',
        animationTimingFunction: 'linear',
        animationIterationCount: 'infinite',
      });
    } finally {
      await moving.close();
    }
  }
});

test('the 44 secondary stays 44 from 48rem, and takes the small type below it', async () => {
  for (const [width, padding, font] of [
    [1440, '20px', ['16px', '24px']],
    [390, '16px', ['14px', '20px']],
  ]) {
    const { context, page } = await finalPage({
      viewport: { width, height: 900 },
    });
    try {
      near((await box(page, '#secondary-h44')).height, 44, `at ${width}`);
      const style = await computed(page, '#secondary-h44', [
        'paddingLeft',
        'fontSize',
        'lineHeight',
      ]);
      assert.equal(style.paddingLeft, padding, `at ${width}`);
      assert.deepEqual([style.fontSize, style.lineHeight], font, `at ${width}`);
    } finally {
      await context.close();
    }
  }
});

test('text links underline in the text colour on hover, and an arrow link is a 6px row', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await finalPage({ colorScheme });
    try {
      for (const [selector, rest, hover] of [
        ['#arrow-link', '--ink-600', '--ink'],
        ['#arrow-link-midnight', '--coral-lift', '--on-midnight'],
      ]) {
        const style = await computed(page, selector, [
          'display',
          'columnGap',
          'textDecorationColor',
          'borderTopLeftRadius',
        ]);
        assert.deepEqual(style, {
          display: 'inline-flex',
          columnGap: '6px',
          textDecorationColor: await resolvedToken(page, 'color', rest),
          borderTopLeftRadius: '2px',
        });
        assert.equal(
          (await box(page, `${selector} svg`)).width,
          16,
          `${selector} arrow`,
        );
        assert.equal(
          await page.locator(`${selector} svg`).getAttribute('aria-hidden'),
          'true',
        );
        await page.locator(selector).hover();
        assert.equal(
          (await computed(page, selector, ['textDecorationColor']))
            .textDecorationColor,
          await resolvedToken(page, 'color', hover),
        );
        await page.mouse.move(0, 0);
      }
    } finally {
      await context.close();
    }
  }
});

test('the invalid input keeps its error colour when focused, and the checkbox mark is the 14px heavy glyph', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await sheetPage({ colorScheme });
    try {
      await keyboardFocus(page, '#sheet-error');
      assert.deepEqual(
        await computed(page, '#sheet-error', ['borderTopColor', 'boxShadow']),
        {
          borderTopColor: await resolvedToken(page, 'color', '--error'),
          boxShadow: await resolvedToken(
            page,
            'boxShadow',
            '--ring-focus-error',
          ),
        },
      );
      const mark = '.checkbox:has(#sheet-check) .checkbox__mark';
      near((await box(page, mark)).width, 14, 'mark width');
      near((await box(page, mark)).height, 14, 'mark height');
      assert.equal(
        (await computed(page, `${mark} path`, ['strokeWidth'])).strokeWidth,
        '2.25px',
      );
      // Hovering the label, not only the input's target, draws the box.
      await page.locator('.checkbox:has(#sheet-check) .checkbox__text').hover();
      assert.equal(
        (
          await computed(page, '.checkbox:has(#sheet-check) .checkbox__box', [
            'borderTopColor',
          ])
        ).borderTopColor,
        await resolvedToken(page, 'color', '--ink'),
      );
    } finally {
      await context.close();
    }
  }
});

test('an interactive card rises on hover, its arrow moves 3px, and focus adds only the outline', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await finalPage({
      colorScheme,
      reducedMotion: 'no-preference',
    });
    try {
      const shadow1 = await resolvedValue(page, 'boxShadow', 'var(--shadow-1)');
      const shadow2 = await resolvedValue(page, 'boxShadow', 'var(--shadow-2)');
      const arrow = '#link-card .card__arrow';
      assert.deepEqual(
        await computed(page, '#link-card', [
          'display',
          'flexDirection',
          'boxShadow',
          'transform',
        ]),
        {
          display: 'flex',
          flexDirection: 'column',
          boxShadow: shadow1,
          transform: 'none',
        },
      );
      await page.locator('#link-card').hover();
      await settled(page);
      assert.deepEqual(
        await computed(page, '#link-card', ['boxShadow', 'transform']),
        { boxShadow: shadow2, transform: 'matrix(1, 0, 0, 1, 0, -2)' },
      );
      assert.deepEqual(await computed(page, arrow, ['color', 'transform']), {
        color: await resolvedToken(page, 'color', '--ink'),
        transform: 'matrix(1, 0, 0, 1, 3, 0)',
      });
      await page.mouse.down();
      await settled(page);
      assert.deepEqual(
        await computed(page, '#link-card', ['boxShadow', 'transform']),
        { boxShadow: shadow1, transform: 'none' },
      );
      await page.mouse.move(0, 0);
      await page.mouse.up();
      await settled(page);
      assert.equal(
        (await computed(page, arrow, ['transform'])).transform,
        'none',
      );

      await keyboardFocus(page, '#link-card');
      await settled(page);
      assert.deepEqual(
        await computed(page, '#link-card', [
          'outlineWidth',
          'outlineOffset',
          'outlineColor',
          'boxShadow',
          'transform',
        ]),
        {
          outlineWidth: '2px',
          outlineOffset: '2px',
          outlineColor: await resolvedToken(page, 'color', '--coral'),
          boxShadow: shadow1,
          transform: 'none',
        },
      );
    } finally {
      await context.close();
    }
  }
});

test('notices match the library: neutral elevated, error on a 1.5px rule, success with its own icon colour', async () => {
  for (const colorScheme of themes) {
    const { context, page } = await finalPage({ colorScheme });
    try {
      const surface = await resolvedToken(page, 'backgroundColor', '--surface');
      const ink = await resolvedToken(page, 'color', '--ink');
      const shared = {
        backgroundColor: surface,
        color: ink,
        borderTopLeftRadius: '8px',
        columnGap: '12px',
        paddingTop: '16px',
        paddingLeft: '16px',
        borderTopWidth: '0px',
      };
      const properties = [...Object.keys(shared), 'boxShadow'];
      const shadow = await resolvedToken(page, 'boxShadow', '--shadow-1');
      assert.deepEqual(await computed(page, '#notice-neutral', properties), {
        ...shared,
        boxShadow: shadow,
      });
      assert.deepEqual(await computed(page, '#notice-success', properties), {
        ...shared,
        backgroundColor: await resolvedToken(
          page,
          'backgroundColor',
          '--success-tint',
        ),
        boxShadow: shadow,
      });
      assert.deepEqual(await computed(page, '#notice-info', properties), {
        ...shared,
        backgroundColor: await resolvedToken(page, 'backgroundColor', '--wash'),
        boxShadow: 'none',
      });
      const error = await computed(page, '#notice-error', properties);
      assert.deepEqual(error, {
        ...shared,
        boxShadow: await resolvedToken(page, 'boxShadow', '--inset-error'),
      });
      // The rule is 1.5px wide, in the error colour.
      assert.match(error.boxShadow, /0px 0px 0px 1\.5px inset$/u);
      assert.ok(
        error.boxShadow.startsWith(
          await resolvedToken(page, 'color', '--error'),
        ),
      );
      for (const [selector, token] of [
        ['#notice-neutral', '--ink-600'],
        ['#notice-error', '--error'],
        ['#notice-success', '--success-icon'],
        ['#notice-info', '--ink-600'],
      ]) {
        assert.equal(
          (await computed(page, `${selector} svg`, ['color'])).color,
          await resolvedToken(page, 'color', token),
          selector,
        );
        near(
          (await box(page, `${selector} svg`)).width,
          20,
          `${selector} icon`,
        );
        assert.deepEqual(
          await computed(page, `${selector} p`, [
            'color',
            'fontSize',
            'lineHeight',
            'fontWeight',
          ]),
          {
            color: ink,
            fontSize: '14px',
            lineHeight: '20px',
            fontWeight: '500',
          },
        );
      }
    } finally {
      await context.close();
    }
  }
});

test('a notice keeps a visible edge in forced-colours mode, where box shadows are removed', async () => {
  const { context, page } = await finalPage({ forcedColors: 'active' });
  try {
    for (const selector of ['#notice-neutral', '#notice-error']) {
      const style = await computed(page, selector, [
        'outlineStyle',
        'outlineWidth',
      ]);
      assert.deepEqual(style, { outlineStyle: 'solid', outlineWidth: '1px' });
    }
  } finally {
    await context.close();
  }
});

test('the theme toggle lifts its shadow on hover, presses flat, and rests on a quiet fill before hydration', async () => {
  const button = 'valstara-theme-toggle button';
  for (const colorScheme of themes) {
    const { context, page } = await finalPage({ colorScheme, path: '/sheet' });
    try {
      await page.waitForFunction(
        () =>
          globalThis.document.querySelector('valstara-theme-toggle button')
            ?.disabled === false,
      );
      await page.locator(button).hover();
      assert.equal(
        (await computed(page, button, ['boxShadow'])).boxShadow,
        await resolvedToken(page, 'boxShadow', '--shadow-1'),
        `${colorScheme} hover`,
      );
      await page.mouse.down();
      assert.equal(
        (await computed(page, button, ['boxShadow'])).boxShadow,
        'none',
        `${colorScheme} pressed`,
      );
      await page.mouse.move(0, 0);
      await page.mouse.up();
    } finally {
      await context.close();
    }
    // Without JavaScript the toggle stays as served: disabled.
    const { context: served, page: servedPage } = await finalPage({
      colorScheme,
      path: '/sheet',
      javaScriptEnabled: false,
    });
    try {
      assert.deepEqual(
        await computed(servedPage, button, ['boxShadow', 'color']),
        {
          boxShadow: 'none',
          color: await resolvedToken(servedPage, 'color', '--ink-600'),
        },
        `${colorScheme} disabled`,
      );
    } finally {
      await served.close();
    }
  }
});

test('the FAQ chevron sits on its 32px disc, and the answer keeps its right gutter from 48rem', async () => {
  for (const colorScheme of themes) {
    for (const [width, gutter] of [
      [1440, '48px'],
      [390, '0px'],
    ]) {
      const { context, page } = await sheetPage({
        colorScheme,
        viewport: { width, height: 2400 },
      });
      try {
        const disc = '#faq-closed .accordion__disc';
        const size = await box(page, disc);
        near(size.width, 32, 'disc width');
        near(size.height, 32, 'disc height');
        assert.deepEqual(
          await computed(page, disc, [
            'backgroundColor',
            'color',
            'borderTopLeftRadius',
          ]),
          {
            backgroundColor: await resolvedToken(
              page,
              'backgroundColor',
              '--button-tone',
            ),
            color: await resolvedToken(page, 'color', '--ink-600'),
            borderTopLeftRadius: '999px',
          },
        );
        assert.equal(
          await page.locator(disc).getAttribute('aria-hidden'),
          'true',
        );
        assert.equal(
          (await computed(page, '#faq-open .accordion__disc', ['color'])).color,
          await resolvedToken(page, 'color', '--ink'),
        );
        await page.locator('#faq-closed summary').hover();
        assert.deepEqual(
          await computed(page, disc, ['backgroundColor', 'color']),
          {
            backgroundColor: await resolvedToken(
              page,
              'backgroundColor',
              '--button-tone-hover',
            ),
            color: await resolvedToken(page, 'color', '--ink'),
          },
        );
        assert.equal(
          (await computed(page, '#faq-closed summary', ['borderTopLeftRadius']))
            .borderTopLeftRadius,
          '4px',
        );
        assert.equal(
          (
            await computed(page, '#faq-open .accordion__content', [
              'paddingRight',
            ])
          ).paddingRight,
          gutter,
        );
      } finally {
        await context.close();
      }
    }
  }
});

test('each primitive transitions exactly the canvas motion table, and a press moves a button down 1px', async () => {
  const { context, page } = await finalPage({
    path: '/sheet',
    reducedMotion: 'no-preference',
  });
  try {
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector('valstara-theme-toggle button')
          ?.disabled === false,
    );
    const table = (duration) => (properties) => ({
      transitionProperty: properties,
      transitionDuration: duration,
      transitionTimingFunction: easeOut,
    });
    const fast = table('0.15s');
    const base = table('0.2s');
    for (const [selector, expected] of [
      ['#primary', fast('background-color, box-shadow, color, transform')],
      ['#secondary', fast('background-color, box-shadow, color, transform')],
      [
        '#sheet-on-midnight',
        fast('background-color, box-shadow, color, transform'),
      ],
      ['valstara-theme-toggle button', fast('box-shadow, transform')],
      ['#text-link', fast('text-decoration-color')],
      ['#sheet-email', fast('background-color, border-color, box-shadow')],
      [
        '.checkbox:has(#sheet-check) .checkbox__box',
        fast('background-color, border-color, box-shadow'),
      ],
      ['#sheet-card-link', base('box-shadow, transform')],
      ['#faq-closed .accordion__disc', fast('background-color, color')],
      ['#faq-closed svg', base('transform')],
    ]) {
      assert.deepEqual(await transitionOf(page, selector), expected, selector);
    }

    for (const selector of [
      '#primary',
      '#secondary',
      '#sheet-on-midnight',
      'valstara-theme-toggle button',
    ]) {
      await page.locator(selector).hover();
      await page.mouse.down();
      await settled(page);
      assert.equal(
        (await computed(page, selector, ['transform'])).transform,
        'matrix(1, 0, 0, 1, 0, 1)',
        `${selector} presses down`,
      );
      await page.mouse.move(0, 0);
      await page.mouse.up();
      await settled(page);
      assert.equal(
        (await computed(page, selector, ['transform'])).transform,
        'none',
        `${selector} returns`,
      );
    }
    // A disabled button does not move.
    await page.locator('#primary-disabled').hover({ force: true });
    await page.mouse.down();
    await settled(page);
    assert.equal(
      (await computed(page, '#primary-disabled', ['transform'])).transform,
      'none',
    );
    await page.mouse.up();
    await page.mouse.move(0, 0);

    await page.goto(`${browserOrigin}/final`);
    await page.locator('#arrow-link').hover();
    await settled(page);
    assert.equal(
      (await computed(page, '#arrow-link svg', ['transform'])).transform,
      'matrix(1, 0, 0, 1, 2, 0)',
    );
    assert.deepEqual(
      await transitionOf(page, '#arrow-link svg'),
      fast('transform'),
    );
    assert.deepEqual(
      await transitionOf(page, '#link-card .card__arrow'),
      fast('color, transform'),
    );
  } finally {
    await context.close();
  }
});

test('a field error fades in and rises 4px as it appears, over the fast duration', async () => {
  const { context, page } = await finalPage({
    path: '/sheet',
    reducedMotion: 'no-preference',
  });
  try {
    const row = '#field-error .field__error-row';
    const appearance = await page.locator(row).evaluate((element) => {
      // Reappear, so the animation is read from its start with a paused clock.
      element.style.display = 'none';
      element.getBoundingClientRect();
      element.style.display = '';
      const [animation] = element.getAnimations();
      animation.pause();
      animation.currentTime = 0;
      const style = globalThis.getComputedStyle(element);
      const atStart = { opacity: style.opacity, translate: style.translate };
      const timing = animation.effect.getTiming();
      const description = {
        name: animation.animationName,
        duration: timing.duration,
        easing: timing.easing,
        atStart,
        keyframes: animation.effect
          .getKeyframes()
          .flatMap((frame) => Object.keys(frame))
          .filter(
            (key) =>
              !['offset', 'computedOffset', 'easing', 'composite'].includes(
                key,
              ),
          ),
      };
      animation.finish();
      return {
        ...description,
        atEnd: {
          opacity: globalThis.getComputedStyle(element).opacity,
          translate: globalThis.getComputedStyle(element).translate,
        },
      };
    });
    assert.equal(appearance.name, 'field-error-enter');
    assert.equal(appearance.duration, 150);
    assert.deepEqual(appearance.atStart, {
      opacity: '0',
      translate: '0px 4px',
    });
    assert.deepEqual(appearance.atEnd, { opacity: '1', translate: 'none' });
    assert.deepEqual(
      [...new Set(appearance.keyframes)].sort(),
      ['opacity', 'translate'],
      'only opacity and translate animate',
    );
  } finally {
    await context.close();
  }
});

test('the FAQ answer opens and closes smoothly on the native details, where the browser supports it', async () => {
  const { context, page } = await finalPage({
    path: '/sheet',
    reducedMotion: 'no-preference',
  });
  try {
    assert.ok(
      await page.evaluate(
        () =>
          globalThis.CSS.supports('interpolate-size', 'allow-keywords') &&
          globalThis.CSS.supports('selector(::details-content)'),
      ),
      'the test browser supports the smooth disclosure',
    );
    const details = page.locator('#faq-closed');
    assert.equal(
      await details.evaluate((element) => element.tagName),
      'DETAILS',
    );
    const contentTransition = () =>
      details.evaluate((element) => {
        const style = globalThis.getComputedStyle(element, '::details-content');
        return {
          property: style.transitionProperty,
          duration: style.transitionDuration,
          easing: style.transitionTimingFunction,
          behaviour: style.transitionBehavior,
        };
      });
    assert.deepEqual(await contentTransition(), {
      property: 'block-size, content-visibility',
      duration: '0.2s',
      easing: easeOut,
      behaviour: 'allow-discrete',
    });
    // The details element's height, frame by frame, as it toggles natively.
    const heightsWhileToggling = () =>
      details.evaluate(
        (element) =>
          new Promise((resolve) => {
            const heights = [element.getBoundingClientRect().height];
            element.toggleAttribute('open');
            const start = globalThis.performance.now();
            const sample = () => {
              heights.push(element.getBoundingClientRect().height);
              if (globalThis.performance.now() - start < 500) {
                globalThis.requestAnimationFrame(sample);
              } else {
                resolve(heights);
              }
            };
            globalThis.requestAnimationFrame(sample);
          }),
      );
    const opening = await heightsWhileToggling();
    assert.equal(await details.getAttribute('open'), '');
    const [closedHeight, openHeight] = [opening[0], opening.at(-1)];
    assert.ok(openHeight > closedHeight, 'the answer takes its natural height');
    assert.ok(
      opening.some((height) => height > closedHeight && height < openHeight),
      `opening passes through intermediate heights: ${opening}`,
    );
    const closing = await heightsWhileToggling();
    assert.equal(await details.getAttribute('open'), null);
    near(closing.at(-1), closedHeight, 'the answer closes fully');
    assert.ok(
      closing.some((height) => height > closedHeight && height < openHeight),
      `closing passes through intermediate heights: ${closing}`,
    );
    // Clicking the summary still drives it: it stays a native disclosure.
    await page.locator('#faq-closed summary').click();
    await settled(page);
    assert.equal(await details.getAttribute('open'), '');
    assert.ok(
      (await box(page, '#faq-closed .accordion__content')).height > 0,
      'the answer is open at its natural height',
    );
    await page.locator('#faq-closed summary').click();
    await settled(page);
    assert.equal(await details.getAttribute('open'), null);
    assert.equal(
      await page.locator('#faq-closed .accordion__content').isVisible(),
      false,
      'the answer closes',
    );
  } finally {
    await context.close();
  }
});

test('under reduced motion every primitive is at rest: no transition, no animation, and no state moves', async () => {
  const { context, page } = await finalPage({ path: '/sheet' });
  try {
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector('valstara-theme-toggle button')
          ?.disabled === false,
    );
    for (const selector of [
      '#primary',
      '#secondary',
      '#sheet-on-midnight',
      'valstara-theme-toggle button',
      '#text-link',
      '#sheet-email',
      '.checkbox:has(#sheet-check) .checkbox__box',
      '#sheet-card-link',
      '#faq-closed .accordion__disc',
      '#faq-closed svg',
    ]) {
      assert.equal(
        (await transitionOf(page, selector)).transitionProperty,
        'none',
        selector,
      );
    }
    // Pressing and hovering change colour and shadow only.
    for (const selector of ['#primary', 'valstara-theme-toggle button']) {
      await page.locator(selector).hover();
      await page.mouse.down();
      assert.equal(
        (await computed(page, selector, ['transform'])).transform,
        'none',
        selector,
      );
      await page.mouse.move(0, 0);
      await page.mouse.up();
    }
    await page.locator('#sheet-card-link').hover();
    assert.equal(
      (await computed(page, '#sheet-card-link', ['transform'])).transform,
      'none',
    );
    assert.equal(
      (
        await computed(page, '#field-error .field__error-row', [
          'animationName',
        ])
      ).animationName,
      'none',
    );
    // The disclosure has no transition, and opens at once.
    assert.equal(
      await page
        .locator('#faq-closed')
        .evaluate(
          (element) =>
            globalThis.getComputedStyle(element, '::details-content')
              .transitionProperty,
        ),
      'all',
    );
    assert.equal(
      await page
        .locator('#faq-closed')
        .evaluate(
          (element) =>
            globalThis.getComputedStyle(element, '::details-content')
              .transitionDuration,
        ),
      '0s',
    );
    await page.locator('#faq-closed summary').click();
    assert.equal(
      await page
        .locator('#faq-closed')
        .evaluate((element) => element.getAnimations({ subtree: true }).length),
      0,
    );
    assert.ok((await box(page, '#faq-closed .accordion__content')).height > 0);
    assert.deepEqual(
      await page.evaluate(() =>
        globalThis.document
          .getAnimations()
          .map((animation) => animation.constructor.name),
      ),
      [],
    );

    await page.goto(`${browserOrigin}/final`);
    assert.equal(
      (
        await computed(page, '#primary-loading .button__spinner', [
          'animationName',
        ])
      ).animationName,
      'none',
    );
    await page.locator('#arrow-link').hover();
    assert.equal(
      (await computed(page, '#arrow-link svg', ['transform'])).transform,
      'none',
    );
    await page.locator('#link-card').hover();
    assert.equal(
      (await computed(page, '#link-card .card__arrow', ['transform']))
        .transform,
      'none',
    );
  } finally {
    await context.close();
  }
});

test('no primitive animates a layout property, except the opened FAQ answer', async () => {
  const layout =
    /(?:^|, )(?:width|height|inline-size|block-size|min-|max-|inset|top|right|bottom|left|margin|padding|all)/u;
  for (const path of ['/sheet', '/final']) {
    const { context, page } = await finalPage({
      path,
      reducedMotion: 'no-preference',
    });
    try {
      const offenders = await page.evaluate((source) => {
        const pattern = new RegExp(source, 'u');
        return [...globalThis.document.querySelectorAll('main *')]
          .filter((element) => {
            const style = globalThis.getComputedStyle(element);
            // A browser's initial `all 0s` transitions nothing.
            return (
              style.transitionDuration !== '0s' &&
              pattern.test(style.transitionProperty)
            );
          })
          .map((element) => element.tagName + '.' + element.className);
      }, layout.source);
      assert.deepEqual(offenders, [], path);
    } finally {
      await context.close();
    }
  }
});

test('the primitive sheets pass axe in both themes', async () => {
  const axeSource = await readFile(
    join(projectRoot, 'node_modules/axe-core/axe.min.js'),
    'utf8',
  );
  for (const colorScheme of themes) {
    for (const path of ['/sheet', '/final']) {
      const { context, page } = await finalPage({ colorScheme, path });
      try {
        await page.addScriptTag({ content: axeSource });
        const violations = await page.evaluate(async () =>
          (
            await globalThis.axe.run(globalThis.document, {
              resultTypes: ['violations'],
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
            })
          ).violations.map((violation) => ({
            id: violation.id,
            nodes: violation.nodes.map((node) => node.target.join(' ')),
          })),
        );
        assert.deepEqual(violations, [], `${path} in ${colorScheme}`);
      } finally {
        await context.close();
      }
    }
  }
});

test('the display scale, screen minimum, mock card and compact tonal controls resolve in light and dark', async () => {
  for (const colorScheme of themes) {
    for (const [width, display1, display2, sectionMin] of [
      [390, [38, 40], [30, 36], 0],
      [1023, [58.497, 60.497], [40.851, 45.646], 0],
      [1024, [58.53, 60.53], [40.8686, 45.661], 900],
      [1440, [72, 74], [48, 52], 900],
    ]) {
      const { context, page } = await finalPage({
        colorScheme,
        viewport: { width, height: 900 },
      });
      try {
        for (const [selector, size] of [
          ['#target h2', display1],
          ['#target p', display2],
        ]) {
          const { fontSize, lineHeight, letterSpacing } = await computed(
            page,
            selector,
            ['fontSize', 'lineHeight', 'letterSpacing'],
          );
          near(
            Number.parseFloat(fontSize),
            size[0],
            `${colorScheme} ${width} ${selector} font`,
          );
          near(
            Number.parseFloat(lineHeight),
            size[1],
            `${colorScheme} ${width} ${selector} leading`,
          );
          assert.ok(
            Math.abs(Number.parseFloat(letterSpacing) + size[0] * 0.025) < 0.01,
          );
        }
        assert.equal(
          await resolvedToken(page, 'minBlockSize', '--section-min'),
          `${sectionMin}px`,
        );
        const card = await computed(page, '#mock-card', [
          'backgroundImage',
          'boxShadow',
          'borderRadius',
          'paddingLeft',
          'color',
        ]);
        assert.deepEqual(card, {
          backgroundImage: await resolvedValue(
            page,
            'backgroundImage',
            colorScheme === 'dark'
              ? 'linear-gradient(to bottom, var(--surface), var(--paper))'
              : 'linear-gradient(to bottom, var(--coral-tint), var(--paper))',
          ),
          boxShadow: await resolvedToken(page, 'boxShadow', '--shadow-mock'),
          borderRadius: '12px',
          paddingLeft: '24px',
          color: await resolvedToken(page, 'color', '--ink'),
        });
        for (const [selector, ground] of [
          ['#secondary-xs', '--paper'],
          ['#midnight-xs', '--midnight'],
        ]) {
          const target = await box(page, selector);
          near(target.height, 44, selector);
          const background = await resolvedToken(
            page,
            'backgroundColor',
            ground,
          );
          const properties = [
            'color',
            'backgroundColor',
            'fontSize',
            'lineHeight',
          ];
          const rest = await computed(page, selector, properties);
          assert.deepEqual([rest.fontSize, rest.lineHeight], ['14px', '20px']);
          assert.ok(
            contrastRatio(
              rest.color,
              composite(rest.backgroundColor, background),
            ) >= 4.5,
          );
          await page.locator(selector).hover();
          const hover = await computed(page, selector, properties);
          assert.notEqual(hover.backgroundColor, rest.backgroundColor);
          assert.ok(
            contrastRatio(
              hover.color,
              composite(hover.backgroundColor, background),
            ) >= 4.5,
          );
          await page.mouse.down();
          const active = await computed(page, selector, properties);
          assert.ok(
            contrastRatio(
              active.color,
              composite(active.backgroundColor, background),
            ) >= 4.5,
          );
          await page.mouse.up();
        }
      } finally {
        await context.close();
      }
    }
  }
});
