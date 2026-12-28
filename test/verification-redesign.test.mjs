import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

import axe from 'axe-core';
import { testPool } from './helpers/pg-pool.ts';
import { documentPagesCopy } from '../src/copy/document-pages.ts';
import { verificationCopy } from '../src/copy/verification.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import {
  assertEnforcedPages,
  checkPageLayout,
  designThemes,
  designWidths,
  enforcedPages,
} from '../scripts/design/layout-checks.mjs';
import { captureContactSheet } from '../scripts/design/contact-sheet.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// E4-09 item 22 (b): every published rules version's route, read from the
// content directory.
const rulesVersionRoutes = readdirSync(
  new URL('../src/content/giveaway-rules/', import.meta.url),
)
  .filter((name) => name.endsWith('.md'))
  .map((name) => `/giveaway/rules/${name.slice(0, -3)}`)
  .sort();

const executeFile = promisify(execFile);
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const browserImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const browserContainer = 'velskins-verify-design-' + process.pid;

async function fixture() {
  const name = 'velskins_verify_design_' + randomUUID().replaceAll('-', '');
  const adminUrl = new URL(databaseUrl);
  const fixtureUrl = new URL(adminUrl);
  fixtureUrl.pathname = '/' + name;
  const appUrl = new URL(fixtureUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = testPool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  const database = testPool({ connectionString: fixtureUrl.toString() });
  try {
    await executeFile(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', 'e11-5-07-test'],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: fixtureUrl.toString(),
          VELSKINS_APP_DB_PASSWORD: appPassword,
        },
      },
    );
    const subscriberId = randomUUID();
    const tokenId = randomUUID();
    const token = deriveEmailToken(tokenId, process.env.EMAIL_TOKEN_SECRET);
    await database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,steam_id64,email_submitted_at) VALUES ($1,$2,$2,'example.test','pending',$3,CURRENT_TIMESTAMP)",
      [subscriberId, 'verify-design@example.test', '76561198001150701'],
    );
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify','2099-01-01T00:00:00Z')",
      [tokenId, subscriberId, createHash('sha256').update(token).digest()],
    );
    const otherSubscriberId = randomUUID();
    const otherTokenId = randomUUID();
    const otherToken = deriveEmailToken(
      otherTokenId,
      process.env.EMAIL_TOKEN_SECRET,
    );
    await database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,steam_id64,email_submitted_at) VALUES ($1,$2,$2,'example.test','pending',$3,CURRENT_TIMESTAMP)",
      [
        otherSubscriberId,
        'verify-design-flags@example.test',
        '76561198001150702',
      ],
    );
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify','2099-01-01T00:00:00Z')",
      [
        otherTokenId,
        otherSubscriberId,
        createHash('sha256').update(otherToken).digest(),
      ],
    );
    // D-109 (founder decisions 2026-12-01): a member who verifies after the
    // first members, so not yet in wave 1. The order window is write-once and
    // assigned by verification itself, so the test seeds the members ahead of
    // it (seedVerifiedMembersUpTo) and lets verification assign 'wave-2'.
    const notYetSubscriberId = randomUUID();
    const notYetTokenId = randomUUID();
    const notYetToken = deriveEmailToken(
      notYetTokenId,
      process.env.EMAIL_TOKEN_SECRET,
    );
    await database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,steam_id64,email_submitted_at) VALUES ($1,$2,$2,'example.test','pending',$3,CURRENT_TIMESTAMP)",
      [
        notYetSubscriberId,
        'verify-design-not-yet@example.test',
        '76561198001150703',
      ],
    );
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify','2099-01-01T00:00:00Z')",
      [
        notYetTokenId,
        notYetSubscriberId,
        createHash('sha256').update(notYetToken).digest(),
      ],
    );
    // Referral's code default is off (E4-05); these states show the
    // referral card, so the fixture switches it on.
    await database.query(
      "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ('referral.enabled',true,'e11-5-07-test')",
    );
    return {
      appUrl: appUrl.toString(),
      database,
      token,
      otherToken,
      notYetToken,
      subscriberId,
      async dispose() {
        await database.end();
        await admin.query(
          'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          [name],
        );
        await admin.query('DROP DATABASE "' + name + '"');
        await admin.end();
      },
    };
  } catch (error) {
    await database.end();
    await admin.query('DROP DATABASE "' + name + '"');
    await admin.end();
    throw error;
  }
}

