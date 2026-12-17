import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';
import { signupFormCopy } from './signup.ts';

export const memberStatusCopy = {
  authenticated: {
    body: 'This private page shows the waitlist details attached to this link.',
    confirmedReferrals: 'Confirmed referrals',
    entries: 'Giveaway entries',
    // E11.8-06: a member who needs the 18+ box and has not ticked it holds
    // no entries, and the status card says so.
    giveaway: 'Giveaway',
    notEntered: 'Not entered',
    heading: 'Your waitlist status',
    rank: 'Your rank',
    rankUnavailable: 'Not currently ranked',
    status: 'Status',
    statusValues: {
      verified: 'Verified',
    },
    wave: 'Your access',
    earlyAccess: 'Early access',
    earlyAccessNotYet: 'Not yet',
    wavePending: 'Not assigned yet',
  },
  referral: {
    copied: 'Referral link copied.',
    copy: 'Copy referral link',
    copyFailed: 'Copy failed. Select and copy the link instead.',
    heading: 'Your referral link',
    linkLabel: 'Referral link',
    share: 'Share link',
  },
  rewards: {
    heading: 'Your coupons',
    empty: (threshold: number) =>
      `No coupons yet. Your first unlocks at ${threshold} confirmed referrals.`,
  },
  preferences: {
    heading: 'Preferences',
  },
  survey: {
    heading: 'Update your launch preferences',
    submit: 'Save updated preferences',
  },
  marketing: {
    heading: 'Marketing email',
    enabled: 'On',
    disabled: 'Off',
    wording: marketingOptInCopy.wording,
    turnOn: 'Turn on marketing email',
    turnOff: 'Turn off marketing email',
    saved: 'Your marketing email preference is updated.',
    paused: 'This preference is unavailable right now. Please try again later.',
    invalidInput: 'Choose an email preference and try again.',
    challengeFailed:
      'That security check did not go through. Please try again.',
    rateLimited: 'Too many attempts — try again in a few minutes.',
    unavailable:
      'We could not save that preference right now. Please try again later.',
    javaScriptRequired:
      'JavaScript is required to complete the security check.',
    // E11.8-06: while `waitlist.age_13` is on, a new grant needs the 16+
    // affirmation, and records the 16+ wording version. Draft wording;
    // E11.8-07 replaces it with P12's reviewed wording.
    sixteen: {
      wording: marketingOptInSixteenCopy.wording,
      affirmation: "I'm 16 or over",
      required: 'Confirm you are 16 or over to turn on marketing email.',
    },
    // E11.8-06 (D-082): a member admitted under the 13+ policy cannot turn
    // marketing email on while the waitlist is 18 and over; turning it off
    // stays available.
    grantPaused: 'Marketing email cannot be turned on right now.',
  },
  // E11.8-06: entering the giveaway later from /me, with the same 18+ box as
  // the signup form. Draft wording; E11.8-07 replaces it with P12's.
  giveaway: {
    heading: 'The giveaway',
    body: 'You are not entered in the giveaway. The giveaway is for people aged 18 and over.',
    bodyHeld:
      'You keep the entries you hold. To earn new entries, tick the box below. The giveaway is for people aged 18 and over.',
    optIn: signupFormCopy.ageThirteen.giveawayOptIn,
    submit: 'Enter the giveaway',
    saved: 'You are entered in the giveaway.',
    rulesLink: signupFormCopy.giveawayRulesLink,
    rulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    freeEntry: signupFormCopy.freeEntryDisclosure,
    closed: 'Giveaway entries have closed.',
    paused:
      'Entering the giveaway is unavailable right now. Please try again later.',
    invalidInput: 'Tick the box to enter the giveaway.',
    challengeFailed:
      'That security check did not go through. Please try again.',
    rateLimited: 'Too many attempts — try again in a few minutes.',
    unavailable: 'We could not save that right now. Please try again later.',
    javaScriptRequired:
      'JavaScript is required to complete the security check.',
  },
  dataRights: {
    heading: 'Your data',
  },
  leave: {
    heading: 'Leave the waitlist',
    body: 'This stops all Valstara email to this address.',
    submit: 'Leave the waitlist and stop all email',
    saved: 'You have left the waitlist. We will not email this address again.',
    invalidInput: 'This request could not be used.',
    challengeFailed:
      'That security check did not go through. Please try again.',
    rateLimited: 'Too many attempts. Please try again in a few minutes.',
    unavailable: 'Your choice was not saved. Please try again.',
    javaScriptRequired:
      'JavaScript is required to complete the security check.',
  },
  left: {
    heading: 'You have left the waitlist',
    body: 'We will not send email to this address.',
  },
  disabled: {
    body: 'The member page is unavailable right now. Your waitlist place is unchanged.',
    heading: 'Member page unavailable',
  },
  meta: {
    description: 'View your Valstara waitlist status.',
    title: 'Your waitlist status',
  },
  recovery: {
    body: 'Request a new private link by email.',
    challengeFailed:
      'That security check did not go through. Please try again.',
    heading: 'Request a new status link',
    javaScriptRequired:
      'JavaScript is required to complete the security check.',
    sent: 'If this link can be renewed, a new one will arrive by email.',
    submit: 'Email me a new link',
  },
} as const;
