import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';
import { signupFormCopy, steamLimitHelpUrl } from './join.ts';

export const memberStatusCopy = {
  // E5-14: the member page /me (design spec §5).
  page: {
    signedOutLine: 'Sign in with Steam to see your waitlist details.',
    signIn: 'Sign in with Steam',
    signInPaused: 'Steam sign-in is paused right now. Please try again later.',
    memberLine: 'Your waitlist details and choices.',
    noMemberLine:
      'Join the waitlist from the home page to see your details here.',
  },
  emailStatus: {
    heading: 'Your e-mail',
    verified: 'Confirmed',
    pending: 'Waiting for confirmation',
    none: 'No e-mail added yet',
    pendingBody: 'Open the link we sent to confirm this address.',
    noneBody: 'Add an e-mail to finish joining the waitlist.',
    joinLink: 'Finish joining on the home page',
  },
  completedReferrals: 'Completed referrals',
  // E4-03 decision 3: a limited member's notice and re-check, and the
  // re-check's outcomes (decision 8). Never "unverified".
  steam: {
    heading: 'Not eligible for giveaways',
    body: 'Steam lists this account as limited: a new account, or one that has not spent $5.00 USD in the Steam store.',
    recheckBody:
      'Once Steam lifts the limit, check your account again here and you become eligible at once.',
    instructions: 'How to lift the limit on Steam',
    instructionsUrl: steamLimitHelpUrl,
    recheck: 'Check my account again',
    lifted:
      'Steam no longer lists this account as limited. You are now eligible for giveaways.',
    stillLimited:
      'Steam still lists this account as limited, so nothing has changed.',
    failed:
      'We could not reach Steam just now, so nothing has changed. Please try again later.',
    cooldown:
      'You checked a moment ago. Please wait a few minutes before checking again.',
    notLimited: 'This account is not listed as limited.',
    unavailable:
      'Checking again is unavailable right now. Please try again later.',
  },
  disqualified: {
    heading: 'Not taking part',
    body: 'After a review, this account no longer takes part in the waitlist, its referrals or its giveaways.',
  },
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
  },
  referral: {
    copied: 'Referral link copied.',
    copy: 'Copy referral link',
    copyFailed: 'Copy failed. Select and copy the link instead.',
    heading: 'Your referral link',
    linkLabel: 'Referral link',
    share: 'Share link',
  },
  preferences: {
    heading: 'Preferences',
  },
  marketing: {
    heading: 'Marketing email',
    enabled: 'On',
    disabled: 'Off',
    wording: marketingOptInCopy.wording,
    turnOn: 'Turn on marketing email',
    turnOff: 'Turn off marketing email',
    state: 'Marketing email is',
    error: 'We could not save that preference. Please try again.',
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
    export: 'Download your data',
    erase: 'Erase your data',
  },
  leave: {
    needsVerifiedEmail:
      'You can leave once you confirm your e-mail, or remove your data now with a request at /dsr.',
    heading: 'Leave the waitlist',
    body: 'This stops all Velskins email to this address.',
    submit: 'Leave the waitlist and stop all email',
    start: 'Leave the waitlist',
    stepHeading: 'Leave the waitlist?',
    cancel: 'Keep my place',
    error: 'Your choice was not saved. Please try again.',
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
    // BG §2.4, design spec §5
    description:
      'Sign in with Steam to view your Velskins CS2 waitlist status.',
    title: 'Velskins CS2 waitlist status',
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
