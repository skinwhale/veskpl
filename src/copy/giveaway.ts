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
      join: 'Join the waitlist (Steam sign-in + verified e-mail)',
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
    // design spec §4.7 footer line (PL-OQ-13: no age line)
    eligibility:
      'Eligible Steam accounts only (non-limited, verified e-mail). Audited draw.',
    rulesLink: 'Read the rules',
  },
} as const;
