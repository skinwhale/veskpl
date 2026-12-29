import { marketingOptInCopy } from './marketing.ts';

export const signupCopy = {
  // Identical accepted copy for unknown, pending, and verified addresses: no
  // membership or position signal leaves the public route.
  pending: 'Thanks — any next step will arrive by email.',
  // Flag-off: an honest paused response, never a form that fails on submit.
  paused:
    "We're not taking new signups right now. Check back in a little while — the waitlist will reopen soon.",
  // E6-03: from the freeze, 24 hours before launch.
  closed:
    'The waitlist has closed for launch, so it takes no new sign-ups or confirmations.',
  closedHeading: 'The waitlist has closed',
  // Errors, in brand voice: plain, specific, no vendor names, no machinery terms.
  invalidInput: 'Enter a valid email address.',
  invalidEmail: 'Enter a valid email address.',
  blockedDomain: 'Use a permanent email address to join the waitlist.',
  challengeFailed: "We couldn't confirm that request. Please try again.",
  rateLimited: 'Too many attempts — try again in a few minutes.',
  rateLimitedWait: (minutes: number) =>
    `Too many attempts — try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
  unavailable: "We can't take signups right now — try again in a few minutes.",
  internal: 'Something went wrong — please try again in a few minutes.',
} as const;

/**
 * Copy the signup form *island* (E3-05) renders client-side. Server responses
 * already carry their own copy-layer message (see `signupCopy` and the route's
 * error envelope), so these cover only what the island decides on its own:
 * inline required-field validation before a request is sent, the in-flight
 * status, and a connection failure where no response comes back at all.
 */
export const signupFormCopy = {
  javaScriptRequired:
    'Turn on JavaScript to complete the security check and send your e-mail address.',
  challengePending: 'Completing the security check…',
  challengeUnavailable:
    "We couldn't complete the security check. Please try again.",
  submitting: 'Adding you to the waitlist…',
  connection:
    "We couldn't reach the waitlist just now — check your connection and try again.",
  emailRequired: 'Enter your email address.',
  // The signed-out form's typed referral code (CI-022, E4-05).
  referralToggle: 'Have a referral code?',
  referralLabel: 'Referral code',
  marketing: marketingOptInCopy,
  // Beside the form while the giveaway is open.
  giveawayAgeStatement: 'By entering, you confirm you are 13 or older.',
  freeEntryDisclosure: 'No purchase necessary.',
  // The link is the sentence; its full stop sits after it (E11.5-11c).
  giveawayRulesLink: 'See the giveaway rules',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Check your inbox',
  successStep:
    'Open the link to confirm your address, and check your spam or junk folder if the e-mail is missing.',
  resendLink: 'Send the link again',
  barLabel: 'Join the waitlist',
  barEmailLabel: 'Email address',
  barClose: 'Close',
  barConfirmation: 'Check your inbox.',
} as const;

// E4-03 decision 2: Steam's page on lifting the limit.
export const steamLimitHelpUrl =
  'https://help.steampowered.com/faqs/view/71D3-35C2-AD96-AA3A';

export const joinCopy = {
  steam: 'Sign in with Steam',
  submit: 'Send verification e-mail',
  verified: 'You are on the list.',
  // The Verified state's entry count while Giveaway 1 is open (design spec
  // §4.4, E4-07): the member's own entries that are not voided.
  giveawayEntries: (entries: number) => `Your Giveaway 1 entries: ${entries}`,
  // The Verified state's selectable referral link (design spec §4.4, E4-05).
  referralLink: 'Your referral link',
  signInPaused: 'Steam sign-in is paused. Try again later.',
  // E6-03: above the sign-in button, from the freeze on.
  closed:
    'The waitlist has closed for launch and takes no new members. If you already joined, sign in with Steam.',
  sentAddress: 'We sent a link to',
  expires: (hours: number) => `It expires in ${hours} hours.`,
  error: {
    // docs/architecture/fallbacks.md, "OpenID response invalid, replayed or
    // tampered" (E4-01 item 6).
    'error-failed': "We couldn't confirm your Steam sign-in. Please try again.",
    'error-paused': 'Steam sign-in is paused. Try again later.',
    // E6-03: a Steam account with no member, from the freeze on.
    'error-closed':
      'The waitlist has closed for launch, so new accounts can no longer join.',
    // One state for Steam unreachable, the session store down and the e-mail
    // step's unavailable or internal answer (E4-01 item 6, E4-02); the
    // fallback matrix's two sign-in rows give this sentence.
    'error-unavailable':
      'We cannot complete this step right now. Try again in a few minutes.',
    'error-rate-limited': 'Too many attempts. Try again in a few minutes.',
    'error-challenge': 'We could not complete the security check. Try again.',
    'error-rejected': 'This e-mail address could not be accepted. Try again.',
  },
  // E4-03: the joining gate between Steam sign-in and the e-mail step.
  steamProfile: {
    // Decision 1: an account with no Steam Community profile cannot join.
    noProfile:
      'This Steam account has no Steam Community profile yet. Set one up on Steam, then sign in again.',
    // Decision 2: a limited account may join after confirming. Never
    // "unverified": the limit is about spending, not verification.
    limited: {
      heading: 'Steam lists this account as limited',
      body: 'A limited account is a new account, or one that has not spent $5.00 USD in the Steam store.',
      help: 'How to lift the limit on Steam',
      eligibility:
        'You can still join with this account, but you will not be eligible for giveaways.',
      contact: 'If you think this is a mistake, e-mail',
      contactEnd: '.',
      continue: 'I understand, continue',
      cancel: 'Cancel',
    },
  },
} as const;
