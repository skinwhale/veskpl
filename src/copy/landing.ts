import type { RulesRevision } from '../server/giveaway/rules.ts';

import { layoutCopy } from './layout.ts';
import { STEAM_API_KEY_WARNING, VERIFY_EXACT_URL } from './security.ts';

export const landingCopy = {
  meta: {
    title: 'Join the Valstara waitlist',
    description:
      'Join the waitlist for Valstara, a direct seller of digital goods.',
  },
  // design spec §4.2. The launch month comes from `launch.month` and the
  // seller fee from `fees.sellerFeeBps` (a target until OQ-04).
  hero: {
    // BP §1, design spec §4.2
    launchPill: (month: string) => `Launching ${month}`,
    marketPill: 'Peer-to-peer CS2 marketplace', // design spec §4.2
    heading: 'A CS2 marketplace that shows its numbers.', // BG §9.2 option A
    // BG §9.2 option A
    subline: (sellerFee: string, month: string) =>
      `${sellerFee} to sell. Payout times published. Launching ${month}.`,
    // design spec §4.2; subject to the claims audit (E10-03)
    sublineMore: 'Peer-to-peer trading built in Europe for people who sell.',
    join: layoutCopy.joinLabel, // design spec §4.2
    signIn: layoutCopy.signInLabel, // design spec §4.2
    verifyUrl: VERIFY_EXACT_URL, // copy rules §3, BG §2.5
    apiKey: STEAM_API_KEY_WARNING, // copy rules §3, BG §6.8
    // The line above the closing signup (2026-12-08): joining is free.
    note: 'Free to join. No credit card needed.',
  },
  // design spec §4.2: the receipt at the example price
  // (`comparison.defaultPriceMinor`), every figure from the comparison
  // engine, every fee a target until OQ-04 (copy rules §3).
  keepCard: {
    heading: 'What you keep',
    listAt: 'List at',
    sellerFee: (fee: string) => `Seller fee (${fee} target)`,
    net: 'Net proceeds',
    withdrawal: (fee: string) => `Bank withdrawal (${fee} target)`,
    landed: 'In your bank',
    targets: layoutCopy.feeTargetNote,
    // Shown only while `fees.buyerFeeBps` is 0 (BP §5).
    noBuyerFee: 'No buyer fee.',
  },
  // Design spec §4.6 and BG §7.5.
  comparison: {
    heading: 'What you keep',
    subline: 'Compare your net payout before you list.',
    price: 'Sale price',
    update: 'Compare',
    invalidPrice: (min: string, max: string) =>
      `Enter a whole price from ${min} to ${max}, or use a preset.`,
    velskins: 'Velskins',
    competitor: 'Marketplace to compare',
    listPrice: 'List price',
    sellerFee: (fee: string) => `Seller fee (${fee})`,
    sellerFeeTarget: (fee: string) => `Seller fee (${fee} target)`,
    net: 'Net sale proceeds',
    withdrawal: 'Withdrawal fee',
    withdrawalTarget: (fee: string) => `Withdrawal fee (${fee} target)`,
    conversion: 'Currency conversion',
    landed: 'Lands in your bank',
    feesChecked: (date: string) => `Fees checked ${date} · Source:`,
    ahead: (price: string, diff: string, name: string) =>
      `At ${price}, you keep ${diff} more on Velskins than on ${name}.`,
    behind: (price: string, diff: string, name: string) =>
      `At ${price}, ${name} pays out ${diff} more.`,
    // FOUNDER-INPUT P-025: approve or reword the equal-payout line.
    tie: (price: string, name: string) =>
      `At ${price}, you keep the same on Velskins as on ${name}.`,
    bestCase: 'Best-case figures for each marketplace.',
    targets: 'Velskins fees are targets until launch.',
  },
  countdown: {
    days: 'Days',
    hours: 'Hours',
    minutes: 'Minutes',
    seconds: 'Seconds',
    live: 'Velskins is live',
    launchingOn: (date: string) => `Launching on ${date}`,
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
    steps: ['Enter your email address', 'Confirm your email'],
    joinLine: 'Joining is free. No credit card and no password.',
    confirmLine: 'Follow the link in our email to confirm your place.',
    illustration: {
      join: 'Join',
      confirmSubject: 'Confirm your place',
      confirmSender: 'Valstara waitlist',
      confirm: 'Confirm',
    },
  },
  rewards: {
    heading: 'Rewards for members.',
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
    supportEmail: 'support@valstara.com',
    questions: {
      launch: 'When does Valstara open?',
      giveaway: 'How does the giveaway work?',
      cost: 'What does it cost to join?',
      email: 'What do you do with my email?',
      leave: 'Can I leave the waitlist?',
    },
    answers: {
      launch: (month: string) =>
        `The public launch is in ${month}. Join the waitlist and we'll email you when the store opens.`,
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
    launch: (month: string) =>
      `We open to everyone in ${month}. Join and we'll email you.`,
  },
} as const;
