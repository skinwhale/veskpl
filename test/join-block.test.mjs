import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, request as proxyRequest } from 'node:http';
import { promisify } from 'node:util';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer } from 'astro/container';
import { createServer as createViteServer } from 'vite';

import { landingCopy } from '../src/copy/landing.ts';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { waitForBrowserReach } from '../scripts/design/full-contact-sheet.mjs';
import {
  collectClientErrors,
  serverErrorField,
  signupErrorField,
} from '../src/islands/join-block.ts';
import { signupErrorCatalogue } from '../src/pages/api/signup.ts';

import { joinCopy, signupCopy, signupFormCopy } from '../src/copy/join.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort, reserveListenPort } from './helpers/listen-port.mjs';
import {
  projectRoot,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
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
let browserEndpoint;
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
  browserEndpoint = `ws://127.0.0.1:${await publishedPort(container, 3000)}/`;
  browser = await connectBrowser(browserEndpoint);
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
    path = '/',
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
    if (memberStatus === 'verified') {
      await database.execute({
        text: `UPDATE subscriber
          SET status = 'pending', email = 'join@gmail.com',
              email_normalised = 'join@gmail.com', email_domain = 'gmail.com',
              email_submitted_at = now()
          WHERE id = $1`,
        values: [member.id],
      });
      await database.execute({
        text: `UPDATE subscriber SET status = 'verified', verified_at = now()
          WHERE id = $1`,
        values: [member.id],
      });
      await createReferralService(database).generateCode(member.id);
    }
    if (memberStatus === 'disqualified') {
      await database.execute({
        text: `UPDATE subscriber
          SET status = 'pending', email = 'join@gmail.com',
              email_normalised = 'join@gmail.com', email_domain = 'gmail.com',
              email_submitted_at = now()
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

  let port = app.port;
  if (session !== undefined) {
    // Give the app the fixture session on every hop of a native redirect.
    // The browser uses the same origin throughout and stores no cookie.
    const proxy = createServer((incoming, outgoing) => {
      const upstream = proxyRequest(
        {
          hostname: '127.0.0.1',
          port: app.port,
          path: incoming.url,
          method: incoming.method,
          headers: { ...incoming.headers, cookie: session.cookie },
        },
        (response) => {
          outgoing.writeHead(response.statusCode, response.headers);
          response.pipe(outgoing);
        },
      );
      upstream.on('error', () => outgoing.writeHead(502).end());
      incoming.pipe(upstream);
    });
    proxy.listen(await reserveListenPort(), '0.0.0.0');
    await once(proxy, 'listening');
    port = proxy.address().port;
    t.after(
      () =>
        new Promise((resolve, reject) =>
          proxy.close((error) => (error ? reject(error) : resolve())),
        ),
    );
  }
  const origin = `http://host.docker.internal:${port}`;
  await waitForBrowserReach(browserEndpoint, `${origin}/robots.txt`);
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
  const response = await page.goto(origin + path);
  assert.equal(response.status(), 200);
  if (session !== undefined) {
    assert.equal(response.headers()['cache-control'], 'private, no-store');
  }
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

test('signed out with referral on, the collapsed typed code is prefilled from ?ref= and posted with the Steam button', async (t) => {
  const { page, join } = await landing(t, {
    flags: {
      'auth.steam': true,
      'signup.enabled': true,
      'referral.enabled': true,
    },
    path: '/?ref=mayask',
  });
  const form = join.locator('form[action="/auth/steam/start"]');
  const disclosure = form.locator('details.signup-referral');
  assert.equal(await disclosure.count(), 1);
  assert.equal(await disclosure.getAttribute('open'), null);
  assert.equal(
    await disclosure.locator('summary').innerText(),
    signupFormCopy.referralToggle,
  );
  assert.equal(
    await form.locator('input[name="referral_prefill"]').inputValue(),
    'MAYASK',
  );
  assert.equal(
    await form.locator('input[name="referral_prefill"]').getAttribute('type'),
    'hidden',
  );
  assert.ok(
    await form.locator('input[name="referral_capture"]').getAttribute('value'),
  );
  await disclosure.locator('summary').click();
  const field = form.getByLabel(signupFormCopy.referralLabel, { exact: true });
  assert.equal(await field.getAttribute('id'), 'signup-referral');
  assert.equal(await field.getAttribute('name'), 'referral_code');
  assert.equal(await field.inputValue(), 'MAYASK');
  await field.fill('TYPED');
  await page.route('**/auth/steam/start', (route) =>
    route.fulfill({ status: 200, body: 'Steam start reached' }),
  );
  const requested = page.waitForRequest('**/auth/steam/start');
  await join.getByRole('button', { name: joinCopy.steam, exact: true }).click();
  const posted = new globalThis.URLSearchParams(
    (await requested).postData() ?? '',
  );
  assert.equal(posted.get('referral_code'), 'TYPED');
  assert.equal(posted.get('referral_prefill'), 'MAYASK');
  assert.ok(posted.get('referral_capture'));
});

test('with referral or the e-mail step off, the signed-out form carries no typed code and no prefill', async (t) => {
  for (const [label, flags] of [
    ['referral off', { 'signup.enabled': true, 'referral.enabled': false }],
    ['e-mail step off', { 'signup.enabled': false, 'referral.enabled': true }],
  ]) {
    await t.test(label, async (t) => {
      const { join } = await landing(t, {
        flags: { 'auth.steam': true, ...flags },
        path: '/?ref=MAYASK',
      });
      assert.equal(await join.getAttribute('data-join-state'), 'signed-out');
      const form = join.locator('form[action="/auth/steam/start"]');
      assert.equal(await form.count(), 1);
      for (const selector of [
        'details',
        '[name="referral_code"]',
        '[name="referral_prefill"]',
      ])
        assert.equal(await form.locator(selector).count(), 0, selector);
      // With referral off, the landing signs no capture at all.
      assert.equal(
        await form.locator('[name="referral_capture"]').count(),
        flags['referral.enabled'] ? 1 : 0,
      );
    });
  }
});

test('the Verified state shows the member their own referral link only while referral is on', async (t) => {
  for (const referral of [true, false]) {
    await t.test(referral ? 'on' : 'off', async (t) => {
      const { page, join, member, database } = await landing(t, {
        flags: { 'referral.enabled': referral },
        memberStatus: 'verified',
      });
      assert.equal(await join.getAttribute('data-join-state'), 'verified');
      assert.equal(
        await join.getByRole('status').innerText(),
        joinCopy.verified,
      );
      const link = join.getByLabel(joinCopy.referralLink, { exact: true });
      if (!referral) {
        assert.equal(await link.count(), 0);
        assert.equal(await join.locator('input').count(), 0);
        return;
      }
      const code = await createReferralService(database).getReferralCode(
        member.id,
      );
      assert.ok(code);
      assert.equal(
        await link.inputValue(),
        `https://${getCampaignSettings().site.canonicalHost}/?ref=${code}`,
      );
      assert.equal(await link.getAttribute('readonly'), '');
      assert.equal(await join.locator('a, form').count(), 0);
      await link.focus();
      await link.selectText();
      assert.equal(
        await link.evaluate((node) =>
          node.value.slice(node.selectionStart, node.selectionEnd),
        ),
        await link.inputValue(),
      );

      // E5-08: the CopyLink island wraps the field. The page is served over
      // plain http, where the browser offers no clipboard, so the first
      // press fails: the link is selected and the visitor told to copy it.
      const island = join.locator('velskins-copy-link');
      assert.equal(await island.count(), 1);
      assert.equal(
        await island.locator('#' + (await link.getAttribute('id'))).count(),
        1,
      );
      const copy = island.getByRole('button', {
        name: landingCopy.copyLink.copy,
        exact: true,
      });
      const status = island.locator('[data-copy-link-status]');
      await link.evaluate((node) => node.setSelectionRange(0, 0));
      await copy.click();
      await join
        .locator('velskins-copy-link[data-copy-state="failed"]')
        .waitFor();
      assert.equal(await status.innerText(), landingCopy.copyLink.failed);
      assert.equal(await status.getAttribute('aria-live'), 'polite');
      assert.deepEqual(
        await link.evaluate((node) => [
          globalThis.document.activeElement === node,
          node.value.slice(node.selectionStart, node.selectionEnd),
        ]),
        [true, await link.inputValue()],
      );

      // With a clipboard, the press writes the link and announces it.
      await page.evaluate(() => {
        Object.defineProperty(globalThis.navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text) => {
              globalThis.copiedLink = text;
            },
          },
        });
      });
      await copy.click();
      await join
        .locator('velskins-copy-link[data-copy-state="copied"]')
        .waitFor();
      assert.equal(await status.innerText(), landingCopy.copyLink.copied);
      assert.equal(
        await page.evaluate(() => globalThis.copiedLink),
        await link.inputValue(),
      );
    });
  }
});

// E4-07: the Verified state's entry count (design spec §4.4), the member's own
// entries that are not voided, only while giveaway.open is on.
test('the Verified state shows the member their own Giveaway 1 entry count only while giveaway.open is on', async (t) => {
  for (const open of [true, false]) {
    await t.test(open ? 'on' : 'off', async (t) => {
      const { page, join, member, database } = await landing(t, {
        flags: { 'giveaway.visible': true, 'giveaway.open': open },
        memberStatus: 'verified',
      });
      // The joining entry and two friends' entries, one of them voided.
      await seedGiveawayEntryRows(database, member.id, 3);
      await database.execute({
        text: `UPDATE giveaway_entry SET voided_at = now()
          WHERE id = (SELECT id FROM giveaway_entry
            WHERE subscriber_id = $1 AND method = 'referral' LIMIT 1)`,
        values: [member.id],
      });
      await page.reload();
      assert.equal(await join.getAttribute('data-join-state'), 'verified');
      assert.equal(
        await join.getByRole('status').innerText(),
        joinCopy.verified,
      );
      const count = page.locator('[data-giveaway-entries]');
      if (!open) {
        assert.equal(await count.count(), 0);
        assert.ok(
          !(await page.content()).includes(joinCopy.giveawayEntries(2)),
        );
        return;
      }
      // The hero's block and the closing block each show it.
      assert.equal(await count.count(), 2);
      assert.equal(
        await join.locator('[data-giveaway-entries]').innerText(),
        joinCopy.giveawayEntries(2),
      );
    });
  }
});

// G2-1-I2 and G2-1-T2: docs/architecture/fallbacks.md gives the visitor copy
// of the Steam and session rows. Each renders, exactly, on the `/?join=` state
// that E4-01 item 6 sends its failure to.
test('each Steam and session fallback row shows its documented sentence on its /?join= state', async (t) => {
  const matrix = await readFile(
    new URL('../docs/architecture/fallbacks.md', import.meta.url),
    'utf8',
  );
  const visitorSees = (failure) => {
    const row = matrix
      .split('\n')
      .find((line) => line.startsWith(`| ${failure} |`));
    assert.ok(row, failure);
    const sentence = /^"([^"]+)"/u.exec(row.split(' | ')[3])?.[1];
    assert.ok(sentence, failure);
    return sentence;
  };
  const { page, join, origin } = await landing(t, {
    flags: { 'auth.steam': true },
  });
  for (const [failure, state] of [
    ['Steam OpenID unreachable or slow', 'error-unavailable'],
    ['OpenID response invalid, replayed or tampered', 'error-failed'],
    ['Session store unavailable (PostgreSQL down)', 'error-unavailable'],
  ]) {
    const sentence = visitorSees(failure);
    assert.equal(joinCopy.error[state], sentence, failure);
    await page.goto(`${origin}/?join=${state}`);
    assert.equal(
      await join.getByRole('alert').filter({ visible: true }).innerText(),
      sentence,
      failure,
    );
  }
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
    const request = route.request();
    requests.push(
      new globalThis.Response(request.postDataBuffer(), {
        headers: { 'Content-Type': request.headers()['content-type'] },
      }).formData(),
    );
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
  assert.equal((await requests[0]).get('turnstile_token'), 'test-token');
});