async function startBrowser() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  await removeOrphanedContainers();
  const server = spawn(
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
      root + ':/work:ro',
      '--workdir',
      '/work',
      browserImage,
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
  server.stdout.on('data', (chunk) => {
    output += chunk;
  });
  server.stderr.on('data', (chunk) => {
    output += chunk;
  });
  try {
    for (
      let attempt = 0;
      attempt < 240 && !output.includes('Listening on');
      attempt += 1
    ) {
      if (server.exitCode !== null) throw new Error(output);
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
    assert.match(output, /Listening on/u);
    const browserEndpoint =
      'ws://127.0.0.1:' + (await publishedPort(browserContainer, 3000)) + '/';
    return {
      server,
      browserEndpoint,
      browser: await connectBrowser(browserEndpoint),
    };
  } catch (error) {
    // A browser that fails to start must not outlive the test: its running
    // `docker run` client would keep this file's process, and the run, alive.
    await executeFile('docker', ['rm', '--force', browserContainer]).catch(
      () => {},
    );
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    throw error;
  }
}

async function axeViolations(page) {
  await page.evaluate(axe.source);
  return page.evaluate(async () =>
    (
      await globalThis.axe.run(globalThis.document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
        },
      })
    ).violations.map((violation) => violation.id),
  );
}

async function axeViolationsWithoutPageScripts(browser, page, theme) {
  const url = page.url();
  const html = await page.content();
  const stylesheets = (page) =>
    page.evaluate(() =>
      Array.from(globalThis.document.styleSheets, (sheet) => [
        sheet.href,
        sheet.cssRules.length,
      ]),
    );
  const context = await browser.newContext({
    viewport: page.viewportSize(),
    colorScheme: theme,
  });
  try {
    const auditPage = await context.newPage();
    const posts = [];
    const failedAssets = [];
    // Chromium assigns the fulfilled document a synthetic network address.
    // Read its assets from the original app through the browser's request
    // context so the audit uses the same resource bytes at the same URLs.
    const origin = new URL(url).origin;
    await auditPage.route(
      (requestUrl) =>
        requestUrl.origin === origin && requestUrl.pathname !== '/verify',
      async (route) => {
        const request = route.request();
        if (
          request.method() !== 'GET' ||
          !['stylesheet', 'font', 'image', 'xhr'].includes(
            request.resourceType(),
          )
        ) {
          await route.continue();
          return;
        }
        const response = await route.fetch();
        if (!response.ok())
          failedAssets.push([
            new URL(request.url()).pathname,
            response.status(),
          ]);
        await route.fulfill({ response });
      },
    );
    await auditPage.route(
      (requestUrl) => requestUrl.pathname === '/verify',
      async (route) => {
        const request = route.request();
        if (request.method() === 'POST') {
          posts.push('POST /verify');
          await route.abort();
        } else if (request.isNavigationRequest() && request.url() === url) {
          await route.fulfill({
            headers: { 'Content-Security-Policy': "script-src 'none'" },
            contentType: 'text/html',
            body: html,
          });
        } else {
          await route.continue();
        }
      },
    );
    await auditPage.goto(url);
    // The enabled parser treats noscript markup as text. Restore its
    // parsed children from the captured page before measuring the manual form.
    await auditPage.evaluate(async (html) => {
      const parsed = new globalThis.DOMParser().parseFromString(
        html,
        'text/html',
      );
      const fallback = parsed.querySelectorAll('noscript');
      for (const [index, element] of globalThis.document
        .querySelectorAll('noscript')
        .entries())
        element.replaceChildren(...fallback[index].childNodes);
      await globalThis.document.fonts.ready;
    }, html);
    assert.deepEqual(await stylesheets(auditPage), await stylesheets(page));
    const violations = await axeViolations(auditPage);
    assert.deepEqual(posts, [], 'axe must not send POST /verify');
    assert.deepEqual(failedAssets, [], 'axe must load the app’s assets');
    return violations;
  } finally {
    await context.close();
  }
}

