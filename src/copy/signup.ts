import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

export const signupCopy = {
  // Identical accepted copy for unknown, pending, and verified addresses: no
  // membership or position signal leaves the public route.
  pending: 'Thanks — any next step will arrive by email.',
  referralUnavailable: 'This referral code could not be applied.',
  // Flag-off: an honest paused response, never a form that fails on submit.
  paused:
    "We're not taking new signups right now. Check back in a little while — the waitlist will reopen soon.",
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
  // E11.8-06 (D-083): the form was rendered under the other age policy, so
  // the visitor loads the current form, with its age statement and boxes.
  formChanged:
    'This form has changed since you opened it. Reload the page to see the current form, then join again.',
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
    'JavaScript is required to complete the security check and join the waitlist.',
  challengePending: 'Completing the security check…',
  challengeUnavailable:
    "We couldn't complete the security check. Please try again.",
  submitting: 'Adding you to the waitlist…',
  connection:
    "We couldn't reach the waitlist just now — check your connection and try again.",
  emailRequired: 'Enter your email address.',
  referralToggle: 'Have a referral code?',
  referralLabel: 'Referral code',
  marketing: marketingOptInCopy,
  // Beside the form while the giveaway is open.
  giveawayAgeStatement: 'The giveaway is for people aged 18 and over.',
  // E11.8-06: the form while `waitlist.age_13` is on. Draft wording; E11.8-07
  // replaces it with P12's reviewed wording.
  ageThirteen: {
    ageStatement: 'Open to people aged 13 and over.',
    marketing: marketingOptInSixteenCopy,
    giveawayOptIn: "I'm 18 or over, enter me in the giveaway",
  },
  freeEntryDisclosure: 'No purchase necessary.',
  // The link is the sentence; its full stop sits after it (E11.5-11c).
  giveawayRulesLink: 'See the giveaway rules',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Check your inbox',
  successStep:
    'If an email from Valstara arrives, open it and click the link to confirm your address. Nothing counts until you do.',
  differentAddress: 'Use a different address',
  resendLink: 'Send the link again',
  barLabel: 'Join the waitlist',
  barEmailLabel: 'Email address',
  barClose: 'Close',
  barConfirmation: 'Check your inbox.',
} as const;
