import { partnerDashboardCopy } from '../../copy/partner-dashboard.ts';
import { verificationCopy } from '../../copy/verification.ts';
import { formatSnapshotTimestamp } from '../../islands/leaderboard.ts';
import { pageCopy } from '../languages/copy.ts';
import { formatLanguageDate } from '../languages/locale.ts';
import type { PageLanguage } from '../languages/routes.ts';
import type { PartnerDashboardRow } from '../db/partner-dashboard.ts';
import {
  earlyAccess,
  ladderPresentationFor,
  ladderProgress,
} from '../referral/ladder-presentation.ts';
import { partnerWelcomeDiscount } from '../referral/partner-perks.ts';
import { siteOrigin } from '../seo.ts';

import type { DashboardRecoveryOutcome } from './dashboard-recovery.ts';

export function presentPartnerDashboard(
  row: PartnerDashboardRow,
  referralEnabled: boolean,
  context?: PageLanguage,
) {
  const copy = pageCopy(context, 'partner-dashboard', {
    partnerDashboardCopy,
  }).partnerDashboardCopy;
  const survey = pageCopy(context, 'verification', { verificationCopy })
    .verificationCopy.survey;
  const ladder = ladderPresentationFor(context);
  const count = (value: number) =>
    context === undefined || context.language === 'en'
      ? copy.count(value)
      : new Intl.NumberFormat(context.language).format(value);
  const activeLink = row.status === 'active' && row.active_code;
  return {
    link: new URL(`/r/${row.code}`, siteOrigin).href,
    linkNotice: activeLink
      ? null
      : row.status === 'paused'
        ? copy.sharing.paused
        : copy.sharing.inactive,
    counts: [
      { label: copy.stats.confirmed, count: count(row.confirmed) },
      { label: copy.stats.pending, count: count(row.pending) },
      { label: copy.stats.voided, count: count(row.voided) },
    ],
    categories: survey.categoryOptions.map(({ label, value }) => ({
      label,
      count: count(row.categories[value] ?? 0),
    })),
    rewards: referralEnabled
      ? {
          ladder: ladderProgress(row.confirmed, ladder),
          wave: earlyAccess(
            {
              accessWindow: row.access_window,
              verificationOrderWindow: row.verification_order_window,
              confirmedReferrals: row.confirmed,
              partnerWaveReason: activeLink
                ? 'active_partner'
                : row.partner_referral
                  ? 'partner_referral'
                  : undefined,
            },
            ladder,
          ),
          welcome: activeLink
            ? copy.rewards.welcome(
                partnerWelcomeDiscount(row.confirmed, row.partner_type),
              )
            : null,
        }
      : null,
  };
}

/**
 * The partner leaderboard's snapshot time as people read it, in the public
 * leaderboard's own format, "Nov 24, 2026, 08:00 AM UTC" (E11.7-15, D-074).
 * The page keeps the ISO-8601 value in its <time datetime>.
 */
export function presentSnapshotTime(
  asOf: string,
  context?: PageLanguage,
): string {
  return context === undefined || context.language === 'en'
    ? formatSnapshotTimestamp(asOf)
    : formatLanguageDate(context.language, asOf, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
}

export function presentDashboardRecovery(
  outcome: DashboardRecoveryOutcome | null,
  copy = partnerDashboardCopy,
) {
  switch (outcome) {
    case null:
      return { status: 200, form: true, line: copy.recovery.line };
    case 'accepted':
      return { status: 200, form: false, line: copy.recovery.accepted };
    case 'paused':
      return { status: 503, form: false, line: copy.paused };
    case 'challenge_failed':
      return { status: 400, form: true, line: copy.recovery.challenge };
    case 'invalid_email':
      return { status: 400, form: true, line: copy.recovery.invalid };
    case 'rate_limited':
      return { status: 429, form: false, line: copy.recovery.limited };
    case 'unavailable':
      return { status: 503, form: false, line: copy.recovery.unavailable };
  }
}
