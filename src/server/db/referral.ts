import {
  confirmedReferralCredit,
  isVerifiedMember,
} from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

export interface ReferralEdgeForConfirmation {
  readonly id: string;
  readonly referrer_id: string;
  readonly partner_id: string | null;
}

export interface ReferralSubscriber {
  readonly confirmed_referrals: number;
  readonly referral_code: string | null;
  readonly status: string;
}

export interface ReferralRepository {
  assignReferralCode(subscriberId: string, code: string): Promise<number>;
  assignReferrer(referredId: string, referrerId: string): Promise<number>;
  confirmEdge(referredId: string, now: Date): Promise<number>;
  countConfirmedEdges(referrerId: string): Promise<number>;
  findCode(subscriberId: string): Promise<string | null>;
  findGiveawayEntryTotal(subscriberId: string): Promise<number>;
  findOwnReferralRank(subscriberId: string): Promise<number | null>;
  findEdgeForConfirmation(
    referredId: string,
  ): Promise<ReferralEdgeForConfirmation | null>;
  findSubscriber(subscriberId: string): Promise<ReferralSubscriber | null>;
  findSubscriberIdsForCounterRepair(limit: number): Promise<readonly string[]>;
  findStrandedVerifiedReferralIds(limit: number): Promise<readonly string[]>;
  insertAttributedEdge(
    id: string,
    referrerId: string,
    referredId: string,
    signupConfirmedCount: number,
    partnerId: string | null,
    method?: 'link' | 'code',
  ): Promise<number>;
  lockSubscriber(subscriberId: string): Promise<ReferralSubscriber | null>;
  recomputeReferralCounter(subscriberId: string): Promise<boolean>;
}

