import type { AuditDetail } from '../audit/types.ts';

import type { DatabaseConnection } from './pool.ts';

export type FraudReviewOutcome = 'dismissed' | 'upheld';

export interface OpenFraudFlagRow {
  readonly confirmed_referrals: number;
  readonly detail: AuditDetail;
  readonly email_domain: string;
  readonly id: string;
  readonly kind: string;
  readonly priority: number;
  readonly raised_at: Date;
  readonly referral_tier: number;
  readonly status: string;
  readonly subscriber_created_at: Date;
  readonly subscriber_id: string;
  readonly verified_at: Date | null;
}

export interface FraudFlagReviewStateRow {
  readonly subscriber_id: string;
  readonly state: 'dismissed' | 'open' | 'upheld';
}

export interface FraudReviewRepository {
  findState(flagId: string): Promise<FraudFlagReviewStateRow | null>;
  listOpen(limit: number): Promise<readonly OpenFraudFlagRow[]>;
  review(
    flagId: string,
    outcome: FraudReviewOutcome,
    actor: string,
    expectedState: 'open' | 'upheld',
  ): Promise<number>;
  disqualifySubscriber(
    subscriberId: string,
    flagId: string,
  ): Promise<{ rejectedEdges: number; voidedEntries: number } | null>;
  restoreDisqualifiedSubscriber(
    subscriberId: string,
    flagId: string,
  ): Promise<{ restoredEdges: number; restoredEntries: number } | null>;
}

export function createFraudReviewRepository(
  database: DatabaseConnection,
): FraudReviewRepository {
  return {
    findState(flagId) {
      return database.readOne<FraudFlagReviewStateRow>({
        text: `
          SELECT subscriber_id::text, state
          FROM fraud_flag
          WHERE id = $1
          FOR UPDATE
        `,
        values: [flagId],
      });
    },
    listOpen(limit) {
      return database.list<OpenFraudFlagRow>(
        {
          text: `
            SELECT
              f.id::text,
              f.subscriber_id::text,
              f.kind,
              f.detail,
              f.created_at AS raised_at,
              CASE f.kind
                WHEN 'manual' THEN 1
                WHEN 'ip_velocity' THEN 2
                WHEN 'duplicate_identity' THEN 3
                WHEN 'self_referral' THEN 4
                WHEN 'disposable_domain' THEN 5
                WHEN 'challenge_timeout' THEN 6
                WHEN 'no_mx' THEN 7
                ELSE 8
              END AS priority,
              s.status,
              s.email_domain,
              s.confirmed_referrals,
              s.referral_tier,
              s.verified_at,
              s.created_at AS subscriber_created_at
            FROM fraud_flag f
            JOIN subscriber s ON s.id = f.subscriber_id
            WHERE f.state = 'open'
            ORDER BY priority ASC, f.created_at ASC, f.id ASC
          `,
        },
        limit,
      );
    },
    review(flagId, outcome, actor, expectedState) {
      return database.execute({
        text: `
          UPDATE fraud_flag
          SET state = $2, reviewed_by = $3, reviewed_at = CURRENT_TIMESTAMP
          WHERE id = $1 AND state = $4
        `,
        values: [flagId, outcome, actor, expectedState],
      });
    },
    async disqualifySubscriber(subscriberId, flagId) {
      const disqualified = await database.execute({
        text: `
          UPDATE subscriber
          SET
            disqualification_previous_status = status,
            disqualified_by_flag_id = $2,
            disqualified_at = CURRENT_TIMESTAMP,
            status = 'disqualified',
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
            AND status <> 'disqualified'
        `,
        values: [subscriberId, flagId],
      });
      if (disqualified !== 1) return null;

      const rejectedEdges = await database.execute({
        text: `
          UPDATE referral_edge
          SET
            state_before_rejection = state,
            state = 'rejected',
            rejected_reason = 'referrer_disqualified'
          WHERE referrer_id = $1
            AND state IN ('attributed', 'confirmed')
        `,
        values: [subscriberId],
      });
      const voidedEntries = await database.execute({
        text: `
          UPDATE giveaway_entry
          SET
            voided_at = CURRENT_TIMESTAMP,
            voided_by_disqualification_flag_id = $2
          WHERE subscriber_id = $1
            AND method = 'referral'
            AND voided_at IS NULL
        `,
        values: [subscriberId, flagId],
      });
      return { rejectedEdges, voidedEntries };
    },
    async restoreDisqualifiedSubscriber(subscriberId, flagId) {
      const restored = await database.execute({
        text: `
          UPDATE subscriber
          SET
            status = disqualification_previous_status,
            disqualified_at = NULL,
            disqualification_previous_status = NULL,
            disqualified_by_flag_id = NULL,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
            AND status = 'disqualified'
            AND disqualified_by_flag_id = $2
        `,
        values: [subscriberId, flagId],
      });
      if (restored !== 1) return null;

      const restoredEdges = await database.execute({
        text: `
          UPDATE referral_edge
          SET
            state = state_before_rejection,
            rejected_reason = NULL,
            state_before_rejection = NULL
          WHERE referrer_id = $1
            AND state = 'rejected'
            AND rejected_reason = 'referrer_disqualified'
            AND state_before_rejection IS NOT NULL
        `,
        values: [subscriberId],
      });
      const restoredEntries = await database.execute({
        text: `
          UPDATE giveaway_entry
          SET voided_at = NULL, voided_by_disqualification_flag_id = NULL
          WHERE subscriber_id = $1
            AND voided_by_disqualification_flag_id = $2
        `,
        values: [subscriberId, flagId],
      });
      return { restoredEdges, restoredEntries };
    },
  };
}
