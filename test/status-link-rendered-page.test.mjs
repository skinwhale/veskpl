import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import test from 'node:test';

import { Pool } from 'pg';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import { startAppServer } from './helpers/listen-port.mjs';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';

const executeFile = promisify(execFile);
const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

async function createDatabaseFixture() {
  const databaseName = `velskins_e604render_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = new Pool({ connectionString: adminUrl.toString() });
  const database = new Pool({ connectionString: databaseUrl.toString() });

  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await executeFile(
    'npx',
    ['tsx', 'src/server/db/run-migrations.ts', 'e6-04-rendered-page-test'],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: databaseUrl.toString(),
        VELSKINS_APP_DB_PASSWORD: applicationRolePassword,
      },
    },
  );
  return {
    database,
    databaseUrl: databaseUrl.toString(),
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

// The server gets a reserved port below the kernel's ephemeral range (see
// test/helpers/listen-port.mjs); the P1 alert webhook points back at it.
function startServer(databaseUrl) {
  const providerStub = `data:text/javascript,${encodeURIComponent(`
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
        return Response.json({ success: true });
      }
      return realFetch(input, init);
    };
  `)}`;
  return startAppServer({
    label: 'Status-link rendered-page',
    readyPath: '/me',
    nodeArguments: ['--import', providerStub],
    env: (port) => ({
      ADMIN_CREDENTIAL: 'status-link-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseUrl,
      HOST: '127.0.0.1',
      IP_PREFIX_PEPPER: 'status-link-prefix-pepper',
      P1_ALERT_WEBHOOK_URL: `http://127.0.0.1:${port}/alert`,
      P1_ALERT_WEBHOOK_TOKEN: 'status-link-alert-test-token',
      REFERRAL_SIGNING_SECRET: 'status-link-referral-secret',
      RESEND_API_KEY: 'status-link-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
      TURNSTILE_SECRET_KEY: 'status-link-turnstile-secret',
    }),
  });
}

