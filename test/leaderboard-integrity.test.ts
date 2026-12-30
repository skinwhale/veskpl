import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import { parseLeaderboardSnapshot } from '../src/islands/leaderboard.ts';
import { createLeaderboardRoute } from '../src/pages/api/leaderboard.ts';
import { createCampaignFlagRepository } from '../src/server/db/campaign-flags.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createReferralRepository } from '../src/server/db/referral.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createFlagService } from '../src/server/flags/service.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import { createSharedLeaderboardSnapshotStore } from '../src/server/leaderboard/persisted.ts';
import { leaderboardShowsNames } from '../src/server/leaderboard/public-name.ts';
import {
  createLeaderboardSnapshotCache,
  type LeaderboardSnapshot,
} from '../src/server/leaderboard/snapshot.ts';
import {
  createRankingIntegrityService,
  rankingBatchMaximum,
} from '../src/server/referral/ranking.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import {
  createPartnerFixture,
  insertPartner,
  insertReferral,
  linkVerifiedPartner,
} from './helpers/partner-review-fixture.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

interface DatabaseFixture {
  readonly applicationDatabase: DatabasePool;
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

interface RankedSubscriberFixture {
  readonly email: string;
  readonly id: string;
  readonly label: string;
  readonly steamId64: string;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e506_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'velskins_app';
  applicationUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());

  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword,
    release: 'e5-06-test',
  });
  const applicationDatabase = createPool(applicationUrl.toString());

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
  input: {
    readonly confirmedReferrals: number;
    readonly entries: number;
    readonly flagState?: 'dismissed' | 'open' | 'upheld';
    readonly label: string;
    /** A Steam profile name stored as E4-03's refresh stores it. */
    readonly persona?: string;
    readonly status?: 'disqualified' | 'pending' | 'verified';
    readonly verifiedAt: Date;
    readonly voidedEntries?: number;
  },
): Promise<RankedSubscriberFixture> {
  const status = input.status ?? 'verified';
  const email = `${input.label}@ranking.example`;
  // E4-02: every row is a Steam member that sent the e-mail step; all but
  // the pending one confirmed it, and the stored count and status are then
  // set as the inherited fixture set them.
  const member = await submitMemberEmail(database, input.verifiedAt, {
    email,
  });
  const { id } = member;
  if (status !== 'pending')
    await verifyFixtureMember(database, input.verifiedAt, member.token);
  await database.execute({
    text: `
      UPDATE subscriber
      SET status = $2, confirmed_referrals = $3, verified_at = $4
      WHERE id = $1
    `,
    values: [
      id,
      status,
      input.confirmedReferrals,
      status === 'pending' ? null : input.verifiedAt,
    ],
  });

  if (input.entries > 0) {
    await seedGiveawayEntryRows(database, id, input.entries, {
      rulesVersion: 'ranking-v1',
    });
  }
  if ((input.voidedEntries ?? 0) > 0) {
    await seedGiveawayEntryRows(database, id, input.voidedEntries ?? 0, {
      includeBase: false,
      rulesVersion: 'ranking-v1',
      voidedAt: input.verifiedAt,
    });
  }

  if (input.flagState !== undefined) {
    await database.execute({
      text: `
        INSERT INTO fraud_flag (
          id, subscriber_id, kind, detail, state, reviewed_by, reviewed_at
        )
        VALUES (
          $1, $2, 'manual', '{"reason":"ranking_fixture"}'::jsonb, $3,
          CASE WHEN $3 = 'open' THEN NULL ELSE 'operator' END,
          CASE WHEN $3 = 'open' THEN NULL ELSE $4::timestamptz END
        )
      `,
      values: [randomUUID(), id, input.flagState, input.verifiedAt],
    });
  }

  if (input.persona !== undefined) {
    await storePersona(database, id, input.persona, input.verifiedAt);
  }

  return { email, id, label: input.label, steamId64: member.steamId64 };
}

const avatarRef = 'a'.repeat(40);

/** Stores a Steam name through E4-03's sign-in refresh. */
async function storePersona(
  database: DatabasePool,
  id: string,
  persona: string,
  checkedAt: Date,
): Promise<void> {
  await createSubscriberRepository(database).refreshSteamProfile(id, {
    summary: { persona, avatarRef },
    bans: null,
    checkedAt,
  });
}

function handleOf(id: string): string {
  return createHash('sha256').update(id).digest('base64url').slice(0, 12);
}

