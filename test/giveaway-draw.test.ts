import {
  createGiveawayDrawRepository,
  drawBatchLimit,
} from '../src/server/db/giveaway-draw.ts';
import { createTopTwentyReviewRepository } from '../src/server/db/top-twenty-review.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import assert from 'node:assert/strict';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import type { ChainInfo, RandomnessBeacon } from 'drand-client';

import type { DrandConfiguration } from '../src/server/config.ts';
import { BeaconUnavailableError } from '../src/server/giveaway/beacon.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createTopTwentyReviewGate as createTopTwentyReviewGateBase } from '../src/server/fraud/top-twenty-review.ts';
import { createActivityCheckService } from '../src/server/giveaway/activity-check.ts';
import { currentDrawRulesFromFiles } from '../src/server/giveaway/current-draw-rules.ts';
import {
  createDrawService as createDrawServiceBase,
  DrawRefusedError,
} from '../src/server/giveaway/draw.ts';
import type {
  Alert,
  AlertTransport,
} from '../src/server/verification-rate/p1-webhook.ts';

import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import { freshSteamId } from './helpers/steam-profile-fixture.ts';
import {
  enterWithSampleCountry,
  sampleOpenCountries,
} from './helpers/giveaway-entry-country.ts';

// E4-14 (D-273 item 5): the ranking reads a sample open-country list.
const createTopTwentyReviewGate = (
  database: Parameters<typeof createTopTwentyReviewGateBase>[0],
  openCountries: readonly string[] = sampleOpenCountries,
) => createTopTwentyReviewGateBase(database, openCountries);

// E4-14 (D-273 item 5): the draw reads a sample open-country list.
const createDrawService = (
  ...[database, flags, alerts, dependencies]: Parameters<
    typeof createDrawServiceBase
  >
) =>
  createDrawServiceBase(database, flags, alerts, {
    openCountries: sampleOpenCountries,
    ...dependencies,
  });

const chainInfo: ChainInfo = {
  public_key:
    '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  period: 3,
  genesis_time: 1692803367,
  hash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  groupHash: 'f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e',
  schemeID: 'bls-unchained-g1-rfc9380',
  metadata: { beaconID: 'quicknet' },
};
const beacon: RandomnessBeacon = {
  round: 101,
  randomness:
    '966d0eee13f38469fa8a5f8d06f1d9c4cc65c96d18730510109b681f4c0296f0',
  signature:
    '8e4812d08192220e1f7822bae97d7a2f196c73c421927c28d39257b3792b986674e4395323c78dc2a93041e3fc1eaa22',
};
const drand: DrandConfiguration = {
  chainHash: chainInfo.hash,
  publicKey: chainInfo.public_key,
  relays: ['https://relay-one.test', 'https://relay-two.test'],
};
// The shipped response time (founder, 2026-12-29, E4-16): the draw takes its
// snapshot with it, and refuses only when the setting is empty.
const shippedResponseDays =
  getCampaignSettings().campaign.giveaway1.winnerResponseDays;
assert.equal(shippedResponseDays, 7);
const originalCommit = new Date(chainInfo.genesis_time * 1000);
const verifiedBeforeClose = new Date(originalCommit.getTime() - 86_400_000);

interface Fixture {
  readonly owner: DatabasePool;
  readonly app: DatabasePool;
  close(): Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const name = `velskins_e705_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${name}`;
  const appUrl = new URL(databaseUrl);
  appUrl.username = 'velskins_app';
  appUrl.password =
    process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(databaseUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword: appUrl.password,
    release: 'e7-05-test',
  });
  const app = createPool(appUrl.toString());
  return {
    owner,
    app,
    async close() {
      await app.close();
      await owner.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [name],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${name}"` });
      await admin.close();
    },
  };
}

async function entrant(
  database: DatabasePool,
  label: string,
  count: number,
): Promise<string> {
  const id = randomUUID();
  const email = `${label}@draw.test`;
  // E4-09 AC2: the draw is taken from verified Steam members only.
  await database.execute({
    text: `INSERT INTO subscriber
             (id, email, email_normalised, email_domain, status, steam_id64,
              verified_at)
           VALUES ($1, $2, $2, 'draw.test', 'verified', $3, $4)`,
    values: [id, email, freshSteamId(), verifiedBeforeClose],
  });
  await enterWithSampleCountry(database, id);
  await seedGiveawayEntryRows(database, id, count);
  return id;
}

/** E4-09 item 22 (f): a named person records the activity check. */
async function recordActivityCheck(
  f: Fixture,
  actor = 'founder:test',
): Promise<void> {
  assert.equal(
    await createActivityCheckService(f.app, {
      flags: { isEnabled: async () => true },
      clock: () => originalCommit,
    }).complete(actor),
    'recorded',
  );
}

function relayRequest(state: {
  outage: boolean;
  latestRound: number;
  calls: number;
}): typeof fetch {
  return async (input) => {
    const url = String(input);
    state.calls += 1;
    if (url.endsWith('/info')) return Response.json(chainInfo);
    if (url.endsWith('/public/latest')) {
      return Response.json({ ...beacon, round: state.latestRound });
    }
    if (state.outage && url.includes('relay-two'))
      throw new Error('relay unavailable');
    return Response.json(beacon);
  };
}

async function reviewedEntrants(
  f: Fixture,
  activityCheck = true,
): Promise<readonly string[]> {
  const ids = await Promise.all([
    entrant(f.owner, 'one', 3),
    entrant(f.owner, 'two', 2),
    entrant(f.owner, 'three', 1),
  ]);
  const gate = createTopTwentyReviewGate(f.app);
  await gate.reviewCurrentTopTwenty(
    ids.map((subscriberId) => ({ subscriberId, outcome: 'cleared' })),
    'operator',
  );
  if (activityCheck) await recordActivityCheck(f);
  return ids;
}

function setup(
  f: Fixture,
  state: { outage: boolean; latestRound: number; calls: number },
  alerts: Alert[],
  now: { value: Date },
  flagEnabled = true,
) {
  const transport: AlertTransport = {
    send: async (alert) => {
      alerts.push(alert);
    },
  };
  return createDrawService(
    f.app,
    { isEnabled: async () => flagEnabled },
    transport,
    {
      clock: () => now.value,
      config: drand,
      currentRules: async () => ({
        prizeCount: 2,
        rulesVersion: 'fixture-v1',
        rulesSha256: 'ab'.repeat(32),
      }),
      fetch: relayRequest(state),
      periodStart: new Date('2026-10-01T00:00:00.000Z'),
      drawOpensAt: originalCommit,
      winnerResponseDays: shippedResponseDays,
      reconcile: async () => undefined,
    },
  );
}

