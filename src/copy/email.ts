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
  // E6-03: shown on both confirmation e-mails while the freeze comes before
  // the link's own expiry.
  confirmBefore: (deadline: string) =>
    `Confirm before ${deadline}. The waitlist closes then, and this link stops working.`,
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
  // E4-07 item 7: the entry receipt, in Velskins voice (BG §4.4, §4.5).
  receipt: {
    subject: 'Your Giveaway 1 entries are recorded',
    preheader:
      'How many entries you hold and the rules version they count under.',
    firstLine: 'Velskins has recorded your Giveaway 1 entries.',
    count: (entries: number, version: string) =>
      `Giveaway 1: you hold ${entries} ${entries === 1 ? 'entry' : 'entries'} under rules version ${version}.`,
  },
  // FOUNDER-INPUT P-050: stand-in wording for the winner e-mail (E4-09 item
  // 24): the person was drawn, the status page, and the founder's contact.
  winner: {
    subject: 'You were drawn in Velskins Giveaway 1',
    preheader: 'Your Giveaway 1 prize has its own status page.',
    firstLine: 'You were drawn as a winner of Velskins Giveaway 1.',
    contact:
      'Velskins will contact you to check your identity. You do not need to reply to this email or fill in anything.',
    action: 'See the status of your prize',
  },
  weekly: {
    subject: 'Your weekly Velskins waitlist update',
    preheader: 'How long until launch, and your own waitlist figures.',
    firstLine: 'Here is this week’s Velskins waitlist update.',
    // E7-03, ADR-003: one launch date. The countdown to `launch.at` while it
    // is set, otherwise `launch.month` alone (BP §1, §13).
    launch: {
      countdown: (days: number, when: string) =>
        `${days} ${days === 1 ? 'day' : 'days'} until Velskins launches on ${when}.`,
      when: (date: string, time: string) => `${date} at ${time} UTC`,
      inMonth: (month: string) => `Velskins launches in ${month}.`,
      live: 'Velskins is live.',
    },
    // The member's own figures. The entry line shows only while
    // `giveaway.open` is on (plan E7-03 item 1).
    giveawayEntries: (entries: number) => `Your Giveaway 1 entries: ${entries}`,
    confirmedReferrals: (count: number) => `Your confirmed referrals: ${count}`,
    // FOUNDER-INPUT P-020: no top-10 section and no other member's name or
    // figures, until the founder decides OQ-19 (docs/open-questions.md §6).
    // E11.8-03: the heading above the founder's note, as in the partner
    // digest. The note itself is the founder's own words, from
    // src/content/weekly-notes/.
    // FOUNDER-INPUT P-021: the heading names no founder until the founder
    // decides whether a name belongs in it (BG §3.1, CI-082).
    noteHeading: 'A note from the founder:',
  },
  // E7-04: the launch announcement. Its one button opens site.marketplaceUrl.
  // FOUNDER-INPUT P-022: placeholder wording until the founder writes the
  // subject, preview text, body and button label (docs/open-questions.md §6).
  launch: {
    subject: 'Placeholder: launch e-mail subject to come',
    preheader: 'Placeholder: launch e-mail preview text to come',
    paragraphs: ['Placeholder: launch e-mail text to come'],
    button: 'Placeholder: launch e-mail button to come',
  },
} as const;
