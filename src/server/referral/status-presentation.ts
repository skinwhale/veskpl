import type { PageLanguage } from '../languages/routes.ts';
import { pageCopy } from '../languages/copy.ts';
import { memberStatusCopy as englishMemberStatusCopy } from '../../copy/member-status.ts';
import type { ReferralStatus } from './status.ts';

/** Shared display values for the member page and transactional referral mail. */
export function presentReferralStatus(
  status: ReferralStatus,
  pageLanguage?: PageLanguage,
) {
  const { memberStatusCopy } = pageCopy(pageLanguage, 'member-status', {
    memberStatusCopy: englishMemberStatusCopy,
  });
  const language = pageLanguage?.language;
  const number = (value: number) =>
    language === undefined || language === 'en'
      ? String(value)
      : new Intl.NumberFormat(language).format(value);
  const values = {
    subscriberStatus:
      memberStatusCopy.authenticated.statusValues[status.subscriberStatus],
    confirmedReferrals: number(status.confirmedReferrals),
    ownRank:
      status.ownRank === null
        ? memberStatusCopy.authenticated.rankUnavailable
        : number(status.ownRank),
    giveawayEntries: number(status.giveawayEntries),
  };
  return {
    values,
    // Each field keeps its key so /me can place it on its own card; the email
    // surfaces print label and value only.
    fields: [
      {
        key: 'subscriberStatus' as const,
        label: memberStatusCopy.authenticated.status,
        value: values.subscriberStatus,
        tabular: false,
      },
      {
        key: 'confirmedReferrals' as const,
        label: memberStatusCopy.authenticated.confirmedReferrals,
        value: values.confirmedReferrals,
        tabular: true,
      },
      {
        key: 'ownRank' as const,
        label: memberStatusCopy.authenticated.rank,
        value: values.ownRank,
        tabular: true,
      },
      {
        key: 'giveawayEntries' as const,
        label: memberStatusCopy.authenticated.entries,
        value: values.giveawayEntries,
        tabular: true,
      },
    ],
    referralLink: status.referralLink,
  };
}
