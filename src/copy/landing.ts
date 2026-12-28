import type { RulesRevision } from '../server/giveaway/rules.ts';

import { joinCopy } from './join.ts';
import { layoutCopy } from './layout.ts';
import { memberStatusCopy } from './member-status.ts';
import { STEAM_API_KEY_WARNING, VERIFY_EXACT_URL } from './security.ts';
import { verificationCopy } from './verification.ts';

export const landingCopy = {
  meta: {
    title: 'Velskins CS2 marketplace waitlist', // BG §2.4, §5.3
    description:
      'Join the waitlist for Velskins, a peer-to-peer CS2 skins marketplace.',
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
  // design spec §4.4 (mock-up 03, E5-04): the heading, the subline and three
  // static step cards; step 03 names only what is switched on (founder
  // decision 2026-12-27 item 2).
  joining: {
    heading: 'How joining works', // design spec §4.4
    // FOUNDER-INPUT P-028: source BG §9.2; shown while `giveaway.open` is on.
    subline: 'Join the waitlist for launch updates and the community draw.',
    // FOUNDER-INPUT P-028: source BG §9.2; shown while `giveaway.open` is off.
    sublineWithoutGiveaway: 'Join the waitlist for launch updates.',
    steps: {
      // design spec §4.4 (BP §8.4, TD §17)
      steam: {
        title: 'Sign in with Steam',
        line: 'Your skins stay in your inventory.',
      },
      email: {
        title: 'Verify your e-mail', // design spec §4.4 (BP §8.4)
        // FOUNDER-INPUT P-028: source PL-OQ-12, joining flow.
        line: 'After you sign in, enter your e-mail address and confirm it from the e-mail we send.',
      },
      // design spec §4.4 (BP §8.4); the parts are its own words.
      claim: {
        // `giveaway.open` and `referral.enabled` on
        both: {
          title: 'Get your giveaway entry and referral link',
          line: 'Claim your entry to Giveaway 1 and your referral link.',
        },
        // only `giveaway.open` on
        giveaway: {
          title: 'Get your giveaway entry',
          line: 'Claim your entry to Giveaway 1.',
        },
        // only `referral.enabled` on
        referral: {
          title: 'Get your referral link',
          line: 'Claim your referral link.',
        },
      },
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
    freeEntry: 'No purchase necessary',
    age: '18 and over',
    rulesLink: 'Read the giveaway rules',
    verifiedOnly: 'A referral counts once your friend confirms their email.',
    leaderboardLink: 'See the leaderboard',
  },
  // The FAQ (E5-12, design spec §4.12): seven questions in the spec's order,
  // each answer with its source.
  faq: {
    heading: 'Questions before you join',
    // Shown with the `contact.email` setting, and hidden while it is empty.
    line: "Can't find your answer? Email us. We read every message.",
    emailAction: 'Email support',
    questions: {
      verification: 'How are trades verified without API keys?',
      protection: "What happens during Steam's 7-day Trade Protection?",
      fees: 'What are the seller and buyer fees?',
      earlyPayout: 'Can verified sellers get paid early?',
      nonGambling: 'Why is Velskins strictly non-gambling?',
      campaigns: 'Giveaways or referral competition: what differs?',
      launch: 'When does Velskins launch?',
    },
    answers: {
      // Source: BP §4.2 (steps 6 to 8), BG §6.8 ("We never ask for your Steam API key").
      verification:
        'Velskins checks every completed trade on Steam automatically before any funds are released. We never ask for your Steam API key.',
      // Source: BP §4.2 (steps 7 and 8).
      protection:
        "The seller's funds are held while Steam's 7-day Trade Protection window runs. When it closes, the sale is final and the funds go to the seller's withdrawable balance.",
      // Source: BP §5; the rates are the `fees.*` settings, targets until OQ-04.
      fees: (seller: string, buyer: string, withdrawal: string) =>
        `Our targets are a ${seller} seller fee, a ${buyer} buyer fee and ${withdrawal} on withdrawals. Deposit fees are passed on at cost. The final rates are set before launch.`,
      // Source: BP §4.7 (marketing wording quoted; no figures, never "instant").
      earlyPayout:
        "At launch, identity-verified sellers can take part of a sale's value once Steam has verified the trade, and the rest when Trade Protection ends. A fee applies to the amount paid early. Your early payout limit grows with every sale.",
      // Source: BP §1 (buyers and sellers trade directly between their own
      // Steam accounts; "No gambling, ever"), BG §8 (non-gambling partners only).
      nonGambling:
        'Velskins is a marketplace for CS2 skins, and nothing else: buyers and sellers trade directly between their own Steam accounts. No gambling, ever: there are no games of chance, and we partner only with creators who do not promote gambling.',
      // Source: BP §8.4 (giveaway entries; the competition ranks net fee revenue from referred users after launch).
      campaigns:
        'A giveaway is a prize draw, with entries for the actions its rules list. The referral competition is separate: it ranks people by the net fee revenue their referred users generate after launch. Each runs under its own rules.',
      // Source: BP §1 (launch); the month is the `launch.month` setting.
      launch: (month: string) =>
        `The public launch is in ${month}. Join the waitlist and we'll email you when the store opens.`,
    },
  },
  // design spec §4.3 (mock-up 02, E5-03): the three trust statements.
  trust: {
    apiKey: STEAM_API_KEY_WARNING, // copy rules §3 (trust strip), BG §6.8
    verifyUrl: VERIFY_EXACT_URL, // copy rules §3, BG §2.5
    // PL-OQ-12 a (answered 2026-12-20): BG §9-style, without BG §4.4's words.
    noGambling: 'No gambling, ever.',
    noGamblingMore: 'No gambling sponsors, partners or features.',
  },
  // design spec §4.5 (mock-up 04, E5-05): six cards, each claim with its
  // source. Fee figures come from `fees.*` and are targets until OQ-04.
  traders: {
    heading: 'Built for traders who sell', // design spec §4.5
    subline: 'What selling on Velskins is built to do, from listing to payout.', // design spec §4.5 (copy layer)
    cards: {
      // Source: BP §5 (seller 1.8% target, buyer 0%, withdrawal 0.5% target), OQ-04.
      fees: {
        title: (seller: string, buyer: string) =>
          `${seller} to sell, ${buyer} to buy`,
        body: (withdrawal: string) =>
          `Bank withdrawals at ${withdrawal}. ${layoutCopy.feeTargetNote}`,
        chip: 'Target', // design spec §4.5, PL-OQ-12 b (neutral chip)
      },
      // Source: BP §4.2 (trade flow, seller messaging).
      inventory: {
        title: 'Your skin stays in your inventory',
        body: 'It stays in your Steam inventory until it sells. Then the item moves directly between the two Steam accounts.',
      },
      // Source: BP §4.2 step 6, TD §8 (trade verification).
      verified: {
        title: 'Every trade verified on Steam',
        body: 'Velskins confirms the completed trade on Steam before your funds are released.',
        chip: 'Verified', // design spec §4.5, BG §6.1 rule 4 (teal: verified)
      },
      // Source: BP §6.2 (primary and secondary payout routes); PL-OQ-12 f.
      payouts: {
        title: 'Two independent payout routes',
        body: 'A primary and a secondary payout provider, so a withdrawal has a second route if one has issues. Payout times will be published from launch.',
      },
      // Source: BP §4.7 (early payouts, marketing wording); BG §4.4.
      early: {
        title: 'Early payouts for identity-verified sellers',
        body: "Receive part of a sale's value once the trade is verified. Your early payout limit grows with every sale.",
      },
      // Source: BG §6.8 (API key), BG §4.4 and PL-OQ-12 a (gambling).
      noApiKey: {
        title: 'No API key, no gambling, ever',
        body: `${STEAM_API_KEY_WARNING} No gambling sponsors, partners or features.`,
      },
    },
  },
  // design spec §4.8 (mock-up 07, E5-08): the member's referral link. No
  // commission wording: only approved partners earn commission (OQ-14,
  // answered 2026-12-27).
  referrals: {
    heading: 'Referral program and Giveaway 2', // design spec §4.8
    // design spec §4.8; BP §8.4, PL-OQ-12 d, OQ-17
    subline: 'Referrals made now stay attributed after launch.',
    title: 'Your personal referral link', // design spec §4.8
    linkLabel: joinCopy.referralLink,
    signedOut: 'Sign in with Steam to get your link', // design spec §4.8
    notVerified: 'Verify your e-mail to get your link', // design spec §4.8
    signIn: layoutCopy.signInLabel, // design spec §4.8 ("the Steam button")
    code: 'Your code', // design spec §4.8 (the verified state shows the code)
    completed: memberStatusCopy.completedReferrals, // design spec §4.8, §5
    // design spec §4.8; BP §8.4, PL-OQ-12 b and d (neutral outline chip)
    attributed: 'Attributed after launch',
  },
  // design spec §4.8: BP §8.4's Giveaway 2 is the referral competition's draw
  // for the drawn places (PL-OQ-08, answered 2026-12-20). The item and the
  // entry unit come from `campaign.competition`.
  giveaway2: {
    title: 'The referral draw', // design spec §4.8
    // design spec §4.8; BP §8.4, PL-OQ-12 g (net fee revenue), OQ-15 (USD)
    entry: (unit: string) =>
      `Every ${unit} of net fee revenue your referred users generate = 1 entry.`,
    // design spec §4.8; PL-OQ-08 (the places the prizes setting draws)
    drawn: (from: string, to: string) =>
      `${from} to ${to} place are drawn at random.`,
    // design spec §4.8; TD §15 (meters are computed on the main platform)
    meter: 'The meter starts at launch.',
  },
  // design spec §4.9 (mock-up 08, E5-09): the referral competition. Every
  // figure, place and prize comes from `campaign.competition`; the table's
  // own wording is the leaderboard's (src/copy/leaderboard.ts).
  competition: {
    heading: 'Referral competition', // design spec §4.9; PL-OQ-07
    // design spec §4.9; BP §8.4, PL-OQ-08 ($19,600 pool), OQ-15 (USD)
    subline: (topN: number, pool: string) =>
      `Top ${topN} referrers share ${pool} in prizes.`,
    // The distinction line, always shown (design spec §4.9; BP §8.4,
    // PL-OQ-08: start, end and one prize per referrer).
    distinction: {
      joining: 'Joining the waitlist does not enter you in the competition.',
      // PL-OQ-08: 1st place is ranked by net fee revenue (PL-OQ-12 g).
      ranked: (place: string) =>
        `${place} place goes to the referrer whose referred users generate the most net fee revenue.`,
      // PL-OQ-08: 2nd to 10th place are drawn; the entry unit is
      // `campaign.competition.entryUnitMinor`.
      drawn: (from: string, to: string, unit: string | null) =>
        unit === null
          ? `${from} to ${to} place are drawn.`
          : `${from} to ${to} place are drawn: every ${unit} of net fee revenue gives 1 entry.`,
      started:
        "The competition has started: friends you refer now count. Their net fee revenue is counted from launch, and the competition ends when it reaches the prizes' value.",
      onePrize: 'One prize per person.', // PL-OQ-08
    },
    // The prize ladder (design spec §4.9; BP §8.4, PL-OQ-08).
    ladder: {
      place: (place: string) => `${place} place`, // design spec §4.9
      // PL-OQ-08: the item values are approximate ("about $10,000").
      value: (value: string) => `About ${value}`,
      drawn: 'Drawn', // design spec §4.9 (the tag on drawn places)
      // design spec §4.9: "4th–10th: $300 on-site balance each, drawn"
      balance: (
        places: string,
        value: string | null,
        each: boolean,
        drawn: boolean,
      ) =>
        `${places}: ${value === null ? '' : `${value} `}on-site balance${each ? ' each' : ''}${drawn ? ', drawn' : ''}`,
      // design spec §4.9; BP §8.4, PL-OQ-08 (on-site balance)
      balanceNote: 'On-site balance buys items. It cannot be withdrawn.',
      empty: 'Prizes are announced with the rules.', // design spec §4.9
    },
    // design spec §4.9; BP §8.4 (`campaign.competition.prizeHoldDays`, OQ-03)
    footer: (holdDays: number) =>
      `${holdDays}-day hold on prizes. Winners must pass identity verification.`,
  },
  // design spec §6: the CopyLink island, one wording with /verify's button.
  copyLink: {
    copy: verificationCopy.referral.copy,
    copied: verificationCopy.referral.copied,
    failed: verificationCopy.referral.copyFailed,
  },
  // design spec §4.10 (mock-up 09, E5-10): the partner program's two cards.
  partners: {
    heading: 'Partner program', // design spec §4.10
    subline: 'For creators, communities and bulk vendors.', // design spec §4.10
    creator: {
      title: 'Creator and community partners', // design spec §4.10
      // Source: BP §8.5, BG §8 (20% of the seller fee, for life; non-gambling
      // partners only). The share comes from `partners.commissionBps`.
      body: (commission: string) =>
        `Earn ${commission} of the seller fee generated by your referred users, for life. Non-gambling partners only.`,
      action: 'Apply as partner', // design spec §4.10
      href: '/partners/apply?kind=creator', // design spec §4.10
    },
    vendor: {
      title: 'Bulk vendors', // design spec §4.10
      // Source: BP §8.1, BG §5.1 (vendor offer). Planned for launch, not live;
      // no figure, and the founding vendor rate is never advertised (BG §5.1).
      body: 'At launch: early payouts once Steam verifies a trade, automatic delisting when an item sells elsewhere, and no API fee.',
      // Source: OQ-24 (answered 2026-12-27), BP §8.1. Compatible at launch;
      // no integration is built yet, so nothing says one works today.
      tools: 'Compatible at launch with MastersPanel, SkinDeck and CS2Dock.',
      action: 'Apply for vendor access', // design spec §4.10, BG §5.1
      href: '/partners/apply?kind=vendor', // design spec §4.10
    },
  },
  // design spec §4.11 (mock-up 10, E5-11): how a trade runs at launch.
  // Sources: BP §4.2, TD §7–§8, BG §9.9. The release wording is OQ-07's
  // answer (2026-12-27): no hour or date is promised for the release.
  trading: {
    heading: 'How trading works at launch', // design spec §4.11
    steps: [
      { key: 'pay', title: 'Buyer pays from on-site balance' }, // design spec §4.11, BP §4.2
      {
        key: 'offer',
        title: 'Seller is notified and sends the Steam trade offer', // design spec §4.11, BP §4.2
      },
      { key: 'verify', title: 'Velskins verifies the trade on Steam' }, // design spec §4.11, TD §7
      {
        key: 'protection',
        title: '7-day Trade Protection', // design spec §4.11, BP §4.2
        line: 'Steam protects every trade for 7 days.', // OQ-07 answer (2026-12-27)
      },
      {
        key: 'release',
        title: 'Automatic release', // design spec §4.11
        // OQ-07 answer (2026-12-27): after the protection, on Steam's
        // confirmation; no hour or date is named.
        line: 'Once Trade Protection has ended and Steam confirms the trade, Velskins releases the money.',
      },
    ],
    // design spec §4.11: illustrative status bars, each marked as an example.
    examples: {
      label: 'Example trade status', // design spec §4.11 ("marked as an example")
      pending: 'Example: Day 3 of 7 — pending Trade Protection', // design spec §4.11, in sentence case (copy rules)
      released: 'Example: verified and released', // design spec §4.11, in sentence case (copy rules)
    },
  },
  // design spec §4.13 (mock-up 12, E5-13): the closing call to action.
  close: {
    // BG tagline + BP §1, design spec §4.13; the month comes from `launch.month`.
    heading: (month: string) => `Know what you keep. Launching ${month}.`,
    // design spec §4.13 (PL-OQ-12 e): the compact JoinBlock's signed-out label.
    steam: 'Join the waitlist with Steam',
    // design spec §4.13, word for word (BG §6.8, PL-OQ-12 a).
    line: 'We will never ask for your Steam API key · No gambling, ever.',
  },
} as const;
