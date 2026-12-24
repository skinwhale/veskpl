import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createFlagService } from '../src/server/flags/service.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { computeReferralStatus } from '../src/server/referral/status.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const now = new Date('2026-09-14T12:00:00.000Z');
// The host the code under test reads (`site.canonicalHost`, E4-05).
const host = getCampaignSettings().site.canonicalHost;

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
  // E4-02: a member signs in with Steam, sends the e-mail step and, when
  // verified, confirms it; the stored count and code are then set as before.
  const member = await submitMemberEmail(database, now);
  if (status === 'pending') return member.id;
  await verifyFixtureMember(database, now, member.token);
  await database.execute({
    text: `UPDATE subscriber
           SET referral_code = $2, confirmed_referrals = 12, verified_at = $3
           WHERE id = $1`,
    values: [member.id, referralCode, now],
  });
  return member.id;
}

test('the shared computation preserves the exact count', () => {
  assert.deepEqual(
    computeReferralStatus(12, 'ABCDEF234567', {
      giveawayEntries: 8,
      ownRank: 4,
    }),
    {
      confirmedReferrals: 12,
      giveawayEntries: 8,
      ownRank: 4,
      referralLink: `https://${host}/?ref=ABCDEF234567`,
      subscriberStatus: 'verified',
    },
  );
});

test('status returns the exact stored count', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(fixture.database, 'verified');
    const higherRankedSubscriberId = await insertSubscriber(
      fixture.database,
      'verified',
      'HEGHER234567',
    );
    const earlierTiedSubscriberId = await insertSubscriber(
      fixture.database,
      'verified',
      'EARLAER23456',
    );
    await fixture.database.execute({
      text: `
        UPDATE subscriber
        SET verified_at = $2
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

    const status = await createReferralService(
      fixture.applicationDatabase,
    ).status(subscriberId);

    assert.deepEqual(status, {
      confirmedReferrals: 12,
      giveawayEntries: 8,
      ownRank: 3,
      referralLink: `https://${host}/?ref=ABCDEF234567`,
      subscriberStatus: 'verified',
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