test('both e-mail forms display an unticked v4 opt-in with the registered wording', async (t) => {
  const { page } = await landing(t, {
    memberStatus: 'signed_in',
    javaScriptEnabled: false,
  });
  const forms = page.locator('form[action="/api/signup"]');
  assert.equal(await forms.count(), 2);
  assert.equal(
    await page.locator('#join [name="country"], [name="region"]').count(),
    0,
  );
  for (const scope of ['#join', '#join-close']) {
    const form = page.locator(`${scope} form[action="/api/signup"]`);
    assert.equal(await form.count(), 1, scope);
    assert.equal(
      await form.locator('[name="country"], [name="region"]').count(),
      0,
    );
    const box = form.getByRole('checkbox', {
      name: 'Yes, email me weekly updates and product news from Velskins. Unsubscribe anytime.',
      exact: true,
    });
    assert.equal(await box.count(), 1);
    assert.equal(await box.isChecked(), false);
    assert.equal(await box.inputValue(), 'v4');
    const label = form.locator('.signup-email-field label');
    assert.equal((await label.textContent()).trim(), 'Email address', scope);
    assert.equal(
      await form
        .locator('.signup-email-field > .field__head')
        .evaluate((head) => globalThis.getComputedStyle(head).clipPath),
      'inset(50%)',
      scope,
    );
    assert.equal(await form.locator('.signup-age').count(), 0);
    assert.equal(await form.getByText('Optional', { exact: true }).count(), 0);
    assert.doesNotMatch(
      await form.textContent(),
      /13 or older|Optional|We'll email you a link/u,
      scope,
    );
  }
  assert.deepEqual(
    await page.evaluate(() => {
      const ids = [...globalThis.document.querySelectorAll('[id]')].map(
        (element) => element.id,
      );
      return ids.filter((id, index) => ids.indexOf(id) !== index);
    }),
    [],
  );
});

