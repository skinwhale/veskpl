import { pageCopy } from '../languages/copy.ts';
import { memberStatusCopy as englishMemberStatusCopy } from '../../copy/member-status.ts';
import { referralLadderCopy as englishReferralLadderCopy } from '../../copy/referral-ladder.ts';

import {
  earlyAccess,
  ladderPresentationConfiguration,
  ladderProgress,
  type LadderPresentationConfiguration,
} from './ladder-presentation.ts';
import type { ReferralStatus } from './status.ts';

/** Shared display values for the member page and transactional referral mail. */
export function presentReferralStatus(
  status: ReferralStatus,
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
) {
  const { referralLadderCopy } = pageCopy(
    configuration.pageLanguage,
    'referral-ladder',
    { referralLadderCopy: englishReferralLadderCopy },
  );
  const { memberStatusCopy } = pageCopy(
    configuration.pageLanguage,
    'member-status',
    { memberStatusCopy: englishMemberStatusCopy },
  );
  const language = configuration.pageLanguage?.language;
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
    accessWindow:
      status.accessWindow ?? memberStatusCopy.authenticated.wavePending,
    giveawayEntries: number(status.giveawayEntries),
  };
  const ladder = ladderProgress(status.confirmedReferrals, configuration);
  const access = earlyAccess(status, configuration);
  const earlyAccessValue = access.inWaveOne
    ? referralLadderCopy.afterHandover
    : memberStatusCopy.authenticated.earlyAccessNotYet;
  const accessWaveText = access.inWaveOne
    ? referralLadderCopy.earlyAccessPill
    : memberStatusCopy.authenticated.earlyAccessNotYet;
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
        key: 'earlyAccess' as const,
        label: memberStatusCopy.authenticated.earlyAccess,
        value: earlyAccessValue,
        tabular: false,
      },
      {
        key: 'accessWindow' as const,
        label: memberStatusCopy.authenticated.wave,
        value: values.accessWindow,
        tabular: false,
      },
      {
        key: 'giveawayEntries' as const,
        label: memberStatusCopy.authenticated.entries,
        value: values.giveawayEntries,
        tabular: true,
      },
    ],
    referralLink: status.referralLink,
    accessWaveText,
    earlyAccess: access,
    ladder,
    // Every coupon the count earns. Each is held: the main platform makes it
    // usable once one of the member's referred friends places a first order
    // (ADR-012), so each row carries that condition.
    coupons: ladder.coupons.map(({ number, percent }) => ({
      number,
      label: referralLadderCopy.couponName(number),
      percent: referralLadderCopy.percent(percent),
      state: referralLadderCopy.heldState,
      condition: referralLadderCopy.heldShort,
    })),
  };
}
