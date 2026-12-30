import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { chromium } from 'playwright';
import { testPool } from './helpers/pg-pool.ts';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { sourcePagePaths } from './helpers/page-inventory.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { inPool } from './helpers/rendered-site.mjs';
import { createPool } from '../src/server/db/pool.ts';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';
import { seedMemberSession } from './helpers/member-session-fixture.ts';
import { securityCopy } from '../src/copy/security.ts';
import {
  partnerAuditStates,
  runPartnerSeed,
} from './helpers/partner-audit.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const emailTokenSecret = 'privacy-test-email-token-secret-32-chars';
const turnstileHost = 'challenges.cloudflare.com';
const turnstileTestSiteKey = '1x00000000000000000000AA';
const turnstileStorageKey = 'cf.turnstile.u';
// E11.5-10: unknown routes answer with the branded 404 page. The branded 500
// page has no URL of its own; it is crawled where it is served, as the
// response to a render that fails because the database is unreachable.
const notFoundPaths = new Set([
  '/404',
  '/not-a-page',
  '/giveaway/rules/not-a-version',
]);
const inducedServerErrorPath = '/verify';
const unreachableDatabaseUrl =
  'postgresql://velskins_app:unreachable@127.0.0.1:1/velskins_unreachable';
const protectedPages = new Set([
  '/',
  '/verify',
  '/me',
  '/dsr',
  // E11.7-05: the partner application form.
  '/partners/apply',
]);

function expectedProtectedFormCount(url, sessionCookie) {
  // The landing page has two signup forms: the hero's, and the closing
  // section's (founder, 2026-12-03), each with its own Turnstile widget.
  if (url.pathname === '/') return sessionCookie === undefined ? 0 : 2;
  if (url.pathname === '/dsr') return url.searchParams.has('t') ? 0 : 1;
  // The emailed link's confirmation is token-authenticated, with no widget.
  if (url.pathname === '/partners/apply')
    return url.searchParams.has('token') ? 0 : 1;
  if (url.pathname === '/verify') return 0;
  if (url.pathname === '/me') return 0;
  // E4-09 item 20: the winner's status page is read-only, with no form.
  if (url.pathname === '/giveaway/award') return 0;
  return 0;
}

async function startBrowser() {
  await removeOrphanedContainers();
  // Finish any cold image pull before timing browser readiness, and use the
  // resulting container ID for both startup and cleanup.
  const { stdout } = await executeFile(
    'docker',
    [
      'create',
      '--quiet',
      ...containerOwnerArguments(),
      '--rm',
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      `${root}:/work:ro`,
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
    { timeout: 180_000 },
  );
  const container = stdout.trim();
  const child = spawn('docker', ['start', '--attach', container], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  async function stopContainer() {
    await executeFile('docker', ['rm', '--force', container]).catch(() => {});
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }

  let output = '';
  let launchError;
  child.once('error', (error) => {
    launchError = error;
  });
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  try {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      if (launchError) throw launchError;
      if (output.includes('Listening on')) {
        const browser = await chromium.connect(
          `ws://127.0.0.1:${await publishedPort(container, 3000)}/`,
        );
        return {
          browser,
          async close() {
            try {
              await browser.close();
            } finally {
              await stopContainer();
            }
          },
        };
      }
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error(output);
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
    throw new Error(`Playwright container did not start: ${output}`);
  } catch (error) {
    await stopContainer();
    throw error;
  }
}

async function withDatabase(run) {
  const name = `velskins_e1105_${randomUUID().replaceAll('-', '')}`;
  const admin = testPool({ connectionString: adminUrl });
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const appUrl = new URL(url);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const database = testPool({ connectionString: url.toString() });
  await admin.query(`CREATE DATABASE "${name}"`);
  try {
    await executeFile(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', 'e11-05-page-test'],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: url.toString(),
          VELSKINS_APP_DB_PASSWORD: appPassword,
        },
      },
    );
    await run(database, appUrl.toString());
  } finally {
    await database.end();
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  }
}

