import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

import axe from 'axe-core';
import { testPool } from './helpers/pg-pool.ts';

import {
  leaderboardCopy,
  leaderboardPanelCopy,
} from '../src/copy/leaderboard.ts';
import { securityCopy } from '../src/copy/security.ts';
import { seedMemberSession } from './helpers/member-session-fixture.ts';
import { attachPageSession } from './helpers/session-page.mjs';
import { createPool } from '../src/server/db/pool.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import { createSharedLeaderboardSnapshotStore } from '../src/server/leaderboard/persisted.ts';
import { createRankingIntegrityService } from '../src/server/referral/ranking.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import {
  checkPageLayout,
  designThemes,
  designWidths,
  enforcedPages,
} from '../scripts/design/layout-checks.mjs';
import { captureContactSheet } from '../scripts/design/contact-sheet.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import { entranceEnded } from './helpers/motion.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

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
const browserContainer = 'velskins-member-design-' + process.pid;
const turnstileHost = 'challenges.cloudflare.com';

async function fixture() {
  const name = 'velskins_member_design_' + randomUUID().replaceAll('-', '');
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
      ['tsx', 'src/server/db/run-migrations.ts', 'e11-5-08-test'],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: fixtureUrl.toString(),
          VELSKINS_APP_DB_PASSWORD: appPassword,
        },
      },
    );
    const ids = { left: randomUUID() };
    // E4-02 (items 11, 16(b) and 41): only a verified member counts, so each
    // ranked person signs in with Steam and confirms an e-mail through the
    // e-mail step. The stored referral count and code stay the fixture's own.
    const memberPool = createPool(fixtureUrl.toString());
    const verified = async (key, email, code, referrals, verifiedAt) => {
      try {
        const member = await submitMemberEmail(memberPool, verifiedAt, {
          email,
        });
        await verifyFixtureMember(memberPool, verifiedAt, member.token);
        ids[key] = member.id;
      } catch (error) {
        await memberPool.close();
        throw error;
      }
      await database.query(
        'UPDATE subscriber SET referral_code = $2, confirmed_referrals = $3 WHERE id = $1',
        [ids[key], code, referrals],
      );
    };
    await verified(
      'member',
      'member-design@example.test',
      'MEMBER234567',
      2,
      new Date('2026-10-02T10:00:00Z'),
    );
    await verified(
      'fresh',
      'fresh-design@example.test',
      'FRESH2345678',
      0,
      new Date('2026-10-02T10:01:00Z'),
    );
    await verified(
      'leader',
      'leader-design@example.test',
      'LEADER234567',
      5,
      new Date('2026-10-02T09:00:00Z'),
    );
    await verified(
      'runnerUp',
      'runner-design@example.test',
      'RUNNER234567',
      2,
      new Date('2026-10-02T11:00:00Z'),
    );
    await memberPool.close();
    await database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,unsubscribed_at,referral_code) VALUES ($1,$2,$2,'example.test','unsubscribed',$3,$3,'LEFT23456789')",
      [ids.left, 'left-design@example.test', new Date('2026-10-02T12:00:00Z')],
    );
    const pool = createPool(fixtureUrl.toString());
    try {
      await seedGiveawayEntryRows(pool, ids.member, 4, {
        rulesVersion: '2026-09',
      });
      await createSharedLeaderboardSnapshotStore(
        pool,
        createRankingIntegrityService(pool),
        () => new Date('2026-10-02T12:30:00.000Z'),
      ).refresh();
    } finally {
      await pool.close();
    }
    // E5-14: member.dashboard defaults to off; this fixture's /me has it on.
    // E4-12: so does leaderboard.public; this fixture's board has it on.
    await database.query(
      "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ('giveaway.visible',true,'e11-5-08-test'), ('member.dashboard',true,'e11-5-08-test'), ('leaderboard.public',true,'e11-5-08-test')",
    );
    const session = await seedMemberSession(appUrl.toString());
    return {
      appUrl: appUrl.toString(),
      database,
      fixtureUrl: fixtureUrl.toString(),
      ids,
      session,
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
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    await admin.query('DROP DATABASE "' + name + '"');
    await admin.end();
    throw error;
  }
}

// The browser container logs Playwright's browser channel (DEBUG=pw:browser)
// to its stderr, and the last 200 lines are kept, in memory only, for the
// error of a failed contact-sheet capture (founder decision D-205,
// 2026-12-26, G3-3-B3; docs/testing/strategy.md#unable-to-capture-screenshot).
// run-server itself passes no browser log lines, so the container first puts
// test/helpers/chromium-stderr-wrapper.sh in place of the image's Chromium
// executable; the wrapper copies Chromium's stderr to the container's stderr
// and writes browserWrapperStart there first (founder decision D-206).
const browserLogLines = 200;
const browserExecutable =
  '/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell';
