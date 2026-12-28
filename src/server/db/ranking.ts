import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

export interface RankedCandidateRow {
  readonly rank: number;
  readonly score: number;
  readonly steam_persona: string | null;
  readonly subscriber_id: string;
}

export interface RankingRepository {
  listLeaderboardCandidates(
    limit: number,
  ): Promise<readonly RankedCandidateRow[]>;
}

export function createRankingRepository(
  database: DatabaseConnection,
): RankingRepository {
  return {
    listLeaderboardCandidates(limit) {
      return database.list<RankedCandidateRow>(
        {
          text: `
            WITH eligible AS (
              SELECT
                subscriber.id,
                subscriber.confirmed_referrals AS score,
                subscriber.steam_persona,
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
                id::text AS subscriber_id,
                score,
                steam_persona,
                (ROW_NUMBER() OVER (
                  ORDER BY score DESC, verified_at ASC NULLS LAST, id ASC
                ))::integer AS rank
              FROM eligible
            )
            SELECT subscriber_id, score, steam_persona, rank
            FROM ranked
            ORDER BY rank
          `,
        },
        limit,
      );
    },
  };
}
