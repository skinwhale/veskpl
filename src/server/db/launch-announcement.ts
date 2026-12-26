import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

/** E7-04: the most members one audience read returns. */
export const maxLaunchAnnouncementBatch = 100;

/** GATE-3 (G3-1-I1): the most lapsed rows one maintenance run claims. */
export const maxLaunchLapseClaimBatch = 1_000;

// A launch row that dispatch failed after its P-023 window (D-199 item 1).
const lapsedLaunchRow = `template = 'launch_announcement' AND state = 'failed'
  AND last_error = 'send_window_expired'`;

/** The one business key per member (one e-mail per business key). */
export function launchAnnouncementKey(subscriberId: string): string {
  return `launch:${subscriberId}`;
}

// The audience: verified members with marketing consent who are not
// suppressed and hold no launch announcement yet.
function audience(alias: string): string {
  return `${isVerifiedMember(alias)} AND ${alias}.marketing_consent_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM suppression x
      WHERE x.email_normalised = ${alias}.email_normalised)
    AND NOT EXISTS (SELECT 1 FROM email_send e
      WHERE e.business_key = 'launch:' || ${alias}.id::text)`;
}

export function createLaunchAnnouncementRepository(db: DatabaseConnection) {
  return {
    eligible(
      afterId: string | null,
      limit: number,
    ): Promise<readonly { id: string }[]> {
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > maxLaunchAnnouncementBatch
      )
        throw new RangeError('Launch announcement batch is out of range.');
      return db.list(
        {
          text: `SELECT s.id FROM subscriber s
          WHERE ${audience('s')} AND ($1::uuid IS NULL OR s.id > $1::uuid)
          ORDER BY s.id`,
          values: [afterId],
        },
        limit,
      );
    },
    /** Lapsed launch rows, alerted or not (admin health, D-199 item 1). */
    async lapsedCount(): Promise<number> {
      const row = await db.readOne<{ count: string }>({
        text: `SELECT COUNT(*)::text AS count FROM email_send
          WHERE ${lapsedLaunchRow}`,
      });
      return Number(row?.count ?? 0);
    },
    /**
     * Claims at most `limit` lapsed rows that have not alerted yet and returns
     * how many it claimed; a claimed row never alerts again.
     */
    async claimLapsed(at: Date, limit: number): Promise<number> {
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > maxLaunchLapseClaimBatch
      )
        throw new RangeError('Launch lapse claim batch is out of range.');
      return db.execute({
        text: `UPDATE email_send SET lapse_alerted_at = $1
          WHERE id IN (SELECT id FROM email_send
            WHERE ${lapsedLaunchRow} AND lapse_alerted_at IS NULL
            ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED)
          AND lapse_alerted_at IS NULL`,
        values: [at, limit],
      });
    },
    /** Releases the claim taken at `at`, so a failed alert is raised again. */
    async releaseLapsed(at: Date): Promise<void> {
      await db.execute({
        text: `UPDATE email_send SET lapse_alerted_at = NULL
          WHERE ${lapsedLaunchRow} AND lapse_alerted_at = $1`,
        values: [at],
      });
    },
    async eligibleId(id: string): Promise<boolean> {
      return (
        (await db.readOne({
          text: `SELECT s.id FROM subscriber s WHERE s.id = $1 AND ${audience('s')}`,
          values: [id],
        })) !== null
      );
    },
  };
}
