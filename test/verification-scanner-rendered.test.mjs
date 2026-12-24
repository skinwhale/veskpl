import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { promisify } from 'node:util';
import test from 'node:test';

import { Pool } from 'pg';
import { productionResendSendingDomain } from '../src/server/config.ts';
import { createPool } from '../src/server/db/pool.ts';
import {
  seedSteamMember,
  seedSteamSession,
  submitMemberEmail,
} from './helpers/steam-member-fixture.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import { startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';

const executeFile = promisify(execFile);
const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const serverStartupTimeoutMilliseconds = 30_000;

async function stopServer(server) {
  if (
    server?.pid === undefined ||
    server.exitCode !== null ||
    server.signalCode !== null
  )
    return;
  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  await exited;
}

// The server gets a reserved port below the kernel's ephemeral range and
// retries only a lost bind race (test/helpers/listen-port.mjs).
async function startServer(databaseUrl) {
  const app = await startAppServer({
    label: 'Rendered-page test',
    startupTimeoutMilliseconds: serverStartupTimeoutMilliseconds,
    env: () => ({
      ADMIN_CREDENTIAL: 'rendered-page-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseUrl,
      IP_PREFIX_PEPPER: 'rendered-page-test-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'rendered-page-test-referral-secret',
      RESEND_API_KEY: 'rendered-page-test-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: productionResendSendingDomain,
      TURNSTILE_SECRET_KEY: 'rendered-page-test-turnstile-secret',
      HOST: '127.0.0.1',
    }),
  });
  return { port: app.port, server: app.server, output: app.output };
}

async function createDatabaseFixture() {
  const databaseName = `velskins_verify_scanner_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = new Pool({ connectionString: adminUrl.toString() });
  const database = new Pool({ connectionString: databaseUrl.toString() });

  await admin.query(`CREATE DATABASE "${databaseName}"`);
  try {
    await executeFile(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', 'verification-scanner-test'],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: databaseUrl.toString(),
          VELSKINS_APP_DB_PASSWORD: applicationRolePassword,
        },
      },
    );
  } catch (error) {
    await database.end();
    await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    throw error;
  }

  const appUrl = new URL(databaseUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = applicationRolePassword;
  return {
    database,
    databaseUrl: appUrl.toString(),
    async dispose() {
      await database.end();
      await admin.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
        [databaseName],
      );
      await admin.query(`DROP DATABASE "${databaseName}"`);
      await admin.end();
    },
  };
}

async function waitForPage(started, pathname, headers) {
  const deadline =
    globalThis.performance.now() + serverStartupTimeoutMilliseconds;
  while (globalThis.performance.now() < deadline) {
    if (
      started.server.exitCode !== null ||
      started.server.signalCode !== null
    ) {
      throw new Error(
        `Rendered-page test server exited before startup.\n${started.output() || '(no server output)'}`,
      );
    }
    try {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${started.port}${pathname}`,
        { signal: globalThis.AbortSignal.timeout(1_000), headers },
      );
      if (response.ok) {
        return response;
      }
    } catch {
      // The standalone server has not started yet.
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
  }

  throw new Error(
    `Rendered-page test server did not start within 30 seconds.\n${started.output() || '(no server output)'}`,
  );
}

function postVerification(port, token) {
  return globalThis.fetch(`http://127.0.0.1:${port}/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: `http://127.0.0.1:${port}`,
    },
    body: new globalThis.URLSearchParams({ token }),
  });
}

test('scanner GETs are inert, then token-authenticated POST verifies and replays safely', async () => {
  await ensureAppBuild();
  const fixture = await createDatabaseFixture();
  const appDatabase = createPool(fixture.databaseUrl);
  let started;
  try {
    const now = new Date();
    const member = await seedSteamMember(appDatabase, now);
    const session = await seedSteamSession(appDatabase, member.steam_id64);
    await fixture.database.query(
      "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('signup.enabled', true, 'scanner-test'), ('referral.enabled', true, 'scanner-test')",
    );
    const { id: subscriberId, token } = await submitMemberEmail(
      appDatabase,
      now,
      {
        email: 'verify@example.test',
      },
    );
    const expiredTokenId = randomUUID();
    const expiredToken = deriveEmailToken(
      expiredTokenId,
      process.env.EMAIL_TOKEN_SECRET,
    );
    await fixture.database.query(
      `
        INSERT INTO verification_token (
          id, subscriber_id, token_hash, purpose, expires_at
        )
        VALUES ($1, $2, $3, 'verify', $4)
      `,
      [
        expiredTokenId,
        subscriberId,
        createHash('sha256').update(expiredToken).digest(),
        new Date('2000-01-01T00:00:00.000Z'),
      ],
    );
    started = await startServer(fixture.databaseUrl);
    const { port } = started;
    const signup = await waitForPage(started, '/', { Cookie: session.cookie });
    const scannerGet = await waitForPage(
      started,
      `/verify?token=${encodeURIComponent(token)}`,
    );
    const prefetchGet = await waitForPage(
      started,
      `/verify?token=${encodeURIComponent(token)}`,
    );
    for (const response of [scannerGet, prefetchGet]) {
      assert.match(await response.text(), /Confirm email address/u);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    const beforePost = await fixture.database.query(
      `SELECT s.status, t.consumed_at
       FROM subscriber s JOIN verification_token t ON t.subscriber_id = s.id
       WHERE s.id = $1 AND t.token_hash = $2`,
      [subscriberId, createHash('sha256').update(token).digest()],
    );
    assert.equal(beforePost.rows[0]?.status, 'pending');
    assert.equal(beforePost.rows[0]?.consumed_at, null);

    const verification = await postVerification(port, token);
    const replay = await postVerification(port, token);
    const expired = await postVerification(port, expiredToken);
    const invalid = await postVerification(port, 'unknown-verification-token');
    assert.equal(signup.headers.get('set-cookie'), null);
    assert.equal(verification.headers.get('set-cookie'), null);
    assert.equal(replay.headers.get('set-cookie'), null);
    assert.match(
      await signup.text(),
      /<form\b[^>]*action="\/api\/signup"[^>]*method="post"/u,
    );
    const verificationBody = await verification.text();
    const replayBody = await replay.text();
    for (const body of [verificationBody, replayBody]) {
      assert.match(body, /Your email address is verified\./u);
      assert.match(body, /Share your referral link/u);
      assert.doesNotMatch(body, /\/me\?t=/u);
    }
    const expiredBody = await expired.text();
    const invalidBody = await invalid.text();
    assert.equal(expiredBody, invalidBody);
    assert.match(expiredBody, /Request a new link/u);
    assert.match(expiredBody, /href="\/#join"/u);
    assert.doesNotMatch(expiredBody, /action="\/api\/resend-verification"/u);
    const subscriber = await fixture.database.query(
      'SELECT status, verified_at FROM subscriber WHERE id = $1',
      [subscriberId],
    );
    assert.equal(subscriber.rows[0]?.status, 'verified');
    assert.notEqual(subscriber.rows[0]?.verified_at, null);
  } finally {
    await stopServer(started?.server);
    await appDatabase.close();
    await fixture.dispose();
  }
});