async function seedEmailLinkedPages(database, applicationUrl) {
  const verifiedId = randomUUID();
  const pendingId = randomUUID();
  await database.query(
    `INSERT INTO subscriber
      (id, email, email_normalised, email_domain, status, verified_at,
       referral_code)
     VALUES ($1, 'privacy-owner@example.test', 'privacy-owner@example.test',
       'example.test', 'verified', $3, 'PREVACY23456'),
       ($2, 'privacy-pending@example.test', 'privacy-pending@example.test',
       'example.test', 'pending', NULL, NULL)`,
    [verifiedId, pendingId, new Date('2026-10-01T00:00:00.000Z')],
  );
  const tokens = {};
  for (const [purpose, subscriberId] of [
    ['status', verifiedId],
    ['unsubscribe', verifiedId],
    ['verify', pendingId],
  ]) {
    const id = randomUUID();
    const token = createHmac('sha256', emailTokenSecret)
      .update(id, 'utf8')
      .digest('base64url');
    await database.query(
      `INSERT INTO verification_token
        (id, subscriber_id, token_hash, purpose, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        subscriberId,
        createHash('sha256').update(token).digest(),
        purpose,
        new Date('2099-01-01T00:00:00.000Z'),
      ],
    );
    tokens[purpose] = token;
  }
  const drawId = randomUUID();
  const entryId = randomUUID();
  const awardId = randomUUID();
  // E4-09 item 22 (a): a fixture version in the Velskins pattern (P-048).
  const rulesVersion = 'VS-GW1-20270115-r1';
  await database.query(
    `INSERT INTO campaign_flag (key, enabled, updated_by)
     VALUES ('giveaway.visible', true, 'privacy-audit'), ('giveaway.open', true, 'privacy-audit')
     ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
  );
  await database.query(
    `INSERT INTO giveaway_draw (id, executed_by)
     VALUES ($1, 'privacy-audit')`,
    [drawId],
  );
  await database.query(
    `INSERT INTO giveaway_entry
       (id, subscriber_id, method, entries, rules_version, rules_sha256)
     VALUES ($1, $2, 'base', 1, $3, decode($4, 'hex'))`,
    [entryId, verifiedId, rulesVersion, 'ab'.repeat(32)],
  );
  await database.query(
    `INSERT INTO giveaway_draw_snapshot_row
       (draw_id, entry_id, subscriber_id, method, rules_version, rules_sha256)
     VALUES ($1, $2, $3, 'base', $4, decode($5, 'hex'))`,
    [drawId, entryId, verifiedId, rulesVersion, 'ab'.repeat(32)],
  );
  await database.query(
    `INSERT INTO giveaway_draw_selection
       (draw_id, position, subscriber_id, entry_id, is_winner)
     VALUES ($1, 1, $2, $3, true)`,
    [drawId, verifiedId, entryId],
  );
  await database.query(
    `UPDATE giveaway_draw SET
       snapshot_committed_at = '2026-10-01T00:00:00Z',
       entry_snapshot_hash = decode($2, 'hex'), snapshot_count = 1,
       prize_count = 1, rules_version = $3,
       rules_sha256 = decode($4, 'hex'),
       drand_chain_hash = decode($5, 'hex'), drand_chain_info = '{}'::jsonb,
       target_round = 1, target_round_at = '2026-10-01T00:06:00Z'
     WHERE id = $1`,
    [drawId, 'cd'.repeat(32), rulesVersion, 'ab'.repeat(32), 'ef'.repeat(32)],
  );
  await database.query(
    `UPDATE giveaway_draw SET state = 'published', seed = $2,
       seed_generated_at = '2026-10-01T00:01:00Z', beacon_round = 1,
       beacon_randomness = decode($3, 'hex'),
       beacon_signature = decode($4, 'hex'), beacon_relay_used = 'test',
       beacon_verified_relays = '["one", "two"]'::jsonb,
       winners = $5::jsonb, reproduced_at = '2026-10-01T00:02:00Z',
       published_at = '2026-10-01T00:02:00Z' WHERE id = $1`,
    [
      drawId,
      'ab'.repeat(32),
      '12'.repeat(32),
      '34'.repeat(48),
      JSON.stringify([verifiedId]),
    ],
  );
  await database.query(
    `INSERT INTO giveaway_award
       (id, draw_id, prize_slot, entry_snapshot_hash, selection_position,
        entry_id, subscriber_id, notified_at, response_deadline_at)
     VALUES ($1, $2, 1, decode($3, 'hex'), 1, $4, $5,
       '2026-10-01T00:03:00Z', '2099-01-01T00:00:00Z')`,
    [awardId, drawId, 'cd'.repeat(32), entryId, verifiedId],
  );
  const dashboard = await seedPartnerDashboard(
    database,
    verifiedId,
    applicationUrl,
  );
  return { ...tokens, awardId, dashboard: dashboard.session };
}

async function withServer(databaseUrl, run, cwd = undefined) {
  // A reserved port below the kernel's ephemeral range (see
  // test/helpers/listen-port.mjs).
  const app = await startAppServer({
    label: 'Privacy-audit',
    readyPath: '/privacy',
    cwd,
    env: (port) => ({
      ADMIN_CREDENTIAL: 'privacy-test-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseUrl,
      EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
      EMAIL_TOKEN_SECRET: emailTokenSecret,
      RESEND_WEBHOOK_SECRET: 'whsec_bG9jYWwtb25seS1yZXNlbmQtd2ViaG9vay1rZXk=',
      BREVO_WEBHOOK_TOKEN: 'privacy-test-brevo-webhook-token-32-chars',
      IP_PREFIX_PEPPER: 'privacy-test-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'privacy-test-referral-secret',
      RESEND_API_KEY: 'privacy-test-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'privacy-test-turnstile-secret',
      HOST: '0.0.0.0',
    }),
  });
  const origin = `http://127.0.0.1:${app.port}`;
  try {
    await run(origin);
  } finally {
    await app.stop();
  }
}

async function crawl(
  browser,
  origin,
  path,
  storageMutation,
  {
    serverError = false,
    notFound = notFoundPaths.has(path),
    sessionCookie,
  } = {},
) {
  const pageUrl = new URL(`http://velskins.test${path}`);
  const pathname = pageUrl.pathname;
  const expectedForms = serverError
    ? 0
    : expectedProtectedFormCount(pageUrl, sessionCookie);
  const page = await browser.newPage();
  const requests = [];
  const turnstileResponses = [];
  const storageAccess = [];
  try {
    await page.exposeBinding('__reportStorageAccess', (_source, entry) => {
      storageAccess.push(entry);
    });
    await page.addInitScript(() => {
      const storageAreas = {
        local: globalThis.localStorage,
        session: globalThis.sessionStorage,
      };
      Object.defineProperty(globalThis, '__readStorageInventory', {
        value: () => ({
          local: Object.keys(storageAreas.local),
          session: Object.keys(storageAreas.session),
        }),
      });
      const cookie = Object.getOwnPropertyDescriptor(
        globalThis.Document.prototype,
        'cookie',
      );
      if (cookie?.get && cookie?.set) {
        Object.defineProperty(globalThis.Document.prototype, 'cookie', {
          configurable: true,
          get() {
            void globalThis.__reportStorageAccess({
              method: 'cookie.get',
              origin: globalThis.location.origin,
            });
            return cookie.get.call(this);
          },
          set(value) {
            void globalThis.__reportStorageAccess({
              method: 'cookie.set',
              origin: globalThis.location.origin,
            });
            cookie.set.call(this, value);
          },
        });
      }
      for (const method of [
        'getItem',
        'setItem',
        'removeItem',
        'clear',
        'key',
      ]) {
        const original = globalThis.Storage.prototype[method];
        globalThis.Storage.prototype[method] = function (...args) {
          void globalThis.__reportStorageAccess({
            method,
            key: args[0] ?? null,
            area: this === storageAreas.local ? 'local' : 'session',
            origin: globalThis.location.origin,
          });
          return original.apply(this, args);
        };
      }
      for (const [area, name] of [
        ['local', 'localStorage'],
        ['session', 'sessionStorage'],
      ]) {
        const storage = storageAreas[area];
        const proxy = new Proxy(storage, {
          ownKeys(target) {
            void globalThis.__reportStorageAccess({
              method: 'keys.enumerate',
              key: null,
              area,
              origin: globalThis.location.origin,
            });
            return Reflect.ownKeys(target);
          },
          get(target, property) {
            if (
              property === 'length' ||
              (typeof property === 'string' &&
                !(property in globalThis.Storage.prototype))
            ) {
              void globalThis.__reportStorageAccess({
                method: 'property.get',
                key: property === 'length' ? null : property,
                area,
                origin: globalThis.location.origin,
              });
            }
            const value = Reflect.get(target, property, target);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
        Object.defineProperty(globalThis, name, {
          configurable: true,
          get: () => proxy,
        });
      }
    });
    page.on('request', (request) => requests.push(request.url()));
    page.on('response', (response) => {
      if (new URL(response.url()).hostname === turnstileHost)
        turnstileResponses.push({
          url: response.url(),
          status: response.status(),
        });
    });
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'velskins.test') {
        if (url.hostname === turnstileHost) {
          await route.continue();
        } else {
          await route.abort();
        }
        return;
      }
      const requestUrl = `${origin}${url.pathname}${url.search}`;
      const options =
        serverError && url.href === pageUrl.href
          ? {
              method: 'POST',
              headers: { Origin: origin },
              body: new globalThis.URLSearchParams({
                token: 'induced-render-error',
              }),
            }
          : sessionCookie === undefined
            ? undefined
            : { headers: { Cookie: sessionCookie } };
      const response = await globalThis.fetch(requestUrl, options);
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(
          [...response.headers].filter(([name]) =>
            [
              'content-type',
              'referrer-policy',
              'cache-control',
              'set-cookie',
              'x-robots-tag',
            ].includes(name),
          ),
        ),
        body: globalThis.Buffer.from(await response.arrayBuffer()),
      });
    });
    const response = await page.goto(pageUrl.toString(), {
      waitUntil: expectedForms > 0 ? 'load' : 'networkidle',
    });
    const protectedForms = page.locator(
      'form:has(.cf-turnstile), form:has([data-turnstile-container])',
    );
    const protectedFormCount = await protectedForms.count();
    assert.equal(
      protectedFormCount,
      expectedForms,
      `${path} protected-form count`,
    );
    if (pathname === '/' && expectedForms > 0) {
      await page.waitForFunction(
        () =>
          globalThis.document.querySelector('velskins-join-block form')
            ?.noValidate,
      );
      await page.locator('#signup-email').fill('privacy-probe@example.test');
      // Each form starts its own Turnstile widget on its first typed input,
      // so the landing page's closing form is typed into too.
      if (pathname === '/')
        await page
          .locator('#signup-close-email')
          .fill('privacy-probe@example.test');
    }
    if (protectedFormCount > 0) {
      const siteKeys = await protectedForms.evaluateAll((forms) =>
        forms.map(
          (form) =>
            form.closest('velskins-join-block')?.getAttribute('data-sitekey') ??
            form.querySelector('.cf-turnstile')?.getAttribute('data-sitekey'),
        ),
      );
      assert.deepEqual(
        siteKeys,
        Array(protectedFormCount).fill(turnstileTestSiteKey),
        `${path} must use Cloudflare's always-pass test site key`,
      );
      try {
        await page.waitForFunction(
          () =>
            [...globalThis.document.querySelectorAll('form')]
              .filter((form) =>
                form.querySelector('.cf-turnstile, [data-turnstile-container]'),
              )
              .every(
                (form) =>
                  (form.querySelector('input[name="turnstile_token"]')?.value ??
                    '') !== '',
              ),
          undefined,
          { timeout: 15_000 },
        );
      } catch {
        assert.fail(
          `${path} protected form did not produce a Turnstile token before submit`,
        );
      }
      const tokens = await protectedForms
        .locator('input[name="turnstile_token"]')
        .evaluateAll((elements) => elements.map((element) => element.value));
      assert.equal(
        tokens.length,
        protectedFormCount,
        `${path} has a token in every protected form`,
      );
      assert.ok(
        tokens.every((token) => token !== ''),
        `${path} has no empty protected-form token`,
      );
      await page.waitForTimeout(5_000);
      assert.ok(
        turnstileResponses.some((entry) => {
          const url = new URL(entry.url);
          return (
            entry.status === 200 &&
            url.hostname === turnstileHost &&
            url.pathname.endsWith('/api.js')
          );
        }),
        `${path} Turnstile loader must execute successfully`,
      );
      assert.ok(
        turnstileResponses.some(
          (entry) =>
            entry.status === 200 &&
            new URL(entry.url).pathname.startsWith(
              '/cdn-cgi/challenge-platform/',
            ),
        ),
        `${path} active Turnstile widget must load its challenge`,
      );
    }
    assert.ok(response, `${path} has a response`);
    const html = await page.content();
    if (serverError) {
      assert.equal(response.status(), 500, `${path} induced render error`);
      assert.match(html, /data-task-state="server-error"/u);
    } else if (notFound) {
      assert.equal(response.status(), 404, `${path} unknown route`);
      assert.match(html, /data-task-state="not-found"/u);
    } else {
      assert.ok(
        response.status() < 500,
        `${path} must not be a server error (got ${response.status()})`,
      );
    }
    if (storageMutation) {
      await page.evaluate(storageMutation);
    }
    const query = pageUrl.searchParams;
    if (pathname === '/partners/dashboard') {
      const headers = await response.allHeaders();
      assert.equal(headers['referrer-policy'], 'same-origin', path);
      assert.equal(headers['cache-control'], 'private, no-store', path);
      assert.equal(headers['x-robots-tag'], 'noindex', path);
      assert.equal(headers['set-cookie'], undefined, path);
      assert.doesNotMatch(html, /page-view\.js/u, path);
      const scripts = await page
        .locator('script:not([type="application/ld+json"])')
        .evaluateAll((nodes) =>
          nodes.map((node) => ({
            src: node.getAttribute('src'),
            body: node.textContent,
          })),
        );
      assert.equal(scripts.length, 0, `${path} must ship no executable script`);
      const authenticated = sessionCookie !== undefined;
      assert.equal(
        await page.locator('input[name="settings_token"]').count(),
        authenticated ? 1 : 0,
      );
      if (!authenticated) {
        assert.equal(
          await page
            .locator('main form[action="/auth/steam/start"][method="post"]')
            .count(),
          1,
        );
      }
    }
    if (pathname === '/dsr' && query.has('t')) {
      assert.ok(
        !html.includes('challenges.cloudflare.com'),
        `${path} must be token-authenticated without Turnstile`,
      );
      assert.ok(
        html.includes('name="token"'),
        `${path} must carry its purpose-bound token`,
      );
    }
    if (!serverError && pathname === '/me' && sessionCookie !== undefined) {
      assert.ok(
        html.includes(securityCopy.signedIn) && html.includes('/auth/sign-out'),
        `${path} must render the session view`,
      );
    }
    if (
      pathname === '/giveaway/award' &&
      query.has('t') &&
      query.get('t') !== 'invalid'
    ) {
      assert.ok(
        html.includes('data-task-state="notified"'),
        `${path} must render the seeded award's read-only status`,
      );
      assert.equal(
        await page.locator('main form').count(),
        0,
        `${path} must render no form in main (E4-09 item 20)`,
      );
    }
    const storage = await page.evaluate(() =>
      globalThis.__readStorageInventory(),
    );
    assert.deepEqual(
      storage.local,
      [],
      `${path} wrote first-party local storage`,
    );
    assert.deepEqual(
      storage.session,
      [],
      `${path} wrote session storage during page load`,
    );
    assert.deepEqual(
      await page.context().cookies(),
      [],
      `${path} set a cookie`,
    );
    const offOrigin = requests.filter(
      (url) => new URL(url).hostname !== 'velskins.test',
    );
    const hosts = new Set(offOrigin.map((url) => new URL(url).hostname));
    const hasTurnstileForm =
      html.includes('class="cf-turnstile"') ||
      html.includes('data-turnstile-container');
    if (pathname === '/') {
      assert.equal(
        hasTurnstileForm,
        sessionCookie !== undefined,
        'only the signed-in landing has protected forms',
      );
    }
    assert.equal(
      hasTurnstileForm,
      protectedFormCount > 0,
      `${path} protected-form inventory disagrees with markup`,
    );
    assert.equal(
      hosts.has(turnstileHost),
      hasTurnstileForm,
      `${path} must load Turnstile exactly when its protected form is rendered`,
    );
    for (const host of hosts) {
      assert.ok(
        host === turnstileHost,
        `${path} requested unapproved host ${host}`,
      );
    }
    const isProtectedPage = protectedPages.has(pathname);
    if (hosts.has(turnstileHost)) {
      assert.ok(
        isProtectedPage,
        `${path} loaded Turnstile outside a protected page`,
      );
      assert.match(html, /turnstile_token/u, `${path} needs a Turnstile form`);
    }
    if (!isProtectedPage) {
      assert.ok(!hosts.has(turnstileHost), `${path} loaded Turnstile`);
    }
    assert.ok(
      !requests.some(
        (url) => new URL(url).hostname === 'static.cloudflareinsights.com',
      ),
      `${path} loaded Cloudflare Web Analytics auto-injection`,
    );
    if (html.includes('page-view.js')) {
      assert.ok(
        /<script defer(?:="")? src="\/page-view\.js"/u.test(html),
        `${path} has a same-origin emitter`,
      );
    }
    assert.deepEqual(
      storageAccess.filter(
        (entry) =>
          entry.method.startsWith('cookie.') ||
          !(
            protectedFormCount > 0 &&
            entry.origin === `https://${turnstileHost}` &&
            entry.area === 'local' &&
            entry.key === turnstileStorageKey
          ),
      ),
      [],
      `${path} accessed unlisted browser storage or cookies`,
    );
    if (protectedFormCount === 0) {
      assert.deepEqual(
        storageAccess,
        [],
        `${path} without a protected form accessed browser storage`,
      );
    }
    return { path, status: response.status(), offOrigin };
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await page.close();
  }
}

