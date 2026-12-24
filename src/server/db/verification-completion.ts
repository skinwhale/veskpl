import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';
import type { UtmParameters } from '../referral/capture.ts';

export interface VerificationCompletionRepository {
  sourceFacts(subscriberId: string): Promise<{
    createdAt: Date;
    utm: UtmParameters | null;
    hasRef: boolean;
  } | null>;
  lockFreshCompletion(): Promise<void>;
  addressForVerification(tokenHash: Buffer): Promise<{
    readonly id: string;
    readonly steam_id64: string | null;
    readonly status: string;
    readonly email_normalised: string | null;
  } | null>;
  markVerified(subscriberId: string, now: Date): Promise<number>;
  promotePendingMarketingConsent(
    subscriberId: string,
    now: Date,
  ): Promise<string | null>;
}

export function createVerificationCompletionRepository(
  database: DatabaseConnection,
): VerificationCompletionRepository {
  return {
    addressForVerification(tokenHash) {
      return database.readOne({
        text: `SELECT s.id, s.steam_id64, s.email_normalised, s.status
          FROM verification_token t JOIN subscriber s ON s.id = t.subscriber_id
          WHERE t.token_hash = $1 AND t.purpose = 'verify'`,
        values: [tokenHash],
      });
    },
    async sourceFacts(subscriberId) {
      const row = await database.readOne<{
        created_at: Date;
        utm: UtmParameters | null;
        signup_had_ref: boolean;
      }>({
        text: `SELECT created_at, utm, signup_had_ref
               FROM subscriber WHERE id = $1 AND ${isVerifiedMember('subscriber')}`,
        values: [subscriberId],
      });
      return row === null
        ? null
        : {
            createdAt: row.created_at,
            utm: row.utm,
            hasRef: row.signup_had_ref,
          };
    },
    async lockFreshCompletion() {
      await database.readOne({
        text: "SELECT pg_advisory_xact_lock(hashtext('velskins:verification-completion'))",
      });
    },
    async markVerified(subscriberId, now) {
      return database.execute({
        text: `
          UPDATE subscriber
          SET status = 'verified', verified_at = $2, updated_at = $2
          WHERE id = $1 AND status = 'pending'
        `,
        values: [subscriberId, now],
      });
    },
    async promotePendingMarketingConsent(subscriberId, now) {
      const pending = await database.readOne<{
        marketing_opt_in_pending_version: string;
      }>({
        text: `
          SELECT marketing_opt_in_pending_version
          FROM subscriber
          WHERE id = $1 AND status = 'verified'
            AND marketing_opt_in_pending = true
            AND marketing_consent_at IS NULL
        `,
        values: [subscriberId],
      });
      if (pending === null) return null;
      const updated = await database.execute({
        text: `
          UPDATE subscriber
          SET marketing_consent_at = $2,
              marketing_consent_version = marketing_opt_in_pending_version,
              marketing_consent_source = 'signup',
              marketing_opt_in_pending = false,
              marketing_opt_in_pending_version = NULL,
              updated_at = $2
          WHERE id = $1 AND status = 'verified'
            AND marketing_opt_in_pending = true
            AND marketing_consent_at IS NULL
        `,
        values: [subscriberId, now],
      });
      if (updated !== 1)
        throw new Error('Pending marketing consent was not promoted.');
      return pending.marketing_opt_in_pending_version;
    },
  };
}
