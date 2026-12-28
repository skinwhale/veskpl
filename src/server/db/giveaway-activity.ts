import type { DatabaseConnection } from './pool.ts';

export interface ActivityImportRow {
  readonly id: string;
  readonly file_sha256: string;
  readonly row_count: number;
  readonly listed_count: number;
  readonly imported_at: Date;
}

export interface ReferralEntryFriendRow {
  readonly entry_id: string;
  /** The referred friend's SteamID64, read through the entry's referral. */
  readonly referred_steam_id64: string | null;
}

export interface ActivityListRow extends ReferralEntryFriendRow {
  readonly decision: 'kept' | 'excluded' | null;
}

export interface XPostCheckRow {
  readonly outcome: 'passed' | 'failed';
  readonly checked_by: string;
  readonly checked_at: Date;
}

export interface AwardReviewRow {
  readonly id: string;
  readonly subscriber_id: string;
  readonly state: 'notified' | 'confirmed' | 'delivered' | 'exhausted';
}

const friendSteamId = `(SELECT friend.steam_id64 FROM referral_edge edge
    JOIN subscriber friend ON friend.id = edge.referred_id
    WHERE edge.id = entry.source_edge_id)`;

/**
 * The activity-check import and the X post outcome (E8-03, D-263 items 1
 * and 2). The import keeps the file's hash and counts and the list of
 * referral entries a person has to check; the X post outcome is one row per
 * award. Imports and X post outcomes are insert-only; the list is replaced
 * whole by a new import.
 */
export function createGiveawayActivityRepository(database: DatabaseConnection) {
  return {
    /** The draw snapshot's ledger lock (migration 0028), held to commit. */
    async lockLedger(): Promise<void> {
      await database.readOne({ text: 'SELECT pg_advisory_xact_lock(705, 5)' });
    },
    /** The X post check serialises with the award flow (E4-09). */
    async lockAwardFlow(): Promise<void> {
      await database.readOne({ text: 'SELECT pg_advisory_xact_lock(705, 6)' });
    },
    /** Whether the activity check is recorded or a draw snapshot committed. */
    async closed(): Promise<boolean> {
      const row = await database.readOne<{ closed: boolean }>({
        text: `SELECT EXISTS (SELECT 1 FROM giveaway_activity_check)
                 OR EXISTS (
                   SELECT 1 FROM giveaway_draw
                   WHERE snapshot_committed_at IS NOT NULL
                 ) AS closed`,
      });
      return row?.closed === true;
    },
    latestImport(): Promise<ActivityImportRow | null> {
      return database.readOne<ActivityImportRow>({
        text: `SELECT id::text, file_sha256, row_count, listed_count, imported_at
               FROM giveaway_activity_import ORDER BY id DESC`,
      });
    },
    /** One page of referral entries in id order, with the friend's SteamID64. */
    referralEntryPage(
      afterId: string | null,
      limit: number,
    ): Promise<readonly ReferralEntryFriendRow[]> {
      return database.list<ReferralEntryFriendRow>(
        {
          text: `SELECT entry.id::text AS entry_id,
                        ${friendSteamId} AS referred_steam_id64
                 FROM giveaway_entry entry
                 WHERE entry.method = 'referral'
                   AND ($1::uuid IS NULL OR entry.id > $1::uuid)
                 ORDER BY entry.id`,
          values: [afterId],
        },
        limit,
      );
    },
    async insertImport(input: {
      readonly sha256: string;
      readonly rowCount: number;
      readonly listedCount: number;
      readonly actor: string;
      readonly at: Date;
    }): Promise<string> {
      const row = await database.readOne<{ id: string }>({
        text: `WITH inserted AS (
                 INSERT INTO giveaway_activity_import
                   (file_sha256, row_count, listed_count, imported_by, imported_at)
                 VALUES ($1, $2, $3, $4, $5) RETURNING id
               )
               SELECT id::text FROM inserted`,
        values: [
          input.sha256,
          input.rowCount,
          input.listedCount,
          input.actor,
          input.at,
        ],
      });
      if (row === null) throw new Error('The activity import was not stored.');
      return row.id;
    },
    /** Deletes at most `limit` list rows; the count deleted. */
    clearListBatch(limit: number): Promise<number> {
      return database.execute({
        text: `DELETE FROM giveaway_activity_list WHERE entry_id IN (
                 SELECT entry_id FROM giveaway_activity_list LIMIT $1)`,
        values: [limit],
      });
    },
    insertListBatch(
      importId: string,
      entryIds: readonly string[],
    ): Promise<number> {
      return database.execute({
        text: `INSERT INTO giveaway_activity_list (entry_id, import_id)
               SELECT entry_id, $2::bigint FROM unnest($1::uuid[]) AS entry_id`,
        values: [entryIds, importId],
      });
    },
    /** One page of the list in entry order, with each recorded decision. */
    listPage(
      afterId: string | null,
      limit: number,
    ): Promise<readonly ActivityListRow[]> {
      return database.list<ActivityListRow>(
        {
          text: `SELECT entry.id::text AS entry_id,
                        ${friendSteamId} AS referred_steam_id64,
                        review.decision
                 FROM giveaway_activity_list listed
                 JOIN giveaway_entry entry ON entry.id = listed.entry_id
                 LEFT JOIN giveaway_entry_review review
                   ON review.entry_id = listed.entry_id
                 WHERE $1::uuid IS NULL OR listed.entry_id > $1::uuid
                 ORDER BY listed.entry_id`,
          values: [afterId],
        },
        limit,
      );
    },
    award(awardId: string): Promise<AwardReviewRow | null> {
      return database.readOne<AwardReviewRow>({
        text: `SELECT id::text, subscriber_id::text, state
               FROM giveaway_award WHERE id = $1`,
        values: [awardId],
      });
    },
    xPostCheck(awardId: string): Promise<XPostCheckRow | null> {
      return database.readOne<XPostCheckRow>({
        text: `SELECT outcome, checked_by, checked_at
               FROM giveaway_x_post_check WHERE award_id = $1`,
        values: [awardId],
      });
    },
    insertXPostCheck(input: {
      readonly awardId: string;
      readonly outcome: 'passed' | 'failed';
      readonly actor: string;
      readonly at: Date;
    }): Promise<number> {
      return database.execute({
        text: `INSERT INTO giveaway_x_post_check
                 (award_id, outcome, checked_by, checked_at)
               VALUES ($1, $2, $3, $4) ON CONFLICT (award_id) DO NOTHING`,
        values: [input.awardId, input.outcome, input.actor, input.at],
      });
    },
  };
}
