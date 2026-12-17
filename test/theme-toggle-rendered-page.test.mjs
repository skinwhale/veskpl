import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { chromium } from 'playwright';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';

const execFileAsync = promisify(execFile);
// No fixed ports: the app server gets a reserved port below the kernel's
// ephemeral range and Docker allocates the browser server's host port (see
// test/helpers/listen-port.mjs).
const browserContainer = `velskins-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const storageKey = 'valstara-theme';
const backgrounds = {
  dark: 'rgb(15, 15, 26)',
  light: 'rgb(250, 250, 250)',
};

let browser;
let browserServer;
let browserServerError;
let app;
let browserOrigin;
let browserServerEndpoint;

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
      browserServerEndpoint = `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
      return;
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

async function connectToBrowserServer() {
  let connectionError;

  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      return await chromium.connect(browserServerEndpoint);
    } catch (error) {
      connectionError = error;
      if (
        browserServerError !== undefined ||
        browserServer?.exitCode !== null
      ) {
        break;
      }
      await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
    }
  }

  throw new Error(
    'Containerized Playwright server did not accept a connection.',
    { cause: connectionError },
  );
}

before(async () => {
  app = await startAppServer({
    label: 'Theme rendered-page test',
    env: () => ({
      ADMIN_CREDENTIAL: 'theme-rendered-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL:
        'postgresql://unused:unused@127.0.0.1:55432/unused-theme-test',
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'theme-rendered-page-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'theme-rendered-page-referral-secret',
      RESEND_API_KEY: 'theme-rendered-page-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'theme-rendered-page-turnstile-secret',
    }),
  });
  browserOrigin = `http://host.docker.internal:${app.port}`;
  await startBrowserServer();
  browser = await connectToBrowserServer();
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

async function firstFrameFor({ colorScheme, storedTheme }) {
  const context = await browser.newContext({ colorScheme });
  await context.addInitScript(
    ({ preferenceKey, preferenceValue }) => {
      if (preferenceValue === null) {
        globalThis.localStorage.removeItem(preferenceKey);
      } else {
        globalThis.localStorage.setItem(preferenceKey, preferenceValue);
      }

      globalThis.requestAnimationFrame(() => {
        globalThis.__velskinsFirstThemeFrame = {
          background: globalThis.getComputedStyle(
            globalThis.document.documentElement,
          ).backgroundColor,
          theme: globalThis.document.documentElement.getAttribute('data-theme'),
        };
      });
    },
    { preferenceKey: storageKey, preferenceValue: storedTheme },
  );
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin, { waitUntil: 'networkidle' });
  await page.waitForFunction(
    () => globalThis.__velskinsFirstThemeFrame !== undefined,
  );
  const firstFrame = await page.evaluate(
    () => globalThis.__velskinsFirstThemeFrame,
  );
  await context.close();
  return firstFrame;
}

test('the first rendered frame uses the resolved theme without a flash', async () => {
  const cases = [
    {
      colorScheme: 'light',
      expectedBackground: backgrounds.light,
      expectedTheme: null,
      storedTheme: null,
    },
    // Light is the default, whatever the system prefers.
    {
      colorScheme: 'dark',
      expectedBackground: backgrounds.light,
      expectedTheme: null,
      storedTheme: null,
    },
    {
      colorScheme: 'dark',
      expectedBackground: backgrounds.light,
      expectedTheme: 'light',
      storedTheme: 'light',
    },
    {
      colorScheme: 'light',
      expectedBackground: backgrounds.dark,
      expectedTheme: 'dark',
      storedTheme: 'dark',
    },
  ];

  for (const themeCase of cases) {
    const firstFrame = await firstFrameFor(themeCase);
    assert.deepEqual(firstFrame, {
      background: themeCase.expectedBackground,
      theme: themeCase.expectedTheme,
    });
  }
});

test('the toggle is keyboard operated, labelled and announced on change', async () => {
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin);

  const darkToggle = page.getByRole('button', { name: 'Use dark theme' });
  await darkToggle.focus();
  await darkToggle.press('Enter');
  const button = page.locator('valstara-theme-toggle button');
  assert.equal(await button.getAttribute('aria-pressed'), 'true');
  assert.equal(
    await page.locator('[data-theme-toggle-status]').textContent(),
    'Dark theme selected.',
  );
  assert.equal(
    await page.evaluate(
      (key) => globalThis.localStorage.getItem(key),
      storageKey,
    ),
    'dark',
  );

  const lightToggle = page.getByRole('button', { name: 'Use light theme' });
  await lightToggle.press('Space');
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  assert.equal(
    await page.locator('[data-theme-toggle-status]').textContent(),
    'Light theme selected.',
  );
  assert.deepEqual(
    await page.evaluate(() => Object.keys(globalThis.localStorage)),
    [storageKey],
  );
  assert.deepEqual(await context.cookies(), []);

  await context.close();
});

