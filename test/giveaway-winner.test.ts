import assert from 'node:assert/strict';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import type { ChainInfo, RandomnessBeacon } from 'drand-client';

import type { DrandConfiguration } from '../src/server/config.ts';
import {
  awardBatchLimit,
  createGiveawayAwardRepository,
} from '../src/server/db/giveaway-award.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createTopTwentyReviewRepository } from '../src/server/db/top-twenty-review.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import { createTransactionalTemplateData } from '../src/server/email/transactional-template-data.ts';
import { createTopTwentyReviewGate } from '../src/server/fraud/top-twenty-review.ts';
import { createActivityCheckService } from '../src/server/giveaway/activity-check.ts';
import {
  createActivityImportService,
  createAwardReviewHandler,
  createXPostCheckHandler,
} from '../src/server/giveaway/activity-import.ts';
import {
  createAwardService,
  prizeHoldUntil,
} from '../src/server/giveaway/award.ts';
import { createDrawService } from '../src/server/giveaway/draw.ts';
import { createSocialEntryService } from '../src/server/giveaway/social-entry.ts';
import type { GuildMembership } from '../src/server/discord/provider.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { freshSteamId } from './helpers/steam-profile-fixture.ts';

// E4-09 (decision 5, items 14, 19, 20 and 21): the winner process that
// replaces the Valstara award flow. The winner is asked for nothing on the
// site; a person records the identity and trade checks; a failed winner is
// replaced and drawn again by a new draw.

const baseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const rulesVersion = 'VS-GW1-20270115-r1';
const timestamp = new Date('2027-04-01T12:00:00.000Z');
const day = 86_400_000;
// The shipped setting (founder, 2026-12-29, E4-16): the award step runs on it.
const responseDays =
  getCampaignSettings().campaign.giveaway1.winnerResponseDays;
assert.equal(responseDays, 7);
const holdDays = 37;

