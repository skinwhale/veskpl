import { randomUUID } from 'node:crypto';

import type { DatabasePool } from '../../src/server/db/pool.ts';

/** Seed an exact ledger count using the same one-unit row shape as accrual. */
export async function seedGiveawayEntryRows(
  database: Pick<DatabasePool, 'readOne'>,
  subscriberId: string,
  count: number,
  options: {
    readonly includeBase?: boolean;
    readonly rulesVersion?: string;
    readonly voidedAt?: Date;
  } = {},
): Promise<void> {
  const includeBase = options.includeBase ?? true;
  if (!Number.isInteger(count) || count < (includeBase ? 1 : 0)) {
    throw new RangeError('The entry fixture needs a non-negative row count.');
  }
  const result = await database.readOne<{ inserted: number }>({
    text: `WITH generated AS (
             SELECT gen_random_uuid() AS id
             FROM generate_series(1, $2::integer - CASE WHEN $5 THEN 1 ELSE 0 END)
           ), referred AS (
             INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
             SELECT id, id::text || '@entry-fixture.test',
                    id::text || '@entry-fixture.test', 'entry-fixture.test', 'verified'
             FROM generated RETURNING id
           ), flagged AS (
             INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
             SELECT gen_random_uuid(), id, 'manual', '{}'::jsonb, 'open'
             FROM referred RETURNING subscriber_id
           ), edges AS (
             INSERT INTO referral_edge
               (id, referrer_id, referred_id, state, reward_state)
             SELECT gen_random_uuid(), $1::uuid, subscriber_id, 'confirmed', 'settled'
             FROM flagged RETURNING id
           ), inserted AS (
           INSERT INTO giveaway_entry
             (id, subscriber_id, method, entries, rules_version,
              rules_sha256, source_edge_id, voided_at)
           SELECT gen_random_uuid(), $1::uuid, 'base', 1, $3,
                  decode(repeat('ab', 32), 'hex'), NULL::uuid, $4::timestamptz
           WHERE $5
           UNION ALL
           SELECT gen_random_uuid(), $1::uuid, 'referral', 1, $3,
                  decode(repeat('ab', 32), 'hex'), id, $4::timestamptz
           FROM edges RETURNING id
           )
           SELECT count(*)::integer AS inserted FROM inserted`,
    values: [
      subscriberId,
      count,
      options.rulesVersion ?? 'fixture-v1',
      options.voidedAt ?? null,
      includeBase,
    ],
  });
  if (result?.inserted !== count) {
    throw new Error('The entry fixture did not create the requested rows.');
  }
}

/** An already-published single-slot draw for handoff preflight fixtures. */
export async function seedPublishedDraw(owner: DatabasePool, personId: string) {
  const drawId = randomUUID();
  const entryId = randomUUID();
  const committedAt = new Date('2027-03-14T00:00:00.000Z');
  await owner.execute({
    text: 'INSERT INTO giveaway_draw(id,executed_by) VALUES ($1,$2)',
    values: [drawId, 'operator'],
  });
  await owner.execute({
    text: `INSERT INTO giveaway_entry
        (id,subscriber_id,method,entries,rules_version,rules_sha256)
        VALUES ($1,$2,'base',1,'VAL-GW-LAUNCH-20261009-r1',$3)`,
    values: [entryId, personId, Buffer.alloc(32)],
  });
  await owner.execute({
    text: `INSERT INTO giveaway_draw_snapshot_row
        (draw_id,entry_id,subscriber_id,method,rules_version,rules_sha256)
        VALUES ($1,$2,$3,'base','VAL-GW-LAUNCH-20261009-r1',$4)`,
    values: [drawId, entryId, personId, Buffer.alloc(32)],
  });
  await owner.execute({
    text: `INSERT INTO giveaway_draw_selection
        (draw_id,position,subscriber_id,entry_id,is_winner)
        VALUES ($1,1,$2,$3,true)`,
    values: [drawId, personId, entryId],
  });
  await owner.execute({
    text: `UPDATE giveaway_draw SET snapshot_committed_at=$2,
        entry_snapshot_hash=$3,snapshot_count=1,prize_count=1,
        rules_version='VAL-GW-LAUNCH-20261009-r1',rules_sha256=$3,
        drand_chain_hash=$3,drand_chain_info='{}'::jsonb,
        target_round=1,target_round_at=$4 WHERE id=$1`,
    values: [
      drawId,
      committedAt,
      Buffer.alloc(32),
      new Date(committedAt.getTime() + 10 * 60_000),
    ],
  });
  await owner.execute({
    text: `UPDATE giveaway_draw SET state='published',seed=$2,
        seed_generated_at=$3,beacon_round=1,beacon_randomness=$4,
        beacon_signature=$4,beacon_relay_used='fixture',
        beacon_verified_relays='["one","two"]'::jsonb,
        winners=$5::jsonb,reproduced_at=$3,published_at=$3 WHERE id=$1`,
    values: [
      drawId,
      '0'.repeat(64),
      new Date(committedAt.getTime() + 20 * 60_000),
      Buffer.alloc(32),
      JSON.stringify([personId]),
    ],
  });
  return { drawId, entryId, personId };
}
