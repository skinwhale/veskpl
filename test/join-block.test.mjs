import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import test from 'node:test';

import { landingCopy } from '../src/copy/landing.ts';
import { joinCopy, signupCopy, signupFormCopy } from '../src/copy/join.ts';
import { createPool } from '../src/server/db/pool.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort } from './helpers/listen-port.mjs';
import {
  projectRoot,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';

const runFile = promisify(execFile);
const container = `velskins-join-block-playwright-${process.pid}`;
const image =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';

let processOutput = '';
let browserServer;
let browser;

async function browserForTests() {
  if (browser) return browser;
  await removeOrphanedContainers();
  browserServer = spawn(
    'docker',
    [
      'run',
      ...containerOwnerArguments(),
      '--rm',
      '--name',
      container,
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
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const started = Promise.withResolvers();
  for (const stream of [browserServer.stdout, browserServer.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk) => {
      processOutput += chunk;
      if (processOutput.includes('Listening on')) started.resolve();
    });
  }
  browserServer.once('error', started.reject);
  browserServer.once('exit', () => started.reject(new Error(processOutput)));
  await started.promise;
  browser = await connectBrowser(
    `ws://127.0.0.1:${await publishedPort(container, 3000)}/`,
  );
  return browser;
}

test.after(async () => {
  await browser?.close();
  if (browserServer === undefined) return;
  await runFile('docker', ['rm', '--force', container]).catch(() => {});
  if (browserServer.exitCode === null && browserServer.pid !== undefined) {
    const exited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await exited;
  }
});

async function landing(
  t,
  {
    flags = { 'signup.enabled': true },
    memberStatus,
    javaScriptEnabled = true,
    island = true,
    turnstile = 'none',
  } = {},
) {
  const currentBrowser = await browserForTests();
  const app = await startRenderedSiteServer({
    label: 'JoinBlock rendered-page test',
    host: '0.0.0.0',
    flags,
    turnstileFixture: true,
  });
  const database = createPool(app.ownerDatabaseUrl);
  let context;
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      try {
        await database.close();
      } finally {
        await app.dispose();
      }
    }
  });

  let member;
  let session;
  if (memberStatus) {
    member = await seedSteamMember(database, new Date('2026-12-01T12:00:00Z'));
    if (memberStatus === 'disqualified') {
      await database.execute({
        text: `UPDATE subscriber
          SET status = 'pending', email = 'join@gmail.com',
              email_normalised = 'join@gmail.com', email_domain = 'gmail.com',
              email_submitted_at = now(), admission_age_policy = '18_plus'
          WHERE id = $1`,
        values: [member.id],
      });
      await database.execute({
        text: `UPDATE subscriber SET status = 'disqualified',
          disqualification_previous_status = 'pending' WHERE id = $1`,
        values: [member.id],
      });
    }
    session = await seedSteamSession(database, member.steam_id64);
  }

  context = await currentBrowser.newContext({
    javaScriptEnabled,
    reducedMotion: 'reduce',
  });

  const origin = `http://host.docker.internal:${app.port}`;
  if (session !== undefined) {
    await context.route(`${origin}/**`, async (route) => {
      const response = await route.fetch({
        headers: { ...route.request().headers(), Cookie: session.cookie },
        maxRedirects: 0,
      });
      await route.fulfill({ response });
    });
  }
  if (!island)
    await context.route('**/_astro/JoinBlock.*.js', (route) => route.abort());
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body:
        turnstile === 'ready'
          ? "window.turnstile = { render(_slot, options) { options.callback('test-token'); return 'fixture'; }, reset() {} };"
          : turnstile === 'interactive'
            ? `window.turnstile = { render(slot, options) {
              Object.assign(window, { completeChallenge: () => options.callback('test-token') });
              const button = document.createElement('button');
              button.type = 'button';
              button.textContent = 'Complete security check';
              slot.append(button);
              options['before-interactive-callback']?.();
              button.onclick = () => {
                options['after-interactive-callback']?.();
                window.completeChallenge();
              };
              return 'fixture';
            }, execute() {}, reset() {} };`
            : 'window.turnstile = { render() { return "fixture"; }, execute() {}, reset() {} };',
    }),
  );
  const page = await context.newPage();
  const response = await page.goto(origin);
  assert.equal(response.status(), 200);
  const join = page.locator('#join velskins-join-block');
  return { context, page, join, origin, member, database };
}

