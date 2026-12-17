import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

import axe from 'axe-core';
import { Pool } from 'pg';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import {
  earlyAccess,
  ladderPresentationConfiguration,
} from '../src/server/referral/ladder-presentation.ts';
import { accessWindowBands } from '../src/server/referral/config.ts';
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
  const admin = new Pool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  const database = new Pool({ connectionString: fixtureUrl.toString() });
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
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status) VALUES ($1,$2,$2,'example.test','pending')",
      [subscriberId, 'verify-design@example.test'],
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
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status) VALUES ($1,$2,$2,'example.test','pending')",
      [otherSubscriberId, 'verify-design-flags@example.test'],
    );
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify','2099-01-01T00:00:00Z')",
      [
        otherTokenId,
        otherSubscriberId,
        createHash('sha256').update(otherToken).digest(),
      ],
    );
    // E11.5-11q (founder-authorised 2026-11-10): the survey turns into its
    // result for good once saved or skipped, so the skip runs on this third
    // subscriber's own success page.
    const skipSubscriberId = randomUUID();
    const skipTokenId = randomUUID();
    const skipToken = deriveEmailToken(
      skipTokenId,
      process.env.EMAIL_TOKEN_SECRET,
    );
    await database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status) VALUES ($1,$2,$2,'example.test','pending')",
      [skipSubscriberId, 'verify-design-skip@example.test'],
    );
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify','2099-01-01T00:00:00Z')",
      [
        skipTokenId,
        skipSubscriberId,
        createHash('sha256').update(skipToken).digest(),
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
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status) VALUES ($1,$2,$2,'example.test','pending')",
      [notYetSubscriberId, 'verify-design-not-yet@example.test'],
    );
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'verify','2099-01-01T00:00:00Z')",
      [
        notYetTokenId,
        notYetSubscriberId,
        createHash('sha256').update(notYetToken).digest(),
      ],
    );
    return {
      appUrl: appUrl.toString(),
      database,
      token,
      otherToken,
      skipToken,
      notYetToken,
      subscriberId,
      // Verified members up to the first-members limit, so the next member
      // to verify is placed after it by the real verification order.
      async seedVerifiedMembersUpTo(limit) {
        await database.query(
          "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at) SELECT gen_random_uuid(), 'verify-design-seed-' || n || '@example.test', 'verify-design-seed-' || n || '@example.test', 'example.test', 'verified', now() FROM generate_series(1, $1::integer - (SELECT count(*)::integer FROM subscriber WHERE status = 'verified')) n",
          [limit],
        );
      },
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

// The member's wave 1 line as /me states it, from their stored state.
async function earlyAccessLine(database, where, value) {
  const { rows } = await database.query(
    `SELECT access_window, verification_order_window, confirmed_referrals FROM subscriber WHERE ${where}=$1`,
    [value],
  );
  return earlyAccess({
    accessWindow: rows[0].access_window,
    verificationOrderWindow: rows[0].verification_order_window,
    confirmedReferrals: rows[0].confirmed_referrals,
  }).line;
}

// Text as a reader sees it: Astro escapes the apostrophe in "You're".
const unescaped = (html) =>
  html.replaceAll('&#39;', "'").replaceAll('&amp;', '&');

async function axeViolations(page) {
  await page.addScriptTag({ content: axe.source });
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

test('verification states, exact figures, native actions and flags render accessibly', async () => {
  await ensureAppBuild();
  const data = await fixture();
  let app;
  let remote;
  try {
    const startVerificationApp = () =>
      startAppServer({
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
          RESEND_SENDING_DOMAIN: 'send.valstara.com',
          TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        }),
      });
    app = await startVerificationApp();
    remote = await startBrowser();
    const origin = 'http://host.docker.internal:' + app.port;
    assert.deepEqual(enforcedPages, [
      '/',
      '/verify',
      '/me',
      '/leaderboard',
      '/legit',
      '/guarantee',
      '/about',
      '/terms',
      '/privacy',
      '/privacy/storage',
      '/giveaway/rules',
      '/giveaway/rules/VAL-GW-LAUNCH-20260925-r1',
      '/giveaway/rules/VAL-GW-LAUNCH-20261001-r1',
      '/giveaway/rules/VAL-GW-LAUNCH-20261009-r1',
      '/giveaway/rules/VAL-GW-LAUNCH-20261126-r1',
      '/unsubscribe',
      '/dsr',
      '/giveaway/award',
      '/partners',
      '/partners/apply',
      '/partners/dashboard',
      '/partners/dashboard/flyer',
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

    const confirmation = await remote.browser.newPage();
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
    assert.equal(
      await confirmation
        .locator('[data-referral-progress]')
        .getAttribute('value'),
      '0',
    );
    assert.equal(
      await confirmation
        .locator('[data-referral-progress]')
        .getAttribute('max'),
      '3',
    );
    // E11.7-04: the coupon ladder, with its held condition.
    assert.match(
      successHtml,
      /3 more confirmed referrals to Coupon 1 at 5%\./u,
    );
    assert.match(successHtml, /Coupon 1: 5%/u);
    // Named rewrite (founder-authorised 2026-12-01, D-109): wave 1 in words,
    // the member's own early-access line, and no four-wave badge.
    assert.ok(
      unescaped(successHtml).includes(
        await earlyAccessLine(data.database, 'id', data.subscriberId),
      ),
    );
    assert.doesNotMatch(successHtml, /Access wave/u);
    assert.match(
      successHtml,
      /places their first order, and last 5 years after launch/u,
    );
    assert.doesNotMatch(successHtml, /Tier \d|launch discount|90 days/u);
    assert.equal(await confirmation.locator('input[value="ai"]').count(), 1);
    assert.equal(
      await confirmation.locator('input[value="apparel"]').count(),
      0,
    );
    const successUrl = confirmation.url();
    const surveyButtons = await confirmation
      .locator('[data-survey-form] button')
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const style = globalThis.getComputedStyle(button);
          return [
            style.backgroundColor,
            style.borderColor,
            style.color,
            style.fontSize,
            style.fontWeight,
            style.boxShadow,
          ];
        }),
      );
    assert.deepEqual(surveyButtons[0], surveyButtons[1]);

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
    assert.match(
      await replay.text(),
      /3 more confirmed referrals to Coupon 1 at 5%\./u,
    );
    assert.equal(replay.headers.get('set-cookie'), null);
    await data.database.query(
      "UPDATE subscriber SET confirmed_referrals=2, access_window='wave-2' WHERE id=$1",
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
    assert.match(revisedHtml, /1 more confirmed referral to Coupon 1 at 5%\./u);
    // Named rewrite (founder-authorised 2026-12-01, D-109).
    assert.ok(
      unescaped(revisedHtml).includes(
        await earlyAccessLine(data.database, 'id', data.subscriberId),
      ),
    );
    assert.doesNotMatch(revisedHtml, /Access wave/u);
    for (const marker of ['data-copy-referral', 'data-survey-skip']) {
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
    assert.match(invalidHtml, /action="\/api\/resend-verification"/u);

    const requests = [];
    confirmation.on('request', (request) =>
      requests.push(new URL(request.url()).host),
    );
    assert.equal(
      await confirmation.locator('.verification-native-share').count(),
      0,
    );
    await confirmation.locator('[data-copy-referral]').click();
    assert.match(
      await confirmation.locator('[data-copy-status]').textContent(),
      /Link copied|Select and copy/u,
    );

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
                await axeViolations(page),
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
        { route: confirmPath, state: 'verify-confirmation' },
        {
          route: confirmPath,
          state: 'verify-success',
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
    await confirmation.locator('input[value="ai"]').check();
    await confirmation.locator('input[value="weekly"]').check();
    await confirmation
      .locator('[data-survey-form] button[type="submit"]')
      .click();
    await confirmation.getByText('Your preferences are saved.').waitFor();
    assert.equal(confirmation.url(), successUrl);
    assert.ok(requests.every((host) => host === new URL(origin).host));
    await confirmation.close();
    // Named rewrite (founder-authorised 2026-11-10): the skip runs on its own
    // subscriber's success page, because a saved survey does not come back.
    const skipping = await remote.browser.newPage();
    const skipRequests = [];
    skipping.on('request', (request) =>
      skipRequests.push(new URL(request.url()).host),
    );
    await skipping.goto(
      origin + '/verify?token=' + encodeURIComponent(data.skipToken),
    );
    await skipping.locator('.verification-confirm button').click();
    await skipping.getByText('Your email address is verified.').waitFor();
    const skipUrl = skipping.url();
    await skipping.locator('input[value="ai"]').check();
    await skipping.locator('[data-survey-skip]').click();
    await skipping.getByText("Skipped. We won't ask again.").waitFor();
    assert.equal(skipping.url(), skipUrl);
    assert.ok(skipRequests.every((host) => host === new URL(origin).host));
    await skipping.close();
    const saved = await data.database.query(
      "SELECT answers FROM survey_response WHERE subscriber_id=(SELECT id FROM subscriber WHERE email_normalised='verify-design@example.test')",
    );
    assert.deepEqual(saved.rows[0].answers, {
      category_preference: ['ai'],
      shopping_frequency: 'weekly',
    });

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
      "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ('referral.enabled',false,'e11-5-07-test')",
    );
    await app.stop();
    app = await startVerificationApp();
    const referralOffHtml = await renderOther();
    assert.doesNotMatch(referralOffHtml, /data-referral-card/u);
    assert.doesNotMatch(referralOffHtml, /Share your link/u);
    assert.match(referralOffHtml, /data-access-wave/u);
    assert.match(referralOffHtml, /<form[^>]*data-survey-form/u);
    // D-109 item 2: while referrals are paused, a member not yet in wave 1
    // gets no wave line and no route to it; the heading, its line and the
    // status link still render.
    const [firstMembers] = accessWindowBands;
    await data.seedVerifiedMembersUpTo(firstMembers.maximumVerificationOrder);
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
    const notYet = await data.database.query(
      "SELECT verification_order_window, confirmed_referrals FROM subscriber WHERE email_normalised='verify-design-not-yet@example.test'",
    );
    assert.equal(notYet.rows[0].verification_order_window, 'wave-2');
    assert.ok(
      notYet.rows[0].confirmed_referrals <
        ladderPresentationConfiguration.waveOneReferrals,
    );
    assert.doesNotMatch(notYetOffHtml, /data-access-wave/u);
    assert.doesNotMatch(notYetOffHtml, /to get early access/u);
    assert.match(notYetOffHtml, /Your email address is verified\./u);
    assert.match(notYetOffHtml, /Your place is confirmed\./u);
    assert.match(notYetOffHtml, /\/me\?t=/u);

    await data.database.query(
      "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ('survey.enabled',false,'e11-5-07-test')",
    );
    await data.database.query(
      "UPDATE campaign_flag SET enabled=true WHERE key='referral.enabled'",
    );
    await app.stop();
    app = await startVerificationApp();
    const surveyOffHtml = await renderOther();
    assert.match(surveyOffHtml, /data-referral-card/u);
    assert.doesNotMatch(surveyOffHtml, /<form[^>]*data-survey-form/u);

    await data.database.query(
      "UPDATE campaign_flag SET enabled=false WHERE key='referral.enabled'",
    );
    await app.stop();
    app = await startVerificationApp();
    const bothOffHtml = await renderOther();
    assert.doesNotMatch(bothOffHtml, /data-referral-card/u);
    assert.doesNotMatch(bothOffHtml, /data-referral-progress/u);
    assert.doesNotMatch(bothOffHtml, /<form[^>]*data-survey-form/u);
  } finally {
    await remote?.browser.close();
    await executeFile('docker', ['rm', '--force', browserContainer]).catch(
      () => {},
    );
    if (remote?.server.exitCode === null) {
      const exited = once(remote.server, 'exit');
      remote.server.kill('SIGTERM');
      await exited;
    }
    await app?.stop();
    await data.dispose();
  }
});