test('E7-05 excludes departures from the draw count, review and snapshot but keeps non-marketing entrants', async () => {
  const f = await fixture();
  try {
    const left = await entrant(f.owner, 'left-before-draw', 4);
    const kept = await entrant(f.owner, 'gave-no-consent', 1);
    await f.owner.execute({
      text: "UPDATE subscriber SET status='unsubscribed', unsubscribed_at=$2 WHERE id=$1",
      values: [left, new Date('2027-08-31T12:00:00.000Z')],
    });
    const repo = createGiveawayDrawRepository(f.app);
    assert.equal(await repo.eligiblePersonCount(sampleOpenCountries), 1);
    assert.deepEqual(
      (
        await createTopTwentyReviewRepository(f.app).listCurrentMembers(
          20,
          sampleOpenCountries,
        )
      ).map((row) => row.subscriber_id),
      [kept],
    );
    assert.deepEqual(
      (await repo.ledgerPage(null, sampleOpenCountries)).map(
        (row) => row.subscriber_id,
      ),
      [kept],
    );
    const drawId = randomUUID();
    await repo.createPending(drawId, 'founder:test', null);
    const stalePage = await f.owner.list<{ id: string }>(
      {
        text: 'SELECT id FROM giveaway_entry WHERE subscriber_id IN ($1,$2)',
        values: [left, kept],
      },
      10,
    );
    assert.equal(
      await repo.copySnapshot(
        drawId,
        stalePage.map((row) => row.id),
        sampleOpenCountries,
      ),
      1,
    );
    assert.deepEqual(
      (await repo.snapshotPage(drawId, null)).map((row) => row.subscriber_id),
      [kept],
    );
  } finally {
    await f.close();
  }
});

test('E7-05 commits the ledger before the seed, retries a relay outage, then publishes only a reproducible draw', async () => {
  const f = await fixture();
  try {
    const ids = await reviewedEntrants(f);
    const state = { outage: true, latestRound: 100, calls: 0 };
    const alerts: Alert[] = [];
    const now = { value: originalCommit };
    const service = setup(f, state, alerts, now);
    const commitment = await service.executeDraw('operator');
    assert.equal(commitment.targetRound, 101);
    assert.equal(
      commitment.targetRoundAt.getTime() - originalCommit.getTime(),
      300_000,
    );
    const pending = await f.owner.readOne<{
      entry_snapshot_hash: Buffer;
      seed: string | null;
      snapshot_committed_at: Date;
      target_round: string;
      state: string;
    }>({
      text: 'SELECT * FROM giveaway_draw WHERE id = $1',
      values: [commitment.id],
    });
    assert.equal(pending?.seed, null);
    assert.equal(pending?.state, 'pending');
    assert.equal(Number(pending?.target_round), 101);
    assert.equal(pending?.entry_snapshot_hash.length, 32);
    await assert.rejects(service.executeDraw('operator'), DrawRefusedError);
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_entry
               (id, subscriber_id, method, entries, rules_version, rules_sha256)
             VALUES ($1, $2, 'base', 1, 'fixture-v1', decode(repeat('ab', 32), 'hex'))`,
        values: [randomUUID(), ids[0]],
      }),
      /entries are closed/u,
    );

    now.value = new Date(commitment.targetRoundAt.getTime() + 1_000);
    assert.equal(await service.advancePending(), false);
    const stillPending = await f.owner.readOne<{
      seed: string | null;
      attempt_count: number;
      next_attempt_at: Date;
    }>({
      text: 'SELECT seed, attempt_count, next_attempt_at FROM giveaway_draw WHERE id = $1',
      values: [commitment.id],
    });
    assert.equal(stillPending?.seed, null);
    assert.equal(stillPending?.attempt_count, 1);
    assert.equal(alerts[0]?.severity, 'P1');
    assert.equal(alerts[0]?.event, 'giveaway_draw_pending');

    state.outage = false;
    now.value = new Date(stillPending!.next_attempt_at.getTime() + 1_000);
    assert.equal(await service.advancePending(), true);
    const result = await f.owner.readOne<{
      state: string;
      seed: string;
      seed_generated_at: Date;
      snapshot_committed_at: Date;
      reproduced_at: Date;
      winners: string[];
      beacon_relay_used: string;
      beacon_verified_relays: string[];
    }>({
      text: 'SELECT * FROM giveaway_draw WHERE id = $1',
      values: [commitment.id],
    });
    assert.equal(result?.state, 'published');
    assert.ok(result!.seed_generated_at > result!.snapshot_committed_at);
    assert.ok(result?.reproduced_at);
    assert.equal(result?.winners.length, 2);
    assert.equal(new Set(result?.winners).size, 2);
    assert.equal(result?.beacon_relay_used, drand.relays[0]);
    assert.deepEqual(result?.beacon_verified_relays, drand.relays);
    const selections = await f.owner.list<{
      subscriber_id: string;
      is_winner: boolean;
    }>(
      {
        text: `SELECT subscriber_id::text, is_winner
               FROM giveaway_draw_selection WHERE draw_id = $1 ORDER BY position`,
        values: [commitment.id],
      },
      10,
    );
    assert.equal(selections.length, 3);
    assert.deepEqual(
      selections.map((item) => item.is_winner),
      [true, true, false],
    );
    const callsBeforeOffline = state.calls;
    assert.equal(await service.reproduceDraw(commitment.id), true);
    assert.equal(state.calls, callsBeforeOffline);
    const offlineService = createDrawService(
      f.app,
      { isEnabled: async () => false },
      { send: async () => undefined },
      {
        config: null,
        fetch: async () => {
          throw new Error('network must remain unused');
        },
      },
    );
    assert.equal(await offlineService.reproduceDraw(commitment.id), true);
    await assert.rejects(
      f.app.execute({
        text: `UPDATE giveaway_draw_selection SET is_winner = false
             WHERE draw_id = $1 AND is_winner = true`,
        values: [commitment.id],
      }),
      /completed giveaway draw|seeded giveaway selection/u,
    );
    await f.owner.execute({
      text: 'ALTER TABLE giveaway_draw_selection DISABLE TRIGGER giveaway_draw_selection_write_once',
    });
    await f.owner.execute({
      text: `UPDATE giveaway_draw_selection SET entry_id = (
               SELECT entry_id FROM giveaway_draw_selection
               WHERE draw_id = $1 AND is_winner = true ORDER BY position LIMIT 1
             ) WHERE draw_id = $1 AND is_winner = false`,
      values: [commitment.id],
    });
    await f.owner.execute({
      text: 'ALTER TABLE giveaway_draw_selection ENABLE TRIGGER giveaway_draw_selection_write_once',
    });
    assert.equal(await service.reproduceDraw(commitment.id), false);
    assert.equal(state.calls, callsBeforeOffline);
  } finally {
    await f.close();
  }
});

test('E8-05 the snapshot hash is the SHA-256 of the public entry list, and a draw missing or changing a pseudonym does not reproduce', async () => {
  const f = await fixture();
  try {
    const ids = await reviewedEntrants(f);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const now = { value: originalCommit };
    const service = setup(f, state, [], now);
    const commitment = await service.executeDraw('operator');

    // One random pseudonym per person, written at the snapshot.
    const pseudonyms = await f.owner.list<{
      subscriber_id: string;
      pseudonym: string;
    }>(
      {
        text: `SELECT subscriber_id::text, pseudonym FROM giveaway_draw_pseudonym
               WHERE draw_id = $1 ORDER BY subscriber_id`,
        values: [commitment.id],
      },
      10,
    );
    assert.deepEqual(
      pseudonyms.map((row) => row.subscriber_id),
      [...ids].sort(),
    );
    for (const { pseudonym } of pseudonyms)
      assert.match(pseudonym, /^[0-9a-f]{32}$/u);
    assert.equal(new Set(pseudonyms.map((row) => row.pseudonym)).size, 3);

    // The hashed bytes: the header, then `<entry id>,<pseudonym>` per
    // snapshot entry in entry-ID order. No member ID, method or rules.
    const rows = await f.owner.list<{ entry_id: string; pseudonym: string }>(
      {
        text: `SELECT s.entry_id::text, p.pseudonym
               FROM giveaway_draw_snapshot_row s
               JOIN giveaway_draw_pseudonym p
                 ON p.draw_id = s.draw_id AND p.subscriber_id = s.subscriber_id
               WHERE s.draw_id = $1 ORDER BY s.entry_id`,
        values: [commitment.id],
      },
      20,
    );
    assert.equal(rows.length, 6);
    const list = `entry_id,pseudonym\n${rows
      .map((row) => `${row.entry_id},${row.pseudonym}\n`)
      .join('')}`;
    const committed = await f.owner.readOne<{ entry_snapshot_hash: Buffer }>({
      text: 'SELECT entry_snapshot_hash FROM giveaway_draw WHERE id = $1',
      values: [commitment.id],
    });
    assert.equal(
      committed?.entry_snapshot_hash.toString('hex'),
      createHash('sha256').update(list).digest('hex'),
    );

    // No pseudonym is added once the snapshot is committed.
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_draw_pseudonym (draw_id, subscriber_id, pseudonym)
               VALUES ($1, $2, $3)`,
        values: [commitment.id, randomUUID(), 'c'.repeat(32)],
      }),
      /committed giveaway snapshot is immutable/u,
    );
    await assert.rejects(
      f.app.execute({
        text: 'DELETE FROM giveaway_draw_pseudonym WHERE draw_id = $1',
        values: [commitment.id],
      }),
      /permission denied/u,
    );

    now.value = new Date(commitment.targetRoundAt.getTime() + 1_000);
    assert.equal(await service.advancePending(), true);
    assert.equal(await service.reproduceDraw(commitment.id), true);

    // A changed pseudonym breaks the hash; a missing one is refused.
    const [first] = pseudonyms;
    await f.owner.execute({
      text: `UPDATE giveaway_draw_pseudonym SET pseudonym = $3
             WHERE draw_id = $1 AND subscriber_id = $2`,
      values: [commitment.id, first!.subscriber_id, 'd'.repeat(32)],
    });
    assert.equal(await service.reproduceDraw(commitment.id), false);
    await f.owner.execute({
      text: `DELETE FROM giveaway_draw_pseudonym
             WHERE draw_id = $1 AND subscriber_id = $2`,
      values: [commitment.id, first!.subscriber_id],
    });
    assert.equal(await service.reproduceDraw(commitment.id), false);
  } finally {
    await f.close();
  }
});

