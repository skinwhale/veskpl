import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';

import { landingCopy } from '../src/copy/landing.ts';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { signupCopy, signupFormCopy } from '../src/copy/signup.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import {
  entranceEnded,
  focusMotionIssues,
  readStateMotion,
  recordStateMotion,
  resumeStateMotion,
  transitionsEnded,
} from './helpers/motion.mjs';
import { renderLanding } from './helpers/landing-render.mjs';
import { checkRegionLayout } from '../scripts/design/layout-checks.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// The 17 signup form states (E11.5-11g) in the hero at 1440 × 900 and
// 390 × 844, with the giveaway open. Every box below is relative to the form,
// so the words above it move nothing, and is asserted with a 1px tolerance in
// both themes; a null is left to the page. Since the landing refresh
// (founder, 2026-12-03) the form opens with its field: no label or hint is
// drawn. The success and paused panels and the field error are centred, as
// the form is (E11.9-05). The suite also runs the layout checks on the hero in
// each kind of state at the widths between, 1024, 768 and 320.

const execFileAsync = promisify(execFile);
const browserContainer = `velskins-signup-states-playwright-${process.pid}`;
const appServerStartupTimeoutMilliseconds = 30_000;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const themes = ['light', 'dark'];
const viewports = {
  1440: { width: 1440, height: 900 },
  390: { width: 390, height: 844 },
};
const tolerance = 1;
const typed = 'alex.morgan@example.com';

// Each element the frames draw, as the page names it. A state draws exactly
// the keys its frame entry lists; every other key must not be displayed.
const selectors = {
  note: '#join [data-form-error], #join noscript > .signup-notice',
  noteIcon:
    '#join [data-form-error] .icon, #join noscript > .signup-notice .icon',
  noteText:
    '#join [data-form-error] > span, #join noscript > .signup-notice > span',
  input: '#signup-email',
  button: '#join [data-submit]',
  spinner: '#join [data-spinner]',
  error: '#signup-email-error',
  errorIcon: '#signup-email-error .icon',
  micro: '#join form > .signup-age',
  check: '.signup-turnstile[data-open] > *',
  consent: '#join label.signup-marketing',
  panel: '#join [data-success], .landing-paused',
  tile: '.signup-success__tile, .landing-paused__tile',
  tileIcon: '.signup-success__tile .icon, .landing-paused__tile .icon',
  heading: '#join [data-success] h2, .landing-paused h2',
  address: '#join [data-success-address]',
  addressIcon: '#join [data-success-address] .icon',
  body: '.signup-success__step, .landing-paused p',
  actionsRow: '.signup-success__actions',
  actions: '.signup-success__actions .button',
  actionIcon: '.signup-success__actions .button .icon',
  resent: '#join [data-resend-status]',
  resentIcon: '#join [data-resend-status] .icon',
};