const browserWrapperStart = 'velskins-chromium-stderr-wrapper: start';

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
      '--env',
      'DEBUG=pw:browser',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      root + ':/work:ro',
      '--workdir',
      '/work',
      browserImage,
      'sh',
      '-c',
      'set -e; mv "$0" "$0.real"; ' +
        'cp /work/test/helpers/chromium-stderr-wrapper.sh "$0"; ' +
        'chmod 755 "$0"; exec "$@"',
      browserExecutable,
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
  const stderrTail = [];
  let stderrLine = '';
  server.stdout.on('data', (chunk) => {
    output += chunk;
  });
  server.stderr.setEncoding('utf8');
  server.stderr.on('data', (chunk) => {
    output += chunk;
    const lines = (stderrLine + chunk).split('\n');
    stderrLine = lines.pop();
    stderrTail.push(...lines);
    stderrTail.splice(0, stderrTail.length - browserLogLines);
  });
  const browserLog = () =>
    [...stderrTail, ...(stderrLine === '' ? [] : [stderrLine])]
      .slice(-browserLogLines)
      .join('\n');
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
      browserLog,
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

// E11.5-11r named rewrite (founder-authorised 2026-11-11): axe reads the page
// at rest. This suite reads within about 100ms of load, while an entrance can
// still be fading, so it first waits, bounded at 2s, for the first-paint
// entrance (E11.5-11l's entranceEnded, `[data-enter]`) and the leaderboard
// rows' first entrance (`[data-row-enter]`). Animations are filtered by
// target: the loading spinner loops forever and is not waited on. Where no
// entrance runs, the wait returns at once.
async function rowEntranceEnded(page) {
  const entering = () =>
    page.evaluate(
      () =>
        globalThis.document
          .getAnimations()
          .filter((animation) =>
            animation.effect?.target?.matches?.('[data-row-enter]'),
          ).length,
    );
  for (let attempt = 0; (await entering()) > 0; attempt += 1) {
    assert.ok(attempt < 40, 'the row entrance ends within 2 seconds');
    await new Promise((resolve) => globalThis.setTimeout(resolve, 50));
  }
}

async function axeViolations(page) {
  await entranceEnded(page);
  await rowEntranceEnded(page);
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

async function renderedFigure(page, selector) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const style = globalThis.getComputedStyle(element);
      return {
        family: style.fontFamily,
        numeric: style.fontVariantNumeric,
        text: element.textContent.trim(),
      };
    });
}