test('E2-05 reproduces and publishes a draw across selection pages in numeric position order', async () => {
  const f = await fixture();
  try {
    const entrantCount = drawBatchLimit + 1;
    const seeded = await f.owner.readOne<{ count: number }>({
      text: `WITH entrants AS (
               INSERT INTO subscriber
                 (id, email, email_normalised, email_domain, status, steam_id64, verified_at)
               SELECT gen_random_uuid(), n || '@draw.test', n || '@draw.test',
                      'draw.test', 'verified', (76561198000000000 + n)::text, $2
               FROM generate_series(1, $1::integer) AS series(n)
               RETURNING id
             ), entries AS (
               INSERT INTO giveaway_entry
               (id, subscriber_id, method, entries, rules_version, rules_sha256)
               SELECT gen_random_uuid(), id, 'base', 1, 'fixture-v1',
                      decode(repeat('ab', 32), 'hex')
               FROM entrants
               RETURNING id
             )
             SELECT count(*)::integer AS count FROM entries`,
      values: [entrantCount, originalCommit],
    });
    assert.equal(seeded?.count, entrantCount);
    await enterWithSampleCountry(
      f.owner,
      (
        await f.owner.list<{ id: string }>(
          { text: 'SELECT id::text FROM subscriber' },
          entrantCount,
        )
      ).map((row) => row.id),
    );
    const topTwenty = await createTopTwentyReviewRepository(
      f.app,
    ).listCurrentMembers(20, sampleOpenCountries);
    await createTopTwentyReviewGate(f.app).reviewCurrentTopTwenty(
      topTwenty.map(({ subscriber_id }) => ({
        subscriberId: subscriber_id,
        outcome: 'cleared',
      })),
      'operator',
    );
    await recordActivityCheck(f);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const alerts: Alert[] = [];
    const now = { value: originalCommit };
    const draws = setup(f, state, alerts, now);
    const commitment = await draws.executeDraw('operator');
    now.value = new Date(commitment.targetRoundAt.getTime() + 1_000);
    assert.equal(await draws.advancePending(), true, JSON.stringify(alerts));
    assert.equal(await draws.reproduceDraw(commitment.id), true);

    const repo = createGiveawayDrawRepository(f.app);
    assert.equal((await repo.byId(commitment.id))?.state, 'published');
    const first = await repo.selectionsPage(commitment.id, null);
    assert.deepEqual(
      first.map(({ position }) => position),
      Array.from({ length: drawBatchLimit }, (_, index) => String(index + 1)),
    );
    const second = await repo.selectionsPage(
      commitment.id,
      first[first.length - 1]!.position,
    );
    assert.deepEqual(
      second.map(({ position }) => position),
      [String(entrantCount)],
    );
  } finally {
    await f.close();
  }
});

