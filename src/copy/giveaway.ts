/**
 * The Giveaway 1 entry for sharing on X (E4-08, PL-OQ-05): the action on
 * `/me`, its dialog and the result states. The founder supplies the final
 * wording (PL-OQ-05); until then these are short, plain drafts with no claim,
 * prize detail, handle or link of their own.
 */
export const giveawaySocialCopy = {
  // FOUNDER-INPUT P-035: the /me section and its action.
  section: {
    heading: 'More giveaway entries',
    body: 'Each action below adds one entry to the giveaway, once.',
    complete: 'Complete',
    close: 'Close',
  },
  // FOUNDER-INPUT P-035: the X dialog.
  x: {
    action: 'Share your referral link on X',
    title: 'Share your referral link on X',
    instructions:
      'Post your referral link on X. Then copy the link to your post and paste it here.',
    fieldLabel: 'Link to your X post',
    submit: 'Complete',
  },
  // FOUNDER-INPUT P-035: the result of each submission, shown on /me.
  results: {
    xGranted: 'Your entry for sharing on X is added.',
    notEligible: 'This account cannot get giveaway entries right now.',
    invalidLink:
      'That is not a link to an X post. Copy the link from your post and paste it again.',
    alreadyEntered: 'You already have this entry.',
    capReached: 'You already hold the most entries one member can have.',
    rateLimited: 'Too many tries. Wait a few minutes and try again.',
    unavailable: 'Entries for X are paused right now.',
    error: 'We could not save this right now. Try again in a few minutes.',
  },
} as const;

const entryWord = (entries: number) => (entries === 1 ? 'entry' : 'entries');

/**
 * The Giveaway 1 section on the landing page and its entries checklist,
 * also on `/me` (E5-07, design spec §4.7). Giveaway 1 is a draw among
 * eligible entries (BG §4.5): prize, draw, entry, audited draw, rules.
 */
export const giveaway1Copy = {
  heading: 'Giveaway 1: pre-launch draw', // design spec §4.7
  // The subline (design spec §4.7): an unset value or draw date is dropped
  // from the sentence. The prize is funded by Velskins (BP §8.4).
  subline: {
    line: (value: string | null, when: string | null) => {
      const prize =
        value === null
          ? 'A skin funded by Velskins'
          : `${value} skin, funded by Velskins`;
      const draw = when === null ? '' : `, drawn ${when}`;
      return `${prize}${draw}. Audited draw, rules published in advance.`;
    },
  },
  prize: {
    // design spec §4.7: while neither the name nor the value is set
    notSet: 'Prize to be announced with the rules.',
    value: (value: string) => `About ${value}`, // BP §8.4 "about $1,500"
  },
  entries: {
    heading: 'Your entries',
    // design spec §4.7: shown only with the member's own count
    count: (entries: number, cap: number) =>
      `Your entries: ${String(entries)} / ${String(cap)}`,
    // The checklist rows (design spec §4.7, BP §8.4).
    rows: {
      // FOUNDER-INPUT P-056: the joining entry comes from entering the
      // giveaway from an open country (E4-14).
      join: 'Enter the giveaway from an open country',
      referral: 'Refer a friend who joins and verifies',
      x: 'Share on X',
    },
    value: (entries: number) => `+${String(entries)} ${entryWord(entries)}`,
    referralValue: (entries: number, max: number) =>
      `+${String(entries)} ${entryWord(entries)} each, max ${String(max)}`,
    referralCount: (held: number, max: number) =>
      `${String(held)} of ${String(max)} friends`,
    collected: 'Collected',
    signedOut: 'Sign in with Steam to track your entries.', // design spec §4.7
    // PL-OQ-12, answered 2026-12-20: a limited Steam account
    notEligible: 'Not eligible for giveaways',
    recheck: 'Check your Steam account again',
    // design spec §4.7: `giveaway.open` off
    notOpen: 'Entries open when the rules are published.',
    // FOUNDER-INPUT P-055: a signed-in member whose e-mail is not confirmed.
    confirmEmail: 'Confirm your e-mail address to start collecting entries.',
    // FOUNDER-INPUT P-055: past the freeze, before a published draw.
    closed: 'Entries are closed. The draw is pending.',
    // FOUNDER-INPUT P-054: once a draw is published; no winner is named.
    drawn: 'The draw has taken place.',
    drawProof: 'See the draw proof',
    // FOUNDER-INPUT P-056: the design spec §4.7 footer line (PL-OQ-13: no
    // age line), with the open countries (E4-14).
    eligibility:
      'Eligible: verified members with a non-limited Steam account who enter from an open country. Audited draw.',
    // FOUNDER-INPUT P-056: a verified member who has not entered yet, on the
    // landing card in the confirm-e-mail line's place (E4-14). Linked to /me
    // only while /me shows the step.
    enterOnMe: 'Enter the giveaway on your page to start collecting entries.',
    rulesLink: 'Read the rules',
  },
} as const;

/**
 * The "Enter the giveaway" step on `/me` (E4-14): one select with every
 * country, a link to the rules and one button, and the answer to a
 * submission. FOUNDER-INPUT P-056: the founder approves or supplies this
 * wording before go-live; until then these are short factual drafts.
 */
export const giveawayEntryStepCopy = {
  // FOUNDER-INPUT P-056: the step.
  step: {
    body: 'Giveaway 1 is open to residents of some countries. Choose the country you live in to enter.',
    fieldLabel: 'Country of residence',
    choose: 'Choose a country',
    rulesLink: 'Read the rules',
    submit: 'Enter the giveaway',
  },
  // FOUNDER-INPUT P-056: shown on /me after a member answered with a country
  // that is not open.
  notOpenThere:
    'Giveaway 1 is not open in your country. You stay on the waitlist and keep your referrals.',
  // FOUNDER-INPUT P-056: the answer to each submission, shown on /me.
  results: {
    entered: 'You have entered Giveaway 1.',
    countryNotOpen:
      'Giveaway 1 is not open in your country, so you get no entries. You stay on the waitlist and keep your referrals.',
    alreadyAnswered: 'You have already given your country.',
    notEligible: 'This account cannot enter the giveaway right now.',
    invalidCountry: 'Choose your country from the list and try again.',
    rateLimited: 'Too many tries. Wait a few minutes and try again.',
    unavailable: 'Entries are not open right now.',
    error: 'We could not save this right now. Try again in a few minutes.',
  },
} as const;
