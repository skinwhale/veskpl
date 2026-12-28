import type { DatabaseConnection } from './pool.ts';

export const awardBatchLimit = 100;

export type WinnerCheckKind = 'identity' | 'trade';
export type WinnerCheckOutcome = 'passed' | 'failed';
/** Why a drawn winner was replaced by a new draw (E4-09 items 12 and 14). */
export type ReplacementReason =
  | 'identity'
  | 'x_entry'
  | 'discord_entry'
  | 'trade'
  | 'deadline'
  | 'erasure';

export interface PublishedAwardDraw {
  readonly id: string;
  readonly entry_snapshot_hash: Buffer;
  readonly prize_count: number;
  readonly rules_version: string;
  readonly published_at: Date;
}

export interface AwardSelection {
  readonly position: string;
  readonly entry_id: string;
  readonly subscriber_id: string;
}

export interface AwardRow {
  readonly id: string;
  readonly draw_id: string;
  readonly prize_slot: number;
  readonly entry_snapshot_hash: Buffer;
  readonly selection_position: string;
  readonly entry_id: string;
  readonly subscriber_id: string;
  /** `exhausted`: the winner was replaced; a new draw draws the prize. */
  readonly state: 'notified' | 'confirmed' | 'delivered' | 'exhausted';
  readonly notified_at: Date;
  readonly response_deadline_at: Date;
  readonly hold_until: Date | null;
}

export interface WinnerCheckRow {
  readonly check_kind: WinnerCheckKind;
  readonly outcome: WinnerCheckOutcome;
  readonly checked_by: string;
  readonly checked_at: Date;
}