// [x, y, width, height] relative to the form's top-left, per state. One
// founder decision overrides the frame (2026-10-29): the success panel's
// buttons are the secondary primitive as the component sheet draws it, 48px
// with 20px padding and 16/24 text from 48rem (the canvas page's bare .btn
// pads 24px). So at 1440 the actions and the icon in the second are read
// from the canvas rendered with that primitive, in the canvas's placement.
// Below 48rem the primitive is the drawn 44px, so 390 is the canvas's.
// E3-02 re-read the notice text, error icon, busy input, button and
// spinner, success heading, tile and tile icon, and resend button and icon
// on the approved fonts. It also re-read the success and paused heading, tile
// and tile-icon boxes with display tracking. All other boxes use the earlier reading.
const frames = {
  1440: {
    '01': {
      input: [[0, 0, 385, 48]],
      button: [[393, 0, 167, 48]],
      micro: [[0, 60, 560, 40]],
      consent: [[0, 116, 560, 40]],
    },
    '02': {
      input: [[0, 0, 385, 48]],
      button: [[393, 0, 167, 48]],
      micro: [[0, 60, 560, 40]],
      consent: [[0, 116, 560, 40]],
    },
    '03': {
      input: [[0, 0, 385, 48]],
      button: [[393, 0, 167, 48]],
      error: [[0, 56, 385, 20]],
      errorIcon: [[96.09375, 56, 20, 20]],
      micro: [[0, 88, 560, 40]],
      consent: [[0, 144, 560, 40]],
    },
    '04': {
      input: [[0, 0, 385, 48]],
      button: [[393, 0, 167, 48]],
      error: [[0, 56, 385, 20]],
      errorIcon: [[89.59375, 56, 20, 20]],
      micro: [[0, 88, 560, 40]],
      consent: [[0, 144, 560, 40]],
    },
    '05': {
      input: [[0, 0, 385, 48]],
      button: [[393, 0, 167, 48]],
      error: [[0, 56, 385, 20]],
      errorIcon: [[15.59375, 56, 20, 20]],
      micro: [[0, 88, 560, 40]],
      consent: [[0, 144, 560, 40]],
    },
    '06': {
      input: [[0, 0, 241.875, 48]],
      button: [[249.875, 0, 310.125, 48]],
      spinner: [[273.875, 16, 16, 16]],
      micro: [[0, 60, 560, 40]],
      consent: [[0, 116, 560, 40]],
    },
    '07': {
      input: [[0, 0, 277.1875, 48]],
      button: [[285.1875, 0, 274.8125, 48]],
      spinner: [[309.1875, 16, 16, 16]],
      micro: [[0, 60, 560, 40]],
      consent: [[0, 116, 560, 40]],
    },
    '08': {
      input: [[0, 0, 241.875, 48]],
      button: [[249.875, 0, 310.125, 48]],
      spinner: [[273.875, 16, 16, 16]],
      micro: [[0, 60, 560, 40]],
      check: [[130, 112, 300, 65]],
      consent: [[0, 193, 560, 40]],
    },
    '09': {
      note: [[0, 0, 560, 52]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 322, 20]],
      input: [[0, 68, 385, 48]],
      button: [[393, 68, 167, 48]],
      micro: [[0, 128, 560, 40]],
      consent: [[0, 184, 560, 40]],
    },
    10: {
      note: [[0, 0, 560, 72]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 496, 40]],
      input: [[0, 88, 385, 48]],
      button: [[393, 88, 167, 48]],
      micro: [[0, 148, 560, 40]],
      consent: [[0, 204, 560, 40]],
    },
    11: {
      note: [[0, 0, 560, 52]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 389, 20]],
      input: [[0, 68, 385, 48]],
      button: [[393, 68, 167, 48]],
      micro: [[0, 128, 560, 40]],
      consent: [[0, 184, 560, 40]],
    },
    12: {
      note: [[0, 0, 560, 52]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 280, 20]],
      input: [[0, 68, 385, 48]],
      button: [[393, 68, 167, 48]],
      micro: [[0, 128, 560, 40]],
      consent: [[0, 184, 560, 40]],
    },
    13: {
      panel: [[0, 0, 560, 329]],
      tile: [[153.296875, 32, 48, 48]],
      tileIcon: [[165.296875, 44, 24, 24]],
      heading: [[217.296875, 40, 189.40625, 32]],
      address: [[164, 104, 232, 36]],
      addressIcon: [[176, 114, 16, 16]],
      body: [[32, 152, 496, 48]],
      actionsRow: [[32, 224, 496, 73]],
      actions: [[173.5, 249, 213, 48]],
    },
    14: {
      panel: [[0, 0, 560, 329]],
      tile: [[153.296875, 32, 48, 48]],
      tileIcon: [[165.296875, 44, 24, 24]],
      heading: [[217.296875, 40, 189.40625, 32]],
      address: [[164, 104, 232, 36]],
      addressIcon: [[176, 114, 16, 16]],
      body: [[32, 152, 496, 48]],
      actionsRow: [[32, 224, 496, 73]],
      actions: [
        [66, 249, 213, 48],
        [288.5, 249, 205, 48],
      ],
      actionIcon: [[308.5, 265, 16, 16]],
    },
    15: {
      panel: [[0, 0, 560, 385]],
      tile: [[153.296875, 32, 48, 48]],
      tileIcon: [[165.296875, 44, 24, 24]],
      heading: [[217.296875, 40, 189.40625, 32]],
      address: [[164, 104, 232, 36]],
      addressIcon: [[176, 114, 16, 16]],
      body: [[32, 152, 496, 48]],
      actionsRow: [[32, 280, 496, 73]],
      actions: [
        [66, 305, 213, 48],
        [288.5, 305, 205, 48],
      ],
      actionIcon: [[308.5, 321, 16, 16]],
      resent: [[32, 216, 496, 40]],
      resentIcon: [[32, 218, 16, 16]],
    },
    16: {
      note: [[0, 0, 560, 52]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 469, 20]],
      input: [[0, 68, 385, 48]],
      button: [[393, 68, 167, 48]],
      micro: [[0, 128, 560, 40]],
      consent: [[0, 184, 560, 40]],
    },
    17: {
      panel: [[0, 0, 560, 172]],
      tile: [[141.890625, 32, 48, 48]],
      tileIcon: [[153.890625, 44, 24, 24]],
      heading: [[205.890625, 40, 212.203125, 32]],
      body: [[32, 92, 496, 48]],
    },
  },
  390: {
    '01': {
      input: [[0, 0, 342, 48]],
      button: [[0, 60, 342, 48]],
      micro: [[0, 120, 342, 52]],
      consent: [[0, 176, 342, 40]],
    },
    '02': {
      input: [[0, 0, 342, 48]],
      button: [[0, 60, 342, 48]],
      micro: [[0, 120, 342, 52]],
      consent: [[0, 176, 342, 40]],
    },
    '03': {
      input: [[0, 0, 342, 48]],
      button: [[0, 88, 342, 48]],
      error: [[0, 56, 342, 20]],
      errorIcon: [[74.5, 56, 20, 20]],
      micro: [[0, 148, 342, 52]],
      consent: [[0, 204, 342, 40]],
    },
    '04': {
      input: [[0, 0, 342, 48]],
      button: [[0, 88, 342, 48]],
      error: [[0, 56, 342, 20]],
      errorIcon: [[68, 56, 20, 20]],
      micro: [[0, 148, 342, 52]],
      consent: [[0, 204, 342, 40]],
    },
    '05': {
      input: [[0, 0, 342, 48]],
      button: [[0, 108, 342, 48]],
      error: [[0, 56, 342, 40]],
      errorIcon: [[0, 56, 20, 20]],
      micro: [[0, 168, 342, 52]],
      consent: [[0, 224, 342, 40]],
    },
    '06': {
      input: [[0, 0, 342, 48]],
      button: [[0, 60, 342, 48]],
      spinner: [[39.9375, 76, 16, 16]],
      micro: [[0, 120, 342, 52]],
      consent: [[0, 176, 342, 40]],
    },
    '07': {
      input: [[0, 0, 342, 48]],
      button: [[0, 60, 342, 48]],
      spinner: [[57.59375, 76, 16, 16]],
      micro: [[0, 120, 342, 52]],
      consent: [[0, 176, 342, 40]],
    },
    '08': {
      input: [[0, 0, 342, 48]],
      button: [[0, 60, 342, 48]],
      spinner: [[39.9375, 76, 16, 16]],
      micro: [[0, 120, 342, 52]],
      check: [[21, 172, 300, 65]],
      consent: [[0, 253, 342, 40]],
    },
    '09': {
      note: [[0, 0, 342, 72]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 278, 40]],
      input: [[0, 88, 342, 48]],
      button: [[0, 148, 342, 48]],
      micro: [[0, 208, 342, 52]],
      consent: [[0, 264, 342, 40]],
    },
    10: {
      note: [[0, 0, 342, 72]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 278, 40]],
      input: [[0, 88, 342, 48]],
      button: [[0, 148, 342, 48]],
      micro: [[0, 208, 342, 52]],
      consent: [[0, 264, 342, 40]],
    },
    11: {
      note: [[0, 0, 342, 72]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 278, 40]],
      input: [[0, 88, 342, 48]],
      button: [[0, 148, 342, 48]],
      micro: [[0, 208, 342, 52]],
      consent: [[0, 264, 342, 40]],
    },
    12: {
      note: [[0, 0, 342, 72]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 278, 40]],
      input: [[0, 88, 342, 48]],
      button: [[0, 148, 342, 48]],
      micro: [[0, 208, 342, 52]],
      consent: [[0, 264, 342, 40]],
    },
    13: {
      panel: [[0, 0, 342, 333]],
      tile: [[44.296875, 24, 48, 48]],
      tileIcon: [[56.296875, 36, 24, 24]],
      heading: [[108.296875, 32, 189.40625, 32]],
      address: [[55, 96, 232, 36]],
      addressIcon: [[67, 106, 16, 16]],
      body: [[24, 144, 294, 72]],
      actionsRow: [[24, 240, 294, 69]],
      actions: [[24, 265, 294, 44]],
    },
    14: {
      panel: [[0, 0, 342, 385]],
      tile: [[44.296875, 24, 48, 48]],
      tileIcon: [[56.296875, 36, 24, 24]],
      heading: [[108.296875, 32, 189.40625, 32]],
      address: [[55, 96, 232, 36]],
      addressIcon: [[67, 106, 16, 16]],
      body: [[24, 144, 294, 72]],
      actionsRow: [[24, 240, 294, 121]],
      actions: [
        [24, 265, 294, 44],
        [24, 317, 294, 44],
      ],
      actionIcon: [[97.5, 331, 16, 16]],
    },
    15: {
      panel: [[0, 0, 342, 441]],
      tile: [[44.296875, 24, 48, 48]],
      tileIcon: [[56.296875, 36, 24, 24]],
      heading: [[108.296875, 32, 189.40625, 32]],
      address: [[55, 96, 232, 36]],
      addressIcon: [[67, 106, 16, 16]],
      body: [[24, 144, 294, 72]],
      actionsRow: [[24, 296, 294, 121]],
      actions: [
        [24, 321, 294, 44],
        [24, 373, 294, 44],
      ],
      actionIcon: [[97.5, 387, 16, 16]],
      resent: [[24, 232, 294, 40]],
      resentIcon: [[24, 234, 16, 16]],
    },
    16: {
      note: [[0, 0, 342, 72]],
      noteIcon: [[16, 16, 20, 20]],
      noteText: [[48, 16, 278, 40]],
      input: [[0, 88, 342, 48]],
      button: [[0, 148, 342, 48]],
      micro: [[0, 208, 342, 52]],
      consent: [[0, 264, 342, 40]],
    },
    17: {
      panel: [[0, 0, 342, 180]],
      tile: [[32.890625, 24, 48, 48]],
      tileIcon: [[44.890625, 36, 24, 24]],
      heading: [[96.890625, 32, 212.203125, 32]],
      body: [[24, 84, 294, 72]],
    },
  },
};