export function createReferralRepository(
  database: DatabaseConnection,
): ReferralRepository {
  return {
    async assignReferralCode(subscriberId, code) {
      return database.execute({
        text: `
          UPDATE subscriber
          SET referral_code = $2, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
            AND status = 'verified'
            AND referral_code IS NULL
        `,
        values: [subscriberId, code],
      });
    },

    async assignReferrer(referredId, referrerId) {
      return database.execute({
        text: `
          UPDATE subscriber
          SET referred_by_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 AND referred_by_id IS NULL
        `,
        values: [referredId, referrerId],
      });
    },

    async confirmEdge(referredId, now) {
      return database.execute({
        text: `
          UPDATE referral_edge
          SET state = 'confirmed', confirmed_at = $2
          WHERE referred_id = $1 AND state = 'attributed'
        `,
        values: [referredId, now],
      });
    },

    async countConfirmedEdges(referrerId) {
      const row = await database.readOne<{ count: string }>({
        text: `
          SELECT COUNT(*)::text AS count
          FROM referral_edge e LEFT JOIN subscriber friend ON friend.id = e.referred_id
          WHERE e.referrer_id = $1 AND ${confirmedReferralCredit('e', 'friend')}
        `,
        values: [referrerId],
      });
      return Number(row?.count ?? '0');
    },

    async findCode(subscriberId) {
      const row = await database.readOne<{ referral_code: string | null }>({
        text: 'SELECT referral_code FROM subscriber WHERE id = $1',
        values: [subscriberId],
      });
      return row?.referral_code ?? null;
    },

    async findGiveawayEntryTotal(subscriberId) {
      const row = await database.readOne<{ total: string }>({
        text: `
          SELECT COALESCE(SUM(entries), 0)::text AS total
          FROM giveaway_entry
          WHERE subscriber_id = $1 AND voided_at IS NULL
        `,
        values: [subscriberId],
      });
      return Number(row?.total ?? '0');
    },

    async findOwnReferralRank(subscriberId) {
      const row = await database.readOne<{ rank: number }>({
        text: `
          WITH eligible AS (
            SELECT
              subscriber.id,
              subscriber.confirmed_referrals,
              subscriber.verified_at
            FROM subscriber
            WHERE ${isVerifiedMember('subscriber')}
              AND NOT EXISTS (
                SELECT 1
                FROM fraud_flag
                WHERE fraud_flag.subscriber_id = subscriber.id
                  AND fraud_flag.state <> 'dismissed'
              )
          ), ranked AS (
            SELECT
              id,
              (ROW_NUMBER() OVER (
                ORDER BY confirmed_referrals DESC, verified_at ASC NULLS LAST, id ASC
              ))::integer AS rank
            FROM eligible
          )
          SELECT rank
          FROM ranked
          WHERE id = $1
        `,
        values: [subscriberId],
      });
      return row?.rank ?? null;
    },

    async findEdgeForConfirmation(referredId) {
      return database.readOne<ReferralEdgeForConfirmation>({
        text: `
          SELECT edge.id, edge.referrer_id, edge.partner_id
          FROM referral_edge edge
          JOIN subscriber referred ON referred.id = edge.referred_id
          WHERE edge.referred_id = $1
            AND edge.referrer_id IS NOT NULL AND edge.state = 'attributed'
            AND ${isVerifiedMember('referred')}
        `,
        values: [referredId],
      });
    },

    async findSubscriber(subscriberId) {
      return database.readOne<ReferralSubscriber>({
        text: `
          SELECT status, referral_code, confirmed_referrals
          FROM subscriber
          WHERE id = $1
        `,
        values: [subscriberId],
      });
    },

    async findSubscriberIdsForCounterRepair(limit) {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError('A counter repair limit must be positive.');
      }
      const rows = await database.list<{ id: string }>(
        {
          text: `
            SELECT id
            FROM subscriber
            WHERE ${isVerifiedMember('subscriber')}
            ORDER BY id
            FOR UPDATE SKIP LOCKED
          `,
        },
        limit,
      );
      return rows.map((row) => row.id);
    },

    async findStrandedVerifiedReferralIds(limit) {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError(
          'A referral reconciliation limit must be positive.',
        );
      }
      const rows = await database.list<{ referred_id: string }>(
        {
          text: `
            SELECT edge.referred_id
            FROM referral_edge edge
            JOIN subscriber referred ON referred.id = edge.referred_id
            WHERE edge.state = 'attributed'
              AND ${isVerifiedMember('referred')}
            ORDER BY edge.created_at, edge.id
          `,
        },
        limit,
      );
      return rows.map((row) => row.referred_id);
    },

    async insertAttributedEdge(
      id,
      referrerId,
      referredId,
      signupConfirmedCount,
      partnerId,
      method = 'link',
    ) {
      return database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state,
            signup_confirmed_count, partner_id, attribution_method
          )
          VALUES ($1, $2, $3, 'attributed', $4, $5, $6)
          ON CONFLICT (referred_id) DO NOTHING
        `,
        values: [
          id,
          referrerId,
          referredId,
          signupConfirmedCount,
          partnerId,
          method,
        ],
      });
    },

    async lockSubscriber(subscriberId) {
      return database.readOne<ReferralSubscriber>({
        text: `
          SELECT status, referral_code, confirmed_referrals
          FROM subscriber
          WHERE id = $1
          FOR UPDATE
        `,
        values: [subscriberId],
      });
    },

    async recomputeReferralCounter(subscriberId) {
      const confirmedReferrals = await this.countConfirmedEdges(subscriberId);
      const corrected = await database.execute({
        text: `
          UPDATE subscriber
          SET confirmed_referrals = $2, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
            AND confirmed_referrals IS DISTINCT FROM $2
        `,
        values: [subscriberId, confirmedReferrals],
      });
      return corrected === 1;
    },
  };
}

/** Recount each affected referrer while the member's eligibility changes. */
export async function recomputeReferrersOf(
  database: DatabaseConnection,
  memberId: string,
) {
  const batchSize = 100;
  let after: string | null = null;
  const repository = createReferralRepository(database);
  for (;;) {
    const referrers: readonly { referrer_id: string }[] = await database.list<{
      referrer_id: string;
    }>(
      {
        text: `SELECT DISTINCT referrer_id FROM referral_edge
        WHERE referred_id=$1 AND referrer_id IS NOT NULL
          AND state='confirmed' AND voided_at IS NULL
          AND ($2::uuid IS NULL OR referrer_id > $2)
        ORDER BY referrer_id`,
        values: [memberId, after],
      },
      batchSize,
    );
    for (const { referrer_id } of referrers) {
      await repository.lockSubscriber(referrer_id);
      await repository.recomputeReferralCounter(referrer_id);
    }
    if (referrers.length < batchSize) break;
    after = referrers.at(-1)!.referrer_id;
  }
}
