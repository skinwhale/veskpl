import type { DatabaseConnection } from './pool.ts';

export interface ChallengeTimeoutFlagInsert {
  readonly id: string;
  readonly subscriberId: string;
}

export interface FraudFlagRepository {
  /**
   * Raises an open `challenge_timeout` flag for the subscriber, returning the
   * number of rows written (0 when one is already open, so a repeat signup
   * during a Turnstile outage does not spam the review queue). Best-effort
   * de-duplication: it is guarded by `WHERE NOT EXISTS`, not by a unique index,
   * because the review flag is metadata — a lost or duplicated one degrades the
   * queue, it never touches the committed subscriber row.
   */
  insertChallengeTimeoutFlag(
    input: ChallengeTimeoutFlagInsert,
  ): Promise<number>;
  insertDuplicateIdentityFlag(
    input: DuplicateIdentityFlagInsert,
  ): Promise<number>;
  insertSelfReferralFlag(input: SelfReferralFlagInsert): Promise<number>;
  insertNoMxFlag(input: NoMxFlagInsert): Promise<number>;
  insertIpVelocityFlag(input: IpVelocityFlagInsert): Promise<number>;
  /**
   * Raises the `linked_ip_range` flag on the referred member, returning the
   * number of rows written. The partial unique index
   * `uq_fraud_flag_linked_ip_range` keeps it to one per referred member, so a
   * replay or a concurrent second check writes nothing (0).
   */
  insertLinkedIpRangeFlag(input: LinkedIpRangeFlagInsert): Promise<number>;
}

export interface LinkedIpRangeFlagInsert {
  readonly id: string;
  readonly referrerSubscriberId: string;
  readonly ruleVersion: number;
  readonly subscriberId: string;
}

export interface DuplicateIdentityFlagInsert {
  readonly detail: Readonly<Record<string, unknown>>;
  readonly id: string;
  readonly subscriberId: string;
}

export interface SelfReferralFlagInsert {
  readonly id: string;
  readonly subscriberId: string;
}

export interface NoMxFlagInsert {
  readonly detail: Readonly<Record<string, string>>;
  readonly id: string;
  readonly subscriberId: string;
}
export interface IpVelocityFlagInsert {
  readonly detail: Readonly<Record<string, string | number>>;
  readonly id: string;
  readonly subscriberId: string;
}

// The detail never carries a token, a secret, a full IP or an email — only the
// machine reason (docs/data/model.md#fraud_flag, standing rule on redaction).
const challengeTimeoutDetail = JSON.stringify({
  reason: 'turnstile_unavailable',
});
const selfReferralDetail = JSON.stringify({ reason: 'self_referral' });

/**
 * The data layer for the one `fraud_flag` write E3-03 owns: the Turnstile
 * unavailable-provider review flag (ADR-006, founder-authorised 2026-09-07). The
 * SQL lives here because `src/server/db` is the only place it may
 * (`docs/architecture/modules.md`). The E5 fraud module owns every other kind
 * and the review workflow (`docs/modules/fraud.md`); this path does not.
 */
export function createFraudFlagRepository(
  database: DatabaseConnection,
): FraudFlagRepository {
  return {
    async insertChallengeTimeoutFlag(input) {
      return database.execute({
        text: `
          INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
          SELECT $1, $2, 'challenge_timeout', $3::jsonb, 'open'
          WHERE NOT EXISTS (
            SELECT 1
            FROM fraud_flag
            WHERE subscriber_id = $2
              AND kind = 'challenge_timeout'
              AND state = 'open'
          )
        `,
        values: [input.id, input.subscriberId, challengeTimeoutDetail],
      });
    },
    async insertDuplicateIdentityFlag(input) {
      return database.execute({
        text: `
          INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
          SELECT $1, $2, 'duplicate_identity', $3::jsonb, 'open'
          WHERE NOT EXISTS (
            SELECT 1
            FROM fraud_flag
            WHERE subscriber_id = $2
              AND kind = 'duplicate_identity'
              AND state = 'open'
          )
        `,
        values: [input.id, input.subscriberId, JSON.stringify(input.detail)],
      });
    },
    async insertSelfReferralFlag(input) {
      return database.execute({
        text: `
          INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
          SELECT $1, $2, 'self_referral', $3::jsonb, 'open'
          WHERE NOT EXISTS (
            SELECT 1
            FROM fraud_flag
            WHERE subscriber_id = $2
              AND kind = 'self_referral'
              AND state = 'open'
          )
        `,
        values: [input.id, input.subscriberId, selfReferralDetail],
      });
    },
    async insertNoMxFlag(input) {
      return database.execute({
        text: `
          INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
          SELECT $1, $2, 'no_mx', $3::jsonb, 'open'
          WHERE NOT EXISTS (
            SELECT 1
            FROM fraud_flag
            WHERE subscriber_id = $2
              AND kind = 'no_mx'
              AND state = 'open'
          )
        `,
        values: [input.id, input.subscriberId, JSON.stringify(input.detail)],
      });
    },
    async insertIpVelocityFlag(input) {
      return database.execute({
        text: `
          INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
          SELECT $1, $2, 'ip_velocity', $3::jsonb, 'open'
          WHERE NOT EXISTS (
            SELECT 1 FROM fraud_flag
            WHERE subscriber_id = $2 AND kind = 'ip_velocity' AND state = 'open'
          )
        `,
        values: [input.id, input.subscriberId, JSON.stringify(input.detail)],
      });
    },
    async insertLinkedIpRangeFlag(input) {
      return database.execute({
        text: `
          INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
          VALUES ($1, $2, 'linked_ip_range', $3::jsonb, 'open')
          ON CONFLICT DO NOTHING
        `,
        values: [
          input.id,
          input.subscriberId,
          JSON.stringify({
            rule: 'linked_ip_range',
            rule_version: input.ruleVersion,
            referrer_subscriber_id: input.referrerSubscriberId,
          }),
        ],
      });
    },
  };
}