interface Fixture {
  owner: DatabasePool;
  app: DatabasePool;
  close(): Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const name = `velskins_e409w_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(baseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword: appPassword,
    release: 'e4-09-winner-test',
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

async function person(owner: DatabasePool): Promise<string> {
  // E4-02: a Steam member whose e-mail is verified through the e-mail step.
  const member = await submitMemberEmail(owner, timestamp);
  await verifyFixtureMember(owner, timestamp, member.token);
  return member.id;
}

/** A published draw written directly, one winner per prize, no reserve. */
async function publishedDraw(
  owner: DatabasePool,
  people: readonly string[],
  prizeCount = 1,
) {
  const drawId = randomUUID();
  const entryIds: string[] = [];
  const committed = new Date(timestamp.getTime() - 10 * 60_000);
  await owner.execute({
    text: 'INSERT INTO giveaway_draw (id, executed_by) VALUES ($1, $2)',
    values: [drawId, 'admin:test'],
  });
  for (const [index, subscriberId] of people.entries()) {
    const entryId = randomUUID();
    entryIds.push(entryId);
    await owner.execute({
      text: `INSERT INTO giveaway_entry
               (id, subscriber_id, method, entries, rules_version, rules_sha256)
             VALUES ($1, $2, 'base', 1, $3, decode($4, 'hex'))`,
      values: [entryId, subscriberId, rulesVersion, 'ab'.repeat(32)],
    });
    await owner.execute({
      text: `INSERT INTO giveaway_draw_snapshot_row
               (draw_id, entry_id, subscriber_id, method, rules_version,
                rules_sha256)
             VALUES ($1, $2, $3, 'base', $4, decode($5, 'hex'))`,
      values: [drawId, entryId, subscriberId, rulesVersion, 'ab'.repeat(32)],
    });
    await owner.execute({
      text: `INSERT INTO giveaway_draw_selection
               (draw_id, position, subscriber_id, entry_id, is_winner)
             VALUES ($1, $2, $3, $4, $5)`,
      values: [drawId, index + 1, subscriberId, entryId, index < prizeCount],
    });
  }
  await owner.execute({
    text: `UPDATE giveaway_draw SET snapshot_committed_at = $2,
             entry_snapshot_hash = decode($3, 'hex'), snapshot_count = $4,
             prize_count = $9, rules_version = $5,
             rules_sha256 = decode($6, 'hex'),
             drand_chain_hash = decode($7, 'hex'), drand_chain_info = '{}'::jsonb,
             target_round = 1, target_round_at = $8
           WHERE id = $1`,
    values: [
      drawId,
      committed,
      'cd'.repeat(32),
      people.length,
      rulesVersion,
      'ab'.repeat(32),
      'ef'.repeat(32),
      new Date(committed.getTime() + 6 * 60_000),
      prizeCount,
    ],
  });
  await owner.execute({
    text: `UPDATE giveaway_draw SET state = 'published', seed = $2,
             seed_generated_at = $3, beacon_round = 1,
             beacon_randomness = decode($4, 'hex'),
             beacon_signature = decode($5, 'hex'),
             beacon_relay_used = 'test',
             beacon_verified_relays = '["one", "two"]'::jsonb,
             winners = $6::jsonb, reproduced_at = $7,
             published_at = $7 WHERE id = $1`,
    values: [
      drawId,
      'ab'.repeat(32),
      new Date(committed.getTime() + 60_000),
      '12'.repeat(32),
      '34'.repeat(48),
      JSON.stringify(people.slice(0, prizeCount)),
      timestamp,
    ],
  });
  return { drawId, entryIds };
}

function service(
  db: DatabasePool,
  now: () => Date,
  options: {
    readonly enabled?: boolean;
    readonly winnerResponseDays?: number | null;
    readonly reportP3?: (at: Date, count: number) => void;
  } = {},
) {
  return createAwardService(db, {
    flags: { isEnabled: async () => options.enabled ?? true },
    clock: now,
    winnerResponseDays:
      options.winnerResponseDays === undefined
        ? responseDays
        : options.winnerResponseDays,
    prizeHoldDays: holdDays,
    reportP3: options.reportP3 ?? (() => {}),
  });
}

async function onlyAward(db: Fixture, subscriberId?: string) {
  const row = await db.owner.readOne<{
    id: string;
    subscriber_id: string;
    state: string;
    response_deadline_at: Date;
    hold_until: Date;
  }>({
    text: `SELECT id::text, subscriber_id::text, state, response_deadline_at,
                  hold_until
           FROM giveaway_award
           WHERE $1::uuid IS NULL OR subscriber_id = $1::uuid`,
    values: [subscriberId ?? null],
  });
  assert.ok(row);
  return row;
}

async function candidate(db: Fixture, subscriberId: string) {
  return db.owner.readOne<{
    outcome: string;
    reason: string | null;
    replaced_by: string | null;
  }>({
    text: `SELECT outcome, reason, replaced_by FROM giveaway_award_candidate
           WHERE subscriber_id = $1`,
    values: [subscriberId],
  });
}

async function statusToken(
  db: Fixture,
  subscriberId: string,
  at: Date = timestamp,
) {
  return createVerificationService(db.app, { clock: () => at }).issue(
    subscriberId,
    'status',
  );
}

test('E2-05 winnerPage returns double-digit positions in numeric order across pages', async () => {
  const db = await fixture();
  try {
    const winnerCount = awardBatchLimit + 1;
    const people: string[] = [];
    for (let index = 0; index < winnerCount + 1; index += 1) {
      people.push(await person(db.owner));
    }
    const { drawId } = await publishedDraw(db.owner, people, winnerCount);
    const awards = createGiveawayAwardRepository(db.app);
    const first = await awards.winnerPage(drawId, null);
    assert.deepEqual(
      first.map(({ position }) => position),
      Array.from({ length: awardBatchLimit }, (_, index) => String(index + 1)),
    );
    const second = await awards.winnerPage(
      drawId,
      first[first.length - 1]!.position,
    );
    assert.deepEqual(
      second.map(({ position }) => position),
      [String(winnerCount)],
    );
    assert.deepEqual(await awards.winnerPage(drawId, String(winnerCount)), []);
  } finally {
    await db.close();
  }
});

test('one award and one notice per winner under real concurrency; the read-only status page shows only the winner their award', async () => {
  const db = await fixture();
  try {
    const winner = await person(db.owner);
    const outsider = await person(db.owner);
    const { drawId, entryIds } = await publishedDraw(db.owner, [
      winner,
      outsider,
    ]);
    assert.equal(
      await service(db.app, () => timestamp, { enabled: false }).initialize(),
      0,
    );
    // P-050: the response deadline setting is required before awards exist.
    await assert.rejects(
      service(db.app, () => timestamp, {
        winnerResponseDays: null,
      }).initialize(),
      /winnerResponseDays/u,
    );
    const award = service(db.app, () => timestamp);
    await Promise.all(Array.from({ length: 8 }, () => award.initialize()));
    const rows = await db.owner.list<{ business_key: string }>(
      {
        text: `SELECT business_key FROM email_send
             WHERE template = 'giveaway_winner'`,
      },
      10,
    );
    assert.deepEqual(
      rows.map((row) => row.business_key),
      [`giveaway-winner:${drawId}:${entryIds[0]}`],
    );
    const awards = await db.owner.list<{ subscriber_id: string }>(
      { text: 'SELECT subscriber_id::text FROM giveaway_award' },
      10,
    );
    // Each draw selects one winner per prize; no reserve gets an award.
    assert.deepEqual(awards, [{ subscriber_id: winner }]);
    const awardRow = await db.owner.readOne<{
      id: string;
      entry_id: string;
      entry_snapshot_hash: Buffer;
      response_deadline_at: Date;
      hold_until: Date;
    }>({
      text: `SELECT id::text, entry_id::text, entry_snapshot_hash,
                    response_deadline_at, hold_until FROM giveaway_award`,
    });
    assert.equal(awardRow?.entry_id, entryIds[0]);
    assert.equal(
      awardRow?.entry_snapshot_hash.toString('hex'),
      'cd'.repeat(32),
    );
    assert.equal(
      awardRow?.response_deadline_at.getTime(),
      timestamp.getTime() + responseDays * day,
    );
    // P-051: the hold counts from the publication of the draw.
    assert.equal(
      awardRow?.hold_until.getTime(),
      prizeHoldUntil(timestamp, holdDays).getTime(),
    );
    assert.equal(
      prizeHoldUntil(timestamp, holdDays).getTime(),
      timestamp.getTime() + holdDays * day,
    );
    const queuedNotice = await db.owner.readOne<{
      payload: { award_id: string; token_id: string };
    }>({
      text: `SELECT payload FROM email_send WHERE template = 'giveaway_winner'`,
    });
    assert.ok(queuedNotice);
    const templateData = createTransactionalTemplateData(db.app);
    const winnerDetails = await templateData.winnerDetails(
      queuedNotice.payload.award_id,
      queuedNotice.payload.token_id,
    );
    assert.equal(winnerDetails.rulesVersion, rulesVersion);
    const outsiderToken = await statusToken(db, outsider);
    await assert.rejects(
      templateData.winnerDetails(awardRow!.id, outsiderToken.id),
      /email_template_winner_missing/u,
    );
    assert.equal(await award.ownAward(awardRow!.id, outsiderToken.token), null);
    assert.equal(await award.ownAward(awardRow!.id, ''), null);
    const winnerToken = await statusToken(db, winner);
    assert.deepEqual(await award.ownAward(awardRow!.id, winnerToken.token), {
      id: awardRow!.id,
      state: 'notified',
    });
    assert.equal(
      await service(db.app, () => timestamp, { enabled: false }).ownAward(
        awardRow!.id,
        winnerToken.token,
      ),
      null,
    );
    // Nothing is collected from the winner: no country, address, answer,
    // permission or substitution column remains.
    const columns = await db.owner.list<{ column_name: string }>(
      {
        text: `SELECT column_name FROM information_schema.columns
             WHERE table_name = 'giveaway_award'`,
      },
      100,
    );
    assert.equal(
      columns.some((column) =>
        /postal|address|region|country|sanction|skill|publicity|substitution/iu.test(
          column.column_name,
        ),
      ),
      false,
    );
    assert.deepEqual(
      await service(db.app, () => timestamp, { enabled: false }).expireDue(),
      { responses: 0 },
    );
  } finally {
    await db.close();
  }
});

test('a person records the identity check, which confirms the winner, and the trade check only from the end of the hold', async () => {
  const db = await fixture();
  try {
    const winner = await person(db.owner);
    await publishedDraw(db.owner, [winner, await person(db.owner)]);
    const now = { value: timestamp };
    const awards = service(db.app, () => now.value);
    await awards.initialize();
    const award = await onlyAward(db);

    await assert.rejects(
      awards.recordCheck({
        awardId: award.id,
        kind: 'identity',
        outcome: 'passed',
        actor: 'system:award',
      }),
      TypeError,
    );
    assert.equal(
      await service(db.app, () => now.value, { enabled: false }).recordCheck({
        awardId: award.id,
        kind: 'identity',
        outcome: 'passed',
        actor: 'founder:test',
      }),
      'disabled',
    );
    assert.equal(
      await awards.recordCheck({
        awardId: randomUUID(),
        kind: 'identity',
        outcome: 'passed',
        actor: 'founder:test',
      }),
      'not_found',
    );
    // The trade check needs a confirmed winner first.
    assert.equal(
      await awards.recordCheck({
        awardId: award.id,
        kind: 'trade',
        outcome: 'passed',
        actor: 'founder:test',
      }),
      'conflict',
    );
    now.value = new Date(timestamp.getTime() + day);
    assert.equal(
      await awards.recordCheck({
        awardId: award.id,
        kind: 'identity',
        outcome: 'passed',
        actor: 'founder:test',
      }),
      'recorded',
    );
    assert.equal((await onlyAward(db)).state, 'confirmed');
    assert.equal((await candidate(db, winner))?.outcome, 'confirmed');
    assert.equal(
      await awards.recordCheck({
        awardId: award.id,
        kind: 'identity',
        outcome: 'failed',
        actor: 'founder:test',
      }),
      'conflict',
    );
    const token = await statusToken(db, winner);
    assert.deepEqual(await awards.ownAward(award.id, token.token), {
      id: award.id,
      state: 'confirmed',
    });
    // A confirmed winner is not swept by the response deadline.
    now.value = new Date(timestamp.getTime() + (responseDays + 1) * day);
    assert.deepEqual(await awards.expireDue(), { responses: 0 });
    assert.equal((await onlyAward(db)).state, 'confirmed');

    // P-051: the trade check waits for the hold.
    now.value = new Date(award.hold_until.getTime() - 1);
    assert.equal(
      await awards.recordCheck({
        awardId: award.id,
        kind: 'trade',
        outcome: 'passed',
        actor: 'founder:test',
      }),
      'too_early',
    );
    await assert.rejects(
      db.app.execute({
        text: `INSERT INTO giveaway_winner_check
                 (award_id, check_kind, outcome, checked_by, checked_at)
               VALUES ($1, 'trade', 'passed', 'founder:test', $2)`,
        values: [award.id, now.value],
      }),
    );
    now.value = award.hold_until;
    assert.equal(
      await awards.recordCheck({
        awardId: award.id,
        kind: 'trade',
        outcome: 'passed',
        actor: 'founder:test',
      }),
      'recorded',
    );
    assert.deepEqual(
      await db.owner.list(
        {
          text: `SELECT check_kind, outcome, checked_by, checked_at
                 FROM giveaway_winner_check ORDER BY checked_at`,
        },
        5,
      ),
      [
        {
          check_kind: 'identity',
          outcome: 'passed',
          checked_by: 'founder:test',
          checked_at: new Date(timestamp.getTime() + day),
        },
        {
          check_kind: 'trade',
          outcome: 'passed',
          checked_by: 'founder:test',
          checked_at: award.hold_until,
        },
      ],
    );
    assert.deepEqual(
      await db.owner.list(
        {
          text: `SELECT actor, subject_id, detail FROM audit_log
                 WHERE action = 'giveaway.award_checked' ORDER BY at, detail->>'check'`,
        },
        5,
      ),
      [
        {
          actor: 'founder:test',
          subject_id: award.id,
          detail: {
            check: 'identity',
            outcome: 'passed',
            selection_position: 1,
          },
        },
        {
          actor: 'founder:test',
          subject_id: award.id,
          detail: { check: 'trade', outcome: 'passed', selection_position: 1 },
        },
      ],
    );
  } finally {
    await db.close();
  }
});

test('the winner checks are insert-only, need a person, and a confirmed or delivered award needs a passed identity check', async () => {
  const db = await fixture();
  try {
    const winner = await person(db.owner);
    await publishedDraw(db.owner, [winner]);
    await service(db.app, () => timestamp).initialize();
    const award = await onlyAward(db);
    for (const state of ['confirmed', 'delivered'])
      await assert.rejects(
        db.owner.execute({
          text: `UPDATE giveaway_award SET state = $2 WHERE id = $1`,
          values: [award.id, state],
        }),
        /identity check/u,
      );
    for (const actor of ['system:award', ' '])
      await assert.rejects(
        db.app.execute({
          text: `INSERT INTO giveaway_winner_check
                   (award_id, check_kind, outcome, checked_by, checked_at)
                 VALUES ($1, 'identity', 'failed', $2, $3)`,
          values: [award.id, actor, timestamp],
        }),
      );
    await db.app.execute({
      text: `INSERT INTO giveaway_winner_check
               (award_id, check_kind, outcome, checked_by, checked_at)
             VALUES ($1, 'identity', 'failed', 'founder:test', $2)`,
      values: [award.id, timestamp],
    });
    await assert.rejects(
      db.owner.execute({
        text: `UPDATE giveaway_winner_check SET outcome = 'passed'`,
      }),
    );
    await assert.rejects(
      db.owner.execute({ text: 'DELETE FROM giveaway_winner_check' }),
    );
    // A failed identity check does not confirm.
    await assert.rejects(
      db.owner.execute({
        text: `UPDATE giveaway_award SET state = 'confirmed' WHERE id = $1`,
        values: [award.id],
      }),
      /identity check/u,
    );
  } finally {
    await db.close();
  }
});

test('a failed check, a fake X or Discord entry and the deadline replace the winner with reason and actor; a person decides every reason but deadline and erasure', async () => {
  for (const reason of [
    'identity',
    'trade',
    'x_entry',
    'discord_entry',
    'deadline',
  ] as const) {
    const db = await fixture();
    try {
      const winner = await person(db.owner);
      await publishedDraw(db.owner, [winner, await person(db.owner)]);
      const now = { value: timestamp };
      const reports: number[] = [];
      const awards = service(db.app, () => now.value, {
        reportP3: (_at, count) => reports.push(count),
      });
      await awards.initialize();
      const award = await onlyAward(db);
      if (reason === 'deadline') {
        now.value = new Date(award.response_deadline_at.getTime() - 1);
        assert.deepEqual(await awards.expireDue(), { responses: 0 });
        now.value = award.response_deadline_at;
        assert.deepEqual(await awards.expireDue(), { responses: 1 });
        assert.deepEqual(reports, [1]);
      } else {
        await assert.rejects(
          awards.replaceWinner({
            awardId: award.id,
            reason,
            actor: 'system:award',
          }),
          TypeError,
        );
        if (reason === 'identity' || reason === 'trade') {
          // A replacement for a failed check needs the failed check first.
          assert.equal(
            await awards.replaceWinner({
              awardId: award.id,
              reason,
              actor: 'founder:test',
            }),
            'conflict',
          );
          if (reason === 'trade') {
            assert.equal(
              await awards.recordCheck({
                awardId: award.id,
                kind: 'identity',
                outcome: 'passed',
                actor: 'founder:test',
              }),
              'recorded',
            );
            now.value = award.hold_until;
          }
          assert.equal(
            await awards.recordCheck({
              awardId: award.id,
              kind: reason,
              outcome: 'failed',
              actor: 'founder:test',
            }),
            'recorded',
          );
        }
        assert.equal(
          await awards.replaceWinner({
            awardId: award.id,
            reason,
            actor: 'founder:test',
          }),
          'recorded',
          reason,
        );
        assert.equal(
          await awards.replaceWinner({
            awardId: award.id,
            reason,
            actor: 'founder:test',
          }),
          'conflict',
        );
      }
      const actor = reason === 'deadline' ? 'system:award' : 'founder:test';
      assert.deepEqual(await candidate(db, winner), {
        outcome: 'replaced',
        reason,
        replaced_by: actor,
      });
      assert.equal((await onlyAward(db)).state, 'exhausted');
      const token = await statusToken(db, winner, now.value);
      assert.deepEqual(
        await awards.ownAward(award.id, token.token),
        { id: award.id, state: 'replaced' },
        reason,
      );
      const audit = await db.owner.readOne<{
        actor: string;
        detail: { reason: string };
      }>({
        text: `SELECT actor, detail FROM audit_log
               WHERE action = 'giveaway.award_replaced' AND subject_id = $1`,
        values: [award.id],
      });
      assert.equal(audit?.actor, actor);
      assert.equal(audit?.detail.reason, reason);
      // No reserve takes the prize: one award remains, and it is replaced.
      const count = await db.owner.readOne<{ count: string }>({
        text: 'SELECT count(*)::text AS count FROM giveaway_award',
      });
      assert.equal(count?.count, '1', reason);
    } finally {
      await db.close();
    }
  }
});

test('the candidate reason check accepts the six E4-09 reasons with their actors and refuses sanctions, skill and age', async () => {
  const db = await fixture();
  try {
    const winner = await person(db.owner);
    await publishedDraw(db.owner, [winner, await person(db.owner)]);
    await service(db.app, () => timestamp).initialize();
    const mark = (reason: string, actor: string | null) =>
      db.owner.execute({
        text: `UPDATE giveaway_award_candidate
               SET outcome = 'replaced', reason = $2, replaced_by = $3,
                   checked_at = $4
               WHERE subscriber_id = $1`,
        values: [winner, reason, actor, timestamp],
      });
    const reset = () =>
      db.owner.execute({
        text: `UPDATE giveaway_award_candidate
               SET outcome = 'awaiting', reason = NULL, replaced_by = NULL,
                   checked_at = NULL
               WHERE subscriber_id = $1`,
        values: [winner],
      });
    for (const reason of ['age', 'sanctions', 'skill'])
      await assert.rejects(() => mark(reason, 'founder:test'), {
        code: '23514',
        constraint: 'giveaway_award_candidate_reason_check',
      });
    for (const [reason, actor] of [
      ['identity', 'founder:test'],
      ['x_entry', 'founder:test'],
      ['discord_entry', 'founder:test'],
      ['trade', 'founder:test'],
      ['deadline', 'system:award'],
      ['erasure', 'system:award'],
      ['deadline', 'founder:test'],
    ] as const) {
      assert.equal(await mark(reason, actor), 1, reason);
      assert.deepEqual(await candidate(db, winner), {
        outcome: 'replaced',
        reason,
        replaced_by: actor,
      });
      assert.equal(await reset(), 1, reason);
    }
    // Only the deadline sweep and erasure replace without a person.
    for (const reason of ['identity', 'x_entry', 'discord_entry', 'trade'])
      await assert.rejects(() => mark(reason, 'system:award'), {
        code: '23514',
        constraint: 'giveaway_award_candidate_replaced_actor',
      });
    await assert.rejects(() => mark('deadline', null), {
      code: '23514',
      constraint: 'giveaway_award_candidate_replaced_by',
    });
    await assert.rejects(() => mark('deadline', ' '), { code: '23514' });
  } finally {
    await db.close();
  }
});

for (const retainedState of ['confirmed', 'delivered'] as const)
  test(`E9-05 an erased provisional winner is replaced for erasure; ${retainedState} award evidence is retained unchanged`, async () => {
    const f = await fixture();
    try {
      const people = await Promise.all([
        person(f.owner),
        person(f.owner),
        person(f.owner),
      ]);
      await publishedDraw(f.owner, people, 2);
      const awards = service(f.app, () => timestamp);
      await awards.initialize();
      const erasure = createErasureService(f.app, {
        clock: () => timestamp,
        deleteContact: async () => {},
        alerts: { send: async () => {} },
      });
      await withTransaction(f.app, (c) => erasure.request(c, people[0]!));
      await erasure.run();
      assert.deepEqual(await candidate(f, people[0]!), {
        outcome: 'replaced',
        reason: 'erasure',
        replaced_by: 'system:award',
      });
      assert.equal((await onlyAward(f, people[0])).state, 'exhausted');

      const kept = await onlyAward(f, people[1]);
      assert.equal(
        await awards.recordCheck({
          awardId: kept.id,
          kind: 'identity',
          outcome: 'passed',
          actor: 'founder:test',
        }),
        'recorded',
      );
      if (retainedState === 'delivered')
        await f.owner.execute({
          text: "UPDATE giveaway_award SET state='delivered', delivered_at=$2 WHERE id=$1",
          values: [kept.id, timestamp],
        });
      const before = await f.owner.readOne({
        text: 'SELECT * FROM giveaway_award WHERE id=$1',
        values: [kept.id],
      });
      const keptCandidate = await f.owner.readOne({
        text: 'SELECT * FROM giveaway_award_candidate WHERE subscriber_id=$1',
        values: [people[1]],
      });
      const checks = await f.owner.list(
        {
          text: 'SELECT * FROM giveaway_winner_check WHERE award_id=$1',
          values: [kept.id],
        },
        5,
      );
      const identity = await f.owner.readOne<{ email: string }>({
        text: 'SELECT email FROM subscriber WHERE id=$1',
        values: [people[1]],
      });
      await withTransaction(f.app, (c) => erasure.request(c, people[1]!));
      await erasure.run();
      assert.deepEqual(
        await f.owner.readOne({
          text: 'SELECT * FROM giveaway_award WHERE id=$1',
          values: [kept.id],
        }),
        before,
      );
      assert.deepEqual(
        await f.owner.readOne({
          text: 'SELECT * FROM giveaway_award_candidate WHERE subscriber_id=$1',
          values: [people[1]],
        }),
        keptCandidate,
      );
      // P-052: erasure keeps the check rows.
      assert.deepEqual(
        await f.owner.list(
          {
            text: 'SELECT * FROM giveaway_winner_check WHERE award_id=$1',
            values: [kept.id],
          },
          5,
        ),
        checks,
      );
      assert.equal(
        (
          await f.owner.readOne({
            text: 'SELECT email FROM subscriber WHERE id=$1',
            values: [people[1]],
          })
        )?.email,
        null,
      );
      assert.equal(JSON.stringify(before).includes(identity!.email), false);
    } finally {
      await f.close();
    }
  });

// ---------------------------------------------------------------------------
// AC4 and item 14: the replacement draw.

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
// The recorded quicknet beacon is round 101, so every commitment in this
// test is taken at the chain's genesis, whose next round is 101.
const commitAt = new Date(chainInfo.genesis_time * 1000);

const relay: typeof fetch = async (input) => {
  const url = String(input);
  if (url.endsWith('/info')) return Response.json(chainInfo);
  if (url.endsWith('/public/latest'))
    return Response.json({ ...beacon, round: 100 });
  return Response.json(beacon);
};

async function steamEntrant(owner: DatabasePool, entries: number) {
  const id = randomUUID();
  await owner.execute({
    text: `INSERT INTO subscriber
             (id, email, email_normalised, email_domain, status, steam_id64,
              verified_at)
           VALUES ($1, $2, $2, 'winner.test', 'verified', $3, $4)`,
    values: [
      id,
      `${id}@winner.test`,
      freshSteamId(),
      new Date(commitAt.getTime() - day),
    ],
  });
  await seedGiveawayEntryRows(owner, id, entries, { rulesVersion });
  return id;
}

async function reviewTopTwenty(f: Fixture): Promise<void> {
  const members = await createTopTwentyReviewRepository(
    f.app,
  ).listCurrentMembers(20);
  await createTopTwentyReviewGate(f.app).reviewCurrentTopTwenty(
    members.map(({ subscriber_id }) => ({
      subscriberId: subscriber_id,
      outcome: 'cleared',
    })),
    'operator',
  );
}

test('E4-09 AC4: a replaced winner is drawn again by a new draw that leaves out everyone an earlier draw selected and reproduces', async () => {
  const f = await fixture();
  try {
    const entrants = [];
    for (const entries of [3, 2, 2, 1, 1]) {
      entrants.push(await steamEntrant(f.owner, entries));
    }
    await reviewTopTwenty(f);
    assert.equal(
      await createActivityCheckService(f.app, {
        flags: { isEnabled: async () => true },
      }).complete('founder:test'),
      'recorded',
    );
    const now = { value: commitAt };
    const draws = createDrawService(
      f.app,
      { isEnabled: async () => true },
      { send: async () => undefined },
      {
        clock: () => now.value,
        config: drand,
        fetch: relay,
        currentRules: async () => ({
          prizeCount: 2,
          rulesVersion,
          rulesSha256: 'ab'.repeat(32),
        }),
        periodStart: new Date(commitAt.getTime() - 30 * day),
        drawOpensAt: commitAt,
        winnerResponseDays: responseDays,
        reconcile: async () => undefined,
      },
    );
    const first = await draws.executeDraw('founder:test');
    now.value = new Date(first.targetRoundAt.getTime() + 1_000);
    assert.equal(await draws.advancePending(), true);
    assert.equal(await draws.reproduceDraw(first.id), true);

    // While every winner stands, there is nothing to draw again.
    now.value = commitAt;
    await assert.rejects(draws.executeDraw('founder:test'), /already/u);

    const awards = service(f.app, () => now.value);
    assert.equal(await awards.initialize(), 2);
    const firstWinners = (
      await f.owner.list<{ id: string; subscriber_id: string }>(
        {
          text: `SELECT id::text, subscriber_id::text FROM giveaway_award
                 WHERE draw_id = $1 ORDER BY prize_slot`,
          values: [first.id],
        },
        5,
      )
    ).map((row) => row);
    assert.equal(firstWinners.length, 2);
    assert.equal(
      await awards.replaceWinner({
        awardId: firstWinners[0]!.id,
        reason: 'x_entry',
        actor: 'founder:test',
      }),
      'recorded',
    );

    // The ranking now leaves out both people the first draw selected, so a
    // person reviews it again before the replacement draw.
    const ranked = (
      await createTopTwentyReviewRepository(f.app).listCurrentMembers(20)
    ).map((row) => row.subscriber_id);
    for (const { subscriber_id } of firstWinners)
      assert.ok(!ranked.includes(subscriber_id));
    await assert.rejects(draws.executeDraw('founder:test'), /reviewed/u);
    await reviewTopTwenty(f);
    const second = await draws.executeDraw('founder:test');
    const replacement = await f.owner.readOne<{
      replaces_draw_id: string;
      prize_count: number;
      snapshot_count: number;
    }>({
      text: `SELECT replaces_draw_id::text, prize_count, snapshot_count
             FROM giveaway_draw WHERE id = $1`,
      values: [second.id],
    });
    assert.equal(replacement?.replaces_draw_id, first.id);
    assert.equal(replacement?.prize_count, 1);
    const snapshotPeople = await f.owner.list<{ subscriber_id: string }>(
      {
        text: `SELECT DISTINCT subscriber_id::text FROM giveaway_draw_snapshot_row
               WHERE draw_id = $1`,
        values: [second.id],
      },
      20,
    );
    assert.equal(snapshotPeople.length, 3);
    for (const { subscriber_id } of firstWinners)
      assert.ok(
        !snapshotPeople.some((row) => row.subscriber_id === subscriber_id),
      );
    const audit = await f.owner.readOne<{ detail: Record<string, unknown> }>({
      text: `SELECT detail FROM audit_log WHERE action = 'draw.executed'
             AND subject_id = $1 AND detail->>'phase' = 'snapshot_committed'`,
      values: [second.id],
    });
    assert.equal(audit?.detail.replaces_draw_id, first.id);

    now.value = new Date(second.targetRoundAt.getTime() + 1_000);
    assert.equal(await draws.advancePending(), true);
    assert.equal(await draws.reproduceDraw(second.id), true);
    assert.equal(await draws.reproduceDraw(first.id), true);
    assert.equal(await awards.initialize(), 1);
    const newWinner = await f.owner.readOne<{ subscriber_id: string }>({
      text: 'SELECT subscriber_id::text FROM giveaway_award WHERE draw_id = $1',
      values: [second.id],
    });
    assert.ok(newWinner);
    assert.ok(
      !firstWinners.some(
        (row) => row.subscriber_id === newWinner.subscriber_id,
      ),
    );

    // The replaced prize is covered; no further draw runs.
    now.value = commitAt;
    await assert.rejects(draws.executeDraw('founder:test'), /already/u);
    // A replacement draw names a published draw, once, and never changes.
    await assert.rejects(
      f.owner.execute({
        text: 'UPDATE giveaway_draw SET replaces_draw_id = NULL WHERE id = $1',
        values: [second.id],
      }),
    );
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_draw (id, executed_by, replaces_draw_id)
               VALUES ($1, 'founder:test', $2)`,
        values: [randomUUID(), randomUUID()],
      }),
    );
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO giveaway_draw (id, executed_by)
               VALUES ($1, 'founder:test')`,
        values: [randomUUID()],
      }),
    );
  } finally {
    await f.close();
  }
});

/** E4-08's real draw check, with the Discord answer the test chooses. */
function socialCheck(
  db: DatabasePool,
  discord: () => Promise<GuildMembership>,
) {
  const social = createSocialEntryService(db, {
    flags: { isEnabled: async () => true },
    currentRules: () => {
      throw new Error('the draw check reads no rules');
    },
    entries: {
      join: 1,
      referralPerFriend: 1,
      referralMax: 3,
      cap: 10,
      xShare: 1,
      discordJoin: 1,
    },
    discordCodeTtlMinutes: 15,
    pepper: 'e8-03-test-pepper-not-a-secret',
    discord: { guildMembership: () => discord() },
    clock: () => timestamp,
  });
  return (subscriberId: string) => social.drawCheck(subscriberId);
}

function reviewService(
  db: DatabasePool,
  discord: () => Promise<GuildMembership>,
  now: () => Date = () => timestamp,
) {
  return createActivityImportService(db, {
    flags: { isEnabled: async () => true },
    clock: now,
    freezeAt: () => timestamp,
    drawCheck: socialCheck(db, discord),
  });
}

async function view(
  reviews: ReturnType<typeof reviewService>,
  awardId: string,
) {
  const response = await createAwardReviewHandler(reviews)({ id: awardId });
  assert.equal(response.status, 200);
  return ((await response.json()) as { award_review: unknown }).award_review;
}

function xPost(
  reviews: ReturnType<typeof reviewService>,
  awardId: string,
  body: unknown,
  actor = 'founder:test',
) {
  return createXPostCheckHandler(reviews)({
    actor,
    id: awardId,
    request: new Request(
      `https://velskins.test/api/admin/giveaway/awards/${awardId}/x-post`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),
  });
}