function startVerificationApp(data) {
  return startAppServer({
    label: 'Verification redesign',
    readyPath: '/verify',
    env: () => ({
      ADMIN_CREDENTIAL: 'verify-design-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: data.appUrl,
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'verify-design-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'verify-design-referral-secret',
      RESEND_API_KEY: 'verify-design-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    }),
  });
}

async function stopBrowser(remote) {
  await remote?.browser.close();
  await executeFile('docker', ['rm', '--force', browserContainer]).catch(
    () => {},
  );
  if (remote?.server.exitCode === null) {
    const exited = once(remote.server, 'exit');
    remote.server.kill('SIGTERM');
    await exited;
  }
}

async function verificationStatus(data) {
  const result = await data.database.query(
    'SELECT status FROM subscriber WHERE id=$1',
    [data.subscriberId],
  );
  return result.rows[0].status;
}

test('a plain verification GET leaves the member pending', async (t) => {
  await ensureAppBuild();
  const data = await fixture();
  let app;
  t.after(async () => {
    await app?.stop();
    await data.dispose();
  });
  app = await startVerificationApp(data);
  assert.equal(await verificationStatus(data), 'pending');
  const response = await globalThis.fetch(
    `http://127.0.0.1:${app.port}/verify?token=${encodeURIComponent(data.token)}`,
  );
  assert.equal(response.status, 200);
  assert.match(await response.text(), /class="verification-confirm"/u);
  assert.equal(await verificationStatus(data), 'pending');
});

test('JavaScript shows confirmation progress and verifies with exactly one POST and no click', async (t) => {
  await ensureAppBuild();
  const data = await fixture();
  let app;
  let remote;
  t.after(async () => {
    await stopBrowser(remote);
    await app?.stop();
    await data.dispose();
  });
  app = await startVerificationApp(data);
  remote = await startBrowser();
  const page = await remote.browser.newPage();
  const origin = `http://host.docker.internal:${app.port}`;
  const path = `/verify?token=${encodeURIComponent(data.token)}`;
  const formStates = [];
  await page.exposeFunction('recordVerificationForm', (state) => {
    formStates.push(state);
  });
  await page.addInitScript(() => {
    globalThis.document.addEventListener('submit', (event) => {
      const form = event.target;
      if (!form.matches('.verification-confirm')) return;
      const progress = form.querySelector('[data-verify-pending]');
      void globalThis.recordVerificationForm({
        hasButton: form.querySelector('button') !== null,
        pendingLine: progress?.textContent.trim(),
        progressVisible: Boolean(progress?.getClientRects().length),
      });
    });
  });
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url() === `${origin}/verify`)
      posts += 1;
  });
  assert.equal(await verificationStatus(data), 'pending');
  const [submitted] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === `${origin}/verify` &&
        response.request().method() === 'POST',
    ),
    page.goto(origin + path, { waitUntil: 'domcontentloaded' }),
  ]);
  assert.equal(submitted.status(), 200);
  await page.locator('.verification-success').waitFor();
  assert.equal(posts, 1);
  assert.deepEqual(formStates, [
    {
      hasButton: false,
      pendingLine: verificationCopy.confirm.pending,
      progressVisible: true,
    },
  ]);
  assert.equal(page.url(), `${origin}/verify`);
  assert.equal(await verificationStatus(data), 'verified');
});