// How each state is reached. `value` is typed before submitting; `respond`
// answers the signup request; `message` is the state's copy-layer string
// and `focus` where focus must land.
const states = {
  '01': { name: 'idle' },
  '02': { name: 'focused', focusOnly: 'alex.morgan@exa' },
  '03': {
    name: 'inline error, empty',
    value: '',
    message: signupFormCopy.emailRequired,
    field: true,
    focus: '#signup-email',
  },
  '04': {
    name: 'inline error, invalid',
    value: 'alex.morgan@example',
    respond: [400, 'invalid_email', signupCopy.invalidEmail],
    message: signupCopy.invalidEmail,
    field: true,
    focus: '#signup-email',
  },
  '05': {
    name: 'blocked domain',
    value: 'alex@throwaway.example',
    respond: [400, 'blocked_domain', signupCopy.blockedDomain],
    message: signupCopy.blockedDomain,
    field: true,
    focus: '#signup-email',
  },
  '06': {
    name: 'security check in progress',
    turnstile: 'pending',
    label: signupFormCopy.challengePending,
    spinner: true,
  },
  '07': {
    name: 'submitting',
    respond: 'hold',
    label: signupFormCopy.submitting,
    spinner: true,
  },
  '08': {
    name: 'security check visible',
    turnstile: 'interactive',
    label: signupFormCopy.challengePending,
  },
  '09': {
    name: 'check failed',
    respond: [400, 'challenge_failed', signupCopy.challengeFailed],
    message: signupCopy.challengeFailed,
    focus: '#join [data-form-error]',
  },
  10: {
    name: 'network error',
    respond: 'abort',
    message: signupFormCopy.connection,
    focus: '#join [data-form-error]',
  },
  11: {
    name: 'unavailable',
    respond: [503, 'unavailable', signupCopy.unavailable],
    message: signupCopy.unavailable,
    focus: '#join [data-form-error]',
  },
  // The wait comes from the server: the route builds it from Retry-After.
  12: {
    name: 'rate limited',
    respond: [429, 'rate_limited', signupCopy.rateLimitedWait(5)],
    message: signupCopy.rateLimitedWait(5),
    focus: '#join [data-form-error]',
  },
  13: { name: 'success, first 60 seconds', success: true },
  14: { name: 'success, after 60 seconds', success: true, resend: true },
  15: {
    name: 'success, re-sent',
    success: true,
    resend: true,
    resent: true,
  },
  16: { name: 'JavaScript disabled', javaScriptEnabled: false },
  17: { name: 'signups paused', paused: true },
};