test('the status page makes expiry and tampering identical, sets no cookie, and offers one-click recovery', async () => {
  await ensureAppBuild();
  const fixture = await createDatabaseFixture();
  const subscriberId = randomUUID();
  const otherSubscriberId = randomUUID();
  const expiredTokenId = randomUUID();
  const validTokenId = randomUUID();
  const expiredToken = deriveEmailToken(
    expiredTokenId,
    process.env.EMAIL_TOKEN_SECRET,
  );
  const validToken = deriveEmailToken(
    validTokenId,
    process.env.EMAIL_TOKEN_SECRET,
  );
  const unsubscribeTokenId = randomUUID();
  const unsubscribeToken = deriveEmailToken(
    unsubscribeTokenId,
    process.env.EMAIL_TOKEN_SECRET,
  );
  await fixture.database.query(
    `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, verified_at,
        referral_code, confirmed_referrals, access_window
      )
      VALUES (
        $1, $2, $2, 'example.test', 'verified', CURRENT_TIMESTAMP,
        'STATUS234567', 12, 'wave-2'
      )
    `,
    [subscriberId, 'status-owner@example.test'],
  );
  await fixture.database.query(
    `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, verified_at,
        referral_code, confirmed_referrals, access_window
      )
      VALUES (
        $1, $2, $2, 'example.test', 'verified', CURRENT_TIMESTAMP,
        'OTHER2345678', 3, 'wave-3'
      )
    `,
    [otherSubscriberId, 'other-status-owner@example.test'],
  );
  await fixture.database.query(
    `
      INSERT INTO milestone_award (
        id, subscriber_id, tier, reward_kind, state, awarded_at
      ) VALUES
        ($1, $2, 1, 'wave_upgrade', 'settled', CURRENT_TIMESTAMP),
        ($3, $2, 1, 'discount', 'held', CURRENT_TIMESTAMP)
    `,
    [randomUUID(), subscriberId, randomUUID()],
  );
  await seedGiveawayEntryRows(
    {
      async readOne({ text, values }) {
        const result = await fixture.database.query(text, values);
        return result.rows[0] ?? null;
      },
    },
    subscriberId,
    8,
    { rulesVersion: '2026-09' },
  );
  await fixture.database.query(
    `
      INSERT INTO verification_token (
        id, subscriber_id, token_hash, purpose, expires_at
      )
      VALUES ($1, $2, $3, 'status', $4)
    `,
    [
      expiredTokenId,
      subscriberId,
      createHash('sha256').update(expiredToken).digest(),
      new Date('2000-01-01T00:00:00.000Z'),
    ],
  );
  await fixture.database.query(
    `
      INSERT INTO verification_token (
        id, subscriber_id, token_hash, purpose, expires_at
      )
      VALUES ($1, $2, $3, 'status', $4)
    `,
    [
      validTokenId,
      subscriberId,
      createHash('sha256').update(validToken).digest(),
      new Date('2099-01-01T00:00:00.000Z'),
    ],
  );
  await fixture.database.query(
    `INSERT INTO verification_token
      (id, subscriber_id, token_hash, purpose, expires_at)
      VALUES ($1, $2, $3, 'unsubscribe', $4)`,
    [
      unsubscribeTokenId,
      subscriberId,
      createHash('sha256').update(unsubscribeToken).digest(),
      new Date('2099-01-01T00:00:00.000Z'),
    ],
  );
  let app;

  try {
    app = await startServer(fixture.databaseUrl);
    const { port } = app;
    const confirmation = await globalThis.fetch(
      `http://127.0.0.1:${port}/unsubscribe?t=${encodeURIComponent(unsubscribeToken)}`,
    );
    assert.equal(confirmation.status, 200);
    assert.match(await confirmation.text(), /Choose what to stop/u);
    const afterGet = await fixture.database.query(
      'SELECT consumed_at FROM verification_token WHERE id = $1',
      [unsubscribeTokenId],
    );
    assert.equal(afterGet.rows[0]?.consumed_at, null);
    const expired = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=${encodeURIComponent(expiredToken)}`,
    );
    const tampered = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=tampered-rendered-status-token`,
    );
    const expiredBody = await expired.text();
    const tamperedBody = await tampered.text();

    assert.equal(expired.status, 200);
    assert.equal(tampered.status, 200);
    assert.equal(expired.headers.get('set-cookie'), null);
    assert.equal(tampered.headers.get('set-cookie'), null);
    assert.equal(expiredBody, tamperedBody);
    assert.match(expiredBody, /<form method="post"[^>]*>/u);
    assert.match(expiredBody, /data-response-field-name="turnstile_token"/u);
    assert.match(
      expiredBody,
      /https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/u,
    );
    assert.match(expiredBody, /Email me a new link/u);

    const authenticated = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=${encodeURIComponent(validToken)}`,
    );
    const authenticatedBody = await authenticated.text();
    assert.equal(authenticated.headers.get('set-cookie'), null);
    assert.match(authenticatedBody, /Your waitlist status/u);
    for (const expected of [
      'Verified',
      'Confirmed referrals',
      'Your rank',
      'wave-2',
      'Giveaway entries',
      'Marketing email',
      'Turn on marketing email',
      'https://valstara.com/?ref=STATUS234567',
      // E11.7-04: the coupon ladder from the 12 confirmed referrals, each
      // coupon held until a referred friend's first order.
      'Your coupons',
      'Coupon 1',
      '20%',
      'Held',
      'Coupon 1: 20% · 3 more confirmed referrals to 25%.',
      'Usable once one of your referred friends places their first order.',
      'Coupons become usable once one of your referred friends places their first order, and last 5 years after launch.',
      'Update your launch preferences',
      'Leave the waitlist and stop all email',
    ]) {
      assert.ok(
        authenticatedBody.includes(expected),
        `authenticated dashboard is missing ${expected}`,
      );
    }
    assert.match(
      authenticatedBody,
      /You have early access for reaching 3 confirmed referrals\.\s+Early access opens on 12 September 2027\./u,
    );
    assert.doesNotMatch(
      authenticatedBody,
      /Referral tier|Launch discount|Access-wave upgrade|Settled|90 days/u,
    );
    assert.match(authenticatedBody, />12<\/dd>/u);
    assert.match(authenticatedBody, />1<\/dd>/u);
    assert.match(authenticatedBody, />8<\/dd>/u);
    assert.doesNotMatch(
      authenticatedBody,
      /Giveaway eligibility|Eligible under the current rules/u,
    );
    assert.match(authenticatedBody, /action="\/api\/me\/marketing"/u);
    assert.match(
      authenticatedBody,
      /data-response-field-name="turnstile_token"/u,
    );
    await fixture.database.query(
      `UPDATE subscriber
       SET marketing_consent_at = $2, marketing_consent_version = 'v1',
           marketing_consent_source = 'member_status'
       WHERE id = $1`,
      [subscriberId, new Date('2026-09-25T10:00:00.000Z')],
    );
    const optedIn = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=${encodeURIComponent(validToken)}`,
    );
    const optedInBody = await optedIn.text();
    assert.match(optedInBody, /Turn off marketing email/u);
    assert.doesNotMatch(optedInBody, /Turn on marketing email/u);
    assert.match(authenticatedBody, /data-copy-referral/u);
    assert.match(authenticatedBody, /action="\/api\/survey"/u);
    const surveyForm = authenticatedBody.match(
      /<form[^>]+action="\/api\/survey"[\s\S]*?<\/form>/u,
    )?.[0];
    assert.ok(surveyForm);
    assert.match(
      surveyForm,
      /name="version" type="hidden" value="2026-10-19"/u,
    );
    assert.match(surveyForm, /AI tools/u);
    assert.match(surveyForm, /In-game currency/u);
    assert.doesNotMatch(
      surveyForm,
      />Apparel<|>Footwear<|>Accessories<|>Home<|>Beauty</u,
    );
    assert.match(authenticatedBody, /action="\/api\/me\/leave"/u);
    for (const forbidden of [
      subscriberId,
      otherSubscriberId,
      'status-owner@example.test',
      'other-status-owner@example.test',
    ]) {
      assert.ok(!authenticatedBody.includes(forbidden));
    }

    const recovery = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=${encodeURIComponent(expiredToken)}`,
      {
        body: new globalThis.URLSearchParams(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: `http://127.0.0.1:${port}`,
        },
        method: 'POST',
      },
    );
    assert.equal(recovery.status, 400);
    const rejectedWrites = await fixture.database.query(`
      SELECT
        (SELECT COUNT(*)::integer FROM rate_limit_bucket) AS rate_limits,
        (SELECT COUNT(*)::integer FROM email_send) AS sends
    `);
    assert.deepEqual(rejectedWrites.rows, [{ rate_limits: 0, sends: 0 }]);
    assert.equal(recovery.headers.get('set-cookie'), null);
    assert.match(await recovery.text(), /security check did not go through/u);

    const acceptedRecovery = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=${encodeURIComponent(expiredToken)}`,
      {
        body: new globalThis.URLSearchParams({
          turnstile_token: 'rendered-page-turnstile-token',
        }),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: `http://127.0.0.1:${port}`,
        },
        method: 'POST',
      },
    );
    assert.equal(acceptedRecovery.headers.get('set-cookie'), null);
    const recoveryBody = await acceptedRecovery.text();
    assert.match(
      recoveryBody,
      /If this link can be renewed, a new one will arrive by email\./u,
    );
    const tamperedRecovery = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=tampered-rendered-status-token`,
      {
        body: new globalThis.URLSearchParams({
          turnstile_token: 'another-rendered-page-turnstile-token',
        }),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: `http://127.0.0.1:${port}`,
        },
        method: 'POST',
      },
    );
    assert.equal(await tamperedRecovery.text(), recoveryBody);
    const sends = await fixture.database.query(
      'SELECT subscriber_id, template FROM email_send',
    );
    assert.deepEqual(sends.rows, [
      { subscriber_id: subscriberId, template: 'status_link' },
    ]);

    const left = await globalThis.fetch(
      `http://127.0.0.1:${port}/api/me/leave`,
      {
        method: 'POST',
        headers: { Origin: `http://127.0.0.1:${port}` },
        body: new globalThis.URLSearchParams({
          t: validToken,
          turnstile_token: 'leave-turnstile-token',
        }),
      },
    );
    assert.equal(left.status, 200);
    assert.equal((await left.json()).status, 'accepted');
    const suppression = await fixture.database.query(
      'SELECT email_normalised, source FROM suppression',
    );
    assert.deepEqual(suppression.rows, [
      {
        email_normalised: 'status-owner@example.test',
        source: 'member_status',
      },
    ]);
    const afterLeave = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=${encodeURIComponent(validToken)}`,
    );
    assert.equal(afterLeave.status, 200);
    const afterLeaveBody = await afterLeave.text();
    assert.match(afterLeaveBody, /You have left the waitlist/u);
    assert.doesNotMatch(afterLeaveBody, /data-member-dashboard/u);

    await fixture.database.query(
      `
        INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('member.dashboard', false, 'e6-05-flag-off-drill')
      `,
    );
    await new Promise((resolve) => globalThis.setTimeout(resolve, 5_100));
    const disabled = await globalThis.fetch(
      `http://127.0.0.1:${port}/me?t=${encodeURIComponent(validToken)}`,
    );
    const disabledBody = await disabled.text();
    assert.equal(disabled.status, 200);
    assert.equal(disabled.headers.get('set-cookie'), null);
    assert.match(disabledBody, /Member page unavailable/u);
    assert.doesNotMatch(disabledBody, /data-member-dashboard/u);
    assert.doesNotMatch(disabledBody, /STATUS234567/u);
  } finally {
    await app?.stop();
    await fixture.dispose();
  }
});