async function membershipRows(database, id) {
  return {
    member: await database.readOne({
      text: 'SELECT * FROM subscriber WHERE id = $1',
      values: [id],
    }),
    tokens: await database.readOne({
      text: 'SELECT count(*)::int AS count FROM verification_token WHERE subscriber_id = $1',
      values: [id],
    }),
    sends: await database.readOne({
      text: 'SELECT count(*)::int AS count FROM email_send WHERE subscriber_id = $1',
      values: [id],
    }),
  };
}

test('signed out with all JavaScript off, Steam sign-in uses a native form', async (t) => {
  const { page, join } = await landing(t, {
    flags: { 'auth.steam': true },
    javaScriptEnabled: false,
  });
  assert.equal(await join.getAttribute('data-join-state'), 'signed-out');
  const steam = join.getByRole('button', { name: joinCopy.steam, exact: true });
  assert.equal(await steam.getAttribute('id'), 'signup-steam');
  assert.equal(await join.locator('form').getAttribute('method'), 'post');
  await page.route('**/auth/steam/start', (route) =>
    route.fulfill({ status: 200, body: 'Steam start reached' }),
  );
  const requested = page.waitForRequest('**/auth/steam/start');
  await steam.click();
  const request = await requested;
  assert.equal(request.method(), 'POST');
  assert.equal(request.isNavigationRequest(), true);
  assert.match(request.headers().accept, /text\/html/u);
});

test('the Steam flag off pauses sign-in without rendering a Steam start form', async (t) => {
  const { join } = await landing(t, { flags: { 'auth.steam': false } });
  assert.equal(await join.getAttribute('data-join-state'), 'sign-in-paused');
  assert.equal(
    await join.getByRole('status').innerText(),
    joinCopy.signInPaused,
  );
  assert.equal(
    await join.locator('form[action="/auth/steam/start"]').count(),
    0,
  );
});

test('the e-mail step flag off shows the paused state and renders no e-mail or resend form', async (t) => {
  const { join, member, database } = await landing(t, {
    flags: { 'signup.enabled': false },
    memberStatus: 'signed_in',
  });
  assert.equal(await join.getAttribute('data-join-state'), 'email-paused');
  assert.equal(
    await join
      .getByRole('heading', { name: landingCopy.paused.heading })
      .count(),
    1,
  );
  assert.equal(await join.locator('form').count(), 0);
  const { tokens, sends } = await membershipRows(database, member.id);
  assert.deepEqual(
    { tokens, sends },
    { tokens: { count: 0 }, sends: { count: 0 } },
  );
});

test('no JavaScript: the native form explains the security check and the empty token changes nothing', async (t) => {
  const { join, page, member, database, origin } = await landing(t, {
    memberStatus: 'signed_in',
    javaScriptEnabled: false,
  });
  const before = await membershipRows(database, member.id);
  assert.equal(
    await join.locator('noscript').innerText(),
    signupFormCopy.javaScriptRequired,
  );
  await join.locator('#signup-email').fill('example@gmail.com');
  const posted = page.waitForResponse(
    (response) => response.url() === `${origin}/api/signup`,
  );
  await join
    .getByRole('button', { name: joinCopy.submit, exact: true })
    .click();
  const response = await posted;
  assert.equal(response.request().method(), 'POST');
  assert.equal(response.request().isNavigationRequest(), true);
  assert.equal(response.status(), 303);
  assert.equal(response.headers().location, '/?join=error-challenge');
  await page.waitForURL(`${origin}/?join=error-challenge`);
  assert.equal(
    await join.getByRole('alert').filter({ visible: true }).innerText(),
    joinCopy.error['error-challenge'],
  );
  assert.deepEqual(await membershipRows(database, member.id), before);
});

