// The sender name is the `email.fromName` setting (E7-01).
// FOUNDER-INPUT P-004, FOUNDER-INPUT P-019: the footer has no legal-entity
// line, and its support address is the `contact.email` setting, until the
// founder confirms the entity and what e-mail must carry.
export const emailCopy = {
  wordmark: 'Velskins',
  seed: {
    subject: (marker: string) => `Velskins delivery seed ${marker}`,
    text: (marker: string) =>
      `Velskins delivery seed ${marker}. This mailbox is used for delivery monitoring.`,
    broadcastText: (marker: string, url: string) =>
      `Velskins broadcast seed ${marker}. Link: ${url}`,
    broadcastHtml: (marker: string, url: string) =>
      `<p>Velskins broadcast seed ${marker}.</p><a href="${url}">Velskins</a>`,
  },
  unsubscribe: 'Unsubscribe from Velskins email',
  status: 'View your waitlist status',
  referral: 'Your referral link',
  rules: 'Read the giveaway rules that apply to these entries',
  verify: {
    subject: 'Verify your Velskins email address',
    preheader: 'Confirm your email address to join the waitlist.',
    firstLine: 'Verify your Velskins email address.',
    body: 'Use the link below to confirm your place on the waitlist.',
    action: 'Verify email address',
  },
  reminder: {
    subject: 'Reminder: verify your Velskins email address',
    preheader: 'Confirm your address if you still want to join the waitlist.',
    firstLine: 'Your Velskins email address is still unverified.',
    body: 'Use the link below if you still want to join the waitlist.',
    action: 'Verify email address',
  },
  welcome: {
    subject: 'Welcome to the Velskins waitlist',
    preheader: 'Your place is confirmed. Your current details are inside.',
    firstLine: 'Your place on the Velskins waitlist is confirmed.',
    body: 'Your current details are below. They may change as referrals verify.',
    // E7-02: how Giveaway 1 entries work, worded as the entries card and its
    // footer line (design spec §4.7). Every number, the prize and the draw
    // date come from `campaign.giveaway1.*` (BP §8.4); the block is shown
    // only while `giveaway.open` is on and the prize and draw date are set.
    giveaway: {
      heading: (prize: string, drawWhen: string) =>
        `Giveaway 1: pre-launch draw. ${prize}, funded by Velskins, drawn ${drawWhen}. Audited draw, rules published in advance.`,
      drawWhen: (date: string, time: string) => `${date} at ${time} UTC`,
      howToEnter: 'How to enter:',
      join: (entries: number) =>
        `Join the waitlist (Steam sign-in + verified e-mail): +${entries}`,
      referral: (entries: number, max: number) =>
        `Refer a friend who joins and verifies: +${entries} each, max ${max}`,
      xShare: (entries: number) => `Share on X: +${entries}`,
      discordJoin: (entries: number) =>
        `Join the Velskins Discord: +${entries}`,
      cap: (cap: number) => `Up to ${cap} entries per member.`,
      eligibility:
        'Eligible Steam accounts only (non-limited, verified e-mail). Audited draw.',
      rules: 'Read the rules',
    },
  },
  receipt: {
    subject: 'Your Valstara giveaway entry receipt',
    preheader: 'Your entries and the rules version that governs them.',
    firstLine: 'Your giveaway entries are recorded.',
    count: (entries: number, version: string) =>
      `You have ${entries} ${entries === 1 ? 'entry' : 'entries'} under rules version ${version}.`,
  },
  winner: {
    subject: 'Response needed for your provisional giveaway award',
    preheader: 'Complete the winner checks before the response deadline.',
    firstLine: 'You are a provisional Valstara giveaway winner.',
    deadline: (date: Date) =>
      `Respond by ${date.toISOString()} to complete the winner checks in Section 9 of the giveaway rules.`,
    action: 'Respond to your provisional award',
  },
  weekly: {
    subject: 'Your weekly Valstara waitlist update',
    preheader: 'This week’s leaderboard by confirmed referrals.',
    firstLine: 'Here is this week’s Valstara waitlist update.',
    leaderboardHeading: 'Top 10 by confirmed referrals',
    snapshotAsOf: (asOf: string) => `Leaderboard as of ${asOf}.`,
    empty: 'No confirmed referrals are on the leaderboard yet.',
    entry: (rank: number, handle: string, count: number) =>
      `${rank}. ${handle}: ${count} confirmed ${count === 1 ? 'referral' : 'referrals'}`,
    // E11.8-03: the heading above the founder's note, as in the partner
    // digest. The note itself is the founder's own words, from
    // src/content/weekly-notes/.
    noteHeading: 'A note from the founder:',
  },
} as const;