test('the trust-facts wrapper renders only when its slot is filled', async (t) => {
  const localConfig = {
    ADMIN_CREDENTIAL: 'facts-slot-admin-credential-32-chars',
    ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:55432/unused-facts',
    IP_PREFIX_PEPPER: 'facts-slot-prefix-pepper',
    REFERRAL_SIGNING_SECRET: 'facts-slot-referral-secret',
    RESEND_API_KEY: 'facts-slot-resend-key',
    RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
    RESEND_KEY_MODE: 'test',
    RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
    RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
    TURNSTILE_SECRET_KEY: 'facts-slot-turnstile-secret',
  };
  for (const [key, value] of Object.entries(localConfig)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const config = await getViteConfig(
    { server: { middlewareMode: true }, logLevel: 'silent' },
    { logLevel: 'silent' },
  )({ mode: 'test', command: 'serve' });
  const server = await createViteServer(config);
  t.after(() => server.close());
  const islandPath = fileURLToPath(
    new URL('../src/islands/JoinBlock.astro', import.meta.url),
  );
  const JoinBlock = (await server.ssrLoadModule(islandPath)).default;
  const container = await experimental_AstroContainer.create();
  const props = {
    signedReferralCapture: null,
    state: 'signed-in-no-email',
    csrf: 'facts-slot-csrf',
    giveawayEnabled: false,
  };
  const wrappers = (html) => html.match(/class="signup-facts"/gu)?.length ?? 0;

  const filled = await container.renderToString(JoinBlock, {
    props,
    slots: { facts: '<ul class="facts-probe"><li>A fact</li></ul>' },
  });
  assert.equal(wrappers(filled), 1, 'one wrapper with the slot filled');
  assert.match(
    filled,
    /<div class="signup-facts"[^>]*>\s*<ul class="facts-probe">/u,
    'the wrapper holds the slotted facts',
  );

  const empty = await container.renderToString(JoinBlock, { props });
  assert.equal(wrappers(empty), 0, 'no wrapper with the slot empty');
  assert.match(empty, /<form action="\/api\/signup" method="post">/u);
  assert.match(empty, /class="signup-consent"/u);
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

test('when the address is already verified, the island reloads the server-rendered verified state', async (t) => {
  const { database, join, member, origin, page } = await landing(t, {
    memberStatus: 'signed_in',
    turnstile: 'ready',
  });
  await join.locator('#signup-email').fill('join@gmail.com');
  await database.execute({
    text: `UPDATE subscriber SET status = 'pending', email = 'join@gmail.com',
      email_normalised = 'join@gmail.com', email_domain = 'gmail.com',
      email_submitted_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    values: [member.id],
  });
  await database.execute({
    text: "UPDATE subscriber SET status = 'verified', verified_at = CURRENT_TIMESTAMP WHERE id = $1",
    values: [member.id],
  });
  const before = await membershipRows(database, member.id);
  const answer = Promise.withResolvers();
  await page.route('**/api/signup', async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    // The island navigates immediately, so read the response before Chromium
    // discards the previous document's response body.
    answer.resolve(await response.json());
    await route.fulfill({ response });
  });
  const posted = page.waitForResponse(
    (response) => response.url() === origin + '/api/signup',
  );
  await join
    .getByRole('button', { name: joinCopy.submit, exact: true })
    .click();
  const response = await posted;
  assert.equal(response.status(), 200);
  assert.equal(response.request().isNavigationRequest(), false);
  assert.deepEqual(await answer.promise, {
    status: 'pending',
    message: signupCopy.pending,
  });
  await page
    .locator('#join velskins-join-block[data-join-state="verified"]')
    .waitFor();
  assert.equal(await join.innerText(), joinCopy.verified);
  assert.equal(await join.locator('a, form').count(), 0);
  assert.deepEqual(await membershipRows(database, member.id), before);
});

test('each server error code renders its message at the right target', async (t) => {
  const cases = [
    {
      code: 'blocked_domain',
      status: 400,
      message: 'Use a permanent email address to join the waitlist.',
      target: '#join [data-error-for="email"]',
      invalidControl: '#signup-email',
    },
    {
      code: 'invalid_email',
      status: 400,
      message: 'Enter a valid email address.',
      target: '#join [data-error-for="email"]',
      invalidControl: '#signup-email',
    },
    {
      code: 'rate_limited',
      status: 429,
      message: 'Too many attempts — try again in a few minutes.',
      target: '#join [data-form-error]',
    },
    {
      code: 'challenge_failed',
      status: 400,
      message: "We couldn't confirm that request. Please try again.",
      target: '#join [data-form-error]',
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.code, async (subtest) => {
      const { page } = await landing(subtest, {
        memberStatus: 'signed_in',
        turnstile: 'ready',
      });
      const expectedMessage =
        scenario.invalidControl === undefined
          ? scenario.message
          : joinCopy.error['error-rejected'];
      await page.route('**/api/signup', (route) =>
        route.fulfill({
          status: scenario.status,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: scenario.code, message: scenario.message },
          }),
        }),
      );

      await page.fill('#signup-email', 'err@example.com');
      await page.click('#join [data-submit]');

      await page.waitForSelector(`${scenario.target}:not([hidden])`);
      assert.equal(
        await page.locator(scenario.target).textContent(),
        expectedMessage,
        `${scenario.code} renders its copy at ${scenario.target}`,
      );
      if (scenario.invalidControl !== undefined) {
        assert.equal(
          await page
            .locator(scenario.invalidControl)
            .getAttribute('aria-invalid'),
          'true',
          `${scenario.code} marks its field invalid`,
        );
      }
      // The submit re-enables so the visitor can correct and retry.
      assert.equal(
        await page.locator('#join [data-submit]').isDisabled(),
        false,
      );
    });
  }
});

test('inline validation blocks exactly the empty required fields the server rejects', () => {
  assert.deepEqual(collectClientErrors({ email: '' }), [
    { field: 'email', message: signupFormCopy.emailRequired },
  ]);
  assert.deepEqual(collectClientErrors({ email: 'a@b.co' }), []);
});

test('inline validation never blocks an address the server would accept', () => {
  // These all normalise to a valid subscriber (E3-01), so the island must not
  // reject any of them on shape — it judges emptiness only, never format. If a
  // format check were ever added here, this is the test that catches it.
  const serverAcceptable = [
    'user@gmail.com',
    'u.s.e.r@gmail.com',
    'user+tag@gmail.com',
    'someone@sub.domain.example',
    'MiXeD@Example.COM',
  ];
  for (const email of serverAcceptable) {
    assert.deepEqual(
      collectClientErrors({ email }),
      [],
      `${email} must not be blocked inline`,
    );
  }
});

test('every closed server error code maps to a rendering target', () => {
  // The map and the route's closed code set cannot drift: a new code added to
  // the route without a target here fails this test.
  assert.deepEqual(
    Object.keys(signupErrorField).sort(),
    Object.keys(signupErrorCatalogue).sort(),
  );

  assert.equal(serverErrorField('invalid_email'), 'email');
  assert.equal(serverErrorField('blocked_domain'), 'email');
  assert.equal(serverErrorField('invalid_input'), 'form');
  assert.equal(serverErrorField('challenge_failed'), 'form');
  assert.equal(serverErrorField('rate_limited'), 'form');
  assert.equal(serverErrorField('unavailable'), 'form');
  assert.equal(serverErrorField('internal'), 'form');
  // An unrecognised code is surfaced safely at form level, never dropped.
  assert.equal(serverErrorField('something_new'), 'form');
});

// Pin retained form messages and the successor lines for the native JoinBlock.
const stateTable = {
  label: 'Email address',
  placeholder: 'you@example.com',
  submit: 'Send verification e-mail',
  empty: 'Enter your email address.',
  invalid: 'Enter a valid email address.',
  blocked: 'Use a permanent email address to join the waitlist.',
  checking: 'Completing the security check…',
  submitting: 'Adding you to the waitlist…',
  checkFailed: "We couldn't confirm that request. Please try again.",
  network:
    "We couldn't reach the waitlist just now — check your connection and try again.",
  unavailable: "We can't take signups right now — try again in a few minutes.",
  rateLimited: (minutes) =>
    `Too many attempts — try again in ${minutes} minutes.`,
  successHeading: 'Check your inbox',
  successBody:
    'Open the link to confirm your address, and check your spam or junk folder if the e-mail is missing.',
  resend: 'Send the link again',
  resent:
    "If there's a pending signup for that email, we'll send a new confirmation link shortly.",
  javaScript:
    'Turn on JavaScript to complete the security check and send your e-mail address.',
  pausedHeading: 'Signups are paused',
  pausedBody:
    "We're not taking new signups right now. Check back in a little while — the waitlist will reopen soon.",
};

test('the JoinBlock’s form messages use the exact copy layer strings', () => {
  assert.equal(landingCopy.form.label, stateTable.label);
  assert.ok(!('hint' in landingCopy.form));
  assert.equal(landingCopy.form.placeholder, stateTable.placeholder);
  assert.equal(joinCopy.submit, stateTable.submit);
  assert.equal(signupFormCopy.emailRequired, stateTable.empty);
  assert.equal(signupCopy.invalidEmail, stateTable.invalid);
  assert.equal(signupCopy.blockedDomain, stateTable.blocked);
  assert.equal(signupFormCopy.challengePending, stateTable.checking);
  assert.equal(signupFormCopy.submitting, stateTable.submitting);
  assert.equal(signupCopy.challengeFailed, stateTable.checkFailed);
  assert.equal(signupFormCopy.connection, stateTable.network);
  assert.equal(signupCopy.unavailable, stateTable.unavailable);
  // N is the server's wait; the copy only words it.
  for (const minutes of [2, 5, 15])
    assert.equal(
      signupCopy.rateLimitedWait(minutes),
      stateTable.rateLimited(minutes),
    );
  assert.equal(signupFormCopy.successHeading, stateTable.successHeading);
  assert.equal(signupFormCopy.successStep, stateTable.successBody);
  assert.equal(signupFormCopy.resendLink, stateTable.resend);
  assert.equal(resendVerificationCopy.accepted, stateTable.resent);
  assert.equal(signupFormCopy.javaScriptRequired, stateTable.javaScript);
  assert.equal(landingCopy.paused.heading, stateTable.pausedHeading);
  assert.equal(landingCopy.paused.body, stateTable.pausedBody);
});
