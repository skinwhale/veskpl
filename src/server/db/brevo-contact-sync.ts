import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

interface BrevoSyncCandidate {
  readonly subscriber_id: string;
  readonly email_normalised: string;
  readonly legacy_listing: boolean;
}

interface BrevoSyncContact {
  readonly subscriber_id: string;
  readonly email_normalised: string;
  readonly email: string;
  readonly eligible: boolean;
}

const eligible = `(${isVerifiedMember('s')} AND s.marketing_consent_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM suppression x WHERE x.email_normalised=s.email_normalised))`;

export const maxBrevoSyncBatch = 100;

export function createBrevoContactSyncRepository(database: DatabaseConnection) {
  return {
    candidates(limit: number): Promise<readonly BrevoSyncCandidate[]> {
      if (!Number.isInteger(limit) || limit < 1 || limit > maxBrevoSyncBatch)
        throw new RangeError('Brevo sync batch is out of range.');
      return database.list<BrevoSyncCandidate>(
        {
          text: `SELECT s.id AS subscriber_id, COALESCE(b.email_normalised, s.email_normalised) AS email_normalised,
            s.steam_id64 IS NULL AS legacy_listing
          FROM subscriber s
          LEFT JOIN brevo_contact_sync b ON b.subscriber_id = s.id
          WHERE s.status NOT IN ('erasure_pending','erased') AND (
            (s.steam_id64 IS NULL AND b.listed)
            OR (s.steam_id64 IS NOT NULL AND s.verified_at IS NOT NULL AND (
              ${eligible} IS DISTINCT FROM COALESCE(b.listed, false)
              OR (b.listed AND b.email IS DISTINCT FROM s.email)
            ))
          )
          ORDER BY email_normalised, s.id`,
        },
        limit,
      );
    },
    async current(subscriberId: string): Promise<BrevoSyncContact | null> {
      return database.readOne<BrevoSyncContact>({
        text: `SELECT s.id AS subscriber_id,s.email_normalised,s.email, ${eligible} AS eligible
        FROM subscriber s WHERE s.id=$1 AND s.steam_id64 IS NOT NULL AND s.verified_at IS NOT NULL AND s.status NOT IN ('erasure_pending','erased') FOR SHARE OF s`,
        values: [subscriberId],
      });
    },
    async hasLegacyListing(subscriberId: string, address: string) {
      return (
        (await database.readOne({
          text: `SELECT 1 FROM brevo_contact_sync b JOIN subscriber s ON s.id=b.subscriber_id
          WHERE b.subscriber_id=$1 AND b.email_normalised=$2 AND b.listed
            AND s.steam_id64 IS NULL AND s.status NOT IN ('erasure_pending','erased')`,
          values: [subscriberId, address],
        })) !== null
      );
    },
    async hasEligibleOwner(address: string) {
      return (
        (await database.readOne({
          text: `SELECT s.id FROM subscriber s
          WHERE s.email_normalised=$1 AND ${eligible} FOR SHARE OF s`,
          values: [address],
        })) !== null
      );
    },
    async retireLegacyListing(subscriberId: string) {
      await database.execute({
        text: 'DELETE FROM brevo_contact_sync WHERE subscriber_id=$1',
        values: [subscriberId],
      });
    },
    async record(candidate: BrevoSyncContact, now: Date): Promise<void> {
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