test('a dark system preference starts light, and the first toggle turns it dark', async () => {
  const context = await browser.newContext({ colorScheme: 'dark' });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin);

  const darkToggle = page.getByRole('button', { name: 'Use dark theme' });
  await darkToggle.press('Enter');
  // E11.5-11i named rewrite (founder decision 2026-10-31): with motion
  // allowed the switch cross-fades, so the attribute is set in the view
  // transition's update a frame later; the read waits for it, bounded.
  await page.waitForFunction(
    () => globalThis.document.documentElement.dataset.theme === 'dark',
    undefined,
    { timeout: 2_000 },
  );
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(
    await page.evaluate(
      (key) => globalThis.localStorage.getItem(key),
      storageKey,
    ),
    'dark',
  );

  await context.close();
});

// E11.5-11i (founder decision 2026-10-31): with reduced motion requested, or
// without startViewTransition, the theme switches synchronously, as before
// the cross-fade; with motion allowed it switches in the view transition's
// update instead. Read in the same task as the click.
test('the theme switches synchronously under reduced motion or without view transitions', async () => {
  for (const [label, reducedMotion, supported, synchronous] of [
    ['reduced motion', 'reduce', true, true],
    ['no view transitions', 'no-preference', false, true],
    ['motion allowed', 'no-preference', true, false],
  ]) {
    const context = await browser.newContext({
      colorScheme: 'light',
      reducedMotion,
    });
    if (!supported)
      await context.addInitScript(() => {
        delete globalThis.Document.prototype.startViewTransition;
      });
    const page = await context.newPage();
    try {
      await stubTurnstileScript(page);
      await page.goto(browserOrigin);
      await page.waitForSelector(
        'valstara-theme-toggle button:not([disabled])',
      );
      const sameTask = await page.evaluate(() => {
        globalThis.document
          .querySelector('valstara-theme-toggle button')
          .click();
        return globalThis.document.documentElement.getAttribute('data-theme');
      });
      assert.equal(sameTask, synchronous ? 'dark' : null, label);
      await page.waitForFunction(
        () => globalThis.document.documentElement.dataset.theme === 'dark',
        undefined,
        { timeout: 2_000 },
      );
      assert.equal(
        await page.evaluate(
          (key) => globalThis.localStorage.getItem(key),
          storageKey,
        ),
        'dark',
        label,
      );
    } finally {
      await context.close();
    }
  }
});

test('JavaScript-disabled rendering is light, whatever the system prefers', async () => {
  const context = await browser.newContext({
    colorScheme: 'dark',
    javaScriptEnabled: false,
  });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  await page.goto(browserOrigin);

  assert.equal(
    await page.evaluate(
      () =>
        globalThis.getComputedStyle(globalThis.document.documentElement)
          .backgroundColor,
    ),
    backgrounds.light,
  );
  assert.equal(await page.locator('html').getAttribute('data-theme'), null);
  assert.equal(
    await page.locator('valstara-theme-toggle button').isDisabled(),
    true,
  );

  await context.close();
});