test('verification states, exact figures, native actions and flags render accessibly', async () => {
  await ensureAppBuild();
  const data = await fixture();
  let app;
  let remote;
  try {
    app = await startVerificationApp(data);
    remote = await startBrowser();
    const origin = 'http://host.docker.internal:' + app.port;
    assert.deepEqual(enforcedPages, [
      '/',
      '/verify',
      '/me',
      '/leaderboard',
      '/terms',
      '/privacy',
      '/giveaway/rules',
      ...rulesVersionRoutes,
      '/unsubscribe',
      '/dsr',
      '/giveaway/award',
      // E4-09 item 18 (P-049): the draw proof page.
      '/giveaway/draw',
      '/partners',
      '/partners/apply',
      '/partners/dashboard',
      '/partners/signup',
      '/404',
      '/500',
    ]);
    await assertEnforcedPages(remote.browser, origin);

    const confirmPath = '/verify?token=' + encodeURIComponent(data.token);
    const confirmedBefore = await data.database.query(
      'SELECT status FROM subscriber WHERE email_normalised=$1',
      ['verify-design@example.test'],
    );
    assert.equal(confirmedBefore.rows[0].status, 'pending');

    const confirmation = await remote.browser.newPage({
      javaScriptEnabled: false,
    });
    await confirmation.goto(origin + confirmPath);
    assert.equal(
      await confirmation.locator('.verification-confirm button').count(),
      1,
    );
    assert.equal(
      await confirmation.locator('.verification-confirm h1').count(),
      1,
    );
    assert.equal(
      await confirmation.locator('.verification-confirm p').count(),
      1,
    );
    await confirmation.locator('.verification-confirm button').click();
    await confirmation.getByText('Your email address is verified.').waitFor();
    const successHtml = await confirmation.content();
    assert.equal(await confirmation.locator('[data-referral-card]').count(), 1);
    assert.doesNotMatch(successHtml, /Tier \d|launch discount|90 days/u);
    const successUrl = confirmation.url();

    const replay = await globalThis.fetch(
      'http://127.0.0.1:' + app.port + '/verify',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'http://127.0.0.1:' + app.port,
        },
        body: new globalThis.URLSearchParams({ token: data.token }),
      },
    );
    assert.equal(replay.headers.get('set-cookie'), null);
    await data.database.query(
      'UPDATE subscriber SET confirmed_referrals=2 WHERE id=$1',
      [data.subscriberId],
    );
    const revised = await globalThis.fetch(
      'http://127.0.0.1:' + app.port + '/verify',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'http://127.0.0.1:' + app.port,
        },
        body: new globalThis.URLSearchParams({ token: data.token }),
      },
    );
    const revisedHtml = await revised.text();
    assert.doesNotMatch(revisedHtml, /Access wave/u);
    for (const marker of ['data-copy-referral']) {
      const tag = revisedHtml.match(
        new RegExp('<button[^>]*' + marker + '[^>]*>', 'u'),
      )?.[0];
      assert.equal(tag?.match(/\stype=/gu)?.length, 1, marker);
    }
    for (const tag of revisedHtml.match(/<button[^>]*>/gu) ?? [])
      assert.equal(tag.match(/\stype=/gu)?.length, 1, tag);

    const invalid = await globalThis.fetch(
      'http://127.0.0.1:' + app.port + '/verify',
    );
    const invalidHtml = await invalid.text();
    assert.match(invalidHtml, /Request a new link/u);
    assert.match(invalidHtml, /href="\/#join"/u);

    const expiredSubscriberId = randomUUID();
    const expiredTokenId = randomUUID();
    const expiredToken = deriveEmailToken(
      expiredTokenId,
      process.env.EMAIL_TOKEN_SECRET,
    );
    await data.database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,steam_id64,email_submitted_at) VALUES ($1,$2,$2,'example.test','pending',$3,CURRENT_TIMESTAMP - interval '8 days')",
      [
        expiredSubscriberId,
        'verify-design-expired@example.test',
        '76561198001150704',
      ],
    );
    await data.database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify',CURRENT_TIMESTAMP - interval '1 day')",
      [
        expiredTokenId,
        expiredSubscriberId,
        createHash('sha256').update(expiredToken).digest(),
      ],
    );
    const expired = await remote.browser.newPage();
    try {
      await expired.goto(
        origin + '/verify?token=' + encodeURIComponent(expiredToken),
      );
      const notice = expired.locator('.verification-invalid__notice');
      assert.equal(
        (await notice.textContent()).trim(),
        documentPagesCopy.verification.expired,
      );
      assert.equal(await notice.getAttribute('aria-live'), 'polite');
      const icon = notice.locator('.icon--alert-circle');
      assert.equal(await icon.getAttribute('aria-hidden'), 'true');
      assert.equal(
        await icon.evaluate((node) => {
          const reference = node.cloneNode(false);
          reference.style.color = 'var(--rose-400)';
          node.after(reference);
          const color = globalThis.getComputedStyle(reference).color;
          reference.remove();
          return globalThis.getComputedStyle(node).color === color;
        }),
        true,
        'expiry icon uses the Rose-400 token',
      );
      assert.equal(
        await expired
          .getByRole('link', { name: verificationCopy.requestLink })
          .getAttribute('href'),
        '/#join',
      );
      assert.deepEqual(await axeViolations(expired), []);
    } finally {
      await expired.close();
    }

    const requests = [];
    const copyPage = await remote.browser.newPage();
    copyPage.on('request', (request) =>
      requests.push(new URL(request.url()).host),
    );
    await copyPage.route(`${origin}/verify`, (route) =>
      route.fulfill({ body: successHtml, contentType: 'text/html' }),
    );
    await copyPage.goto(successUrl);
    assert.equal(
      await copyPage.locator('.verification-native-share').count(),
      0,
    );
    await copyPage.locator('[data-copy-referral]').click();
    await copyPage
      .locator('[data-copy-status]', {
        hasText: /Link copied|Select and copy/u,
      })
      .waitFor({ state: 'attached' });
    assert.match(
      await copyPage.locator('[data-copy-status]').textContent(),
      /Link copied|Select and copy/u,
    );
    await copyPage.close();

    const shareContext = await remote.browser.newContext();
    await shareContext.addInitScript(() => {
      globalThis.navigator.share = async (data) => {
        globalThis.window.sharedUrl = data.url;
      };
    });
    const sharePage = await shareContext.newPage();
    const shareRequests = [];
    sharePage.on('request', (request) =>
      shareRequests.push(new URL(request.url()).host),
    );
    await sharePage.route('**/verify', (route) =>
      route.fulfill({
        body: successHtml,
        contentType: 'text/html',
      }),
    );
    await sharePage.goto(origin + '/verify');
    await sharePage.locator('.verification-native-share').click();
    assert.match(
      await sharePage.evaluate(() => globalThis.window.sharedUrl),
      /\?ref=/u,
    );
    assert.ok(shareRequests.every((host) => host === new URL(origin).host));
    await shareContext.close();

    for (const width of designWidths) {
      for (const theme of designThemes) {
        for (const [label, path] of [
          ['confirmation', confirmPath],
          ['success', confirmPath],
          ['invalid', '/verify'],
        ]) {
          const context = await remote.browser.newContext({
            viewport: { width, height: 900 },
            colorScheme: theme,
            javaScriptEnabled: label === 'invalid',
          });
          try {
            const page = await context.newPage();
            await stubTurnstileScript(page);
            await page.goto(origin + path);
            if (label === 'success')
              await page.locator('.verification-confirm button').click();
            assert.deepEqual(
              await checkPageLayout(page),
              [],
              label + ' at ' + width + 'px in ' + theme,
            );
            if (width === 390) {
              assert.deepEqual(
                label === 'invalid'
                  ? await axeViolations(page)
                  : await axeViolationsWithoutPageScripts(
                      remote.browser,
                      page,
                      theme,
                    ),
                [],
                label + ' axe in ' + theme,
              );
            }
          } finally {
            await context.close();
          }
        }
      }
    }
    const captures = await captureContactSheet({
      origin,
      browserEndpoint: remote.browserEndpoint,
      output: '.design-contact-sheets/e11-5-07',
      entries: [
        {
          route: confirmPath,
          state: 'verify-confirmation',
          javaScriptEnabled: false,
        },
        {
          route: confirmPath,
          state: 'verify-success',
          javaScriptEnabled: false,
          actions: [
            { action: 'click', selector: '.verification-confirm button' },
            { action: 'waitFor', selector: '.verification-success' },
          ],
        },
        {
          route: '/verify',
          state: 'verify-invalid',
          setup: stubTurnstileScript,
        },
      ],
    });
    assert.equal(
      captures.length,
      designWidths.length * designThemes.length * 3,
    );
    assert.ok(captures.every((capture) => capture.layoutIssues.length === 0));
    assert.equal(confirmation.url(), successUrl);
    assert.ok(requests.every((host) => host === new URL(origin).host));
    await confirmation.close();
    async function renderOther() {
      const response = await globalThis.fetch(
        'http://127.0.0.1:' + app.port + '/verify',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Origin: 'http://127.0.0.1:' + app.port,
          },
          body: new globalThis.URLSearchParams({ token: data.otherToken }),
        },
      );
      assert.equal(response.status, 200);
      return response.text();
    }
    await data.database.query(
      "UPDATE campaign_flag SET enabled=false WHERE key='referral.enabled'",
    );
    await app.stop();
    app = await startVerificationApp(data);
    const referralOffHtml = await renderOther();
    assert.doesNotMatch(referralOffHtml, /data-referral-card/u);
    assert.doesNotMatch(referralOffHtml, /Share your link/u);
    // D-109 item 2: while referrals are paused, a member not yet in wave 1
    // gets no wave line and no route to it; the heading and its line still render.
    const notYetOffResponse = await globalThis.fetch(
      'http://127.0.0.1:' + app.port + '/verify',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'http://127.0.0.1:' + app.port,
        },
        body: new globalThis.URLSearchParams({ token: data.notYetToken }),
      },
    );
    assert.equal(notYetOffResponse.status, 200);
    const notYetOffHtml = await notYetOffResponse.text();
    assert.doesNotMatch(notYetOffHtml, /data-access-wave/u);
    assert.doesNotMatch(notYetOffHtml, /to get early access/u);
    assert.match(notYetOffHtml, /Your email address is verified\./u);
    assert.match(notYetOffHtml, /Your place is confirmed\./u);
    assert.doesNotMatch(notYetOffHtml, /\/me\?t=/u);

    await data.database.query(
      "UPDATE campaign_flag SET enabled=true WHERE key='referral.enabled'",
    );
    await app.stop();
    app = await startVerificationApp(data);
    const referralOnHtml = await renderOther();
    assert.match(referralOnHtml, /data-referral-card/u);

    await data.database.query(
      "UPDATE campaign_flag SET enabled=false WHERE key='referral.enabled'",
    );
    await app.stop();
    app = await startVerificationApp(data);
    const referralOffAgainHtml = await renderOther();
    assert.doesNotMatch(referralOffAgainHtml, /data-referral-card/u);
    assert.doesNotMatch(referralOffAgainHtml, /data-referral-progress/u);
  } finally {
    await stopBrowser(remote);
    await app?.stop();
    await data.dispose();
  }
});