test('E7-05 refuses flag-off, a missing close, response days, prize count or start and an unreviewed top twenty without closing entries', async () => {
  const f = await fixture();
  try {
    await entrant(f.owner, 'one', 2);
    await entrant(f.owner, 'two', 1);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const alerts: Alert[] = [];
    const now = { value: originalCommit };
    const refusing = (overrides: Parameters<typeof createDrawService>[3]) =>
      createDrawService(
        f.app,
        { isEnabled: async () => true },
        { send: async () => undefined },
        {
          clock: () => now.value,
          config: drand,
          fetch: relayRequest(state),
          currentRules: async () => ({
            prizeCount: 2,
            rulesVersion: 'fixture-v1',
            rulesSha256: 'ab'.repeat(32),
          }),
          periodStart: new Date('2026-10-01T00:00:00.000Z'),
          drawOpensAt: originalCommit,
          winnerResponseDays: shippedResponseDays,
          reconcile: async () => undefined,
          ...overrides,
        },
      );
    // E4-09 item 11: no close yet (launch.at empty), or before the close.
    await assert.rejects(
      createDrawService(
        f.app,
        { isEnabled: async () => true },
        { send: async () => undefined },
        { clock: () => now.value, config: drand, fetch: relayRequest(state) },
      ).executeDraw('operator'),
      /no close yet/u,
    );
    await assert.rejects(
      refusing({
        drawOpensAt: new Date(originalCommit.getTime() + 1),
      }).executeDraw('operator'),
      /not closed yet/u,
    );
    // P-050: the response deadline setting is required before the snapshot.
    await assert.rejects(
      refusing({ winnerResponseDays: null }).executeDraw('operator'),
      DrawRefusedError,
    );
    // P-048: a rules version with no prize count (the placeholder).
    await assert.rejects(
      refusing({
        currentRules: async () => ({
          prizeCount: null,
          rulesVersion: 'fixture-v1',
          rulesSha256: 'ab'.repeat(32),
        }),
      }).executeDraw('operator'),
      DrawRefusedError,
    );
    // Item 16: no entry-period start.
    await assert.rejects(
      refusing({ periodStart: null }).executeDraw('operator'),
      /no start/u,
    );
    assert.equal(state.calls, 0);
    await assert.rejects(
      setup(f, state, alerts, now, false).executeDraw('operator'),
      DrawRefusedError,
    );
    await recordActivityCheck(f);
    await assert.rejects(
      setup(f, state, alerts, now).executeDraw('operator'),
      /reviewed/u,
    );
    const count = await f.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM giveaway_draw',
    });
    assert.equal(count?.count, '0');
  } finally {
    await f.close();
  }
});

test('E4-09 refuses a draw while the current rules version is the placeholder with no prize count', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f);
    const shipped = await currentDrawRulesFromFiles();
    assert.equal(shipped.prizeCount, null);
    const service = createDrawService(
      f.app,
      { isEnabled: async () => true },
      { send: async () => undefined },
      {
        clock: () => originalCommit,
        config: drand,
        currentRules: () => currentDrawRulesFromFiles(),
        fetch: relayRequest({ outage: false, latestRound: 100, calls: 0 }),
        periodStart: new Date('2026-10-01T00:00:00.000Z'),
        drawOpensAt: originalCommit,
        winnerResponseDays: 7,
        reconcile: async () => undefined,
      },
    );
    await assert.rejects(service.executeDraw('operator'), /prize count/u);
    const count = await f.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM giveaway_draw',
    });
    assert.equal(count?.count, '0');
  } finally {
    await f.close();
  }
});

test('E7-05 keeps a committed draw pending if its top-twenty review is invalidated before publication', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const alerts: Alert[] = [];
    const now = { value: originalCommit };
    const service = setup(f, state, alerts, now);
    const commitment = await service.executeDraw('operator');
    await f.owner.execute({
      text: `UPDATE top_twenty_review_batch
             SET invalidated_at = CURRENT_TIMESTAMP
             WHERE invalidated_at IS NULL`,
    });
    now.value = new Date(commitment.targetRoundAt.getTime() + 1_000);
    assert.equal(await service.advancePending(), false);
    const draw = await f.owner.readOne<{ state: string; seed: string | null }>({
      text: 'SELECT state, seed FROM giveaway_draw WHERE id = $1',
      values: [commitment.id],
    });
    assert.equal(draw?.state, 'pending');
    assert.ok(draw?.seed);
    assert.equal(alerts[0]?.detail.reason, 'top_twenty_review_required');
  } finally {
    await f.close();
  }
});

test('E7-05 never publishes a stored result whose winner designation was corrupted', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const alerts: Alert[] = [];
    const now = { value: originalCommit };
    const service = setup(f, state, alerts, now);
    const commitment = await service.executeDraw('operator');
    await f.owner.execute({
      text: `CREATE FUNCTION corrupt_draw_winner() RETURNS trigger LANGUAGE plpgsql AS $$
             BEGIN NEW.is_winner := false; RETURN NEW; END; $$`,
    });
    await f.owner.execute({
      text: `CREATE TRIGGER corrupt_draw_winner_before_publication
             BEFORE UPDATE OF is_winner ON giveaway_draw_selection
             FOR EACH ROW EXECUTE FUNCTION corrupt_draw_winner()`,
    });
    now.value = new Date(commitment.targetRoundAt.getTime() + 1_000);
    assert.equal(await service.advancePending(), false);
    const draw = await f.owner.readOne<{ state: string; seed: string }>({
      text: 'SELECT state, seed FROM giveaway_draw WHERE id = $1',
      values: [commitment.id],
    });
    assert.equal(draw?.state, 'pending');
    assert.ok(draw?.seed);
    assert.equal(await service.reproduceDraw(commitment.id), false);
    assert.equal(alerts[0]?.severity, 'P1');
    assert.equal(alerts[0]?.detail.reason, 'reproduction_mismatch');
  } finally {
    await f.close();
  }
});

