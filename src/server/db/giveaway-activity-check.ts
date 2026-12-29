import type { DatabaseConnection } from './pool.ts';

export interface ActivityCheckRow {
  readonly id: string;
  readonly completed_by: string;
  readonly completed_at: Date;
}

export interface EntryReviewRow {
  readonly entry_id: string;
  readonly decision: 'kept' | 'excluded';
  readonly ground: string | null;
  readonly reviewed_by: string;
  readonly reason: string | null;
  readonly reviewed_at: Date;
}

/**
 * The activity check's records (OQ-18, E4-09 items 12 and 13): that the
 * check is done, and a person's kept or excluded decision per referral
 * entry. Both tables are insert-only.
 */
export function createGiveawayActivityCheckRepository(
  database: DatabaseConnection,
) {
  return {
    /** The draw snapshot's ledger lock (migration 0028), held to commit. */
    async lockLedger(): Promise<void> {
      await database.readOne({ text: 'SELECT pg_advisory_xact_lock(705, 5)' });
    },
    completed(): Promise<ActivityCheckRow | null> {
      return database.readOne<ActivityCheckRow>({
        text: `SELECT id::text, completed_by, completed_at
               FROM giveaway_activity_check`,
      });
    },
    async snapshotCommitted(): Promise<boolean> {
      const row = await database.readOne<{ found: boolean }>({
        text: `SELECT EXISTS (
                 SELECT 1 FROM giveaway_draw WHERE snapshot_committed_at IS NOT NULL
               ) AS found`,
      });
      return row?.found === true;
    },
    complete(input: {
      readonly id: string;
      readonly actor: string;
      readonly at: Date;
    }): Promise<number> {
      return database.execute({
        text: `INSERT INTO giveaway_activity_check (id, completed_by, completed_at)
               VALUES ($1, $2, $3)`,
        values: [input.id, input.actor, input.at],
      });
    },
    entryMethod(entryId: string): Promise<{ method: string } | null> {
      return database.readOne<{ method: string }>({
        text: 'SELECT method FROM giveaway_entry WHERE id = $1',
        values: [entryId],
      });
    },
    review(entryId: string): Promise<EntryReviewRow | null> {
      return database.readOne<EntryReviewRow>({
        text: `SELECT entry_id::text, decision, ground, reviewed_by, reason,
                      reviewed_at
               FROM giveaway_entry_review WHERE entry_id = $1`,
        values: [entryId],
      });
    },
    insertReview(input: {
      readonly entryId: string;
      readonly decision: 'kept' | 'excluded';
      readonly ground: string | null;
      readonly actor: string;
      readonly reason: string | null;
      readonly at: Date;
    }): Promise<number> {
      return database.execute({
        text: `INSERT INTO giveaway_entry_review
                 (entry_id, decision, ground, reviewed_by, reason, reviewed_at)
               VALUES ($1, $2, $3, $4, $5, $6)`,
        values: [
          input.entryId,
          input.decision,
          input.ground,
          input.actor,
          input.reason,
          input.at,
        ],
      });
    },
  };
}