let app;
let browser;
let browserOrigin;
let hostOrigin;
let browserServer;
let browserServerError;
let giveawayOpenPage;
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
      `Signup states browser could not reach the app server. ${String(lastError)}\n${app.output() || '(no server output)'}`,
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
  [giveawayOpenPage, signupsPausedPage] = [
    (await renderLanding({ flags: [{ key: 'giveaway.open', enabled: true }] }))
      .body,
    (
      await renderLanding({
        flags: [{ key: 'signup.enabled', enabled: false }],
      })
    ).body,
  ];
  app = await startAppServer({
    label: 'Signup states test',
    env: () => ({
      ADMIN_CREDENTIAL: 'signup-states-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:55432/unused-states',
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'signup-states-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'signup-states-referral-secret',
      RESEND_API_KEY: 'signup-states-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'signup-states-turnstile-secret',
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

// A Turnstile stand-in: `success` resolves at once (and with a fresh token
// on reset), `pending` never resolves, and `interactive` opens the
// widget at the size asked for, as Cloudflare does when it needs the visitor, and waits.
function installTurnstile(mode) {
  globalThis.turnstile = {
    render(element, options) {
      globalThis.testTurnstileOptions = options;
      if (mode === 'success') {
        globalThis.setTimeout(() => options.callback('states-token'), 0);
      } else if (mode === 'interactive') {
        globalThis.setTimeout(() => {
          options['before-interactive-callback']();
          const widget = globalThis.document.createElement('div');
          // Cloudflare's sizes: normal 300 × 65, compact 150 × 140.
          const compact = options.size === 'compact';
          widget.style.width = compact ? '150px' : '300px';
          widget.style.height = compact ? '140px' : '65px';
          element.append(widget);
        }, 0);
      }
      return 'states-widget';
    },
    reset() {
      if (mode === 'success')
        globalThis.setTimeout(
          () => globalThis.testTurnstileOptions.callback('states-token-fresh'),
          0,
        );
    },
  };
}

// The resend control appears after 60 seconds; the stand-in clock runs that
// one timer in 100ms so the after-60-seconds states can be reached.
function accelerateResend() {
  const original = globalThis.setTimeout.bind(globalThis);
  globalThis.setTimeout = (callback, delay, ...args) =>
    original(callback, delay === 60_000 ? 100 : delay, ...args);
}

// Opens a landing variant's HTML at the app origin, with its same-origin
// requests answered from the running app server.
async function openPage({
  html,
  viewport,
  colorScheme = 'light',
  reducedMotion = 'no-preference',
  javaScriptEnabled = true,
  forcedColors = 'none',
  turnstile = 'success',
  resendSoon = false,
  island = html !== signupsPausedPage,
}) {
  const context = await browser.newContext({
    viewport,
    colorScheme,
    reducedMotion,
    javaScriptEnabled,
    forcedColors,
  });
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  if (javaScriptEnabled) {
    await context.addInitScript(installTurnstile, turnstile);
    if (resendSoon) await context.addInitScript(accelerateResend);
  }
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
  await page.goto(browserOrigin);
  await page.evaluate(() => globalThis.document.fonts.ready);
  // The boxes are read at rest, after the hero entrance (E11.5-11l).
  await entranceEnded(page);
  if (javaScriptEnabled && island) {
    await page.evaluate(() =>
      globalThis.customElements.whenDefined('valstara-signup-form'),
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

// Drives a fresh page into the state.
async function reach(page, state) {
  if (state.focusOnly !== undefined) {
    await page.locator('#signup-email').focus();
    await page.keyboard.type(state.focusOnly);
    return;
  }
  if (state.paused || state.javaScriptEnabled === false) return;
  if (state.value === undefined && state.respond === undefined) {
    if (state.turnstile === undefined && !state.success) return;
  }
  await page.route('**/api/signup', (route) => {
    const respond = state.respond;
    if (respond === 'hold') return undefined;
    if (respond === 'abort') return route.abort('internetdisconnected');
    if (Array.isArray(respond)) {
      const [status, code, message] = respond;
      return json(route, status, { error: { code, message } });
    }
    return json(route, 200, { status: 'pending', message: signupCopy.pending });
  });
  await page.route('**/api/resend-verification', (route) =>
    json(route, 200, {
      status: 'pending',
      message: resendVerificationCopy.accepted,
    }),
  );
  await page.locator('#signup-email').fill(state.value ?? typed);
  await page.locator('#join [data-submit]').click();
  if (state.message !== undefined) {
    await page.waitForSelector(
      state.field
        ? '#signup-email-error:visible'
        : '#join [data-form-error]:visible',
    );
  } else if (state.label !== undefined) {
    await page.waitForFunction(
      (label) =>
        globalThis.document.querySelector('#join [data-submit-label]')
          ?.textContent === label,
      state.label,
    );
    if (state.turnstile === 'interactive')
      await page.waitForSelector('.signup-turnstile[data-open] > *');
  } else if (state.success) {
    await page.waitForSelector('#join [data-success]:visible');
    if (state.resend) await page.waitForSelector('#join [data-resend]:visible');
    if (state.resent) {
      await page.locator('#join [data-resend]').click();
      await page.waitForSelector('#join [data-resend-status]:visible');
    }
  }
}

// Lets every state-change transition finish, so colours read at rest, and
// holds the spinner at its first frame, so its box is the drawn 16px square
// rather than the bounds of a turned one.
// E11.5-11m setup change (founder-authorised 2026-11-07), no assertion
// value changed: a transition the pointer cancels (state 15's re-sent line
// now moves the actions out from under it, as the canvas draws) is replaced
// by a new one, so the wait runs until none is left, bounded at ten rounds,
// rather than failing on the cancelled one.
function settle(page) {
  return page.evaluate(async () => {
    for (let round = 0; round < 10; round += 1) {
      const running = globalThis.document
        .getAnimations()
        .filter((animation) => animation instanceof globalThis.CSSTransition);
      if (running.length === 0) break;
      await Promise.allSettled(running.map((animation) => animation.finished));
    }
    // Only time-based animations take a time value; the catalogue's
    // scroll-driven reveals (E11.5-11n) do not, and none is in the form.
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
// top-left of the form, or of the paused panel in its place.
function measure(page) {
  return page.evaluate((entries) => {
    const { document } = globalThis;
    const base = document
      .querySelector('#join :is(valstara-signup-form, .landing-paused)')
      .getBoundingClientRect();
    const boxes = {};
    for (const [key, selector] of Object.entries(entries)) {
      boxes[key] = [...document.querySelectorAll(selector)]
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return [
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
    const shadow = (value) => {
      probe.style.boxShadow = value;
      return getComputedStyle(probe).boxShadow;
    };
    const tokens = {
      ink: colour('bone-50'),
      ash300: colour('ash-300'),
      wash: colour('bone-50-alpha-06'),
      line: colour('ink-600'),
      paper: colour('ink-900'),
      well: colour('ink-900'),
      successIcon: colour('teal-400'),
      surface: colour('ink-800'),
      buttonTone: colour('button-tone'),
      coral: colour('crimson-rose-400'),
      coralTint: colour('bone-50-alpha-16'),
      error: colour('rose-400'),
      errorText: colour('bone-50'),
      // E11.5-11j, rule-7 rewrite: the library's panels are E2, not E1.
      panel: shadow('var(--shadow-2)'),
      ring: shadow('var(--ring-focus)'),
      insetLine: shadow('var(--inset-line)'),
      insetError: shadow('var(--inset-error)'),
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
        family: css.fontFamily,
        letterSpacing: css.letterSpacing,
        color: css.color,
        background: css.backgroundColor,
        shadow: css.boxShadow,
        radius: css.borderTopLeftRadius,
        border: `${css.borderTopWidth} ${css.borderTopStyle} ${css.borderTopColor}`,
        borders: [
          css.borderTopColor,
          css.borderRightColor,
          css.borderBottomColor,
          css.borderLeftColor,
        ],
        borderWidths: [
          css.borderTopWidth,
          css.borderRightWidth,
          css.borderBottomWidth,
          css.borderLeftWidth,
        ],
        padding: css.paddingLeft,
        textAlign: css.textAlign,
        alignItems: css.alignItems,
        justifyContent: css.justifyContent,
        role: element.getAttribute('role'),
      };
    };
    return Object.fromEntries(
      Object.entries(entries).map(([key, selector]) => [key, read(selector)]),
    );
  }, selectors);
}

function text(page, selector) {
  return page.evaluate(
    (target) =>
      [...globalThis.document.querySelectorAll(target)]
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => element.textContent),
    selector,
  );
}

// The drawn styles and copy that the boxes cannot show.
async function assertDrawn(page, number, state, where, width) {
  const tokens = await resolveTokens(page);
  const css = await styles(page);
  const error = state.message !== undefined && !state.field;

  if (error) {
    assert.deepEqual(await text(page, selectors.note), [state.message], where);
    assert.equal(css.note.role, 'alert', where);
    // E11.5-11j, rule-7 rewrite: the library's 1.5px inset rule, not a 2px
    // border (ChangeLog "Notices · error rule").
    assert.deepEqual(css.note.borderWidths, Array(4).fill('0px'), where);
    assert.equal(css.note.shadow, tokens.insetError, where);
    assert.equal(css.note.padding, '16px', where);
    assert.equal(css.note.radius, '8px', where);
    assert.equal(css.note.background, tokens.surface, where);
    assert.equal(css.note.font, '14px/20px 500', where);
    assert.equal(css.note.color, tokens.ink, where);
    assert.equal(css.noteIcon.color, tokens.error, where);
  }
  if (state.javaScriptEnabled === false) {
    assert.deepEqual(
      await text(page, selectors.note),
      [signupFormCopy.javaScriptRequired],
      where,
    );
    // E11.5-11j, rule-7 rewrite: the library's info notice, a quiet wash with
    // no edge and an ink-600 icon (Components.dc.html, Hero.dc.html).
    assert.deepEqual(css.note.borderWidths, Array(4).fill('0px'), where);
    assert.equal(css.note.shadow, 'none', where);
    assert.equal(css.note.padding, '16px', where);
    assert.equal(css.note.radius, '8px', where);
    assert.equal(css.note.background, tokens.wash, where);
    assert.equal(css.note.font, '14px/20px 500', where);
    assert.equal(css.note.color, tokens.ink, where);
    assert.equal(css.noteIcon.color, tokens.ash300, where);
    assert.equal(
      await page.locator('#join noscript > .signup-notice .icon--info').count(),
      1,
      where,
    );
  }
  if (state.field) {
    assert.deepEqual(await text(page, selectors.error), [state.message], where);
    assert.equal(css.error.font, '14px/20px 600', where);
    assert.equal(css.error.color, tokens.errorText, where);
    // E11.9-05 named rewrite: centred under the field, as the hero form's
    // label, hint and microline are.
    assert.equal(css.error.justifyContent, 'center', where);
    assert.equal(css.error.textAlign, 'center', where);
    assert.equal(css.errorIcon.color, tokens.error, where);
    assert.equal(css.input.border, `2px solid ${tokens.error}`, where);
    const input = page.locator('#signup-email');
    assert.equal(await input.getAttribute('aria-invalid'), 'true', where);
    assert.match(
      await input.getAttribute('aria-describedby'),
      /\bsignup-email-error\b/u,
      where,
    );
  }
  if (number === '02') {
    assert.equal(css.input.border, `1px solid ${tokens.coral}`, where);
    assert.equal(css.input.shadow, tokens.ring, where);
  }
  if (state.label !== undefined) {
    const button = page.locator('#join [data-submit]');
    assert.equal(await button.isDisabled(), true, where);
    assert.equal(await button.textContent(), state.label, where);
    assert.equal(css.button.background, tokens.coralTint, where);
    assert.equal(css.button.color, tokens.ash300, where);
    assert.equal(css.button.shadow, 'none', where);
  }
  if (state.spinner) {
    // E11.5-11j, rule-7 rewrite: the library's spinner is a ring in the label's
    // colour with a clear segment, not ink-300 with an ink top.
    assert.deepEqual(
      css.spinner.borders,
      [tokens.ash300, 'rgba(0, 0, 0, 0)', tokens.ash300, tokens.ash300],
      where,
    );
    assert.deepEqual(css.spinner.borderWidths, Array(4).fill('2px'), where);
    assert.equal(css.spinner.radius, '999px', where);
  }
  if (state.focus !== undefined) {
    assert.equal(
      await page.evaluate(
        (target) =>
          globalThis.document.activeElement ===
          globalThis.document.querySelector(target),
        state.focus,
      ),
      true,
      `${where}: focus moves to ${state.focus}`,
    );
  }
  if (state.success || state.paused) {
    assert.equal(css.panel.role, 'status', where);
    assert.equal(css.panel.background, tokens.surface, where);
    assert.equal(css.panel.shadow, tokens.panel, where);
    assert.equal(css.panel.radius, '12px', where);
    // E11.9-05 named rewrite: the panel is centred, as the hero's form is:
    // every row centred on the panel and every line of its text centred.
    assert.equal(css.panel.alignItems, 'center', where);
    assert.equal(css.panel.textAlign, 'center', where);
    // E11.5-11j, rule-7 rewrite: the paused tile is the library's neutral tile.
    assert.equal(
      css.tile.background,
      state.paused ? tokens.wash : tokens.coralTint,
      where,
    );
    assert.equal(css.tile.radius, '8px', where);
    assert.equal(css.tileIcon.color, tokens.ink, where);
    assert.equal(css.heading.font, '24px/32px 600', where);
    assert.equal(css.heading.letterSpacing, '-0.6px', where);
    assert.equal(css.body.font, '16px/24px 400', where);
    assert.equal(css.body.color, tokens.ash300, where);
    const icon = state.paused ? '.icon--pause' : '.icon--mail';
    assert.equal(
      await page
        .locator(
          `#join ${selectors.tile.split(', ')[0]} ${icon}, .landing-paused__tile ${icon}`,
        )
        .count(),
      1,
      where,
    );
    // Never a position, count or rank: no digit but the visitor's own input.
    const panelText = (await text(page, selectors.panel))[0];
    assert.doesNotMatch(panelText.replace(typed, ''), /\d/u, where);
  }
  if (state.paused) {
    assert.deepEqual(
      await text(page, selectors.heading),
      [landingCopy.paused.heading],
      where,
    );
    assert.deepEqual(
      await text(page, selectors.body),
      [landingCopy.paused.body],
      where,
    );
  }
  if (state.success) {
    assert.deepEqual(
      await text(page, selectors.heading),
      [signupFormCopy.successHeading],
      where,
    );
    assert.deepEqual(await text(page, selectors.address), [typed], where);
    assert.deepEqual(
      await text(page, selectors.body),
      [signupFormCopy.successStep],
      where,
    );
    assert.deepEqual(
      (await text(page, selectors.actions)).map((label) => label.trim()),
      [
        signupFormCopy.differentAddress,
        ...(state.resend ? [signupFormCopy.resendLink] : []),
      ],
      where,
    );
    assert.equal(css.address.font, '14px/20px 400', where);
    assert.match(css.address.family, /^"IBM Plex Mono"/u, where);
    // E11.5-11m, rule-7 rewrite: the echo is on the well (paper in light,
    // midnight-deep in dark, Hero.dc.html), with an ink-600 mail icon.
    assert.equal(css.address.background, tokens.well, where);
    assert.equal(css.address.color, tokens.ink, where);
    assert.equal(css.addressIcon.color, tokens.ash300, where);
    assert.equal(
      await page.locator('#join [data-success-address] .icon--mail').count(),
      1,
      where,
    );
    // The actions sit over a 1px line.
    assert.equal(css.actionsRow.border, `1px solid ${tokens.line}`, where);
    assert.equal(css.address.shadow, tokens.insetLine, where);
    assert.equal(css.address.radius, '8px', where);
    // The secondary primitive: 16/24 and 20px padding from 48rem, 14/20
    // and 16px padding below (founder-authorised 2026-10-29).
    assert.equal(
      css.actions.font,
      width >= 768 ? '16px/24px 600' : '14px/20px 600',
      where,
    );
    assert.equal(css.actions.padding, width >= 768 ? '20px' : '16px', where);
    assert.equal(css.actions.background, tokens.buttonTone, where);
    if (state.resend)
      assert.equal(
        await page.locator('#join [data-resend] .icon--refresh').count(),
        1,
        where,
      );
    if (state.resent) {
      assert.deepEqual(
        await text(page, selectors.resent),
        [resendVerificationCopy.accepted],
        where,
      );
      assert.equal(css.resent.font, '14px/20px 400', where);
      assert.equal(css.resent.color, tokens.ash300, where);
      // E11.5-11m named rewrite (founder-authorised 2026-11-07): the canvas's
      // check-circle, not check (Hero.dc.html), in --teal-400.
      assert.equal(
        await page
          .locator('#join [data-resend-status] .icon--check-circle')
          .count(),
        1,
        where,
      );
      assert.equal(css.resentIcon.color, tokens.successIcon, where);
    }
  }
}

for (const [number, state] of Object.entries(states)) {
  test(`state ${number}, ${state.name}, renders as drawn at 1440 × 900 and 390 × 844, in both themes`, async () => {
    for (const colorScheme of themes) {
      for (const [width, viewport] of Object.entries(viewports)) {
        const where = `state ${number} at ${width}, ${colorScheme}`;
        const { context, page } = await openPage({
          html: state.paused ? signupsPausedPage : giveawayOpenPage,
          viewport,
          colorScheme,
          javaScriptEnabled: state.javaScriptEnabled ?? true,
          turnstile: state.turnstile ?? 'success',
          resendSoon: state.resend === true,
        });
        try {
          await reach(page, state);
          // The resend click can leave another action hovered after reflow.
          if (state.resent) await page.mouse.move(0, 0);
          await settle(page);
          const boxes = await measure(page);
          const frame = frames[width][number];
          for (const key of Object.keys(selectors)) {
            const expected = frame[key] ?? [];
            assert.equal(
              boxes[key].length,
              expected.length,
              `${where}: ${key} count`,
            );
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
          await assertDrawn(page, number, state, where, Number(width));
        } finally {
          await context.close();
        }
      }
    }
  });
}

// E11.9-05: every kind of state renders to the epic's rules at the widths
// between the drawn ones too. The field error, the in-flight label, the open
// widget, the form notice, both success panels, the no-JavaScript notice and
// the paused panel each pass the layout checks within the hero, and the
// panel's rows and the field error stay centred, in both themes.
const betweenViewports = [
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 320, height: 568 },
];

function centring(page) {
  return page.evaluate(() => {
    const { document } = globalThis;
    const shown = (selector) =>
      [...document.querySelectorAll(selector)].filter(
        (element) => element.getClientRects().length > 0,
      );
    const middle = (rect) => rect.left + rect.width / 2;
    const offsets = [];
    const [panel] = shown('#join [data-success], .landing-paused');
    if (panel !== undefined) {
      const style = globalThis.getComputedStyle(panel);
      const left =
        panel.getBoundingClientRect().left +
        Number.parseFloat(style.paddingLeft);
      const right =
        panel.getBoundingClientRect().right -
        Number.parseFloat(style.paddingRight);
      const centre = (left + right) / 2;
      for (const row of [...panel.children].filter(
        (element) => element.getClientRects().length > 0,
      )) {
        // A row's own content, not its box: a full-width row centres its
        // text, so its children (or its text) must sit on the centre.
        const range = document.createRange();
        range.selectNodeContents(row);
        offsets.push([
          row.className || row.tagName,
          middle(range.getBoundingClientRect()) - centre,
        ]);
      }
    }
    const [error] = shown('#signup-email-error');
    if (error !== undefined) {
      const range = document.createRange();
      range.selectNodeContents(error);
      offsets.push([
        'field error',
        middle(range.getBoundingClientRect()) -
          middle(
            document.querySelector('#signup-email').getBoundingClientRect(),
          ),
      ]);
    }
    return offsets;
  });
}

test('every kind of state passes the layout checks within the hero at 1024, 768 and 320, centred, in both themes', async () => {
  for (const number of ['03', '07', '08', '09', '13', '15', '16', '17']) {
    const state = states[number];
    for (const colorScheme of themes) {
      for (const viewport of betweenViewports) {
        const where = `state ${number} at ${viewport.width}, ${colorScheme}`;
        const { context, page } = await openPage({
          html: state.paused ? signupsPausedPage : giveawayOpenPage,
          viewport,
          colorScheme,
          javaScriptEnabled: state.javaScriptEnabled ?? true,
          turnstile: state.turnstile ?? 'success',
          resendSoon: state.resend === true,
        });
        try {
          await reach(page, state);
          if (state.resent) await page.mouse.move(0, 0);
          await settle(page);
          assert.deepEqual(
            await checkRegionLayout(page, ['#join']),
            [],
            `${where}: layout checks`,
          );
          const offsets = await centring(page);
          if (state.success || state.paused || state.field)
            assert.ok(offsets.length > 0, `${where}: centred rows measured`);
          for (const [row, offset] of offsets)
            assert.ok(
              Math.abs(offset) <= tolerance,
              `${where}: ${row} is ${offset}px off centre`,
            );
        } finally {
          await context.close();
        }
      }
    }
  }
});

// E11.5-11l: the hero entrance runs once per page load. A form shown again
// by "Use a different address" stays at rest instead of entering again.
test('after a signup, "Use a different address" shows the form at rest, with no second entrance', async () => {
  for (const width of [1440, 390]) {
    const { context, page } = await openPage({
      html: giveawayOpenPage,
      viewport: viewports[width],
    });
    try {
      await reach(page, states[13]);
      await page.locator('#join [data-different-address]').click();
      await page.waitForSelector('#join valstara-signup-form form:visible');
      const form = await page.evaluate(() => {
        const element = globalThis.document.querySelector(
          '#join valstara-signup-form form',
        );
        const island = element.closest('#join valstara-signup-form');
        return {
          entering: island.querySelectorAll('[data-enter]').length,
          own: element.hasAttribute('data-enter'),
          animations: [...island.querySelectorAll('*')].flatMap((node) =>
            node
              .getAnimations()
              .filter(
                (animation) =>
                  animation instanceof globalThis.CSSAnimation &&
                  animation.animationName.startsWith('motion-enter'),
              ),
          ).length,
          translate: globalThis.getComputedStyle(element).translate,
        };
      });
      assert.deepEqual(
        form,
        { entering: 0, own: false, animations: 0, translate: 'none' },
        `${width}px`,
      );
    } finally {
      await context.close();
    }
  }
});

// E11.5-11m: the state motion. Each entrance or exit is a CSS transition of
// exactly its stated property, duration and start value, focus lands where
// E11.5-11g says both as the transition starts and once it has ended, and
// nothing focused is ever left mid-motion. The durations are the tokens.
const fast = 150;
const base = 200;

// The transitions a note shows on one target, as [property, duration, from,
// to], sorted.
function on(note, target) {
  return note.transitions
    .filter((entry) => entry.target === target)
    .map((entry) => [entry.property, entry.duration, entry.from, entry.to])
    .sort();
}

function note(notes, event, target) {
  const found = notes.find(
    (entry) => entry.event === event && entry.target === target,
  );
  assert.ok(found, `a ${event} change on ${target}`);
  return found;
}

// The page at rest: nothing transitions and the element is opaque, unmoved.
async function atRest(page, selector) {
  return page.locator(selector).evaluate((element) => {
    const style = globalThis.getComputedStyle(element);
    return {
      opacity: style.opacity,
      translate: style.translate,
      scale: style.scale,
    };
  });
}

const rest = { opacity: '1', translate: 'none', scale: 'none' };

test('form to success and back: the form fades out, the panel enters, and focus lands as E11.5-11g says', async () => {
  for (const width of [1440, 390]) {
    const where = `${width}px`;
    const { context, page } = await openPage({
      html: giveawayOpenPage,
      viewport: viewports[width],
    });
    try {
      await recordStateMotion(page);
      const announcers = await page
        .locator(
          '#join valstara-signup-form [role="status"], #join valstara-signup-form [role="alert"], #join valstara-signup-form [aria-live]',
        )
        .count();
      await reach(page, states[13]);
      // Focus is on the panel as it enters, and the E11.5-11i guard accepts
      // the entering panel: its transitions end within --duration-base.
      assert.deepEqual(await focusMotionIssues(page), [], where);
      await transitionsEnded(page);
      let notes = await readStateMotion(page);
      const leaving = note(notes, 'leaving', 'form');
      assert.deepEqual(
        on(leaving, 'form'),
        [['opacity', fast, '1', '0']],
        `${where}: the form fades out over --duration-fast`,
      );
      const shown = note(notes, 'shown', '[data-success]');
      assert.ok(
        shown.t - leaving.t >= fast - 20,
        `${where}: the panel enters after the form has faded (${shown.t - leaving.t}ms)`,
      );
      assert.deepEqual(
        on(shown, '[data-success]'),
        [
          ['opacity', base, '0', '1'],
          ['translate', base, '0px 12px', 'none'],
        ],
        `${where}: the panel fades in and rises by --enter-distance`,
      );
      assert.deepEqual(
        on(shown, 'span.signup-success__tile'),
        [['scale', base, '0.9', 'none']],
        `${where}: the tile scales up from --enter-scale`,
      );
      assert.equal(shown.focus, '[data-success]', `${where}: focus on entry`);
      assert.equal(
        await page.evaluate(() =>
          globalThis.document.activeElement?.hasAttribute('data-success'),
        ),
        true,
        `${where}: focus after the transition`,
      );
      assert.deepEqual(await atRest(page, '#join [data-success]'), rest, where);
      assert.deepEqual(
        await atRest(page, '#join .signup-success__tile'),
        rest,
        where,
      );
      // It announces nothing extra: the island's live regions are the same.
      assert.equal(
        await page
          .locator(
            '#join valstara-signup-form [role="status"], #join valstara-signup-form [role="alert"], #join valstara-signup-form [aria-live]',
          )
          .count(),
        announcers,
        `${where}: no live region added`,
      );

      // "Use a different address" reverses the sequence.
      await page.evaluate(() => {
        globalThis.stateMotion.length = 0;
      });
      await page.locator('#join [data-different-address]').click();
      await page
        .locator('#join form')
        .waitFor({ state: 'visible', timeout: 2_000 });
      assert.deepEqual(await focusMotionIssues(page), [], where);
      await transitionsEnded(page);
      notes = await readStateMotion(page);
      const exit = note(notes, 'leaving', '[data-success]');
      assert.deepEqual(
        on(exit, '[data-success]'),
        [
          ['opacity', base, '1', '0'],
          ['translate', base, 'none', '0px 12px'],
        ],
        `${where}: the panel fades out and sinks`,
      );
      assert.deepEqual(
        on(exit, 'span.signup-success__tile'),
        [['scale', base, 'none', '0.9']],
        `${where}: the tile shrinks back`,
      );
      const back = note(notes, 'returning', 'form');
      assert.ok(
        back.t - exit.t >= base - 20,
        `${where}: the form returns after the panel has left (${back.t - exit.t}ms)`,
      );
      assert.deepEqual(
        on(back, 'form'),
        [['opacity', fast, '0', '1']],
        `${where}: the form fades back in over --duration-fast`,
      );
      assert.equal(back.focus, '#signup-email', `${where}: focus on return`);
      assert.equal(
        await page.evaluate(() => globalThis.document.activeElement?.id),
        'signup-email',
        `${where}: focus after the transition`,
      );
      assert.deepEqual(
        await atRest(page, '#join valstara-signup-form form'),
        rest,
      );
    } finally {
      await context.close();
    }
  }
});

test('notices and field errors enter as the E11.5-11j field error does, with focus where E11.5-11g says', async () => {
  for (const [number, target, focus] of [
    ['03', '#signup-email-error', '#signup-email'],
    ['05', '#signup-email-error', '#signup-email'],
    ['09', '[data-form-error]', '[data-form-error]'],
    [12, '[data-form-error]', '[data-form-error]'],
  ]) {
    const where = `state ${number}`;
    const { context, page } = await openPage({
      html: giveawayOpenPage,
      viewport: viewports[1440],
    });
    try {
      await recordStateMotion(page);
      await reach(page, states[number]);
      assert.deepEqual(await focusMotionIssues(page), [], where);
      await transitionsEnded(page);
      const shown = note(await readStateMotion(page), 'shown', target);
      assert.deepEqual(
        on(shown, target),
        [
          ['opacity', fast, '0', '1'],
          ['translate', fast, '0px 4px', 'none'],
        ],
        `${where}: fades in and rises from --error-rise, nothing shakes`,
      );
      assert.equal(shown.focus, focus, `${where}: focus as it enters`);
      assert.equal(
        await page.evaluate(
          (selector) =>
            globalThis.document.activeElement ===
            globalThis.document.querySelector(selector),
          `#join ${focus}`,
        ),
        true,
        `${where}: focus after the transition`,
      );
      assert.deepEqual(await atRest(page, `#join ${target}`), rest, where);
    } finally {
      await context.close();
    }
  }
});

test('the resend control and the re-sent line fade in over --duration-base', async () => {
  const { context, page } = await openPage({
    html: giveawayOpenPage,
    viewport: viewports[390],
    resendSoon: true,
  });
  try {
    await recordStateMotion(page);
    await reach(page, states[15]);
    await transitionsEnded(page);
    const notes = await readStateMotion(page);
    assert.deepEqual(
      on(note(notes, 'shown', '[data-resend]'), '[data-resend]').filter(
        ([property]) => property === 'opacity',
      ),
      [['opacity', base, '0', '1']],
    );
    assert.deepEqual(
      on(note(notes, 'shown', '[data-resend-status]'), '[data-resend-status]'),
      [['opacity', base, '0', '1']],
    );
    assert.deepEqual(await atRest(page, '#join [data-resend]'), rest);
    assert.deepEqual(await atRest(page, '#join [data-resend-status]'), rest);
  } finally {
    await context.close();
  }
});

test('the in-flight button cross-fades its label and its name is only ever the current label', async () => {
  const { context, page } = await openPage({
    html: giveawayOpenPage,
    viewport: viewports[1440],
    turnstile: 'pending',
  });
  try {
    await recordStateMotion(page, { pauseOn: 'label' });
    await page.locator('#signup-email').fill(typed);
    await page.locator('#join [data-submit]').click();
    await page.waitForFunction(() =>
      globalThis.stateMotion.some((entry) => entry.event === 'label'),
    );
    const change = note(await readStateMotion(page), 'label', '[data-submit]');
    assert.deepEqual(
      on(change, '[data-submit]::after'),
      [['opacity', fast, '1', '0']],
      'the old label fades out',
    );
    assert.deepEqual(
      on(change, 'label'),
      [['opacity', fast, '0', '1']],
      'the new label fades in',
    );
    // Paused mid-fade: the old label is drawn, but neither the button's text
    // nor its accessible name carries it.
    const button = page.locator('#join [data-submit]');
    assert.equal(
      await button.evaluate(
        (element) => globalThis.getComputedStyle(element, '::after').content,
      ),
      `"${landingCopy.form.submit}" / ""`,
    );
    assert.equal(await button.textContent(), signupFormCopy.challengePending);
    assert.equal(
      await page
        .getByRole('button', {
          name: signupFormCopy.challengePending,
          exact: true,
        })
        .count(),
      1,
    );
    await resumeStateMotion(page);
    await transitionsEnded(page);
    await page.waitForFunction(
      () =>
        !globalThis.document
          .querySelector('#join [data-submit]')
          .hasAttribute('data-previous-label'),
    );
    assert.equal(
      await button.evaluate(
        (element) => globalThis.getComputedStyle(element, '::after').content,
      ),
      'none',
      'the old label is gone once the fade ends',
    );
  } finally {
    await context.close();
  }
});

test('with reduced motion the states swap at once: no transition runs and focus lands as before', async () => {
  for (const width of [1440, 390]) {
    const where = `${width}px`;
    const { context, page } = await openPage({
      html: giveawayOpenPage,
      viewport: viewports[width],
      reducedMotion: 'reduce',
      resendSoon: true,
    });
    try {
      await recordStateMotion(page);
      await reach(page, states['09']);
      await reach(page, states[15]);
      const notes = await readStateMotion(page);
      assert.ok(notes.length > 0, where);
      for (const entry of notes)
        assert.deepEqual(
          entry.transitions,
          [],
          `${where}: ${entry.event} ${entry.target}`,
        );
      // The form leaves and the panel shows in the same task.
      const leaving = note(notes, 'leaving', 'form');
      const shown = note(notes, 'shown', '[data-success]');
      assert.equal(shown.t, leaving.t, `${where}: no wait before the panel`);
      assert.equal(shown.focus, '[data-success]', where);
      // "Use a different address" brings the form back in the same task.
      assert.deepEqual(
        await page.evaluate(() => {
          const { document } = globalThis;
          document.querySelector('#join [data-different-address]').click();
          return {
            form: !document.querySelector('#join valstara-signup-form form')
              .hidden,
            panel: document.querySelector('#join [data-success]').hidden,
            focus: document.activeElement?.id,
            running: document.getAnimations().length,
          };
        }),
        { form: true, panel: true, focus: 'signup-email', running: 0 },
        where,
      );
    } finally {
      await context.close();
    }
  }
});

// E11.5-11j: the notices' edges are box shadows, which forced-colours mode
// removes, so an outline is the only edge they have there.
test('a signup notice keeps a visible edge in forced-colours mode', async () => {
  const viewport = viewports[390];
  const notices = [
    ['#join [data-form-error]', giveawayOpenPage, true],
    [
      '#join [data-noscript] .signup-notice',
      await noScriptSnapshot(viewport, 'light'),
      false,
    ],
  ];
  for (const [selector, html, island] of notices) {
    const { context, page } = await openPage({
      html,
      viewport,
      island,
      forcedColors: 'active',
    });
    try {
      if (island) await reach(page, states['09']);
      assert.deepEqual(
        await page.locator(selector).evaluate((element) => {
          const style = globalThis.getComputedStyle(element);
          return {
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
          };
        }),
        { outlineStyle: 'solid', outlineWidth: '1px' },
        selector,
      );
    } finally {
      await context.close();
    }
  }
});

test('the spinner turns only without reduced motion, and the label explains the wait either way', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const { context, page } = await openPage({
      html: giveawayOpenPage,
      viewport: viewports[1440],
      reducedMotion,
      turnstile: 'pending',
    });
    try {
      await reach(page, states['06']);
      const spinner = await page.evaluate(() => {
        const element = globalThis.document.querySelector(
          '#join [data-spinner]',
        );
        return {
          animation: globalThis.getComputedStyle(element).animationName,
          running: element
            .getAnimations()
            .filter((animation) => animation.playState === 'running').length,
        };
      });
      if (reducedMotion === 'reduce') {
        assert.deepEqual(spinner, { animation: 'none', running: 0 });
      } else {
        assert.deepEqual(spinner, { animation: 'button-spin', running: 1 });
      }
      assert.ok(await page.locator('#join [data-spinner]').isVisible());
      assert.equal(
        await page.locator('#join [data-submit]').textContent(),
        signupFormCopy.challengePending,
      );
    } finally {
      await context.close();
    }
  }
});

// axe schedules its work asynchronously, which a page without JavaScript
// never runs. So state 16 is audited as a snapshot: the DOM the browser
// builds with JavaScript disabled (the noscript notice parsed as elements),
// with the page's own scripts removed, opened where axe can run.
async function noScriptSnapshot(viewport, colorScheme) {
  const { context, page } = await openPage({
    html: giveawayOpenPage,
    viewport,
    colorScheme,
    javaScriptEnabled: false,
  });
  try {
    return (await page.content())
      .replace(/<script\b[\s\S]*?<\/script>/gu, '')
      .replaceAll('<noscript>', '<div data-noscript>')
      .replaceAll('</noscript>', '</div>');
  } finally {
    await context.close();
  }
}

test('states 03, 09, 13 and 16 pass WCAG axe in both themes', async () => {
  for (const number of ['03', '09', '13', '16']) {
    const state = states[number];
    for (const colorScheme of themes) {
      for (const [width, viewport] of Object.entries(viewports)) {
        const noScript = state.javaScriptEnabled === false;
        const { context, page } = await openPage({
          html: noScript
            ? await noScriptSnapshot(viewport, colorScheme)
            : giveawayOpenPage,
          viewport,
          colorScheme,
          island: !noScript,
        });
        try {
          if (noScript)
            assert.equal(
              await page
                .locator('#join [data-noscript] .signup-notice')
                .isVisible(),
              true,
            );
          else await reach(page, state);
          await page.addScriptTag({ content: axe.source });
          const violations = await page.evaluate(async () => {
            const result = await globalThis.axe.run(
              globalThis.document.querySelector('#join'),
              {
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
              },
            );
            return result.violations.map((violation) => ({
              id: violation.id,
              targets: violation.nodes.map((node) => node.target),
            }));
          });
          assert.deepEqual(
            violations,
            [],
            `state ${number} axe, ${colorScheme}, ${width}px`,
          );
        } finally {
          await context.close();
        }
      }
    }
  }
});
