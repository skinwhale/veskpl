import type { RulesRevision } from '../server/giveaway/rules.ts';

interface DiscountRange {
  readonly minimum: number;
  readonly maximum: number;
}

// "40–80%". The word joiner keeps the range on one line.
const percentRange = ({ minimum, maximum }: DiscountRange) =>
  `${minimum}–\u2060${maximum}%`;

export const landingCopy = {
  meta: {
    title: 'Join the Valstara waitlist',
    description:
      'Join the waitlist for Valstara, a direct seller of digital goods.',
  },
  // The centred hero (founder, 2026-12-03). The member limit comes from the
  // referral configuration through ladder-presentation.ts.
  hero: {
    headingWithoutOffers: 'Subscriptions and AI tools for less',
    // The line above both signup forms (2026-12-08): joining is free.
    note: 'Free to join. No credit card needed.',
    // The early-access line, in the landing page's banner above the header
    // (2026-12-08). While referral.enabled is off, the shorter line.
    earlyAccess: (members: string, referrals: number) =>
      `Early access for the first ${members} members, or anyone who gets ${referrals} ${referrals === 1 ? 'friend' : 'friends'} to join.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Early access for the first ${members} members.`,
  },
  form: {
    label: 'Email address',
    placeholder: 'you@example.com',
    submit: 'Join the waitlist',
  },
  paused: {
    heading: 'Signups are paused',
    body: "We're not taking new signups right now. Check back in a little while — the waitlist will reopen soon.",
  },
  how: {
    heading: 'Join in two steps.',
    headingLine: 'Then share your link to earn rewards.',
    // While referral.enabled is off.
    headingLineWithoutReferrals: 'Then watch for our email.',
    steps: [
      'Enter your email address',
      'Confirm your email',
      'Share your link',
    ],
    joinLine: 'Joining is free. No credit card and no password.',
    confirmLine: 'Follow the link in our email to confirm your place.',
    shareLine: (target: number, members: string) =>
      `Not in the first ${members}? Refer ${target} ${target === 1 ? 'friend who confirms' : 'friends who confirm'} and you get early access too.`,
    inboxHeading: 'Watch your inbox',
    inboxLine: 'We email you when early access opens.',
    illustration: {
      join: 'Join',
      confirmSubject: 'Confirm your place',
      confirmSender: 'Valstara waitlist',
      confirm: 'Confirm',
      progress: (count: number, target: number) =>
        `${count} of ${target} friends confirmed`,
      earlyAccessSubject: 'Early access is open',
    },
  },
  rewards: {
    heading: 'Rewards for members.',
    supporting: {
      referrals: (discount: DiscountRange) =>
        `Everyone gets ${percentRange(discount)} off retail prices. Refer friends to get even more.`,
      referralsWithoutOffers:
        'Refer friends to get early access and extra discounts.',
      giveaway: 'Early access and a giveaway.',
      access: 'Early access.',
    },
    accessHeading: 'Get early access',
    accessLine:
      'There are two ways to order before the public launch. You only need one.',
    accessLineAlone: 'Order before the public launch.',
    firstMembers: (members: string) => `Be one of the first ${members} members`,
    firstMembersLine: 'Join and confirm your email.',
    or: 'or',
    referralAccess: (count: number) =>
      count === 1 ? 'Refer 1 friend' : `Refer ${count} friends`,
    referralAccessLine: 'They join with your link and confirm their email.',
    couponHeading: (maximum: number) => `Up to ${maximum}% extra off`,
    couponLine:
      'Refer friends to earn coupons on top of our already discounted prices.',
    couponEquation: {
      price: 'Our discounted price',
      coupon: (maximum: number) => `Coupon, up to ${maximum}% off`,
      total: 'You pay even less',
    },
    // The member page's coupon chart.
    couponScale: 'Confirmed referrals',
    couponStep: (count: number, percent: string) =>
      `${percent} at ${count} confirmed referrals`,
    couponAt: (count: number) => `${count} referrals`,
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      `${rules.prizeCount} ${rules.prizeCount === 1 ? 'bundle' : 'bundles'} worth about €${rules.prizeApproxRetailValueEur.toLocaleString('en-US')} each`,
    draw: (date: string) => `Draw on ${date}`,
    legacyEntries:
      '1 entry when you verify, 1 more for each friend who verifies.',
    legacyOwnEntry: '1 entry when you verify.',
    // Draft wording, pending the P12 review assigned to E11.8-07.
    legacyOwnEntryCondition:
      'Members who joined under the 13+ policy also need a giveaway opt-in.',
    legacyFriendEntryCondition:
      'Friends who joined under the 13+ policy need a giveaway opt-in by confirmation.',
    optInEntry: 'Verify and tick the separate giveaway box to get 1 entry.',
    friendOptInRequired:
      'Get 1 more per friend who verifies and has opted in by confirmation.',
    friendOptInOptional:
      "Get 1 more per friend who verifies. Your friend's opt-in is optional.",
    freeEntry: 'No purchase necessary',
    age: '18 and over',
    rulesLink: 'Read the giveaway rules',
    verifiedOnly: 'A referral counts once your friend confirms their email.',
    leaderboardLink: 'See the leaderboard',
  },
  faq: {
    heading: 'Questions before you join',
    line: "Can't find your answer? Email us. We read every message.",
    emailAction: 'Email support',
    questions: {
      launch: 'When does Valstara open?',
      earlyAccess: 'Who gets early access?',
      coupons: 'How do the coupons work?',
      giveaway: 'How does the giveaway work?',
      cost: 'What does it cost to join?',
      email: 'What do you do with my email?',
      leave: 'Can I leave the waitlist?',
    },
    answers: {
      // The public-launch date comes from the configuration, through
      // landingFaq() in ladder-presentation.ts (D-090 Q1 A). No early-access
      // date is named.
      launch: (dates: { earlyAccess: string; publicLaunch: string }) =>
        `Early access opens on ${dates.earlyAccess}. The public launch is on ${dates.publicLaunch}. Join the waitlist and we'll email you when the store opens.`,
      // The wave-1 member limit and, while referral.enabled is on, the
      // referral threshold, from configuration.
      earlyAccess: (members: number) =>
        `The first ${members.toLocaleString('en-US')} members to join and confirm their email.`,
      earlyAccessReferrals: (threshold: number) =>
        `You can also get in by referring ${threshold} friends who confirm. You only need one of the two.`,
      // The first unlock; the ladder's own sentences follow it.
      couponsFirst: (threshold: number, percent: number) =>
        `${threshold} confirmed referrals earn Coupon 1: ${percent}% extra off.`,
      // The current rules revision's figures (ADR-026).
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} There are ${prizeCount} prizes, each a bundle of digital goods worth approximately €${valueEur.toLocaleString('en-US')}. No purchase necessary, 18 and over, one prize per person. See the giveaway rules.`,
      cost: 'Nothing. Joining the waitlist is free, and you do not need a credit card.',
      email:
        'We store it to run your waitlist place and send your verification link and launch updates. Our email providers process it to deliver those messages. Our privacy notice explains how we use and keep it.',
      leave: 'Yes. Every email we send carries a one-click unsubscribe.',
    },
  },
  // The closing signup. The note is the hero's; the launch date comes from
  // the launch configuration.
  final: {
    headingWithoutOffers: 'Join the Valstara waitlist',
    launch: (publicLaunch: string) =>
      `We open to everyone on ${publicLaunch}. Join and we'll email you.`,
  },
} as const;
