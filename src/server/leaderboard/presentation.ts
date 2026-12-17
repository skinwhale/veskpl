import { leaderboardCopy as englishCopy } from '../../copy/leaderboard.ts';
import { snapshotAgeSeconds } from '../../islands/leaderboard.ts';
import { pageCopy } from '../languages/copy.ts';
import { formatLanguageDate } from '../languages/locale.ts';
import type { PageLanguage } from '../languages/routes.ts';
import type { LeaderboardSnapshot } from './snapshot.ts';

export function localizedLeaderboard(
  snapshot: LeaderboardSnapshot,
  context: PageLanguage,
  now: Date,
) {
  const { leaderboardCopy: copy } = pageCopy(context, 'leaderboard', {
    leaderboardCopy: englishCopy,
  });
  const number = new Intl.NumberFormat(context.language);
  const timestamp = formatLanguageDate(context.language, snapshot.asOf, {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    timeZoneName: 'short',
    year: 'numeric',
  });
  return {
    rankLabel: copy.rankLabel,
    timestamp,
    taken: `${copy.snapshotAsOf} ${timestamp}`,
    age: copy.snapshotAge(snapshotAgeSeconds(snapshot.asOf, now)),
    rows: snapshot.entries.map((entry) => ({
      rank: number.format(entry.rank),
      handle: copy.handle(entry.displayHandle),
      count: number.format(entry.confirmedReferrals),
      countLabel: copy.confirmedReferralsLabel(entry.confirmedReferrals),
    })),
  };
}