test('the member page and the leaderboard render every state from their sources, accessibly', async () => {
  await ensureAppBuild();
  const data = await fixture();
  let app;
  let remote;
  try {
    app = await startAppServer({
      label: 'Member and leaderboard redesign',
      readyPath: '/leaderboard',
      env: () => ({
        ADMIN_CREDENTIAL: 'member-design-admin-credential-32-chars',
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        DATABASE_URL: data.appUrl,
        HOST: '0.0.0.0',
        IP_PREFIX_PEPPER: 'member-design-prefix-pepper',
        REFERRAL_SIGNING_SECRET: 'member-design-referral-secret',
        RESEND_API_KEY: 'member-design-resend-key',
        RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
        RESEND_KEY_MODE: 'test',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        WEEKLY_SEND_UTC: '2@09:00',
      }),
    });
    remote = await startBrowser();
    // The wrapper's start line reaches this process through `docker run`'s
    // stderr stream, which may trail the connection by a moment.
    for (
      let attempt = 0;
      attempt < 40 && !remote.browserLog().includes(browserWrapperStart);
      attempt += 1
    ) {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
    assert.ok(
      remote.browserLog().includes(browserWrapperStart),
      'the browser log holds the Chromium wrapper start line',
    );
    const origin = 'http://host.docker.internal:' + app.port;
    const hostOrigin = 'http://127.0.0.1:' + app.port;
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

    const fetchHtml = async (path, cookie) => {
      const response = await globalThis.fetch(hostOrigin + path, {
        headers: cookie ? { Cookie: cookie } : {},
      });
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('set-cookie'), null, path);
      return response.text();
    };

    // Every figure on the member card matches the shared status computation
    // the emails use.
    const statusPool = createPool(data.fixtureUrl);
    let memberStatus;
    let freshStatus;
    try {
      const referrals = createReferralService(statusPool);
      memberStatus = await referrals.status(data.ids.member);
      freshStatus = await referrals.status(data.ids.fresh);
    } finally {
      await statusPool.close();
    }
    assert.equal(memberStatus.giveawayEntries, 4);
    assert.equal(memberStatus.confirmedReferrals, 2);
    assert.equal(freshStatus.giveawayEntries, 0);

    const memberHtml = await fetchHtml('/me', data.session.cookie);
    const freshHtml = await fetchHtml('/me');
    for (const forbidden of [
      data.ids.member,
      data.ids.fresh,
      'member-design@example.test',
      'fresh-design@example.test',
      'FRESH2345678',
      'LEADER234567',
    ]) {
      assert.ok(!memberHtml.includes(forbidden), forbidden);
    }
    assert.ok(!freshHtml.includes('MEMBER234567'));

    const page = await remote.browser.newPage();
    await stubTurnstileScript(page);
    const requests = [];
    // Only network requests matter; Turnstile's frame also loads about: and
    // blob: documents, which reach no host.
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith('http')) requests.push(url.host);
    });
    await attachPageSession(page, origin, hostOrigin, data.session.cookie);
    await page.goto(origin + '/me');
    assert.equal(
      await page.getByRole('heading', { name: securityCopy.signedIn }).count(),
      1,
    );
    assert.equal(
      await page.locator('form[action="/auth/sign-out"]').count(),
      1,
    );
    assert.equal(
      await page
        .locator(
          '[data-member-card], [data-member-field], [data-referral-link], .cf-turnstile',
        )
        .count(),
      0,
    );
    assert.doesNotMatch(memberHtml, /\bconfirm\(|beforeunload/u);
    assert.ok(
      requests.every(
        (host) => host === new URL(origin).host || host === turnstileHost,
      ),
      requests.join(', '),
    );
    assert.deepEqual(await page.context().cookies(), []);
    await page.close();

    assert.doesNotMatch(freshHtml, /data-member-field="giveawayEntries"/u);
    assert.doesNotMatch(freshHtml, /data-access-wave/u);
    assert.ok(freshHtml.includes(securityCopy.signedOut));
    assert.doesNotMatch(
      freshHtml,
      /data-member-dashboard|action="\/auth\/sign-out"/u,
    );
    assert.equal(
      freshHtml,
      await fetchHtml('/me', '__Host-velskins_session=invalid'),
    );

    // The leaderboard: the snapshot as stored, short and unpadded, with its age.
    // The web process loads the persisted snapshot into its cache on demand.
    let snapshot;
    for (let attempt = 0; attempt < 60 && !snapshot?.entries; attempt += 1) {
      if (attempt > 0)
        await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
      snapshot = await (
        await globalThis.fetch(hostOrigin + '/api/leaderboard')
      ).json();
    }
    // Four verified, unflagged people: a short board, never padded to ten.
    assert.equal(snapshot.entries.length, 4);
    const board = await remote.browser.newPage();
    const boardRequests = [];
    board.on('request', (request) =>
      boardRequests.push(new URL(request.url()).host),
    );
    await board.goto(origin + '/leaderboard');
    await board.locator('.leaderboard-entry').first().waitFor();
    assert.equal(await board.locator('.leaderboard-entry').count(), 4);
    assert.deepEqual(
      await board
        .locator('.leaderboard-entry')
        .evaluateAll((rows) =>
          rows.map((row) => [
            row.querySelector('.leaderboard-rank').textContent,
            row.querySelector('.leaderboard-handle').textContent,
            row.querySelector('.leaderboard-count').textContent,
          ]),
        ),
      // E5-09 named rewrite (founder-authorised 2026-12-28): the §4.9
      // table, the rank and count cells showing only their figure.
      snapshot.entries.map((entry) => [
        String(entry.rank),
        leaderboardCopy.handle(entry.display_handle),
        String(entry.confirmed_referrals),
      ]),
    );
    for (const selector of [
      '.leaderboard-rank-figure',
      '.leaderboard-count-figure',
    ]) {
      const figure = await renderedFigure(board, selector);
      assert.match(figure.family, /mono/iu, selector);
      assert.equal(figure.numeric, 'tabular-nums', selector);
    }
    const meta = await board.locator('[data-leaderboard-meta]').textContent();
    // E5-09 named rewrite (founder-authorised 2026-12-28): "Updated {time}".
    assert.match(meta, /Updated /u);
    assert.deepEqual(
      (
        await board.locator('[data-leaderboard-counts] li').allTextContents()
      ).map((line) => line.trim()),
      leaderboardPanelCopy.counts.lines,
    );
    const join = board.locator('[data-leaderboard-cta] a');
    assert.equal(await join.getAttribute('href'), '/#join');
    assert.equal(
      (await join.textContent()).trim(),
      leaderboardPanelCopy.cta.join,
    );
    assert.equal(
      await board
        .locator('[data-leaderboard-section] [data-leaderboard-cta]')
        .count(),
      1,
    );
    assert.ok(boardRequests.every((host) => host === new URL(origin).host));
    await board.close();

    // Layout checks and axe on both session states and on the leaderboard.
    const states = [
      ['signed-in', '/me', 'form[action="/auth/sign-out"]'],
      ['signed-out', '/me', 'main h1'],
      ['leaderboard', '/leaderboard', '.leaderboard-entry'],
    ];
    const checkStates = async (entries) => {
      for (const width of designWidths) {
        for (const theme of designThemes) {
          for (const [label, path, ready] of entries) {
            const context = await remote.browser.newContext({
              viewport: { width, height: 900 },
              colorScheme: theme,
            });
            try {
              await stubTurnstileScript(context);
              const statePage = await context.newPage();
              if (label === 'signed-in')
                await attachPageSession(
                  statePage,
                  origin,
                  hostOrigin,
                  data.session.cookie,
                );
              await statePage.goto(origin + path);
              await statePage.locator(ready).first().waitFor();
              assert.deepEqual(
                await checkPageLayout(statePage),
                [],
                label + ' at ' + width + 'px in ' + theme,
              );
              if (width === 390 || width === 1440) {
                assert.deepEqual(
                  await axeViolations(statePage),
                  [],
                  label + ' axe at ' + width + 'px in ' + theme,
                );
              }
            } finally {
              await context.close();
            }
          }
        }
      }
    };
    await checkStates(states);

    const captures = await captureContactSheet({
      origin,
      browserEndpoint: remote.browserEndpoint,
      browserLog: remote.browserLog,
      output: '.design-contact-sheets/e11-5-08',
      entries: [
        { route: '/me', state: 'me-signed-in' },
        { route: '/me', state: 'me-signed-out' },
        {
          route: '/leaderboard',
          state: 'leaderboard',
          actions: [
            { action: 'waitFor', selector: '.leaderboard-entry:first-child' },
          ],
        },
      ].map((entry) => ({
        ...entry,
        async setup(context) {
          await stubTurnstileScript(context);
          if (entry.state === 'me-signed-in')
            await attachPageSession(
              context,
              origin,
              hostOrigin,
              data.session.cookie,
            );
        },
      })),
    });
    assert.equal(
      captures.length,
      designWidths.length * designThemes.length * 3,
    );
    assert.deepEqual(
      captures
        .filter((capture) => capture.layoutIssues.length > 0)
        .map(({ state, width, theme, layoutIssues }) => ({
          state,
          width,
          theme,
          layoutIssues,
        })),
      [],
    );

    // With member.dashboard off the session still signs in, and /me shows
    // the unavailable state with no member data.
    await data.database.query(
      "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ('member.dashboard',false,'e11-5-08-test') ON CONFLICT (key) DO UPDATE SET enabled=EXCLUDED.enabled",
    );
    await new Promise((resolve) =>
      globalThis.setTimeout(resolve, flagCacheTtlMilliseconds + 100),
    );
    const disabledResponse = await globalThis.fetch(hostOrigin + '/me', {
      headers: { Cookie: data.session.cookie },
    });
    const disabledHtml = await disabledResponse.text();
    assert.equal(disabledResponse.status, 200);
    assert.ok(disabledHtml.includes(securityCopy.signedIn));
    assert.doesNotMatch(disabledHtml, /MEMBER234567|data-member-dashboard/u);
    for (const width of designWidths) {
      for (const theme of designThemes) {
        const context = await remote.browser.newContext({
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        try {
          const disabledPage = await context.newPage();
          await attachPageSession(
            disabledPage,
            origin,
            hostOrigin,
            data.session.cookie,
          );
          await disabledPage.goto(origin + '/me');
          assert.deepEqual(
            await checkPageLayout(disabledPage),
            [],
            'member-disabled at ' + width + 'px in ' + theme,
          );
          if (width === 390 || width === 1440)
            assert.deepEqual(
              await axeViolations(disabledPage),
              [],
              'member-disabled axe in ' + theme,
            );
        } finally {
          await context.close();
        }
      }
    }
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
