import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import { openAdminExportSnapshot } from '../src/server/db/admin-export.ts';
import { createGiveawayEntryRepository } from '../src/server/db/giveaway-entry.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createRankingRepository } from '../src/server/db/ranking.ts';
import { createReferralRepository } from '../src/server/db/referral.ts';
import { createWeeklyCampaignRepository } from '../src/server/db/weekly-campaign.ts';
import { createStrandedReferralReconciliationJob } from '../src/server/referral/reconcile-stranded.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { sourceBucket } from '../src/server/analytics/funnel.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import {
  startAppServer,
  type StartedAppServer,
} from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { seedSteamMember } from './helpers/steam-member-fixture.ts';
import {
  enterWithSampleCountry,
  sampleOpenCountries,
} from './helpers/giveaway-entry-country.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const now = new Date('2026-09-08T12:00:00.000Z');
const tokenIds = new Map<string, string>();

function tokenValue(label: string): string {
  const hex = createHash('sha256').update(label).digest('hex');
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  const token = deriveEmailToken(id, process.env.EMAIL_TOKEN_SECRET!);
  tokenIds.set(token, id);
  return token;
}

interface DatabaseFixture {
  readonly applicationDatabase: DatabasePool;
  readonly applicationDatabaseUrl: string;
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e307_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationDatabaseUrl = new URL(databaseUrl);
  applicationDatabaseUrl.username = 'velskins_app';
  applicationDatabaseUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());

  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword,
    release: 'e3-07-test',
  });
  const applicationDatabase = createPool(applicationDatabaseUrl.toString());

  return {
    applicationDatabase,
    applicationDatabaseUrl: applicationDatabaseUrl.toString(),
    database,
    async dispose() {
      await applicationDatabase.close();
      await database.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [databaseName],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${databaseName}"` });
      await admin.close();
    },
  };
}

test('the application role completes verification and replay through the E3 transaction', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(fixture.database, 'pending');
    await seedVerificationToken(
      fixture.database,
      subscriberId,
      tokenValue('application-role-completion-token'),
    );

    const complete = createVerificationCompletionService(
      fixture.applicationDatabase,
      { clock: () => now },
    );
    const welcomeKeys = async () =>
      (
        await fixture.database.list<{ business_key: string }>(
          {
            text: "SELECT business_key FROM email_send WHERE subscriber_id = $1 AND template = 'welcome'",
            values: [subscriberId],
          },
          2,
        )
      ).map(({ business_key }) => business_key);
    assert.deepEqual(await welcomeKeys(), []);
    assert.equal(
      (await complete(tokenValue('application-role-completion-token'))).outcome,
      'verified',
    );
    const welcome = await welcomeKeys();
    assert.equal(welcome.length, 1);
    assert.equal(
      (await complete(tokenValue('application-role-completion-token'))).outcome,
      'already',
    );
    assert.deepEqual(await welcomeKeys(), welcome);

    const subscriber = await fixture.database.readOne<{
      status: string;
      verified_at: Date | null;
    }>({
      text: 'SELECT status, verified_at FROM subscriber WHERE id = $1',
      values: [subscriberId],
    });
    assert.equal(subscriber?.status, 'verified');
    assert.notEqual(subscriber?.verified_at, null);
  } finally {
    await fixture.dispose();
  }
});

test('expired, unknown and empty verification links leave the member pending', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const id = await insertSubscriber(fixture.database, 'pending');
    const token = tokenValue('expired-completion-token');
    await seedVerificationToken(fixture.database, id, token);
    const expiresAt = new Date('2026-09-15T12:00:00.000Z');
    const complete = createVerificationCompletionService(
      fixture.applicationDatabase,
      { clock: () => expiresAt },
    );
    assert.equal((await complete(token)).outcome, 'expired');
    assert.equal(
      (await complete('no-such-verification-token')).outcome,
      'invalid',
    );
    assert.equal((await complete('')).outcome, 'invalid');
    const row = await fixture.database.readOne({
      text: 'SELECT s.status, t.consumed_at FROM subscriber s JOIN verification_token t ON s.id=t.subscriber_id WHERE s.id=$1',
      values: [id],
    });
    assert.deepEqual(row, { status: 'pending', consumed_at: null });
  } finally {
    await fixture.dispose();
  }
});

