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
      'Join the waitlist for Valstara, a direct seller of digital goods backed by the Triple Guarantee.',
  },
  // The centred hero (founder, 2026-12-03). The member limit comes from the
  // referral configuration through ladder-presentation.ts; the discount range
  // and the "more products" figure come from landing-hero.json.
  hero: {
    heading: (discount: DiscountRange) =>
      `${discount.minimum}–${discount.maximum}% off subscriptions and AI tools`,
    // While landing.offers is off.
    headingWithoutOffers: 'Subscriptions and AI tools for less',
    // Each named provider must be a launch provider.
    leadProviders: ['ChatGPT', 'Netflix', 'Spotify'],
    // The no-break space here keeps the lines the same when the web font
    // swaps in.
    lead: (providers: readonly string[], more: number) =>
      `${providers.join(', ')} and ${more}+ more products below retail price, all\u00a0covered by our Triple Guarantee. We fix it, replace it, or refund you.`,
    // The line above both signup forms (2026-12-08): joining is free.
    note: 'Free to join. No credit card needed.',
    // The early-access line, in the landing page's banner above the header
    // (2026-12-08). While referral.enabled is off, the shorter line.
    earlyAccess: (members: string, referrals: number) =>
      `Early access for the first ${members} members, or anyone who gets ${referrals} ${referrals === 1 ? 'friend' : 'friends'} to join.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Early access for the first ${members} members.`,
    cards: {
      // "Netflix Premium (4K)". A plan that already ends in its service's
      // name is not repeated.
      name: (service: string, plan: string) => `${service} ${plan}`,
      terms: (shortest: number, longest: number) =>
        shortest === longest
          ? `${longest} ${longest === 1 ? 'month' : 'months'}`
          : `${shortest}–${longest} months`,
      discount: (percent: number) => `${percent}% off`,
      more: (count: number, discount: DiscountRange) =>
        `Over ${count} brands at ${percentRange(discount)} off retail prices`,
      moreWithoutOffers: (count: number) => `Over ${count} brands`,
      guarantee: 'Every order is covered by our Triple Guarantee.',
    },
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
  catalogue: {
    heading: 'What you can buy at launch.',
    body: 'AI tools, streaming, design apps and security, all from one seller.',
  },
  seller: {
    heading: 'You buy directly from us',
    supportingLine:
      "Marketplaces connect you with sellers you don't know. Here, Valstara is the seller. You pay us, we deliver your order, and if something goes wrong, we fix it.",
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
      // While landing.offers is off.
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
  trust: {
    heading: 'The Triple Guarantee.',
    // Where the page names the guarantee in a sentence, the name links here.
    name: 'Triple Guarantee',
    intro: 'Three promises on every order.',
    promises: [
      {
        numeral: 'I',
        title: 'Delivered within 24 hours.',
        line: 'We prepare every order by hand, Monday to Friday, and deliver it within 24 hours of purchase.',
      },
      {
        numeral: 'II',
        title: 'Your payment and data, protected.',
        line: '256-bit encryption throughout. PCI-compliant payment handling. We never sell your data.',
      },
      {
        numeral: 'III',
        title: 'Resolved, replaced, or refunded.',
        line: "If anything goes wrong at any point in your subscription period, we fix it. If we can't fix it, we replace it. If we can't replace it, we refund you. In that order, without argument.",
      },
    ],
    interfaces: [
      ['Order paid', 'Prepared by hand', 'Delivered within 24 hours'],
      [
        '256-bit encryption',
        'PCI-compliant payments',
        'Your data is never sold',
      ],
      ['Resolved', 'Replaced', 'Refunded'],
    ],
    // Read before each title by assistive technology; the drawn numeral is
    // aria-hidden.
    prefix: (numeral: string) => `${numeral}. `,
    link: 'Read the full guarantee',
  },
  // E11.9-11: the questions section. The left column holds the heading, its
  // line, the support action, the support card (the section's picture, with
  // P14's photograph above it once supplied) and two trust links; the right
  // column holds the questions, collapsed. The questions that state a reward
  // or the giveaway follow their flags, and every figure is filled from its
  // source by landingFaq() in ladder-presentation.ts.
  faq: {
    heading: 'Questions before you join',
    line: "Can't find your answer? Email us. We read every message.",
    emailAction: 'Email support',
    // P14: the alt text of the support photograph, used only once the
    // founder supplies it (src/content/support-photo.ts).
    photoAlt: 'The person who answers Valstara support',
    card: {
      title: 'Valstara support',
      // Recorded in docs/brand/copy-rules.md#claims-that-must-stay-true as
      // the one wording of the response time used on the site.
      responseTime:
        'We aim to reply within 24–48 hours; up to 7 days if it needs investigation.',
    },
    links: [
      { href: '/legit', label: 'Is Valstara legit? See the evidence' },
      { href: '/about', label: 'Who we are' },
    ],
    questions: {
      price: 'How can you sell below retail price?',
      company: 'Is Valstara a real company?',
      launch: 'When does Valstara open?',
      earlyAccess: 'Who gets early access?',
      coupons: 'How do the coupons work?',
      giveaway: 'How does the giveaway work?',
      cost: 'What does it cost to join?',
      email: 'What do you do with my email?',
      delivery: 'How fast is delivery after launch?',
      leave: 'Can I leave the waitlist?',
    },
    answers: {
      // Sourcing in the founder's approved words of 2026-12-04 (brand
      // guidelines §1.7), then the guarantee.
      price:
        "We buy from verified suppliers or acquire products directly. We won't always be the lowest price on the internet, but every order is covered by our Triple Guarantee: we fix it, replace it, or refund you.",
      // The legal line, then the About page's pointer to /legit.
      company: (legalLine: string) =>
        `Yes. ${legalLine} The company's registration details, and how to check us for yourself, are at valstara.com/legit.`,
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
      // The guarantee's first promise, word for word, then where it comes
      // from.
      delivery: (promise: string) =>
        `${promise} It is the first promise of the Triple Guarantee.`,
      leave: 'Yes. Every email we send carries a one-click unsubscribe.',
    },
  },
  // The closing signup. The note is the hero's; the launch date comes from
  // the launch configuration.
  final: {
    heading: (discount: DiscountRange) =>
      `Get ${percentRange(discount)} off retail prices when we open`,
    // While landing.offers is off.
    headingWithoutOffers: 'Join the Valstara waitlist',
    launch: (publicLaunch: string) =>
      `We open to everyone on ${publicLaunch}. Join and we'll email you.`,
  },
} as const;