test('E7-05 aborts a commitment if its round appears before the post-commit check, then recommits', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f);
    const now = { value: originalCommit };
    let latestCalls = 0;
    const request: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/info')) return Response.json(chainInfo);
      if (url.endsWith('/public/latest')) {
        latestCalls += 1;
        if (latestCalls === 3) {
          now.value = new Date(originalCommit.getTime() + 3_000);
        }
        return Response.json({
          ...beacon,
          round: latestCalls >= 3 ? 101 : 100,
        });
      }
      return Response.json(beacon);
    };
    const service = createDrawService(
      f.app,
      { isEnabled: async () => true },
      { send: async () => undefined },
      {
        clock: () => now.value,
        config: drand,
        fetch: request,
        currentRules: async () => ({
          prizeCount: 2,
          rulesVersion: 'fixture-v1',
          rulesSha256: 'ab'.repeat(32),
        }),
        periodStart: new Date('2026-10-01T00:00:00.000Z'),
        drawOpensAt: originalCommit,
        winnerResponseDays: 7,
        reconcile: async () => undefined,
      },
    );
    const committed = await service.executeDraw('operator');
    assert.equal(committed.targetRound, 102);
    const draws = await f.owner.list<{
      state: string;
      seed: string | null;
      target_round: string;
    }>(
      {
        text: 'SELECT state, seed, target_round::text FROM giveaway_draw ORDER BY target_round',
      },
      10,
    );
    assert.deepEqual(
      draws.map((draw) => [draw.state, draw.seed, Number(draw.target_round)]),
      [
        ['aborted', null, 101],
        ['pending', null, 102],
      ],
    );
  } finally {
    await f.close();
  }
});

test('E7-05 rolls back a preexisting round found inside the commitment transaction and recommits', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f);
    const now = { value: originalCommit };
    let latestCalls = 0;
    const request: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/info')) return Response.json(chainInfo);
      if (url.endsWith('/public/latest')) {
        latestCalls += 1;
        if (latestCalls === 1) {
          now.value = new Date(originalCommit.getTime() + 3_000);
        }
        return Response.json({ ...beacon, round: 101 });
      }
      return Response.json(beacon);
    };
    const service = createDrawService(
      f.app,
      { isEnabled: async () => true },
      { send: async () => undefined },
      {
        clock: () => now.value,
        config: drand,
        fetch: request,
        currentRules: async () => ({
          prizeCount: 2,
          rulesVersion: 'fixture-v1',
          rulesSha256: 'ab'.repeat(32),
        }),
        periodStart: new Date('2026-10-01T00:00:00.000Z'),
        drawOpensAt: originalCommit,
        winnerResponseDays: 7,
        reconcile: async () => undefined,
      },
    );
    const committed = await service.executeDraw('operator');
    assert.equal(committed.targetRound, 102);
    const draws = await f.owner.list<{ state: string; target_round: string }>(
      { text: 'SELECT state, target_round::text FROM giveaway_draw' },
      10,
    );
    assert.deepEqual(
      draws.map((draw) => [draw.state, Number(draw.target_round)]),
      [['pending', 102]],
    );
  } finally {
    await f.close();
  }
});

test('E7-05 refuses to commit when two relays cannot confirm the target is still future', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f);
    const request: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/info')) return Response.json(chainInfo);
      if (url.includes('relay-two') && url.endsWith('/public/latest')) {
        throw new Error('latest unavailable');
      }
      return Response.json({ ...beacon, round: 100 });
    };
    const service = createDrawService(
      f.app,
      { isEnabled: async () => true },
      { send: async () => undefined },
      {
        clock: () => originalCommit,
        config: drand,
        fetch: request,
        currentRules: async () => ({
          prizeCount: 2,
          rulesVersion: 'fixture-v1',
          rulesSha256: 'ab'.repeat(32),
        }),
        periodStart: new Date('2026-10-01T00:00:00.000Z'),
        drawOpensAt: originalCommit,
        winnerResponseDays: 7,
        reconcile: async () => undefined,
      },
    );
    await assert.rejects(
      service.executeDraw('operator'),
      BeaconUnavailableError,
    );
    const count = await f.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM giveaway_draw',
    });
    assert.equal(count?.count, '0');
  } finally {
    await f.close();
  }
});

test('E7-05 refuses a concurrent second draw against the real database constraint', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const service = setup(f, state, [], { value: originalCommit });
    const results = await Promise.allSettled([
      service.executeDraw('operator'),
      service.executeDraw('operator'),
    ]);
    assert.equal(
      results.filter((result) => result.status === 'fulfilled').length,
      1,
    );
    assert.equal(
      results.filter((result) => result.status === 'rejected').length,
      1,
    );
    const count = await f.owner.readOne<{ count: string }>({
      text: `SELECT count(*)::text AS count FROM giveaway_draw WHERE state <> 'aborted'`,
    });
    assert.equal(count?.count, '1');
  } finally {
    await f.close();
  }
});