async function auditCount(db: Fixture): Promise<number> {
  const row = await db.owner.readOne<{ count: number }>({
    text: 'SELECT count(*)::int AS count FROM audit_log',
  });
  return row?.count ?? 0;
}

test('E8-03 AC4: the winner view shows the stored X link and the Discord draw check; unknown stores nothing; the X post outcome is recorded once with its actor', async () => {
  const db = await fixture();
  try {
    const winner = await person(db.owner);
    await publishedDraw(db.owner, [winner, await person(db.owner)]);
    const now = { value: timestamp };
    await service(db.app, () => now.value).initialize();
    const award = await onlyAward(db);

    // No X or Discord entry: no link, and the Discord user is not linked.
    let discordCalls = 0;
    const answer: { value: GuildMembership | 'throw' } = { value: 'member' };
    const reviews = reviewService(db.app, async () => {
      discordCalls += 1;
      if (answer.value === 'throw') throw new Error('Discord is down');
      return answer.value;
    });
    assert.deepEqual(await view(reviews, award.id), {
      award_id: award.id,
      x_post_url: null,
      discord: 'not_linked',
      x_post_outcome: null,
    });
    assert.equal(discordCalls, 0);

    const xPostUrl = 'https://x.com/example_user/status/1234567890';
    await db.owner.execute({
      text: `INSERT INTO giveaway_social_entry
               (subscriber_id, kind, x_post_url, created_at)
             VALUES ($1, 'x_share', $2, $3)`,
      values: [winner, xPostUrl, timestamp],
    });
    await db.owner.execute({
      text: `INSERT INTO giveaway_social_entry
               (subscriber_id, kind, discord_user_id, discord_joined_at, created_at)
             VALUES ($1, 'discord_join', '123456789012345678', $2, $2)`,
      values: [winner, timestamp],
    });
    for (const discord of ['member', 'not_member'] as const) {
      answer.value = discord;
      assert.deepEqual(await view(reviews, award.id), {
        award_id: award.id,
        x_post_url: xPostUrl,
        discord,
        x_post_outcome: null,
      });
    }
    // Discord unreachable: `unknown`, nothing stored and no audit row.
    answer.value = 'throw';
    const audits = await auditCount(db);
    assert.deepEqual(await view(reviews, award.id), {
      award_id: award.id,
      x_post_url: xPostUrl,
      discord: 'unknown',
      x_post_outcome: null,
    });
    assert.equal(await auditCount(db), audits);
    assert.equal(discordCalls, 3);

    // A malformed body or an unknown award is refused.
    for (const response of [
      await xPost(reviews, award.id, { outcome: 'maybe' }),
      await xPost(reviews, award.id, { outcome: 'passed', check: 'x' }),
      await xPost(reviews, randomUUID(), { outcome: 'passed' }),
      await createAwardReviewHandler(reviews)({ id: randomUUID() }),
      await createAwardReviewHandler(reviews)({ id: 'not-an-id' }),
    ]) {
      assert.equal(response.status, 400);
    }
    await assert.rejects(
      reviews.recordXPost({
        awardId: award.id,
        outcome: 'passed',
        actor: 'system:award',
      }),
      TypeError,
    );

    const recorded = await xPost(reviews, award.id, { outcome: 'failed' });
    assert.equal(recorded.status, 200);
    assert.deepEqual(await recorded.json(), {
      x_post_check: { award_id: award.id, outcome: 'failed' },
    });
    assert.deepEqual(
      await db.owner.readOne({
        text: `SELECT outcome, checked_by, checked_at FROM giveaway_x_post_check
               WHERE award_id = $1`,
        values: [award.id],
      }),
      { outcome: 'failed', checked_by: 'founder:test', checked_at: timestamp },
    );
    assert.deepEqual(
      await db.owner.list(
        {
          text: `SELECT actor, subject_type, detail FROM audit_log
                 WHERE action = 'giveaway.award_checked' AND subject_id = $1`,
          values: [award.id],
        },
        10,
      ),
      [
        {
          actor: 'founder:test',
          subject_type: 'giveaway_award',
          detail: { check: 'x_post', outcome: 'failed' },
        },
      ],
    );
    answer.value = 'member';
    assert.deepEqual(await view(reviews, award.id), {
      award_id: award.id,
      x_post_url: xPostUrl,
      discord: 'member',
      x_post_outcome: 'failed',
    });

    // Only once: a second outcome is refused and changes nothing.
    const again = await xPost(reviews, award.id, { outcome: 'passed' });
    assert.equal(again.status, 400);
    assert.equal(
      ((await again.json()) as { error: { code: string } }).error.code,
      'invalid_input',
    );
    await assert.rejects(
      db.owner.execute({
        text: "UPDATE giveaway_x_post_check SET outcome = 'passed'",
      }),
      /insert-only/u,
    );
    await assert.rejects(
      db.owner.execute({ text: 'DELETE FROM giveaway_x_post_check' }),
      /insert-only/u,
    );

    // D-263 item 9: a fake X entry replaces the winner; the X outcome is
    // recorded beside the award, and the replacement needs no other check.
    assert.equal(
      await service(db.app, () => now.value).replaceWinner({
        awardId: award.id,
        reason: 'x_entry',
        actor: 'founder:test',
      }),
      'recorded',
    );
  } finally {
    await db.close();
  }
});