test('submit, verify and refer reconstruct from server transition events alone', async () => {
  await ensureAppBuild();
  const fixture = await createDatabaseFixture();
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];
  const preload = `
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (String(url) === 'http://umami:3000/api/send') {
        process.send?.({ type: 'analytics', body: options.body });
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      return originalFetch(url, options);
    };
  `;
  let app: StartedAppServer | undefined;
  let origin = '';
  async function postVerification(token: string): Promise<void> {
    const response = await fetch(`${origin}/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: origin,
      },
      body: new URLSearchParams({ token }),
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /verification-success/u);
  }
  async function waitForEventCount(count: number): Promise<void> {
    for (let attempt = 0; attempt < 100 && events.length < count; attempt += 1)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(events.length, count);
  }
  try {
    // A reserved port below the kernel's ephemeral range (see
    // test/helpers/listen-port.mjs); the IPC channel carries the captured
    // analytics posts back from the server.
    app = await startAppServer({
      label: 'Funnel verification',
      readyPath: '/verify',
      ipc: true,
      env: () => ({
        ADMIN_CREDENTIAL: 'funnel-test-admin-credential-32-chars',
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        DATABASE_URL: fixture.applicationDatabaseUrl,
        HOST: '127.0.0.1',
        IP_PREFIX_PEPPER: 'funnel-test-prefix-pepper',
        NODE_OPTIONS: `--import=data:text/javascript;base64,${Buffer.from(preload).toString('base64')}`,
        REFERRAL_SIGNING_SECRET: 'funnel-test-referral-secret',
        RESEND_API_KEY: 'funnel-test-resend-key',
        RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
        RESEND_KEY_MODE: 'test',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        TURNSTILE_SECRET_KEY: 'funnel-test-turnstile-secret',
      }),
    });
    origin = `http://127.0.0.1:${app.port}`;
    app.server.on('message', (message: unknown) => {
      if (typeof message !== 'object' || message === null) return;
      const captured = message as { type?: string; body?: string };
      if (captured.type !== 'analytics' || typeof captured.body !== 'string')
        return;
      const posted = JSON.parse(captured.body) as {
        payload: { name: string; data: Record<string, unknown> };
      };
      events.push(posted.payload);
    });
    const tokens: string[] = [];
    const signup = createSignupService(fixture.applicationDatabase, {
      clock: () => now,
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      sendVerificationMail: async (mail) => {
        const token = new URL(mail.verificationUrl).searchParams.get('token');
        assert.ok(token);
        tokens.push(token);
      },
      onCreated: ({ utm, hasValidRef, marketingOptIn }) =>
        events.push({
          name: 'email_submitted',
          data: {
            source_bucket: sourceBucket(utm, hasValidRef),
            had_ref: hasValidRef,
            marketing_opt_in: marketingOptIn,
          },
        }),
    });
    const verificationUrl = (token: string) =>
      `https://velskins.test/verify?token=${token}`;

    const direct = await seedSteamMember(fixture.applicationDatabase, now);
    assert.equal(
      (
        await signup({
          steamId64: direct.steam_id64,
          email: 'referrer@example.test',
          verificationUrl,
        })
      ).kind,
      'created',
    );
    assert.equal(
      (
        await signup({
          steamId64: direct.steam_id64,
          email: 'referrer@example.test',
          verificationUrl,
        })
      ).kind,
      'existing',
    );
    await fixture.database.execute({
      text: "UPDATE verification_token SET expires_at = '2099-01-01' WHERE consumed_at IS NULL",
    });
    await postVerification(tokens[0]!);
    await waitForEventCount(2);
    const referrer = await fixture.database.readOne<{
      referral_code: string;
    }>({
      text: "SELECT referral_code FROM subscriber WHERE email_normalised = 'referrer@example.test'",
    });
    assert.ok(referrer?.referral_code);
    await postVerification(tokens[0]!);
    await waitForEventCount(2);

    const referred = await seedSteamMember(fixture.applicationDatabase, now, {
      ref: referrer.referral_code,
      utm: null,
    });
    await seedAttributedEdge(fixture.database, direct.id, referred.id);
    assert.equal(
      (
        await signup({
          email: 'referred@example.test',
          steamId64: referred.steam_id64,
          verificationUrl,
        })
      ).kind,
      'created',
    );
    await fixture.database.execute({
      text: "UPDATE verification_token SET expires_at = '2099-01-01' WHERE consumed_at IS NULL",
    });
    await Promise.all([
      postVerification(tokens[1]!),
      postVerification(tokens[1]!),
    ]);
    await waitForEventCount(5);

    assert.deepEqual(
      events.map((event) => event.name),
      [
        'email_submitted',
        'email_verified',
        'email_submitted',
        'email_verified',
        'referral_confirmed',
      ],
    );
    assert.deepEqual(
      events
        .filter((event) => event.name === 'email_submitted')
        .map((event) => event.data.source_bucket),
      ['direct', 'referral'],
    );
    assert.deepEqual(
      events.find((event) => event.name === 'referral_confirmed')?.data,
      {},
    );
    assert.deepEqual(
      events
        .filter((event) => event.name === 'email_verified')
        .map((event) => event.data.source_bucket),
      ['direct', 'referral'],
    );
    assert.equal(
      events.filter((event) => event.name === 'email_verified').length /
        events.filter((event) => event.name === 'email_submitted').length,
      1,
    );
    assert.equal(
      events.filter((event) => event.name === 'referral_confirmed').length /
        events.filter((event) => event.name === 'email_verified').length,
      0.5,
    );
  } finally {
    await app?.stop();
    await fixture.dispose();
  }
});