test('E7-05 keeps the entry ledger closed after an aborted committed draw', async () => {
  const f = await fixture();
  try {
    const ids = await reviewedEntrants(f);
    const service = setup(
      f,
      { outage: false, latestRound: 100, calls: 0 },
      [],
      {
        value: originalCommit,
      },
    );
    const commitment = await service.executeDraw('operator');
    await f.app.execute({
      text: `UPDATE giveaway_draw SET state = 'aborted'
             WHERE id = $1 AND state = 'pending' AND seed IS NULL`,
      values: [commitment.id],
    });
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_entry
               (id, subscriber_id, method, entries, rules_version, rules_sha256)
             VALUES ($1, $2, 'base', 1, 'fixture-v1', decode(repeat('ab', 32), 'hex'))`,
        values: [randomUUID(), ids[0]],
      }),
      /entries are closed/u,
    );
  } finally {
    await f.close();
  }
});

test('E9-05 erasure before commitment excludes entries; post-commit erasure preserves exact publication and reproduction', async () => {
  const f = await fixture();
  try {
    const ids = await reviewedEntrants(f);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const alerts: Alert[] = [];
    const now = { value: originalCommit };
    const erasure = createErasureService(f.app, {
      clock: () => now.value,
      deleteContact: async () => {},
      alerts: {
        send: async (a) => {
          alerts.push(a);
        },
      },
    });
    await withTransaction(f.app, (c) => erasure.request(c, ids[0]!));
    await erasure.run();
    // Before commitment the ranking changed, so a human re-reviews the new set.
    await createTopTwentyReviewGate(f.app).reviewCurrentTopTwenty(
      ids
        .slice(1)
        .map((subscriberId) => ({ subscriberId, outcome: 'cleared' })),
      'operator',
    );
    const service = setup(f, state, alerts, now);
    const committed = await service.executeDraw('operator');
    const before = await f.owner.list(
      {
        text: 'SELECT * FROM giveaway_draw_snapshot_row WHERE draw_id=$1 ORDER BY entry_id',
        values: [committed.id],
      },
      100,
    );
    assert.ok(before.length > 0);
    assert.ok(before.every((row) => row.subscriber_id !== ids[0]));
    await withTransaction(f.app, (c) => erasure.request(c, ids[1]!));
    await erasure.run();
    assert.deepEqual(
      await f.owner.list(
        {
          text: 'SELECT * FROM giveaway_draw_snapshot_row WHERE draw_id=$1 ORDER BY entry_id',
          values: [committed.id],
        },
        100,
      ),
      before,
    );
    assert.equal(
      (
        await f.app.readOne({
          text: 'SELECT reason FROM giveaway_draw_void WHERE draw_id=$1 AND subscriber_id=$2',
          values: [committed.id, ids[1]],
        })
      )?.reason,
      'erasure',
    );
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_draw_void(draw_id,subscriber_id,reason,voided_at,actor)
          VALUES($1,$2,'erasure',$3,'operator')`,
        values: [committed.id, ids[2], now.value],
      }),
      /recorded erasure request/,
    );
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_draw_void(draw_id,subscriber_id,reason,voided_at,actor)
          VALUES($1,$2,'fraud',$3,'operator')`,
        values: [committed.id, ids[1], now.value],
      }),
    );
    now.value = committed.targetRoundAt;
    assert.equal(await service.advancePending(), true);
    assert.equal(await service.reproduceDraw(committed.id), true);
    await assert.rejects(
      f.app.execute({ text: 'UPDATE giveaway_draw_void SET reason=reason' }),
    );
    await assert.rejects(
      f.owner.execute({ text: 'DELETE FROM giveaway_draw_void' }),
      /append-only/,
    );
  } finally {
    await f.close();
  }
});

// ---------------------------------------------------------------------------
// E4-09: the activity check, the draw population and the close.

async function referralEntryIds(
  f: Fixture,
  subscriberId: string,
): Promise<readonly string[]> {
  return (
    await f.owner.list<{ id: string }>(
      {
        text: `SELECT id::text FROM giveaway_entry
               WHERE subscriber_id = $1 AND method = 'referral' ORDER BY id`,
        values: [subscriberId],
      },
      20,
    )
  ).map((row) => row.id);
}

async function snapshotEntryIds(
  f: Fixture,
  drawId: string,
): Promise<readonly string[]> {
  return (
    await f.owner.list<{ entry_id: string }>(
      {
        text: `SELECT entry_id::text FROM giveaway_draw_snapshot_row
               WHERE draw_id = $1 ORDER BY entry_id`,
        values: [drawId],
      },
      100,
    )
  ).map((row) => row.entry_id);
}

async function reviewTopTwenty(f: Fixture): Promise<readonly string[]> {
  const members = (
    await createTopTwentyReviewRepository(f.app).listCurrentMembers(
      20,
      sampleOpenCountries,
    )
  ).map((row) => row.subscriber_id);
  await createTopTwentyReviewGate(f.app).reviewCurrentTopTwenty(
    members.map((subscriberId) => ({ subscriberId, outcome: 'cleared' })),
    'operator',
  );
  return members;
}

test('E4-09 AC5: the draw refuses its snapshot until the activity check is recorded, with actor and time', async () => {
  const f = await fixture();
  try {
    await reviewedEntrants(f, false);
    const state = { outage: false, latestRound: 100, calls: 0 };
    const service = setup(f, state, [], { value: originalCommit });
    await assert.rejects(
      service.executeDraw('operator'),
      /activity check is not recorded/u,
    );
    const none = await f.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM giveaway_draw',
    });
    assert.equal(none?.count, '0');

    // No code path records the check without a person.
    const checks = createActivityCheckService(f.app, {
      flags: { isEnabled: async () => true },
      clock: () => originalCommit,
    });
    await assert.rejects(checks.complete('system:draw'), TypeError);
    await assert.rejects(checks.complete('  '), TypeError);
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_activity_check (id, completed_by, completed_at)
               VALUES ($1, 'system:draw', $2)`,
        values: [randomUUID(), originalCommit],
      }),
    );
    assert.equal(
      await createActivityCheckService(f.app, {
        flags: { isEnabled: async () => false },
      }).complete('founder:test'),
      'disabled',
    );

    await recordActivityCheck(f, 'founder:test');
    assert.equal(await checks.complete('founder:other'), 'conflict');
    const recorded = await f.owner.list<{
      id: string;
      completed_by: string;
      completed_at: Date;
    }>({ text: 'SELECT id::text, * FROM giveaway_activity_check' }, 5);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0]?.completed_by, 'founder:test');
    assert.equal(recorded[0]?.completed_at.getTime(), originalCommit.getTime());
    const audit = await f.owner.list<{ actor: string; subject_id: string }>(
      {
        text: `SELECT actor, subject_id FROM audit_log
               WHERE action = 'giveaway.activity_check_completed'`,
      },
      5,
    );
    assert.deepEqual(audit, [
      { actor: 'founder:test', subject_id: recorded[0]?.id },
    ]);
    await assert.rejects(
      f.owner.execute({
        text: "UPDATE giveaway_activity_check SET completed_by = 'founder:other'",
      }),
    );
    await assert.rejects(
      f.owner.execute({ text: 'DELETE FROM giveaway_activity_check' }),
    );

    const commitment = await service.executeDraw('operator');
    assert.equal(
      (await createGiveawayDrawRepository(f.app).byId(commitment.id))?.state,
      'pending',
    );
  } finally {
    await f.close();
  }
});

