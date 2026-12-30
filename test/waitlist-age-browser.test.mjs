import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { testPool } from './helpers/pg-pool.ts';

import { atRestContext } from '../scripts/design/layout-checks.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { securityCopy } from '../src/copy/security.ts';
import { seedMemberSession } from './helpers/member-session-fixture.ts';
import { attachPageSession } from './helpers/session-page.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// E2-05 (PL-OQ-13) removed the 13+ form and its privacy, accessibility and
// layout cases; the form every visitor sees is what the existing suites
// check (test/signup-form-rendered-page.test.mjs, test/accessibility.test.mjs).
// What stays: /me offers no giveaway widget to a session without a member,
// and the giveaway route refuses that session, with `giveaway.open` on.

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const browserContainer = `velskins-age13-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const turnstileHost = 'challenges.cloudflare.com';
const siteverifyStub = `data:text/javascript,${encodeURIComponent(`
  import { mock } from 'node:test';
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-27T00:00:00.000Z') });
  const fetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    if (String(input) !== 'https://${turnstileHost}/turnstile/v0/siteverify')
      return fetch(input, init);
    const token = new globalThis.URLSearchParams(init.body).get('response');
    return Promise.resolve(Response.json(token === 'browser-challenge-1' ||
      token === 'browser-challenge-2' ? { success: true } :
      { success: false, 'error-codes': ['invalid-input-response'] }));
  };
`)}`;

let browser;
let browserServer;
let server;
let origin;
let admin;
let databaseName;
let memberSession;
let memberFixtureUrl;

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
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  browserServer.stdout.setEncoding('utf8');
  browserServer.stderr.setEncoding('utf8');
  browserServer.stdout.on('data', (chunk) => (output += chunk));
  browserServer.stderr.on('data', (chunk) => (output += chunk));
  try {
    for (let attempt = 0; attempt < 720; attempt += 1) {
      if (output.includes('Listening on'))
        return `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
      if (browserServer.exitCode !== null)
        throw new Error(`The Playwright server exited.\n${output}`);
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
    throw new Error(`The Playwright server did not start.\n${output}`);
  } catch (error) {
    await stopBrowserServer();
    throw error;
  }
}

async function stopBrowserServer() {
  await execFileAsync('docker', ['rm', '--force', browserContainer]).catch(
    (error) => {
      if (!String(error.stderr).includes('No such container')) throw error;
    },
  );
  if (browserServer !== undefined && browserServer.exitCode === null) {
    const exited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await exited;
  }
}

before(async () => {
  await ensureAppBuild();
  databaseName = `velskins_age13_browser_${randomUUID().replaceAll('-', '')}`;
  admin = testPool({ connectionString: adminUrl });
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  const databaseUrl = url.toString();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await execFileAsync(
    'npx',
    ['tsx', 'src/server/db/run-migrations.ts', 'e11-8-06-browser-test'],
    {
      cwd: root,
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: databaseUrl,
        VELSKINS_APP_DB_PASSWORD: appPassword,
      },
    },
  );
  const database = testPool({ connectionString: databaseUrl });
  await database.query(
    `INSERT INTO campaign_flag (key, enabled, updated_by)
     VALUES ('giveaway.open', true, 'e11-8-06-test'),
            ('signup.enabled', true, 'e11-8-06-test')`,
  );
  memberFixtureUrl = databaseUrl;
  memberSession = await seedMemberSession(databaseUrl);
  await database.end();
  server = await startAppServer({
    label: 'waitlist age browser checks',
    cwd: root,
    nodeArguments: ['--import', siteverifyStub],
    env: (port) => ({
      ADMIN_CREDENTIAL: 'age13-browser-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseUrl.replace(
        /\/\/[^@]+@/u,
        `//velskins_app:${appPassword}@`,
      ),
      EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
      IP_PREFIX_PEPPER: 'age13-browser-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'age13-browser-referral-secret',
      RESEND_API_KEY: 'age13-browser-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'age13-browser-turnstile-secret',
      HOST: '0.0.0.0',
    }),
  });
  origin = `http://host.docker.internal:${server.port}`;
  browser = await connectBrowser(await startBrowserServer());
});

after(async () => {
  await browser?.close();
  await stopBrowserServer();
  await server?.stop();
  if (admin !== undefined) {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [databaseName],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    await admin.end();
  }
});

test('the session page offers no giveaway widget to a visitor without a member', async () => {
  const context = await browser.newContext(atRestContext);
  try {
    const page = await context.newPage();
    await attachPageSession(
      page,
      origin,
      `http://127.0.0.1:${server.port}`,
      memberSession.cookie,
    );
    const response = await page.goto(`${origin}/me`, { waitUntil: 'load' });
    assert.equal(response.status(), 200);
    assert.equal(
      await page
        .locator('[data-giveaway-form], [data-member-field="giveawayEntries"]')
        .count(),
      0,
    );
    assert.equal(
      await page
        .getByRole('button', { name: securityCopy.signOut })
        .isVisible(),
      true,
    );
    assert.equal(new URL(page.url()).hash, '');
  } finally {
    await context.close();
  }
});

test('without a member the giveaway route refuses the session and creates no entry', async () => {
  const pool = testPool({ connectionString: memberFixtureUrl });
  try {
    const url = `http://127.0.0.1:${server.port}`;
    const before = (await pool.query('SELECT * FROM giveaway_entry')).rows;
    const response = await globalThis.fetch(url + '/api/me/giveaway', {
      method: 'POST',
      headers: { Origin: url, Cookie: memberSession.cookie },
      body: new globalThis.URLSearchParams({ csrf: memberSession.csrf }),
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'session_required');
    assert.deepEqual(
      (await pool.query('SELECT * FROM giveaway_entry')).rows,
      before,
    );
  } finally {
    await pool.end();
  }
});