async function insertSubscriber(
  database: DatabasePool,
  status: 'pending' | 'verified',
  emailOnly = false,
): Promise<string> {
  const id = randomUUID();
  const member = emailOnly ? null : await seedSteamMember(database, now);
  if (member !== null) {
    await database.execute({
      text: `UPDATE subscriber SET email = $2, email_normalised = $2,
        email_domain = 'example.test', status = 'pending', email_submitted_at = $3
        WHERE id = $1`,
      values: [member.id, `${id}@example.test`, now],
    });
    if (status === 'verified') {
      await database.execute({
        text: "UPDATE subscriber SET status = 'verified', verified_at = $2 WHERE id = $1",
        values: [member.id, now],
      });
    }
    return member.id;
  }
  await database.execute({
    text: `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, verified_at
      )
      VALUES ($1, $2, $3, 'example.test', $4, $5)
    `,
    values: [
      id,
      `${id}@example.test`,
      `${id}@example.test`,
      status,
      status === 'verified' ? now : null,
    ],
  });
  return id;
}

async function seedVerificationToken(
  database: DatabasePool,
  subscriberId: string,
  token: string,
): Promise<void> {
  const tokenId = tokenIds.get(token);
  assert.ok(tokenId, 'fixture token must be HMAC-derived from its recorded id');
  await database.execute({
    text: `
      INSERT INTO verification_token (
        id, subscriber_id, token_hash, purpose, expires_at
      )
      VALUES ($1, $2, $3, 'verify', $4)
    `,
    values: [
      tokenId,
      subscriberId,
      createHash('sha256').update(token).digest(),
      new Date('2026-09-15T12:00:00.000Z'),
    ],
  });
}

async function seedAttributedEdge(
  database: DatabasePool,
  referrerId: string,
  referredId: string,
): Promise<void> {
  await database.execute({
    text: `
      INSERT INTO referral_edge (id, referrer_id, referred_id, state)
      VALUES ($1, $2, $3, 'attributed')
    `,
    values: [randomUUID(), referrerId, referredId],
  });
}

