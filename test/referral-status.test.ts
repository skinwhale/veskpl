import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createFlagService } from '../src/server/flags/service.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { computeReferralStatus } from '../src/server/referral/status.ts';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const now = new Date('2026-09-14T12:00:00.000Z');

interface DatabaseFixture {
  readonly applicationDatabase: DatabasePool;
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e408_${randomUUID().replaceAll('-', '')}`;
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
    release: 'e4-08-test',
  });
  const applicationDatabase = createPool(applicationDatabaseUrl.toString());

  return {
    applicationDatabase,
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

async function insertSubscriber(
  database: DatabasePool,
  status: 'pending' | 'verified',
  referralCode = 'ABCDEF234567',
): Promise<string> {
  const id = randomUUID();
  await database.execute({
    text: `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, referral_code,
        confirmed_referrals, referral_tier, verified_at
      ) VALUES ($1, $2, $2, 'example.test', $3, $4, $5, $6, $7)
    `,
    values: [
      id,
      `${id}@example.test`,
      status,
      status === 'verified' ? referralCode : null,
      status === 'verified' ? 12 : 0,
      status === 'verified' ? 99 : 0,
      status === 'verified' ? now : null,
    ],
  });
  return id;
}

test('the shared computation preserves the exact count and both stored windows', () => {
  assert.deepEqual(
    computeReferralStatus(12, 'ABCDEF234567', {
      accessWindow: 'wave-1',
      giveawayEntries: 8,
      ownRank: 4,
      verificationOrderWindow: 'wave-2',
    }),
    {
      accessWindow: 'wave-1',
      confirmedReferrals: 12,
      giveawayEntries: 8,
      ownRank: 4,
      referralLink: 'https://valstara.com/?ref=ABCDEF234567',
      subscriberStatus: 'verified',
      verificationOrderWindow: 'wave-2',
    },
  );
});

test('status returns the exact stored count and windows, and reads no retired milestone award', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(fixture.database, 'verified');
    const higherRankedSubscriberId = await insertSubscriber(
      fixture.database,
      'verified',
      'HIGHER234567',
    );
    const earlierTiedSubscriberId = await insertSubscriber(
      fixture.database,
      'verified',
      'EARLIER23456',
    );
    await fixture.database.execute({
      text: `
        UPDATE subscriber
        SET access_window = 'wave-1', verification_order_window = 'wave-2',
            verified_at = $2
        WHERE id = $1
      `,
      values: [subscriberId, now],
    });
    await fixture.database.execute({
      text: `
        UPDATE subscriber
        SET confirmed_referrals = 13, verified_at = $2
        WHERE id = $1
      `,
      values: [higherRankedSubscriberId, now],
    });
    await fixture.database.execute({
      text: `
        UPDATE subscriber
        SET verified_at = $2
        WHERE id = $1
      `,
      values: [earlierTiedSubscriberId, new Date('2026-09-14T11:00:00.000Z')],
    });
    await seedGiveawayEntryRows(fixture.database, subscriberId, 8, {
      rulesVersion: '2026-09',
    });
    await fixture.database.execute({
      text: `
        INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('leaderboard.public', false, 'e6-05-status-test')
      `,
    });
    assert.equal(
      await createFlagService(fixture.applicationDatabase).isEnabled(
        'leaderboard.public',
      ),
      false,
    );
    await fixture.database.execute({
      text: `
        INSERT INTO milestone_award (
          id, subscriber_id, tier, reward_kind, state, awarded_at
        ) VALUES
          ($1, $2, 1, 'wave_upgrade', 'settled', $3),
          ($4, $2, 7, 'discount', 'held', $3),
          ($5, $2, 7, 'entries', 'held', $3),
          ($6, $2, 9, 'merch', 'void', $3)
      `,
      values: [
        randomUUID(),
        subscriberId,
        now,
        randomUUID(),
        randomUUID(),
        randomUUID(),
      ],
    });

    const status = await createReferralService(
      fixture.applicationDatabase,
    ).status(subscriberId);

    // E11.7-04: the coupon ladder is shown from the count, so the retired
    // tiers' awards (and the stored referral_tier of 99) reach no surface.
    assert.deepEqual(status, {
      accessWindow: 'wave-1',
      confirmedReferrals: 12,
      giveawayEntries: 8,
      ownRank: 3,
      referralLink: 'https://valstara.com/?ref=ABCDEF234567',
      subscriberStatus: 'verified',
      verificationOrderWindow: 'wave-2',
    });
  } finally {
    await fixture.dispose();
  }
});

test('referral flag off leaves existing earned status readable', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(fixture.database, 'verified');
    await fixture.database.execute({
      text: `
        INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', false, 'operator-1')
      `,
    });
    assert.equal(
      await createFlagService(fixture.applicationDatabase).isEnabled(
        'referral.enabled',
      ),
      false,
    );

    assert.equal(
      (
        await createReferralService(fixture.applicationDatabase).status(
          subscriberId,
        )
      ).confirmedReferrals,
      12,
    );
  } finally {
    await fixture.dispose();
  }
});

test('status refuses to expose an unverified subscriber', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(fixture.database, 'pending');

    await assert.rejects(
      createReferralService(fixture.applicationDatabase).status(subscriberId),
      /requires a verified subscriber/u,
    );
  } finally {
    await fixture.dispose();
  }
});
