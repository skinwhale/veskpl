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
    subject: 'Verify your Valstara email address',
    preheader: 'Confirm your email address to join the waitlist.',
    firstLine: 'Verify your Valstara email address.',
    body: 'Use the link below to confirm your place on the waitlist.',
    action: 'Verify email address',
  },
  reminder: {
    subject: 'Reminder: verify your Valstara email address',
    preheader: 'Confirm your address if you still want to join the waitlist.',
    firstLine: 'Your Valstara email address is still unverified.',
    body: 'Use the link below if you still want to join the waitlist.',
    action: 'Verify email address',
  },
  welcome: {
    subject: 'Welcome to the Valstara waitlist',
    preheader: 'Your status link, referral link and current details.',
    firstLine: 'Your place on the Valstara waitlist is confirmed.',
    body: 'Your current details are below. They may change as referrals verify.',
  },
  statusLink: {
    subject: 'Your Valstara waitlist status link',
    preheader: 'Your private link to view your waitlist status.',
    firstLine: 'Here is your private waitlist status link.',
    body: 'This link expires 30 days after it was issued. You can request another if it expires.',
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