test('E8-03: the X post outcome is accepted only for a notified or confirmed award, once, under concurrency', async () => {
  const db = await fixture();
  try {
    const winner = await person(db.owner);
    await publishedDraw(db.owner, [winner, await person(db.owner)]);
    const awards = service(db.app, () => timestamp);
    await awards.initialize();
    const award = await onlyAward(db);
    const reviews = reviewService(db.app, async () => 'member');

    const outcomes = await Promise.all(
      (['passed', 'failed', 'passed', 'failed', 'passed'] as const).map(
        (outcome) =>
          reviews.recordXPost({
            awardId: award.id,
            outcome,
            actor: 'founder:test',
          }),
      ),
    );
    assert.deepEqual([...outcomes].sort(), [
      'conflict',
      'conflict',
      'conflict',
      'conflict',
      'recorded',
    ]);
    const rows = await db.owner.readOne<{ count: number }>({
      text: `SELECT (SELECT count(*)::int FROM giveaway_x_post_check)
               + (SELECT count(*)::int FROM audit_log
                  WHERE action = 'giveaway.award_checked') AS count`,
    });
    assert.equal(rows?.count, 2);

    // A replaced (exhausted) award takes no X post outcome, by the service
    // and by the trigger.
    const second = await fixture();
    try {
      const other = await person(second.owner);
      await publishedDraw(second.owner, [other, await person(second.owner)]);
      const secondAwards = service(second.app, () => timestamp);
      await secondAwards.initialize();
      const replaced = await onlyAward(second);
      assert.equal(
        await secondAwards.replaceWinner({
          awardId: replaced.id,
          reason: 'discord_entry',
          actor: 'founder:test',
        }),
        'recorded',
      );
      const secondReviews = reviewService(second.app, async () => 'member');
      const refused = await xPost(secondReviews, replaced.id, {
        outcome: 'passed',
      });
      assert.equal(refused.status, 400);
      await assert.rejects(
        second.app.execute({
          text: `INSERT INTO giveaway_x_post_check
                   (award_id, outcome, checked_by, checked_at)
                 VALUES ($1, 'passed', 'founder:test', $2)`,
          values: [replaced.id, timestamp],
        }),
        /notified or confirmed award/u,
      );
      await assert.rejects(
        second.owner.execute({
          text: `INSERT INTO giveaway_x_post_check
                   (award_id, outcome, checked_by, checked_at)
                 VALUES ($1, 'passed', 'system:award', $2)`,
          values: [randomUUID(), timestamp],
        }),
      );
    } finally {
      await second.close();
    }
  } finally {
    await db.close();
  }
});
