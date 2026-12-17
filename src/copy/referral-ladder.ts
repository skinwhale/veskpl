// The coupon ladder and early access in words (E11.7-04). Every figure is passed in
// from the referral configuration; no number is written here.

const referrals = (count: number) =>
  `${count} more confirmed ${count === 1 ? 'referral' : 'referrals'}`;

/** "21 and 39", "21, 39 and 57". */
const list = (values: readonly (number | string)[]) =>
  values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`;

const earlyAccessOpens = 'Early access opens on 12 September 2027.';

export const referralLadderCopy = {
  separator: ' · ',
  coupon: (number: number, percent: number) => `Coupon ${number}: ${percent}%`,
  couponName: (number: number) => `Coupon ${number}`,
  percent: (percent: number) => `${percent}%`,
  /** The next step raises the coupon the member already holds. */
  nextPercent: (remaining: number, percent: number) =>
    `${referrals(remaining)} to ${percent}%`,
  /** The next step unlocks a new coupon. */
  nextCoupon: (remaining: number, number: number, percent: number) =>
    `${referrals(remaining)} to Coupon ${number} at ${percent}%`,
  complete: 'The ladder is complete',
  /** ADR-012's messaging rule: what makes a coupon usable, and for how long. */
  held: (expiryYears: number) =>
    `Coupons become usable once one of your referred friends places their first order, and last ${expiryYears} years after launch.`,
  heldShort:
    'Usable once one of your referred friends places their first order.',
  heldState: 'Held',
  nextAt: (target: number) => `At ${target} confirmed referrals`,
  earlyAccessPill: 'Early access',
  // The compact early-access value on the member page's fact tile and in
  // emails: the configured early-access date with a short month, so each word
  // fits the tile at 360px (founder dates, 2026-12-12).
  afterHandover: '12 Sept 2027',
  earlyAccessOpens,
  partnerWelcome: {
    named: 'You joined through ',
    namedBenefits: (percent: number) =>
      `: early access and ${percent}% off your first order. ${earlyAccessOpens}`,
    retained: (percent: number) =>
      `Your partner referral gives you early access and ${percent}% off your first order. ${earlyAccessOpens}`,
  },
  waveOne: {
    firstMembers: (firstMembers: string) =>
      `You have early access as one of the first ${firstMembers} verified members.`,
    referrals: (threshold: number) =>
      `You have early access for reaching ${threshold} confirmed referrals.`,
    activePartner: 'You have early access as an active partner.',
    partnerReferral: 'You have early access through a partner referral.',
    other: 'You have early access.',
    notYet: (remaining: number) =>
      `${referrals(remaining)} to get early access.`,
  },
  landing: {
    /** Read by assistive technology; the drawn equation is aria-hidden. */
    sentence: (
      threshold: number,
      percent: number,
      qualifiesForWaveOne: boolean,
    ) =>
      !qualifiesForWaveOne
        ? `${threshold} confirmed referrals → a ${percent}% coupon`
        : `${threshold} confirmed referrals → early access and a ${percent}% coupon`,
    couponLabel: 'coupon',
    steps: (
      stepPercent: number,
      stepReferrals: number,
      maximumPercent: number,
    ) =>
      `Each coupon rises ${stepPercent}% every ${stepReferrals} more confirmed referrals, up to ${maximumPercent}%.`,
    moreCoupons: (numbers: readonly number[], unlocks: readonly number[]) =>
      `Coupon${numbers.length === 1 ? '' : 's'} ${list(numbers)} ${numbers.length === 1 ? 'starts' : 'start'} at ${list(unlocks)}.`,
    /** The card's own, shorter statement of ADR-012's condition. */
    condition: 'Coupons unlock after your referral places their first order.',
    /** The condition and the expiry, in the questions. */
    held: (expiryYears: number) =>
      `Coupons apply once a referred friend places a first order, for ${expiryYears} years after launch.`,
    waveOne: (threshold: number) =>
      `${threshold} confirmed referrals also get you early access.`,
  },
} as const;