function flagsWith(enabled: readonly FlagKey[]) {
  return { isEnabled: async (key: FlagKey) => enabled.includes(key) };
}

async function serve(
  flags: Parameters<typeof createLeaderboardRoute>[0]['flags'],
  snapshot: LeaderboardSnapshot | null,
  reads: { count: number } = { count: 0 },
) {
  const route = createLeaderboardRoute({
    flags,
    snapshot: {
      read() {
        reads.count += 1;
        return snapshot;
      },
    },
  });
  const response = await route({} as Parameters<typeof route>[0]);
  return {
    status: response.status,
    body: (await response.json()) as {
      entries?: Record<string, unknown>[];
      error?: { code: string };
    },
  };
}

test('E4-12 ranks only verified members by confirmed referrals, never active flags, disqualified or unverified rows', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const verifiedAt = new Date('2026-09-17T08:00:00.000Z');
    const included = await insertSubscriber(fixture.database, {
      confirmedReferrals: 30,
      entries: 1,
      label: 'included',
      verifiedAt,
    });
    const dismissed = await insertSubscriber(fixture.database, {
      confirmedReferrals: 20,
      entries: 1,
      flagState: 'dismissed',
      label: 'dismissed',
      verifiedAt,
    });
    const flagged = await insertSubscriber(fixture.database, {
      confirmedReferrals: 100,
      entries: 1,
      flagState: 'open',
      label: 'flagged',
      verifiedAt,
    });
    const disqualified = await insertSubscriber(fixture.database, {
      confirmedReferrals: 90,
      entries: 1,
      label: 'disqualified',
      status: 'disqualified',
      verifiedAt,
    });
    const pending = await insertSubscriber(fixture.database, {
      confirmedReferrals: 80,
      entries: 0,
      label: 'pending',
      status: 'pending',
      verifiedAt,
    });
    const ranking = createRankingIntegrityService(fixture.applicationDatabase);

    const candidates = await ranking.leaderboardCandidates(20);
    assert.deepEqual(candidates, [
      {
        confirmedReferrals: 30,
        rank: 1,
        steamPersona: null,
        subscriberId: included.id,
      },
      {
        confirmedReferrals: 20,
        rank: 2,
        steamPersona: null,
        subscriberId: dismissed.id,
      },
    ]);

    const serialised = JSON.stringify(candidates);
    for (const excluded of [flagged, disqualified, pending]) {
      assert.doesNotMatch(serialised, new RegExp(excluded.id, 'u'));
      assert.doesNotMatch(serialised, new RegExp(excluded.label, 'u'));
    }
    assert.doesNotMatch(serialised, /excluded|flag|disqualif/iu);
  } finally {
    await fixture.dispose();
  }
});

test('E4-12 ranks completed referrals, not Giveaway 1 entries, with contiguous positions and ties by verification time', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const firstVerified = new Date('2026-09-17T08:00:00.000Z');
    const laterVerified = new Date('2026-09-17T09:00:00.000Z');
    const first = await insertSubscriber(fixture.database, {
      confirmedReferrals: 7,
      entries: 1,
      label: 'first',
      verifiedAt: firstVerified,
    });
    await insertSubscriber(fixture.database, {
      confirmedReferrals: 99,
      entries: 1,
      flagState: 'open',
      label: 'excluded-gap',
      verifiedAt: firstVerified,
    });
    const second = await insertSubscriber(fixture.database, {
      confirmedReferrals: 7,
      entries: 1,
      label: 'second',
      verifiedAt: laterVerified,
    });
    // More Giveaway 1 entries never lift a row: the board has no prize and
    // ranks completed referrals only (PL-OQ-07 option 1).
    const third = await insertSubscriber(fixture.database, {
      confirmedReferrals: 1,
      entries: 1,
      label: 'third',
      verifiedAt: laterVerified,
    });
    await seedGiveawayEntryRows(fixture.database, third.id, 9, {
      includeBase: false,
      rulesVersion: 'ranking-v1',
    });
    const ranking = createRankingIntegrityService(fixture.applicationDatabase);

    assert.deepEqual(
      (await ranking.leaderboardCandidates(20)).map(
        ({ confirmedReferrals, rank, subscriberId }) => ({
          confirmedReferrals,
          rank,
          subscriberId,
        }),
      ),
      [
        { confirmedReferrals: 7, rank: 1, subscriberId: first.id },
        { confirmedReferrals: 7, rank: 2, subscriberId: second.id },
        { confirmedReferrals: 1, rank: 3, subscriberId: third.id },
      ],
    );
  } finally {
    await fixture.dispose();
  }
});

