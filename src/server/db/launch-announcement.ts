import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

/** E7-04: the most members one audience read returns. */
export const maxLaunchAnnouncementBatch = 100;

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
