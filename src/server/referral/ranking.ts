import type { DatabasePool } from '../db/pool.ts';
import { createRankingRepository } from '../db/ranking.ts';

export const rankingBatchMaximum = 1_000;

export interface LeaderboardRankedCandidate {
  readonly confirmedReferrals: number;
  readonly rank: number;
  /** The stored Steam profile name (E4-03), or null while none is stored. */
  readonly steamPersona?: string | null;
  readonly subscriberId: string;
}

export interface RankingIntegrityService {
  leaderboardCandidates(
    limit: number,
  ): Promise<readonly LeaderboardRankedCandidate[]>;
}

function assertRankingLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > rankingBatchMaximum) {
    throw new RangeError(
      `A ranking limit must be between 1 and ${rankingBatchMaximum}.`,
    );
  }
}

export function createRankingIntegrityService(
  database: DatabasePool,
): RankingIntegrityService {
  const repository = createRankingRepository(database);

  return {
    async leaderboardCandidates(limit) {
      assertRankingLimit(limit);
      const candidates = await repository.listLeaderboardCandidates(limit);
      return candidates.map((candidate) => ({
        confirmedReferrals: candidate.score,
        rank: candidate.rank,
        steamPersona: candidate.steam_persona,
        subscriberId: candidate.subscriber_id,
      }));
    },
  };
}