test('E4-12 ranking queries require a positive capped limit', async () => {
  const ranking = createRankingIntegrityService({} as DatabasePool);
  await assert.rejects(ranking.leaderboardCandidates(0), RangeError);
  await assert.rejects(
    ranking.leaderboardCandidates(rankingBatchMaximum + 1),
    RangeError,
  );
});

test('E4-12 one board ranks a partner once, through its linked verified member, beside regular members', async (t) => {
  const f = await createPartnerFixture('e4-12-merged-board');
  t.after(() => f.dispose());
  const at = new Date('2026-11-01T10:00:00.000Z');
  const partner = await insertPartner(f, { status: 'active' });
  const linked = await linkVerifiedPartner(f, partner.id, at);
  const regular = await submitMemberEmail(f.app, at);
  await verifyFixtureMember(f.app, at, regular.token);
  const friends = async (referrerId: string, count: number) => {
    for (let index = 0; index < count; index += 1) {
      const friend = await submitMemberEmail(f.app, at);
      await verifyFixtureMember(f.app, at, friend.token);
      await insertReferral(f, referrerId, { referredMember: friend });
    }
    await createReferralRepository(f.app).recomputeReferralCounter(referrerId);
  };
  await friends(linked.id, 3);
  await friends(regular.id, 2);
  await storePersona(f.app, linked.id, 'Partner on Steam', at);
  await storePersona(f.app, regular.id, 'Regular on Steam', at);

  const candidates = await createRankingIntegrityService(
    f.app,
  ).leaderboardCandidates(20);
  assert.deepEqual(candidates.slice(0, 2), [
    {
      confirmedReferrals: 3,
      rank: 1,
      steamPersona: 'Partner on Steam',
      subscriberId: linked.id,
    },
    {
      confirmedReferrals: 2,
      rank: 2,
      steamPersona: 'Regular on Steam',
      subscriberId: regular.id,
    },
  ]);
  const ids = candidates.map(({ subscriberId }) => subscriberId);
  assert.equal(new Set(ids).size, ids.length, 'one row per member');
  // The application's contact row and the partner record itself never rank.
  assert.equal(ids.includes(partner.subscriberId), false);
  assert.equal(ids.includes(partner.id), false);
});

test('E4-12 snapshots store the Steam name beside the handle, show a changed name in the next snapshot, and keep the handle when no name is stored', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const verifiedAt = new Date('2026-09-20T08:00:00.000Z');
    const named = await insertSubscriber(fixture.database, {
      confirmedReferrals: 5,
      entries: 0,
      label: 'named',
      persona: 'First Name',
      verifiedAt,
    });
    const unnamed = await insertSubscriber(fixture.database, {
      confirmedReferrals: 3,
      entries: 0,
      label: 'unnamed',
      verifiedAt,
    });
    const store = createSharedLeaderboardSnapshotStore(
      fixture.applicationDatabase,
      createRankingIntegrityService(fixture.applicationDatabase),
      () => new Date('2026-09-20T10:00:00.000Z'),
      { flags: flagsWith(['steam.profile']) },
    );

    const first = await store.refresh();
    assert.deepEqual(first.entries, [
      {
        confirmedReferrals: 5,
        displayHandle: handleOf(named.id),
        publicName: 'First Name',
        rank: 1,
      },
      { confirmedReferrals: 3, displayHandle: handleOf(unnamed.id), rank: 2 },
    ]);
    const stored = await fixture.database.readOne<{ entries: unknown }>({
      text: 'SELECT entries FROM leaderboard_snapshot WHERE id = $1',
      values: [first.id],
    });
    assert.deepEqual(stored?.entries, [
      {
        rank: 1,
        display_handle: handleOf(named.id),
        public_name: 'First Name',
        confirmed_referrals: 5,
      },
      { rank: 2, display_handle: handleOf(unnamed.id), confirmed_referrals: 3 },
    ]);
    assert.deepEqual((await store.byId(first.id))?.entries, first.entries);

    // The name changed on Steam; E4-03's refresh stores it, and the next
    // snapshot shows it. The published snapshot keeps what it showed.
    await storePersona(
      fixture.database,
      named.id,
      'Renamed on Steam',
      new Date('2026-09-20T09:00:00.000Z'),
    );
    const second = await store.refresh();
    assert.equal(second.entries[0]?.publicName, 'Renamed on Steam');
    assert.equal(second.entries[1]?.publicName, undefined);
    assert.equal(
      (await store.byId(first.id))?.entries[0]?.publicName,
      'First Name',
    );
  } finally {
    await fixture.dispose();
  }
});