test('E4-09 AC6: an excluded referral entry is left out of the snapshot and the ranking, with its actor and reason; a kept entry stays', async () => {
  const f = await fixture();
  try {
    const referrer = await entrant(f.owner, 'referrer', 3);
    const other = await entrant(f.owner, 'other', 1);
    const [keptId, excludedId] = await referralEntryIds(f, referrer);
    assert.ok(keptId && excludedId);
    const baseEntry = await f.owner.readOne<{ id: string }>({
      text: `SELECT id::text FROM giveaway_entry
             WHERE subscriber_id = $1 AND method = 'base'`,
      values: [referrer],
    });
    const checks = createActivityCheckService(f.app, {
      flags: { isEnabled: async () => true },
      clock: () => originalCommit,
    });

    // An exclusion needs a person, a ground and a reason, and only a referral entry
    // can be reviewed.
    await assert.rejects(
      checks.reviewEntry({
        entryId: excludedId,
        decision: 'excluded',
        ground: 'fake_account',
        reason: null,
        actor: 'founder:test',
      }),
    );
    await assert.rejects(
      checks.reviewEntry({
        entryId: excludedId,
        decision: 'excluded',
        ground: 'fake_account',
        reason: 'The friend’s account was made to collect entries.',
        actor: 'system:activity',
      }),
      TypeError,
    );
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_entry_review
                 (entry_id, decision, ground, reviewed_by, reason, reviewed_at)
               VALUES ($1, 'excluded', 'fake_account', 'founder:test', NULL, $2)`,
        values: [excludedId, originalCommit],
      }),
    );
    assert.equal(
      await checks.reviewEntry({
        entryId: baseEntry!.id,
        decision: 'kept',
        ground: null,
        reason: null,
        actor: 'founder:test',
      }),
      'conflict',
    );
    assert.equal(
      await checks.reviewEntry({
        entryId: randomUUID(),
        decision: 'kept',
        ground: null,
        reason: null,
        actor: 'founder:test',
      }),
      'not_found',
    );

    assert.equal(
      await checks.reviewEntry({
        entryId: keptId,
        decision: 'kept',
        ground: null,
        reason: null,
        actor: 'founder:test',
      }),
      'recorded',
    );
    assert.equal(
      await checks.reviewEntry({
        entryId: excludedId,
        decision: 'excluded',
        ground: 'fake_account',
        reason: 'The friend’s account was made to collect entries.',
        actor: 'founder:test',
      }),
      'recorded',
    );
    assert.equal(
      await checks.reviewEntry({
        entryId: excludedId,
        decision: 'kept',
        ground: null,
        reason: null,
        actor: 'founder:test',
      }),
      'conflict',
    );
    assert.deepEqual(
      await f.owner.list(
        {
          text: `SELECT entry_id::text, decision, ground, reviewed_by, reason
                 FROM giveaway_entry_review ORDER BY decision`,
        },
        5,
      ),
      [
        {
          entry_id: excludedId,
          decision: 'excluded',
          ground: 'fake_account',
          reviewed_by: 'founder:test',
          reason: 'The friend’s account was made to collect entries.',
        },
        {
          entry_id: keptId,
          decision: 'kept',
          ground: null,
          reviewed_by: 'founder:test',
          reason: null,
        },
      ],
    );
    assert.deepEqual(
      await f.owner.list(
        {
          text: `SELECT action, actor, subject_type, subject_id, detail
                 FROM audit_log WHERE action LIKE 'giveaway.entry_%'
                 ORDER BY action`,
        },
        5,
      ),
      [
        {
          action: 'giveaway.entry_excluded',
          actor: 'founder:test',
          subject_type: 'giveaway_entry',
          subject_id: excludedId,
          detail: { decision: 'excluded', ground: 'fake_account' },
        },
        {
          action: 'giveaway.entry_kept',
          actor: 'founder:test',
          subject_type: 'giveaway_entry',
          subject_id: keptId,
          detail: { decision: 'kept' },
        },
      ],
    );
    await assert.rejects(
      f.owner.execute({
        text: "UPDATE giveaway_entry_review SET decision = 'kept'",
      }),
    );
    await assert.rejects(
      f.owner.execute({ text: 'DELETE FROM giveaway_entry_review' }),
    );

    // Item 23: the ranking counts the same population the snapshot takes.
    const repo = createGiveawayDrawRepository(f.app);
    assert.equal(await repo.eligiblePersonCount(sampleOpenCountries), 2);
    const ledger = (await repo.ledgerPage(null, sampleOpenCountries)).map(
      (row) => row.id,
    );
    assert.ok(ledger.includes(keptId));
    assert.ok(!ledger.includes(excludedId));
    assert.deepEqual(await reviewTopTwenty(f), [referrer, other]);

    await recordActivityCheck(f);
    // Once the check is recorded, no decision can be added.
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_entry_review
                 (entry_id, decision, reviewed_by, reason, reviewed_at)
               VALUES ($1, 'kept', 'founder:test', NULL, $2)`,
        values: [keptId, originalCommit],
      }),
    );

    const service = setup(
      f,
      { outage: false, latestRound: 100, calls: 0 },
      [],
      { value: originalCommit },
    );
    const commitment = await service.executeDraw('operator');
    const snapshot = await snapshotEntryIds(f, commitment.id);
    assert.equal(snapshot.length, 3);
    assert.ok(snapshot.includes(keptId));
    assert.ok(!snapshot.includes(excludedId));
  } finally {
    await f.close();
  }
});

