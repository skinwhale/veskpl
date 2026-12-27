import { partnerDashboardCopy } from '../../copy/partner-dashboard.ts';
import { formatSnapshotTimestamp } from '../../islands/leaderboard.ts';
import type { PartnerDashboardRow } from '../db/partner-dashboard.ts';
import { siteOrigin } from '../seo.ts';

export function presentPartnerDashboard(row: PartnerDashboardRow) {
  const copy = partnerDashboardCopy;
  const activeLink = row.status === 'active' && row.active_code;
  return {
    link: new URL(`/r/${row.code}`, siteOrigin).href,
    linkNotice: activeLink
      ? null
      : row.status === 'paused'
        ? copy.sharing.paused
        : copy.sharing.inactive,
    counts: [
      { label: copy.stats.confirmed, count: copy.count(row.confirmed) },
      { label: copy.stats.pending, count: copy.count(row.pending) },
      { label: copy.stats.voided, count: copy.count(row.voided) },
    ],
  };
}

/**
 * The partner leaderboard's snapshot time as people read it, in the public
 * leaderboard's own format, "Nov 24, 2026, 08:00 AM UTC" (E11.7-15, D-074).
 * The page keeps the ISO-8601 value in its <time datetime>.
 */
export function presentSnapshotTime(asOf: string): string {
  return formatSnapshotTimestamp(asOf);
}