test('E4-12 the public response holds rank, exactly one name and the count, and no SteamID64, e-mail, avatar or referral code', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const verifiedAt = new Date('2026-09-20T08:00:00.000Z');
    const named = await insertSubscriber(fixture.database, {
      confirmedReferrals: 4,
      entries: 0,
      label: 'response-named',
      persona: 'Shown Name',
      verifiedAt,
    });
    const unnamed = await insertSubscriber(fixture.database, {
      confirmedReferrals: 2,
      entries: 0,
      label: 'response-unnamed',
      verifiedAt,
    });
    await createCampaignFlagRepository(fixture.applicationDatabase).set(
      'leaderboard.public',
      true,
      'e4-12-test',
    );
    await createCampaignFlagRepository(fixture.applicationDatabase).set(
      'steam.profile',
      true,
      'e4-12-test',
    );
    const flags = createFlagService(fixture.applicationDatabase);
    const snapshot = await createSharedLeaderboardSnapshotStore(
      fixture.applicationDatabase,
      createRankingIntegrityService(fixture.applicationDatabase),
      () => new Date('2026-09-20T10:00:00.000Z'),
      { flags },
    ).refresh();

    const { status, body } = await serve(flags, snapshot);
    assert.equal(status, 200);
    assert.deepEqual(body.entries, [
      { confirmed_referrals: 4, public_name: 'Shown Name', rank: 1 },
      { confirmed_referrals: 2, display_handle: handleOf(unnamed.id), rank: 2 },
    ]);
    const codes = await fixture.database.list<{ referral_code: string | null }>(
      {
        text: 'SELECT referral_code FROM subscriber WHERE id = ANY($1::uuid[])',
        values: [[named.id, unnamed.id]],
      },
      2,
    );
    const serialised = JSON.stringify(body);
    for (const secret of [
      named.id,
      unnamed.id,
      named.steamId64,
      unnamed.steamId64,
      named.email,
      unnamed.email,
      avatarRef,
      handleOf(named.id),
      ...codes.flatMap(({ referral_code }) =>
        referral_code === null ? [] : [referral_code],
      ),
    ]) {
      assert.equal(serialised.includes(secret), false, secret);
    }
    assert.doesNotMatch(serialised, /steam_?id|email|avatar|referral_code/iu);
  } finally {
    await fixture.dispose();
  }
});

test('E4-12 founder decision 2026-12-29, P-045: while steam.profile is off no name is stored, and the route serves handles even from a snapshot holding names', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const verifiedAt = new Date('2026-09-20T08:00:00.000Z');
    const member = await insertSubscriber(fixture.database, {
      confirmedReferrals: 6,
      entries: 0,
      label: 'p045',
      persona: 'Stored Name',
      verifiedAt,
    });
    const ranking = createRankingIntegrityService(fixture.applicationDatabase);
    const clock = () => new Date('2026-09-20T10:00:00.000Z');
    const off = flagsWith(['leaderboard.public']);
    const on = flagsWith(['leaderboard.public', 'steam.profile']);
    assert.equal(await leaderboardShowsNames(off), false);
    assert.equal(await leaderboardShowsNames(on), true);

    // Off: the snapshot stores no name, in memory or in the database.
    const withoutNames = await createSharedLeaderboardSnapshotStore(
      fixture.applicationDatabase,
      ranking,
      clock,
      { flags: off },
    ).refresh();
    assert.deepEqual(withoutNames.entries, [
      { confirmedReferrals: 6, displayHandle: handleOf(member.id), rank: 1 },
    ]);
    const stored = await fixture.database.readOne<{ entries: unknown }>({
      text: 'SELECT entries FROM leaderboard_snapshot WHERE id = $1',
      values: [withoutNames.id],
    });
    assert.doesNotMatch(JSON.stringify(stored?.entries), /Stored Name/u);

    // On: the snapshot stores the name, and the route serves it.
    const withNames = await createSharedLeaderboardSnapshotStore(
      fixture.applicationDatabase,
      ranking,
      clock,
      { flags: on },
    ).refresh();
    assert.equal(withNames.entries[0]?.publicName, 'Stored Name');
    assert.deepEqual((await serve(on, withNames)).body.entries, [
      { confirmed_referrals: 6, public_name: 'Stored Name', rank: 1 },
    ]);

    // Switched off again: the same named snapshot is served by handle only.
    const served = await serve(off, withNames);
    assert.equal(served.status, 200);
    assert.deepEqual(served.body.entries, [
      { confirmed_referrals: 6, display_handle: handleOf(member.id), rank: 1 },
    ]);
    assert.doesNotMatch(JSON.stringify(served.body), /Stored Name/u);

    // The plain cache without a flag reader stores no name either.
    const plain = await createLeaderboardSnapshotCache(ranking, {
      now: clock,
    }).refresh();
    assert.equal(plain.entries[0]?.publicName, undefined);
  } finally {
    await fixture.dispose();
  }
});