test('E4-09: nothing is excluded without a person, so an unreviewed referral entry is drawn from and the draw writes no decision', async () => {
  const f = await fixture();
  try {
    const referrer = await entrant(f.owner, 'referrer', 3);
    const referrals = await referralEntryIds(f, referrer);
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_entry_review
                 (entry_id, decision, ground, reviewed_by, reason, reviewed_at)
               VALUES ($1, 'excluded', 'fake_account', 'system:activity', 'fake', $2)`,
        values: [referrals[0], originalCommit],
      }),
    );
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_entry_review
                 (entry_id, decision, ground, reviewed_by, reason, reviewed_at)
               VALUES ($1, 'excluded', 'fake_account', ' ', 'fake', $2)`,
        values: [referrals[0], originalCommit],
      }),
    );
    await entrant(f.owner, 'other', 1);
    await reviewTopTwenty(f);
    await recordActivityCheck(f);
    const commitment = await setup(
      f,
      { outage: false, latestRound: 100, calls: 0 },
      [],
      { value: originalCommit },
    ).executeDraw('operator');
    const snapshot = await snapshotEntryIds(f, commitment.id);
    assert.equal(snapshot.length, 4);
    for (const id of referrals) assert.ok(snapshot.includes(id));
    const reviews = await f.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM giveaway_entry_review',
    });
    assert.equal(reviews?.count, '0');
    // A committed snapshot closes the decisions too.
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO giveaway_entry_review
                 (entry_id, decision, reviewed_by, reason, reviewed_at)
               VALUES ($1, 'kept', 'founder:test', NULL, $2)`,
        values: [referrals[0], originalCommit],
      }),
    );
  } finally {
    await f.close();
  }
});

test('E4-09 AC2: the snapshot and the ranking hold only verified Steam members whose steam_limited is false or null, and bans change nothing', async () => {
  const f = await fixture();
  try {
    async function person(
      label: string,
      columns: {
        readonly steam?: boolean;
        readonly verifiedAt?: Date | null;
        readonly limited?: boolean | null;
        readonly bans?: Record<string, unknown> | null;
      },
    ): Promise<string> {
      const id = randomUUID();
      const steam = columns.steam ?? true;
      await f.owner.execute({
        text: `INSERT INTO subscriber
                 (id, email, email_normalised, email_domain, status, steam_id64,
                  verified_at, steam_limited, steam_bans, steam_checked_at)
               VALUES ($1, $2, $2, 'draw.test', 'verified', $3, $4, $5, $6,
                       CASE WHEN $3::text IS NULL THEN NULL ELSE $4::timestamptz END)`,
        values: [
          id,
          `${label}@draw.test`,
          steam ? freshSteamId() : null,
          columns.verifiedAt === undefined
            ? verifiedBeforeClose
            : columns.verifiedAt,
          steam ? (columns.limited ?? null) : null,
          steam && columns.bans ? JSON.stringify(columns.bans) : null,
        ],
      });
      await enterWithSampleCountry(f.owner, id);
      await seedGiveawayEntryRows(f.owner, id, 1);
      return id;
    }
    const notLimited = await person('not-limited', { limited: false });
    const unknown = await person('unknown', { limited: null });
    const banned = await person('banned', {
      limited: false,
      bans: { vacBanned: true, numberOfGameBans: 2, communityBanned: true },
    });
    const limited = await person('limited', { limited: true });
    const emailOnly = await person('email-only', { steam: false });
    const unconfirmed = await person('unconfirmed', { verifiedAt: null });

    const drawn = [notLimited, unknown, banned].sort();
    const repo = createGiveawayDrawRepository(f.app);
    assert.equal(await repo.eligiblePersonCount(sampleOpenCountries), 3);
    assert.deepEqual(
      (await repo.ledgerPage(null, sampleOpenCountries))
        .map((row) => row.subscriber_id)
        .sort(),
      drawn,
    );
    assert.deepEqual([...(await reviewTopTwenty(f))].sort(), drawn);
    await recordActivityCheck(f);
    const commitment = await setup(
      f,
      { outage: false, latestRound: 100, calls: 0 },
      [],
      { value: originalCommit },
    ).executeDraw('operator');
    const subscribers = (
      await f.owner.list<{ subscriber_id: string }>(
        {
          text: `SELECT subscriber_id::text FROM giveaway_draw_snapshot_row
                 WHERE draw_id = $1 ORDER BY subscriber_id`,
          values: [commitment.id],
        },
        20,
      )
    ).map((row) => row.subscriber_id);
    assert.deepEqual(subscribers, drawn);
    for (const left of [limited, emailOnly, unconfirmed])
      assert.ok(!subscribers.includes(left));
  } finally {
    await f.close();
  }
});

test('E4-09 item 11: the draw refuses before the close, and its reconciliation credits an entry of each kind earned just before the close and nothing at it', async () => {
  const f = await fixture();
  try {
    const close = originalCommit;
    const start = new Date(close.getTime() - 30 * 86_400_000);
    async function steamMember(label: string, verifiedAt: Date) {
      const id = randomUUID();
      await f.owner.execute({
        text: `INSERT INTO subscriber
                 (id, email, email_normalised, email_domain, status, steam_id64,
                  verified_at, steam_checked_at)
               VALUES ($1, $2, $2, 'draw.test', 'verified', $3, $4, $4)`,
        values: [id, `${label}@draw.test`, freshSteamId(), verifiedAt],
      });
      await enterWithSampleCountry(f.owner, id);
      return id;
    }
    async function friendship(referrer: string, friend: string, at: Date) {
      const id = randomUUID();
      await f.owner.execute({
        text: `INSERT INTO referral_edge
                 (id, referrer_id, referred_id, state, confirmed_at)
               VALUES ($1, $2, $3, 'confirmed', $4)`,
        values: [id, referrer, friend, at],
      });
      return id;
    }
    const justBefore = new Date(close.getTime() - 1);
    const referrer = await steamMember(
      'referrer',
      new Date(close.getTime() - 3_600_000),
    );
    const early = await steamMember('early', justBefore);
    const late = await steamMember('late', close);
    const earlyEdge = await friendship(referrer, early, justBefore);
    const lateEdge = await friendship(referrer, late, close);

    const now = { value: new Date(close.getTime() - 1) };
    const service = createDrawService(
      f.app,
      { isEnabled: async () => true },
      { send: async () => undefined },
      {
        clock: () => now.value,
        config: drand,
        fetch: relayRequest({ outage: false, latestRound: 100, calls: 0 }),
        currentRules: async () => ({
          prizeCount: 1,
          rulesVersion: 'VS-GW1-20230701-r1',
          rulesSha256: 'ab'.repeat(32),
          entriesFrom: start.toISOString(),
        }),
        entryRules: async () => ({
          rulesVersion: 'VS-GW1-20230701-r1',
          sha256: 'ab'.repeat(32),
          placeholder: false,
          entriesFrom: start.toISOString(),
        }),
        periodStart: start,
        drawOpensAt: close,
        winnerResponseDays: 7,
      },
    );
    await assert.rejects(service.executeDraw('operator'), /not closed yet/u);
    const none = await f.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM giveaway_entry',
    });
    assert.equal(none?.count, '0');

    // From the close, the draw's reconciliation runs first; the check is
    // not recorded yet, so it refuses after reconciling.
    now.value = close;
    await assert.rejects(
      service.executeDraw('operator'),
      /activity check is not recorded/u,
    );
    const ledger = await f.owner.list<{
      subscriber_id: string;
      method: string;
      source_edge_id: string | null;
    }>(
      {
        text: `SELECT subscriber_id::text, method, source_edge_id::text
               FROM giveaway_entry ORDER BY subscriber_id, method`,
      },
      20,
    );
    const held = (id: string) =>
      ledger
        .filter((row) => row.subscriber_id === id)
        .map((row) => [row.method, row.source_edge_id]);
    assert.deepEqual(held(referrer), [
      ['base', null],
      ['referral', earlyEdge],
    ]);
    assert.deepEqual(held(early), [['base', null]]);
    assert.deepEqual(held(late), []);
    assert.ok(!ledger.some((row) => row.source_edge_id === lateEdge));

    await reviewTopTwenty(f);
    await recordActivityCheck(f);
    const commitment = await service.executeDraw('operator');
    assert.equal((await snapshotEntryIds(f, commitment.id)).length, 3);
  } finally {
    await f.close();
  }
});