test('E11-05 allowlist has only the Turnstile host', async () => {
  const allowlist = JSON.parse(
    await readFile(`${root}/scripts/ci/privacy-allowlist.json`, 'utf8'),
  );
  assert.deepEqual(
    allowlist.thirdPartyRequests.map((entry) => entry.host).sort(),
    [turnstileHost],
  );
  assert.equal(
    allowlist.thirdPartyRequests.find((entry) => entry.host === turnstileHost)
      .disclosureContract.article5_3Basis,
    'strictly-necessary-form-security',
  );
  assert.deepEqual(
    allowlist.thirdPartyRequests.find((entry) => entry.host === turnstileHost)
      .disclosureContract.processorStorage,
    {
      origin: `https://${turnstileHost}`,
      key: turnstileStorageKey,
      area: 'local',
      scope: 'active-protected-form',
    },
  );
  const emitter = await readFile(`${root}/public/page-view.js`, 'utf8');
  assert.match(emitter, /fetch\('\/analytics\/api\/send'/u);
  assert.doesNotMatch(emitter, /static\.cloudflareinsights\.com/u);
});

test(
  'E11-05 crawls every rendered route and completes Turnstile on every protected form',
  { timeout: 240_000 },
  async () => {
    await ensureAppBuild();
    const inventory = await sourcePagePaths();
    assert.deepEqual(inventory.dataRoutes, []);
    assert.ok(inventory.astro.length > 0, 'rendered pages must be inventoried');
    const errorPages = ['/not-a-page', '/giveaway/rules/not-a-version'];
    const remote = await startBrowser();
    try {
      await withDatabase(async (database, databaseUrl) => {
        const tokens = await seedEmailLinkedPages(database, databaseUrl);
        const session = await seedMemberSession(databaseUrl);
        const appDatabase = createPool(databaseUrl);
        let joinSession;
        try {
          const member = await seedSteamMember(appDatabase, new Date());
          joinSession = await seedSteamSession(appDatabase, member.steam_id64);
          await database.query(
            `INSERT INTO campaign_flag (key, enabled, updated_by)
             VALUES ('signup.enabled', true, 'privacy-audit'), ('partners.enabled', true, 'privacy-audit')
             ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
          );
        } finally {
          await appDatabase.close();
        }
        const emailLinked = [
          '/verify?token=invalid',
          `/verify?token=${encodeURIComponent(tokens.verify)}`,
          '/me',
          '/unsubscribe?t=invalid',
          `/unsubscribe?t=${encodeURIComponent(tokens.unsubscribe)}`,
          '/giveaway/award?award=invalid&t=invalid',
          `/giveaway/award?award=${tokens.awardId}&t=${encodeURIComponent(tokens.status)}`,
          '/dsr?t=invalid',
          '/dsr?operation=delete',
          '/dsr?operation=delete&t=invalid',
          '/partners/apply?token=invalid',
          '/partners/signup',
        ];
        assert.ok(inventory.routes.includes('/404'));
        assert.ok(inventory.routes.includes('/500'));
        const paths = [
          ...inventory.routes.filter((route) => route !== '/500'),
          ...emailLinked,
          ...errorPages,
        ];
        await withServer(databaseUrl, async (origin) => {
          await assert.rejects(
            crawl(remote.browser, origin, '/privacy', () => {
              void globalThis.localStorage.length;
            }),
            /accessed unlisted browser storage or cookies/u,
            'direct storage length read must fail the page inventory',
          );
          await assert.rejects(
            crawl(remote.browser, origin, '/privacy', () => {
              void globalThis.localStorage['unlisted-key'];
            }),
            /accessed unlisted browser storage or cookies/u,
            'direct storage key read must fail the page inventory',
          );
          await assert.rejects(
            crawl(remote.browser, origin, '/privacy', () => {
              Object.keys(globalThis.localStorage);
            }),
            /accessed unlisted browser storage or cookies/u,
            'storage key enumeration must fail the page inventory',
          );
          const observations = [];
          for (const path of paths)
            observations.push(await crawl(remote.browser, origin, path));
          await crawl(remote.browser, origin, '/', undefined, {
            sessionCookie: joinSession.cookie,
          });
          await crawl(remote.browser, origin, '/me', undefined, {
            sessionCookie: session.cookie,
          });
          await crawl(
            remote.browser,
            origin,
            '/partners/dashboard',
            undefined,
            {
              sessionCookie: tokens.dashboard.cookie,
            },
          );
          const native = await remote.browser.newPage({
            javaScriptEnabled: false,
          });
          try {
            const local = new URL(origin);
            local.hostname = 'host.docker.internal';
            await native.route('https://steamcommunity.com/**', (route) =>
              route.abort(),
            );
            await native.goto(new URL('/partners/dashboard', local).href);
            const form = native.locator(
              'main form[action="/auth/steam/start"][method="post"]',
            );
            assert.equal(await form.count(), 1);
            const submitted = native.waitForResponse(
              (result) =>
                new URL(result.url()).pathname === '/auth/steam/start' &&
                result.request().method() === 'POST',
            );
            await form.locator('button[type="submit"]').press('Enter');
            assert.notEqual((await submitted).status(), 403);
          } finally {
            await native.close();
          }
          assert.equal(observations.length, paths.length);
        });
        await withServer(unreachableDatabaseUrl, async (origin) => {
          await crawl(
            remote.browser,
            origin,
            inducedServerErrorPath,
            undefined,
            { serverError: true },
          );
        });
      });
    } finally {
      await remote.close();
    }
  },
);

test(
  'the crawl visits every partner programme state of the seeded programme: no cookie, no storage beyond Turnstile, no third party beyond Turnstile',
  { timeout: 900_000 },
  async () => {
    // The programme the local seed writes (scripts/seed-partner-programme.ts),
    // crawled as the repository's build serves it: every new route and every
    // changed surface in each GET state test/helpers/partner-audit.mjs lists
    // (a POST's page is the browser audit's), each member's and friend's
    // /me, the verification links, every partner's dashboard. The
    // same crawl as every route above.
    await ensureAppBuild();
    const remote = await startBrowser();
    try {
      await withDatabase(async (_database, databaseUrl) => {
        const manifest = await runPartnerSeed(
          databaseUrl,
          emailTokenSecret,
          'http://localhost:4321',
        );
        const states = partnerAuditStates(manifest).filter(
          (state) =>
            state.post === undefined &&
            state.flags === undefined &&
            // A terminated partner's link answers exactly as a cancelled one
            // (E11.7-09, D-063 Q2); the crawl's own invalid-link path covers
            // that response, and this crawl reads authenticated views only.
            state.state !== 'partners-dashboard-terminated-standard',
        );
        await withServer(databaseUrl, async (origin) => {
          // `/r/{CODE}` is a redirect, not a page: 302, no store, no cookie.
          for (const state of states.filter((item) => item.redirectsTo)) {
            const response = await globalThis.fetch(`${origin}${state.path}`, {
              redirect: 'manual',
            });
            assert.equal(response.status, 302, state.path);
            assert.equal(
              response.headers.get('location'),
              state.redirectsTo,
              state.path,
            );
            assert.equal(response.headers.get('cache-control'), 'no-store');
            assert.equal(response.headers.get('set-cookie'), null);
          }
          // Each path or seeded member once; each short link keeps its probe.
          const visits = states.map((state) => ({
            path: state.redirectsTo ?? state.path,
            paused: state.paused ?? false,
            steamId64: state.steamId64,
          }));
          visits.push(
            ...manifest.verifyReplays.map((entry) => ({
              path: entry.path,
              paused: false,
              steamId64: undefined,
            })),
          );
          assert.ok(visits.length >= 30, `${visits.length} partner paths`);
          assert.ok(
            visits.some((visit) => visit.paused),
            'a paused dashboard is crawled',
          );
          const sessionDatabase = createPool(databaseUrl);
          let observed;
          try {
            observed = await inPool(visits, 4, async ({ path, steamId64 }) => {
              const session =
                steamId64 === undefined
                  ? undefined
                  : await seedSteamSession(sessionDatabase, steamId64);
              return crawl(remote.browser, origin, path, undefined, {
                notFound: false,
                sessionCookie: session?.cookie,
              });
            });
          } finally {
            await sessionDatabase.close();
          }
          assert.equal(observed.length, visits.length);
          for (const [index, result] of observed.entries())
            assert.ok(
              result.offOrigin.every(
                (url) => new URL(url).hostname === turnstileHost,
              ),
              `${visits[index].path} made a third-party request beyond Turnstile`,
            );
        });
      });
    } finally {
      await remote.close();
    }
  },
);