test('verification commits the referral completion together', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, 'verified');
    for (let index = 0; index < 2; index += 1) {
      const priorReferral = await insertSubscriber(
        fixture.database,
        'verified',
      );
      await fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state, confirmed_at)
          VALUES ($1, $2, $3, 'confirmed', $4)
        `,
        values: [randomUUID(), referrerId, priorReferral, now],
      });
    }
    const referredId = await insertSubscriber(fixture.database, 'pending');
    await seedAttributedEdge(fixture.database, referrerId, referredId);
    await seedVerificationToken(
      fixture.database,
      referredId,
      tokenValue('completion-token'),
    );

    const complete = createVerificationCompletionService(fixture.database, {
      clock: () => now,
    });
    const result = await complete(tokenValue('completion-token'));

    assert.equal(result.outcome, 'verified');
    assert.match(
      result.referralCode ?? '',
      /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$/u,
    );

    const edge = await fixture.database.readOne<{
      state: string;
    }>({
      text: 'SELECT state FROM referral_edge WHERE referred_id = $1',
      values: [referredId],
    });
    assert.deepEqual(edge, { state: 'confirmed' });

    const referrer = await fixture.database.readOne<{
      confirmed_referrals: number;
    }>({
      text: 'SELECT confirmed_referrals FROM subscriber WHERE id = $1',
      values: [referrerId],
    });
    assert.deepEqual(referrer, {
      confirmed_referrals: 3,
    });
  } finally {
    await fixture.dispose();
  }
});

test('I1: neither a confirmed mailbox without Steam nor Steam without a confirmed mailbox earns referral credit', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const attributedReferrer = await insertSubscriber(
      fixture.database,
      'verified',
    );
    const confirmedReferrer = await insertSubscriber(
      fixture.database,
      'verified',
    );
    const emailOnly = await insertSubscriber(fixture.database, 'pending', true);
    const steamOnly = await seedSteamMember(fixture.database, now);
    for (const friend of [emailOnly, steamOnly.id]) {
      await seedAttributedEdge(fixture.database, attributedReferrer, friend);
    }
    const token = tokenValue('email-only-i1-verification');
    await seedVerificationToken(fixture.database, emailOnly, token);
    const complete = createVerificationCompletionService(
      fixture.applicationDatabase,
      { clock: () => now },
    );
    assert.equal((await complete(token)).outcome, 'verified');
    assert.equal(
      await createStrandedReferralReconciliationJob(
        fixture.applicationDatabase,
        {
          clock: () => now,
        },
      ).run(10),
      0,
    );
    assert.deepEqual(
      await fixture.database.list(
        {
          text: 'SELECT state FROM referral_edge WHERE referrer_id = $1',
          values: [attributedReferrer],
        },
        3,
      ),
      [{ state: 'attributed' }, { state: 'attributed' }],
    );

    const emailOnlyWithCredit = await insertSubscriber(
      fixture.database,
      'verified',
      true,
    );
    const steamOnlyWithCredit = await seedSteamMember(fixture.database, now);
    for (const friend of [emailOnlyWithCredit, steamOnlyWithCredit.id]) {
      await fixture.database.execute({
        text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
          VALUES ($1, $2, $3, 'confirmed', $4)`,
        values: [randomUUID(), confirmedReferrer, friend, now],
      });
    }
    const repository = createReferralRepository(fixture.applicationDatabase);
    assert.equal(await repository.countConfirmedEdges(confirmedReferrer), 0);
    await fixture.database.execute({
      text: 'UPDATE subscriber SET confirmed_referrals = 2 WHERE id = $1',
      values: [confirmedReferrer],
    });
    assert.equal(
      await repository.recomputeReferralCounter(confirmedReferrer),
      true,
    );
    assert.deepEqual(
      await fixture.database.readOne({
        text: 'SELECT confirmed_referrals FROM subscriber WHERE id = $1',
        values: [confirmedReferrer],
      }),
      { confirmed_referrals: 0 },
    );

    const verifiedIds = [attributedReferrer, confirmedReferrer].sort();
    await fixture.database.execute({
      text: `UPDATE subscriber SET marketing_consent_at = $2,
        marketing_consent_version = 'v1', marketing_consent_source = 'signup'
        WHERE id = ANY($1::uuid[])`,
      values: [[...verifiedIds, emailOnly, emailOnlyWithCredit], now],
    });
    const ranking = createRankingRepository(fixture.applicationDatabase);
    const weekly = createWeeklyCampaignRepository(fixture.applicationDatabase);
    const giveaway = createGiveawayEntryRepository(fixture.applicationDatabase);
    // E4-14 (D-273 item 5): everyone here has entered with a sample open
    // country, so only verification decides who is entitled.
    await enterWithSampleCountry(fixture.database, [
      attributedReferrer,
      confirmedReferrer,
      emailOnly,
      steamOnly.id,
      emailOnlyWithCredit,
      steamOnlyWithCredit.id,
    ]);
    assert.deepEqual(
      (await ranking.listLeaderboardCandidates(10))
        .map((member) => member.subscriber_id)
        .sort(),
      verifiedIds,
    );
    assert.deepEqual(
      (await weekly.eligible('2026-W37', 10)).map(({ id }) => id),
      verifiedIds,
    );
    assert.deepEqual(
      (
        await giveaway.missingEntitlements(
          new Date('2026-09-08T00:00:00Z'),
          new Date('2026-09-09T00:00:00Z'),
          10,
          getCampaignSettings().campaign.giveaway1.entries,
          sampleOpenCountries,
        )
      )
        .map(({ method, subscriberId }) => ({ method, subscriberId }))
        .sort((a, b) => a.subscriberId.localeCompare(b.subscriberId)),
      verifiedIds.map((subscriberId) => ({ method: 'base', subscriberId })),
    );
    const snapshot = await openAdminExportSnapshot(fixture.applicationDatabase);
    try {
      assert.equal(snapshot.rowCount, 2);
      assert.deepEqual(
        (await snapshot.page(null, 10)).map(({ id }) => id),
        verifiedIds,
      );
    } finally {
      await snapshot.close();
    }
  } finally {
    await fixture.dispose();
  }
});

