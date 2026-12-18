const referralLandingUrl = 'https://valstara.com/';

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

/** The member's own referral status. */
export function computeReferralStatus(
  confirmedReferrals: number,
  referralCode: string,
  details: ReferralStatusDetails,
): ReferralStatus {
  const referralLink = new URL(referralLandingUrl);
  referralLink.searchParams.set('ref', referralCode);

  return {
    confirmedReferrals,
    giveawayEntries: details.giveawayEntries,
    ownRank: details.ownRank,
    referralLink: referralLink.toString(),
    subscriberStatus: 'verified',
  };
}