test('E4-12 with leaderboard.public off, no name is served and the snapshot is not read', async () => {
  const named: LeaderboardSnapshot = {
    asOf: '2026-09-20T10:00:00.000Z',
    entries: [
      {
        confirmedReferrals: 3,
        displayHandle: 'AAAAAAAAAAAA',
        publicName: 'Hidden Name',
        rank: 1,
      },
    ],
  };
  const reads = { count: 0 };
  const { status, body } = await serve(
    flagsWith(['steam.profile']),
    named,
    reads,
  );
  assert.equal(status, 503);
  assert.equal(body.error?.code, 'unavailable');
  assert.equal(body.entries, undefined);
  assert.equal(reads.count, 0);
  assert.doesNotMatch(JSON.stringify(body), /Hidden Name|AAAAAAAAAAAA/u);
});

test('E4-12 the snapshot constraint takes an optional 1 to 128 character name and keeps the 10-row cap and the handle-keyed erasure', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const valid = async (entries: unknown) =>
      (
        await fixture.database.readOne<{ valid: boolean }>({
          text: 'SELECT valid_leaderboard_entries($1::jsonb) AS valid',
          values: [JSON.stringify(entries)],
        })
      )?.valid;
    const row = (rank: number, extra: Record<string, unknown> = {}) => ({
      rank,
      display_handle: `handle${String(rank).padStart(6, '0')}`,
      confirmed_referrals: 1,
      ...extra,
    });
    assert.equal(await valid([row(1)]), true);
    assert.equal(await valid([row(1, { public_name: 'N' })]), true);
    assert.equal(await valid([row(1, { public_name: 'é'.repeat(128) })]), true);
    for (const invalid of [
      [row(1, { public_name: '' })],
      [row(1, { public_name: 'x'.repeat(129) })],
      [row(1, { public_name: 7 })],
      [row(1, { public_name: null })],
      [row(1, { public_name: 'N', steam_id64: '76561198000000001' })],
      [{ rank: 1, public_name: 'N', confirmed_referrals: 1 }],
      [{}],
      Array.from({ length: 11 }, (_, index) =>
        row(index + 1, { public_name: 'N' }),
      ),
    ]) {
      assert.equal(await valid(invalid), false, JSON.stringify(invalid));
    }
    assert.equal(
      await valid(
        Array.from({ length: 10 }, (_, index) =>
          row(index + 1, { public_name: 'N' }),
        ),
      ),
      true,
    );

    // A pending erasure still drops the person's row by its handle, name
    // and all, and reranks the rest.
    const verifiedAt = new Date('2026-09-20T08:00:00.000Z');
    const erased = await insertSubscriber(fixture.database, {
      confirmedReferrals: 2,
      entries: 0,
      label: 'erasure',
      verifiedAt,
    });
    // A pending erasure and its durable request commit together.
    await withTransaction(fixture.database, async (connection) => {
      await connection.execute({
        text: `INSERT INTO dsr_erasure (subscriber_id, requested_at, next_attempt_at)
          VALUES ($1, $2, $2)`,
        values: [erased.id, verifiedAt],
      });
      await connection.execute({
        text: "UPDATE subscriber SET status = 'erasure_pending' WHERE id = $1",
        values: [erased.id],
      });
    });
    const id = randomUUID();
    await fixture.applicationDatabase.execute({
      text: 'INSERT INTO leaderboard_snapshot (id, as_of, entries) VALUES ($1, $2, $3::jsonb)',
      values: [
        id,
        verifiedAt,
        JSON.stringify([
          {
            rank: 1,
            display_handle: handleOf(erased.id),
            public_name: 'Erased Name',
            confirmed_referrals: 2,
          },
          {
            rank: 2,
            display_handle: 'BBBBBBBBBBBB',
            public_name: 'Kept Name',
            confirmed_referrals: 1,
          },
        ]),
      ],
    });
    const kept = await fixture.database.readOne<{ entries: unknown }>({
      text: 'SELECT entries FROM leaderboard_snapshot WHERE id = $1',
      values: [id],
    });
    assert.deepEqual(kept?.entries, [
      {
        rank: 1,
        display_handle: 'BBBBBBBBBBBB',
        public_name: 'Kept Name',
        confirmed_referrals: 1,
      },
    ]);
  } finally {
    await fixture.dispose();
  }
});