export function createGiveawayAwardRepository(db: DatabaseConnection) {
  return {
    async lockFlow(): Promise<void> {
      await db.readOne({ text: 'SELECT pg_advisory_xact_lock(705, 6)' });
    },
    /** Published draws with a winner who has no award yet, oldest first. */
    drawsAwaitingAwards(): Promise<readonly PublishedAwardDraw[]> {
      return db.list<PublishedAwardDraw>(
        {
          text: `SELECT d.id::text, d.entry_snapshot_hash, d.prize_count,
                        d.rules_version, d.published_at
                 FROM giveaway_draw d
                 WHERE d.state = 'published' AND (
                   SELECT count(*) FROM giveaway_award a WHERE a.draw_id = d.id
                 ) < d.prize_count
                 ORDER BY d.published_at, d.id`,
        },
        awardBatchLimit,
      );
    },
    winnerPage(drawId: string, after: string | null) {
      return db.list<AwardSelection>(
        {
          text: `SELECT position::text, entry_id::text, subscriber_id::text
               FROM giveaway_draw_selection
               WHERE draw_id = $1 AND is_winner = true
                 AND ($2::bigint IS NULL OR position > $2::bigint)
               ORDER BY giveaway_draw_selection.position`,
          values: [drawId, after],
        },
        awardBatchLimit,
      );
    },
    awardForSlot(drawId: string, slot: number): Promise<AwardRow | null> {
      return db.readOne<AwardRow>({
        text: `SELECT * FROM giveaway_award
               WHERE draw_id = $1 AND prize_slot = $2 FOR UPDATE`,
        values: [drawId, slot],
      });
    },
    awardById(id: string): Promise<AwardRow | null> {
      return db.readOne<AwardRow>({
        text: 'SELECT * FROM giveaway_award WHERE id = $1 FOR UPDATE',
        values: [id],
      });
    },
    erasedSubject(id: string) {
      return db.readOne({
        text: "SELECT id FROM subscriber WHERE id=$1 AND status IN ('erasure_pending','erased')",
        values: [id],
      });
    },
    provisionalForSubject(id: string) {
      return db.list<AwardRow>(
        {
          text: "SELECT * FROM giveaway_award WHERE subscriber_id=$1 AND state='notified' ORDER BY id FOR UPDATE",
          values: [id],
        },
        awardBatchLimit,
      );
    },
    insertAward(input: {
      id: string;
      drawId: string;
      slot: number;
      hash: Buffer;
      selection: AwardSelection;
      notifiedAt: Date;
      deadlineAt: Date;
      holdUntil: Date;
    }): Promise<number> {
      return db.execute({
        text: `INSERT INTO giveaway_award
                 (id, draw_id, prize_slot, entry_snapshot_hash,
                  selection_position, entry_id, subscriber_id,
                  notified_at, response_deadline_at, hold_until)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
               ON CONFLICT (draw_id, prize_slot) DO NOTHING`,
        values: [
          input.id,
          input.drawId,
          input.slot,
          input.hash,
          input.selection.position,
          input.selection.entry_id,
          input.selection.subscriber_id,
          input.notifiedAt,
          input.deadlineAt,
          input.holdUntil,
        ],
      });
    },
    claimCandidate(input: {
      drawId: string;
      awardId: string;
      selection: AwardSelection;
    }): Promise<number> {
      return db.execute({
        text: `INSERT INTO giveaway_award_candidate
                 (draw_id, selection_position, award_id, subscriber_id)
               VALUES ($1, $2, $3, $4)`,
        values: [
          input.drawId,
          input.selection.position,
          input.awardId,
          input.selection.subscriber_id,
        ],
      });
    },
    confirmCandidate(input: {
      drawId: string;
      position: string;
      at: Date;
    }): Promise<number> {
      return db.execute({
        text: `UPDATE giveaway_award_candidate
               SET outcome = 'confirmed', checked_at = $3
               WHERE draw_id = $1 AND selection_position = $2
                 AND outcome = 'awaiting'`,
        values: [input.drawId, input.position, input.at],
      });
    },
    replaceCandidate(input: {
      drawId: string;
      position: string;
      reason: ReplacementReason;
      actor: string;
      at: Date;
    }): Promise<number> {
      return db.execute({
        text: `UPDATE giveaway_award_candidate
               SET outcome = 'replaced', reason = $3, replaced_by = $4,
                   checked_at = $5
               WHERE draw_id = $1 AND selection_position = $2
                 AND outcome IN ('awaiting', 'confirmed')`,
        values: [
          input.drawId,
          input.position,
          input.reason,
          input.actor,
          input.at,
        ],
      });
    },
    exhaust(id: string, at: Date): Promise<number> {
      return db.execute({
        text: `UPDATE giveaway_award SET state = 'exhausted', updated_at = $2
               WHERE id = $1 AND state IN ('notified', 'confirmed')`,
        values: [id, at],
      });
    },
    confirm(id: string, at: Date): Promise<number> {
      return db.execute({
        text: `UPDATE giveaway_award SET state = 'confirmed', updated_at = $2
               WHERE id = $1 AND state = 'notified'`,
        values: [id, at],
      });
    },
    check(awardId: string, kind: WinnerCheckKind) {
      return db.readOne<WinnerCheckRow>({
        text: `SELECT check_kind, outcome, checked_by, checked_at
               FROM giveaway_winner_check
               WHERE award_id = $1 AND check_kind = $2`,
        values: [awardId, kind],
      });
    },
    insertCheck(input: {
      awardId: string;
      kind: WinnerCheckKind;
      outcome: WinnerCheckOutcome;
      actor: string;
      at: Date;
    }): Promise<number> {
      return db.execute({
        text: `INSERT INTO giveaway_winner_check
                 (award_id, check_kind, outcome, checked_by, checked_at)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (award_id, check_kind) DO NOTHING`,
        values: [
          input.awardId,
          input.kind,
          input.outcome,
          input.actor,
          input.at,
        ],
      });
    },
    overduePage(now: Date) {
      return db.list<{ id: string }>(
        {
          text: `SELECT id::text FROM giveaway_award
               WHERE state = 'notified' AND response_deadline_at <= $1
               ORDER BY response_deadline_at, id`,
          values: [now],
        },
        awardBatchLimit,
      );
    },
  };
}