test('with the island script absent, the native e-mail and resend forms submit and return to the landing', async (t) => {
  const { join, page, origin } = await landing(t, {
    memberStatus: 'signed_in',
    island: false,
    turnstile: 'ready',
  });
  assert.equal(
    await page.evaluate(
      () => globalThis.customElements.get('velskins-join-block') === undefined,
    ),
    true,
  );
  await join.locator('#signup-email').fill('join@gmail.com');
  for (const [path, label] of [
    ['/api/signup', joinCopy.submit],
    ['/api/resend-verification', signupFormCopy.resendLink],
  ]) {
    const posted = page.waitForResponse(
      (response) => response.url() === origin + path,
    );
    await join.getByRole('button', { name: label, exact: true }).click();
    const response = await posted;
    assert.equal(response.request().method(), 'POST', path);
    assert.equal(response.request().isNavigationRequest(), true, path);
    assert.equal(response.status(), 303, path);
    assert.equal(response.headers().location, '/', path);
    await page.waitForLoadState();
    assert.equal(
      await join.getAttribute('data-join-state'),
      'email-sent',
      path,
    );
    assert.equal(
      await join.locator('[data-address]').innerText(),
      'j***@gmail.com',
      path,
    );
  }
});

test('an interactive security check must complete before the form sends the token', async (t) => {
  const { join, page } = await landing(t, {
    memberStatus: 'signed_in',
    turnstile: 'interactive',
  });
  const requests = [];
  await page.route('**/api/signup', (route) => {
    requests.push(route.request().postData());
    return route.fulfill({
      json: {
        status: 'pending',
        message: signupCopy.pending,
        maskedEmail: 'j***@gmail.com',
      },
    });
  });
  await join.locator('#signup-email').fill('join@gmail.com');
  await join
    .getByRole('button', { name: joinCopy.submit, exact: true })
    .click();
  const challenge = join.getByRole('button', {
    name: 'Complete security check',
  });
  await challenge.waitFor();
  assert.equal(
    await join.locator('[data-submit-label]:visible').innerText(),
    signupFormCopy.challengePending,
  );
  assert.deepEqual(requests, []);
  await challenge.click();
  await join.locator('[data-success]').waitFor();
  assert.equal(requests.length, 1);
  assert.equal(
    new globalThis.URLSearchParams(requests[0]).get('turnstile_token'),
    'test-token',
  );
});

test('both e-mail forms display an unticked v4 opt-in with the registered wording', async (t) => {
  const { page } = await landing(t, { memberStatus: 'signed_in' });
  const forms = page.locator('form[action="/api/signup"]');
  assert.equal(await forms.count(), 2);
  for (const form of await forms.all()) {
    assert.equal(
      await form.locator('[name="country"], [name="region"]').count(),
      0,
    );
    const box = form.getByRole('checkbox', {
      name: 'Placeholder: marketing e-mail consent wording to come.',
      exact: true,
    });
    assert.equal(await box.count(), 1);
    assert.equal(await box.isChecked(), false);
    assert.equal(await box.inputValue(), 'v4');
    assert.equal(await form.locator('.signup-age').count(), 0);
    assert.equal(await form.getByText('Optional', { exact: true }).count(), 0);
  }
});

test('a disqualified member sees the signed-in e-mail state', async (t) => {
  const { join } = await landing(t, { memberStatus: 'disqualified' });
  assert.equal(
    await join.getAttribute('data-join-state'),
    'signed-in-no-email',
  );
  assert.equal(await join.locator('[name="email"]').count(), 1);
  assert.equal(await join.locator('[data-address]:visible').count(), 0);
});
