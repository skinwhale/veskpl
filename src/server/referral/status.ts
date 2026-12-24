import { getCampaignSettings } from '../settings/index.ts';

export interface ReferralStatus {
  readonly confirmedReferrals: number;
  readonly giveawayEntries: number;
  readonly ownRank: number | null;
  readonly referralLink: string;
  readonly subscriberStatus: 'verified';
}

export interface ReferralStatusDetails {
  readonly giveawayEntries: number;
  readonly ownRank: number | null;
}

/**
 * The member's own referral link: the landing page on the canonical host
 * (`site.canonicalHost`) with the code as `?ref=` (E4-05).
 */
export function referralLandingUrl(referralCode: string): string {
  const link = new URL(`https://${getCampaignSettings().site.canonicalHost}/`);
  link.searchParams.set('ref', referralCode);
  return link.toString();
}

/** The member's own referral status. */
export function computeReferralStatus(
  confirmedReferrals: number,
  referralCode: string,
  details: ReferralStatusDetails,
): ReferralStatus {
  return {
    confirmedReferrals,
    giveawayEntries: details.giveawayEntries,
    ownRank: details.ownRank,
    referralLink: referralLandingUrl(referralCode),
    subscriberStatus: 'verified',
  };
}