test('an attributed edge cannot confirm before its referred subscriber verifies', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, 'verified');
    const referredId = await insertSubscriber(fixture.database, 'pending');
    await seedAttributedEdge(fixture.database, referrerId, referredId);

    await createReferralService(fixture.database).confirm(referredId, now);

    const edge = await fixture.database.readOne<{ state: string }>({
      text: 'SELECT state FROM referral_edge WHERE referred_id = $1',
      values: [referredId],
    });
    const referrer = await fixture.database.readOne<{
      confirmed_referrals: number;
    }>({
      text: 'SELECT confirmed_referrals FROM subscriber WHERE id = $1',
      values: [referrerId],
    });
    assert.deepEqual(edge, { state: 'attributed' });
    assert.deepEqual(referrer, { confirmed_referrals: 0 });
  } finally {
    await fixture.dispose();
  }
});

test('confirmation derives the counter from edges', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, 'verified');
    await fixture.database.execute({
      text: 'UPDATE subscriber SET confirmed_referrals = 99 WHERE id = $1',
      values: [referrerId],
    });
    for (let index = 0; index < 2; index += 1) {
      const priorReferredId = await insertSubscriber(
        fixture.database,
        'verified',
      );
      await fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state, confirmed_at) VALUES ($1, $2, $3, 'confirmed', $4)
        `,
        values: [randomUUID(), referrerId, priorReferredId, now],
      });
    }
    const referredId = await insertSubscriber(fixture.database, 'verified');
    await seedAttributedEdge(fixture.database, referrerId, referredId);

    const referral = createReferralService(fixture.database);
    await referral.confirm(referredId, now);
    await referral.confirm(referredId, now);

    const referrer = await fixture.database.readOne<{
      confirmed_referrals: number;
    }>({
      text: 'SELECT confirmed_referrals FROM subscriber WHERE id = $1',
      values: [referrerId],
    });
    assert.deepEqual(referrer, { confirmed_referrals: 3 });
  } finally {
    await fixture.dispose();
  }
});

test('an induced failure rolls back every E3-07 transition', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const emitted: string[] = [];
    const referrerId = await insertSubscriber(fixture.database, 'verified');
    for (let index = 0; index < 2; index += 1) {
      const priorReferral = await insertSubscriber(
        fixture.database,
        'verified',
      );
      await fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state, confirmed_at)
          VALUES ($1, $2, $3, 'confirmed', $4)
        `,
        values: [randomUUID(), referrerId, priorReferral, now],
      });
    }
    const referredId = await insertSubscriber(fixture.database, 'pending');
    await seedAttributedEdge(fixture.database, referrerId, referredId);
    await seedVerificationToken(
      fixture.database,
      referredId,
      tokenValue('rollback-token'),
    );

    const complete = createVerificationCompletionService(fixture.database, {
      onCommitted: () => emitted.push('committed'),
      afterStep: async (step) => {
        if (step === 'referral-confirmed') {
          throw new Error('induced mid-transaction failure');
        }
      },
      clock: () => now,
    });
    await assert.rejects(complete(tokenValue('rollback-token')), /induced/u);
    assert.deepEqual(emitted, []);

    const subscriber = await fixture.database.readOne<{
      referral_code: string | null;
      status: string;
    }>({
      text: 'SELECT status, referral_code FROM subscriber WHERE id = $1',
      values: [referredId],
    });
    assert.deepEqual(subscriber, {
      referral_code: null,
      status: 'pending',
    });
    const edge = await fixture.database.readOne<{
      state: string;
    }>({
      text: 'SELECT state FROM referral_edge WHERE referred_id = $1',
      values: [referredId],
    });
    assert.deepEqual(edge, { state: 'attributed' });
    const referrer = await fixture.database.readOne<{
      confirmed_referrals: number;
    }>({
      text: 'SELECT confirmed_referrals FROM subscriber WHERE id = $1',
      values: [referrerId],
    });
    assert.deepEqual(referrer, { confirmed_referrals: 0 });
    const token = await fixture.database.readOne<{ consumed_at: Date | null }>({
      text: 'SELECT consumed_at FROM verification_token WHERE subscriber_id = $1',
      values: [referredId],
    });
    assert.equal(token?.consumed_at, null);
  } finally {
    await fixture.dispose();
  }
});

