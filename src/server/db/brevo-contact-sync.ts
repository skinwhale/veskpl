import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

export interface BrevoSyncCandidate {
  readonly subscriber_id: string;
  readonly email_normalised: string;
  readonly email: string;
  readonly eligible: boolean;
}

export const maxBrevoSyncBatch = 100;

export function createBrevoContactSyncRepository(database: DatabaseConnection) {
  return {
    candidates(limit: number): Promise<readonly BrevoSyncCandidate[]> {
      if (!Number.isInteger(limit) || limit < 1 || limit > maxBrevoSyncBatch)
        throw new RangeError('Brevo sync batch is out of range.');
      return database.list<BrevoSyncCandidate>(
        {
          text: `SELECT s.id AS subscriber_id, s.email_normalised, s.email,
          (${isVerifiedMember('s')} AND s.marketing_consent_at IS NOT NULL
            AND x.email_normalised IS NULL) AS eligible
          FROM subscriber s
          LEFT JOIN suppression x ON x.email_normalised = s.email_normalised
          LEFT JOIN brevo_contact_sync b
            ON b.subscriber_id = s.id
          WHERE s.steam_id64 IS NOT NULL AND s.verified_at IS NOT NULL AND s.status NOT IN ('erasure_pending','erased') AND ((${isVerifiedMember('s')} AND s.marketing_consent_at IS NOT NULL
            AND x.email_normalised IS NULL)
              IS DISTINCT FROM COALESCE(b.listed, false)
            OR (b.listed AND b.email IS DISTINCT FROM s.email))
          ORDER BY s.email_normalised`,
        },
        limit,
      );
    },
    async current(subscriberId: string): Promise<BrevoSyncCandidate | null> {
      return database.readOne<BrevoSyncCandidate>({
        text: `SELECT s.id AS subscriber_id,s.email_normalised,s.email,
        (${isVerifiedMember('s')} AND s.marketing_consent_at IS NOT NULL AND NOT EXISTS
          (SELECT 1 FROM suppression x WHERE x.email_normalised=s.email_normalised)) AS eligible
        FROM subscriber s WHERE s.id=$1 AND s.steam_id64 IS NOT NULL AND s.verified_at IS NOT NULL AND s.status NOT IN ('erasure_pending','erased') FOR SHARE OF s`,
        values: [subscriberId],
      });
    },
    async record(candidate: BrevoSyncCandidate, now: Date): Promise<void> {
      await database.execute({
        text: `INSERT INTO brevo_contact_sync
          (subscriber_id, email_normalised, email, listed, synced_at)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (subscriber_id) DO UPDATE SET
            email = EXCLUDED.email, listed = EXCLUDED.listed,
            synced_at = EXCLUDED.synced_at`,
        values: [
          candidate.subscriber_id,
          candidate.email_normalised,
          candidate.email,
          candidate.eligible,
          now,
        ],
      });
    },
  };
}
