import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

export interface MarketingPreferenceRow {
  readonly marketing_consent_at: Date | null;
  readonly verified: boolean;
  /** E11.8-06: the age policy the member joined under. */
  readonly admission_age_policy: '18_plus' | '13_plus' | null;
}

export interface MarketingRepository {
  findPreference(
    subscriberId: string,
    lock?: boolean,
  ): Promise<MarketingPreferenceRow | null>;
  grant(subscriberId: string, version: string, now: Date): Promise<void>;
  withdraw(subscriberId: string, now: Date): Promise<void>;
}

export function createMarketingRepository(
  database: DatabaseConnection,
): MarketingRepository {
  return {
    findPreference(subscriberId, lock = false) {
      return database.readOne<MarketingPreferenceRow>({
        text: `SELECT ${isVerifiedMember('subscriber')} AS verified,
          marketing_consent_at, admission_age_policy FROM subscriber
          WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`,
        values: [subscriberId],
      });
    },
    async grant(subscriberId, version, now) {
      await database.execute({
        text: `
          UPDATE subscriber
          SET marketing_consent_at = $3,
              marketing_consent_version = $2,
              marketing_consent_source = 'member_status',
              updated_at = $3
          WHERE id = $1 AND ${isVerifiedMember('subscriber')} AND marketing_consent_at IS NULL
        `,
        values: [subscriberId, version, now],
      });
    },
    async withdraw(subscriberId, now) {
      await database.execute({
        text: `
          UPDATE subscriber
          SET marketing_consent_at = NULL,
              marketing_consent_version = NULL,
              marketing_consent_source = NULL,
              updated_at = $2
          WHERE id = $1 AND ${isVerifiedMember('subscriber')} AND marketing_consent_at IS NOT NULL
        `,
        values: [subscriberId, now],
      });
    },
  };
}