test('with referral.enabled off, verification still confirms an existing edge', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, 'verified');
    for (let index = 0; index < 2; index += 1) {
      const priorReferralId = await insertSubscriber(
        fixture.database,
        'verified',
      );
      await fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state, confirmed_at) VALUES ($1, $2, $3, 'confirmed', $4)
        `,
        values: [randomUUID(), referrerId, priorReferralId, now],
      });
    }
    const referredId = await insertSubscriber(fixture.database, 'pending');
    await seedAttributedEdge(fixture.database, referrerId, referredId);
    await seedVerificationToken(
      fixture.database,
      referredId,
      tokenValue('flag-off-token'),
    );

    const result = await createVerificationCompletionService(fixture.database, {
      clock: () => now,
      referralEnabled: false,
    })(tokenValue('flag-off-token'));
    assert.equal(result.outcome, 'verified');
    assert.equal(result.referralCode, null);

    const subscriber = await fixture.database.readOne<{
      referral_code: string | null;
    }>({
      text: 'SELECT referral_code FROM subscriber WHERE id = $1',
      values: [referredId],
    });
    assert.match(
      subscriber?.referral_code ?? '',
      /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$/u,
    );

    const edge = await fixture.database.readOne<{
      state: string;
    }>({
      text: 'SELECT state FROM referral_edge WHERE referred_id = $1',
      values: [referredId],
    });
    assert.deepEqual(edge, { state: 'confirmed' });
  } finally {
    await fixture.dispose();
  }
});

test('a replay repairs an edge previously stranded while referral.enabled was off', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, 'verified');
    const referredId = await insertSubscriber(fixture.database, 'verified');
    await seedAttributedEdge(fixture.database, referrerId, referredId);
    await seedVerificationToken(
      fixture.database,
      referredId,
      tokenValue('stranded-token'),
    );
    await fixture.database.execute({
      text: 'UPDATE verification_token SET consumed_at = $2 WHERE subscriber_id = $1',
      values: [referredId, now],
    });

    const result = await createVerificationCompletionService(fixture.database, {
      clock: () => now,
      referralEnabled: false,
    })(tokenValue('stranded-token'));
    assert.equal(result.outcome, 'already');
    assert.equal(result.referralCode, null);

    const edge = await fixture.database.readOne<{
      state: string;
    }>({
      text: 'SELECT state FROM referral_edge WHERE referred_id = $1',
      values: [referredId],
    });
    assert.deepEqual(edge, { state: 'confirmed' });
  } finally {
    await fixture.dispose();
  }
});

test('the bounded reconciliation job repairs already-stranded verified rows', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, 'verified');
    const firstReferredId = await insertSubscriber(
      fixture.database,
      'verified',
    );
    const secondReferredId = await insertSubscriber(
      fixture.database,
      'verified',
    );
    await seedAttributedEdge(fixture.database, referrerId, firstReferredId);
    await seedAttributedEdge(fixture.database, referrerId, secondReferredId);

    const job = createStrandedReferralReconciliationJob(fixture.database, {
      clock: () => now,
    });
    assert.equal(await job.run(1), 1);
    assert.equal(await job.run(1), 1);
    assert.equal(await job.run(1), 0);

    const states = await fixture.database.list<{ state: string }>(
      {
        text: `
          SELECT state FROM referral_edge
          WHERE referred_id = ANY($1::uuid[])
          ORDER BY referred_id
        `,
        values: [[firstReferredId, secondReferredId]],
      },
      2,
    );
    assert.deepEqual(states, [{ state: 'confirmed' }, { state: 'confirmed' }]);
  } finally {
    await fixture.dispose();
  }
});
