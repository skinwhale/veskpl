import { signupCopy } from './join.ts';

// E11.7-05: the partner programme's customer-visible copy. Partner-facing copy
// is sentence case, with no exclamation marks, and never uses the brief's
// banned words, which the forbidden-copy scan refuses (copy-rules.md).
export const partnersCopy = {
  programme: {
    eyebrow: 'Partner programme',
    cardHeading: 'Apply to be a partner',
    cardBody:
      'Tell us where you would share Velskins. The founder reviews every application by hand.',
    apply: 'Apply to the partner programme',
  },
  signup: {
    title: 'Link your Steam account',
    description: 'Link a Steam account to your Velskins partnership.',
    heading: 'Link your Steam account',
    line: 'Sign in with Steam to connect this account to your partnership.',
    limitedAccount:
      'If Steam sign-in asks you to confirm that you want to continue with a limited account, finish that step, then open this sign-up link again.',
    signIn: 'Sign in with Steam',
    invalidHeading: 'This sign-up link is unavailable',
    invalidLine:
      'Ask the founder for a new link if you still need to link your account.',
  },
  apply: {
    title: 'Apply to the partner programme',
    description:
      'Apply to promote the Velskins pre-launch campaign with your own link and code.',
    heading: 'Apply to the partner programme',
    line: 'Tell us how you would share Velskins. The founder reviews every application by hand.',
    noJavaScript:
      'Enable JavaScript to complete the security check and send your application.',
    summaryLink: 'Read about the partner programme',
    fields: {
      handles: 'Social media handles',
      handlesDescription: 'Enter your handle on each platform you use.',
      platforms: {
        x: 'X',
        youtube: 'YouTube',
        twitch: 'Twitch',
        kick: 'Kick',
        tiktok: 'TikTok',
        instagram: 'Instagram',
        discord: 'Discord',
        reddit: 'Reddit',
        other: 'Other',
      },
      promotionPlatforms: 'Platforms where you would promote Velskins',
      followerRange: 'Approximate follower count',
      followerPrompt: 'Choose a range',
      followerOptions: {
        under_5000: 'Less than 5,000',
        '5000_19999': '5,000–19,999',
        '20000_49999': '20,000–49,999',
        '50000_plus': '50,000 or more',
      },
      contactMethod: 'Preferred contact method',
      contact: {
        email: { method: 'E-mail', label: 'E-mail address' },
        discord: { method: 'Discord', label: 'Discord username' },
        whatsapp: {
          method: 'WhatsApp',
          label: 'WhatsApp number with country code',
        },
        telegram: { method: 'Telegram', label: 'Telegram username' },
      },
      note: 'Anything you would like to share (optional)',
      noGambling: 'I confirm that I do not promote gambling sites.',
      privacyLink: 'Read the privacy policy',
    },
    membership:
      'The founder reviews your application and replies through your chosen contact method. If you choose e-mail, confirm your address first.',
    submit: 'Send application',
    errors: {
      required: 'Complete this field.',
      too_long: 'This is longer than the form allows.',
      invalid: 'Check this field.',
      blocked_domain: signupCopy.blockedDomain,
    },
    refused: 'Check the marked fields and send your application again.',
    challengeFailed: "We couldn't confirm that request. Please try again.",
    rateLimited:
      'Too many applications from this connection. Please wait a few minutes and try again.',
    unavailable:
      "We can't take applications right now. Please try again in a few minutes.",
    paused:
      'Applications to the partner programme are paused. Please check back later.',
    pausedHeading: 'Applications are paused',
    accepted: {
      heading: 'Check your email',
      line: 'If this address can apply, we have sent it a confirmation link. Your application counts once you confirm it.',
    },
    received: {
      heading: 'Application received',
      line: 'The founder reviews your application and replies through your chosen contact method.',
    },
    confirm: {
      heading: 'Confirm your application',
      line: 'Confirm to send your application to the founder for review.',
      button: 'Confirm application',
    },
    confirmed: {
      heading: 'Application received',
      line: 'Thank you. The founder reviews every application by hand and replies by email.',
    },
    invalid: {
      heading: 'This link is not available',
      line: 'Apply again for a new confirmation link.',
      apply: 'Apply again',
    },
  },
  email: {
    confirm: {
      subject: 'Confirm your Velskins partner application',
      preheader: 'Confirm your email address to send your application.',
      firstLine: 'Confirm your Velskins partner application.',
      body: 'Use the link below to confirm your email address. The founder can review your application after you confirm. If you did not apply, ignore this email.',
      action: 'Confirm application',
    },
    received: {
      subject: 'Your Velskins partner application is received',
      preheader: 'The founder reviews every application by hand.',
      firstLine: 'We have your partner application.',
      body: 'The founder reviews every application by hand and replies by email. Nothing more is needed from you for now.',
      action: 'Read about the partner programme',
    },
    // E11.7-06: the founder's review outcome (brief §3.9).
    approved: {
      subject: 'Your Velskins partner application is approved',
      preheader: 'Your partner contract is the next step.',
      firstLine: 'Your partner application is approved.',
      body: 'Your contract will arrive by email from signfree.io shortly. After signing, the founder sends the link to connect your Steam account. Your referral code goes live once you confirm the e-mail address on that account.',
      action: 'Read about the partner programme',
    },
    rejected: {
      subject: 'Your Velskins partner application',
      preheader: 'Thank you for applying to the partner programme.',
      firstLine: 'Thank you for applying to the Velskins partner programme.',
      body: 'We are not able to offer you a partnership this time. You are welcome to apply again later.',
    },
    // E11.7-12: the auto-invite, a marketing message (ADR-027). The count
    // comes from configuration.
    invite: {
      subject: 'An invitation to apply to the Velskins partner programme',
      preheader: 'You can apply to promote Velskins with your own code.',
      firstLine: (threshold: number) =>
        `${threshold} people you referred have confirmed their place on the Velskins waitlist.`,
      body: 'You are invited to apply to the Velskins partner programme. Partners promote Velskins with their own link and code, and can earn a commission. The programme page sets out the terms.',
      review:
        'The application link fills in your email address. The founder reviews every application by hand.',
      action: 'Apply to the partner programme',
      programme: 'Read about the partner programme',
    },
    // E11.7-12: the partner's first confirmed partner signup. It names no one.
    firstSignup: {
      subject: 'Your first confirmed partner signup',
      preheader: 'Someone you referred has confirmed their email address.',
      firstLine: 'Your first confirmed partner signup is in.',
      body: 'Someone who signed up through your partner link or code has confirmed their email address, so they now count in your confirmed signups.',
      dashboard: 'Sign in with Steam to open your dashboard.',
      action: 'Open the partner dashboard',
    },
    // E11.7-13: the partner digest, optional programme mail (D-071). It
    // reports the period that has just ended, names no one, and carries the
    // founder's note from src/content/partner-digest-note.json.
    digest: {
      subject: (period: string) => `Your Valstara partner digest for ${period}`,
      preheader:
        'Your confirmed signups, your rank and the waitlist’s growth, with a note from the founder.',
      firstLine: (period: string) =>
        `Here is your Valstara partner digest for ${period}.`,
      monthLabel: (month: string, year: number) => `${month} ${year}`,
      weekLabel: (week: number, year: number) => `week ${week} of ${year}`,
      months: [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
      ],
      noteHeading: 'A note from the founder:',
      // E11.7-15 (D-074): counts are grouped as /me groups figures, "1,830".
      confirmedInPeriod: (period: string, count: number) =>
        `Confirmed signups in ${period}: ${count.toLocaleString('en-US')}`,
      confirmedTotal: (count: number) =>
        `Confirmed signups in total: ${count.toLocaleString('en-US')}`,
      // asOf arrives formatted for people (formatSnapshotTimestamp).
      rank: (rank: number, asOf: string) =>
        `Your partner leaderboard rank: ${rank} (as of ${asOf})`,
      unranked: (asOf: string) =>
        `You do not have a rank in the partner leaderboard (as of ${asOf}).`,
      rankUnavailable: 'The partner leaderboard is currently unavailable.',
      waitlistInPeriod: (period: string, count: number) =>
        `People who confirmed their place on the waitlist in ${period}: ${count.toLocaleString('en-US')}`,
      waitlistTotal: (count: number) =>
        `People with a confirmed place on the waitlist: ${count.toLocaleString('en-US')}`,
      dashboard: 'Sign in with Steam to open your dashboard.',
      choice:
        'You receive this digest because you chose optional partner programme emails. Unsubscribing from it turns off only that choice: your partnership, your waitlist place and your other partner emails are unchanged.',
      action: 'Open the partner dashboard',
    },
    // E11.7-16: a partner announcement, optional programme mail on the
    // digest's audience. The subject and text come from the founder's content
    // file in src/content/partner-announcements/; it names no one.
    announcement: {
      preheader: 'An announcement from the Valstara partner programme.',
      dashboard: 'Sign in with Steam to open your dashboard.',
      choice:
        'You receive this announcement because you chose optional partner programme emails. Unsubscribing from it turns off only that choice: your partnership, your waitlist place and your other partner emails are unchanged.',
      action: 'Open the partner dashboard',
    },
  },
} as const;