test('E4-12 the island reads exactly one of the Steam name or the handle', () => {
  const asOf = '2026-09-21T10:00:00.000Z';
  assert.deepEqual(
    parseLeaderboardSnapshot({
      as_of: asOf,
      entries: [
        { confirmed_referrals: 4, public_name: 'Shown Name', rank: 1 },
        { confirmed_referrals: 2, display_handle: 'BQBao_sEnxqw', rank: 2 },
      ],
    })?.entries,
    [
      { confirmedReferrals: 4, publicName: 'Shown Name', rank: 1 },
      { confirmedReferrals: 2, displayHandle: 'BQBao_sEnxqw', rank: 2 },
    ],
  );
  for (const entry of [
    {
      confirmed_referrals: 1,
      display_handle: 'BQBao_sEnxqw',
      public_name: 'Both',
      rank: 1,
    },
    { confirmed_referrals: 1, rank: 1 },
    { confirmed_referrals: 1, public_name: '', rank: 1 },
    { confirmed_referrals: 1, public_name: 'x'.repeat(129), rank: 1 },
    { confirmed_referrals: 1, public_name: 7, rank: 1 },
  ]) {
    assert.equal(
      parseLeaderboardSnapshot({ as_of: asOf, entries: [entry] }),
      null,
      JSON.stringify(entry),
    );
  }
});

test('E6-01 snapshots only verified ranked rows, anonymises them, and preserves deterministic ties', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const firstVerified = new Date('2026-09-20T08:00:00.000Z');
    const laterVerified = new Date('2026-09-20T09:00:00.000Z');
    const first = await insertSubscriber(fixture.database, {
      confirmedReferrals: 9,
      entries: 0,
      label: 'snapshot-first',
      verifiedAt: firstVerified,
    });
    const second = await insertSubscriber(fixture.database, {
      confirmedReferrals: 9,
      entries: 0,
      label: 'snapshot-second',
      verifiedAt: laterVerified,
    });
    const pending = await insertSubscriber(fixture.database, {
      confirmedReferrals: 99,
      entries: 0,
      label: 'snapshot-pending',
      status: 'pending',
      verifiedAt: laterVerified,
    });
    const expired = await insertSubscriber(fixture.database, {
      confirmedReferrals: 98,
      entries: 0,
      label: 'snapshot-expired',
      status: 'pending',
      verifiedAt: laterVerified,
    });
    await fixture.database.execute({
      text: "UPDATE subscriber SET status = 'expired' WHERE id = $1",
      values: [expired.id],
    });
    const snapshot = createLeaderboardSnapshotCache(
      createRankingIntegrityService(fixture.applicationDatabase),
      { now: () => new Date('2026-09-20T10:00:00.000Z') },
      { settings: getCampaignSettings().leaderboard },
    );

    const firstRefresh = await snapshot.refresh();
    const secondRefresh = await snapshot.refresh();

    assert.deepEqual(firstRefresh, secondRefresh);
    assert.deepEqual(
      firstRefresh.entries.map(({ confirmedReferrals, rank }) => ({
        confirmedReferrals,
        rank,
      })),
      [
        { confirmedReferrals: 9, rank: 1 },
        { confirmedReferrals: 9, rank: 2 },
      ],
    );
    assert.deepEqual(
      firstRefresh.entries.map((entry) => Object.keys(entry).sort()),
      [
        ['confirmedReferrals', 'displayHandle', 'rank'],
        ['confirmedReferrals', 'displayHandle', 'rank'],
      ],
    );
    const serialised = JSON.stringify(firstRefresh);
    for (const subscriber of [first, second, pending, expired]) {
      assert.doesNotMatch(serialised, new RegExp(subscriber.id, 'u'));
      assert.doesNotMatch(serialised, new RegExp(subscriber.label, 'u'));
    }
    assert.doesNotMatch(
      serialised,
      /email|country|referral.code|verified_at/iu,
    );
  } finally {
    await fixture.dispose();
  }
});
