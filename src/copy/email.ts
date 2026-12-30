import { companyLine } from './layout.ts';

// The sender name is the `email.fromName` setting (E7-01). The footer's
// support address is the `contact.email` setting, and its company line the
// `company.name` and `company.address` settings (E5-17).
export const emailCopy = {
  wordmark: 'Velskins',
  companyLine,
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
      // FOUNDER-INPUT P-056: the joining entry comes from entering the
      // giveaway from an open country (E4-14).
      join: (entries: number) =>
        `Enter the giveaway from an open country: +${entries}`,
      referral: (entries: number, max: number) =>
        `Refer a friend who joins and verifies: +${entries} each, max ${max}`,
      xShare: (entries: number) => `Share on X: +${entries}`,
      cap: (cap: number) => `Up to ${cap} entries per member.`,
      // FOUNDER-INPUT P-056: as the entries card's footer line (E4-14).
      eligibility:
        'Eligible: verified members with a non-limited Steam account who enter from an open country. Audited draw.',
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
  // The winner e-mail (E4-09 item 24, approved as built 2026-12-29): the
  // person was drawn, the status page, and the founder's contact.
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
    // No top-10 section and no other member's name or figures (founder,
    // 2026-12-29, E7-06).
    // E11.8-03: the heading above the founder's note, as in the partner
    // digest. The note itself is the founder's own words, from
    // src/content/weekly-notes/.
    // The heading names no founder, with no setting; the founder signs a note
    // in its text (founder decision 2026-12-29, P-021; BG §3.1, CI-082).
    noteHeading: 'A note from the founder:',
  },
  // E7-04: the launch announcement. Its one button opens site.marketplaceUrl.
  // E7-06: the founder's wording (2026-12-29).
  launch: {
    subject: 'Velskins is open',
    preheader: 'Sign in with the Steam account you joined with.',
    paragraphs: [
      'The Velskins marketplace is live. Sign in with the same Steam account you used for the waitlist.',
    ],
    button: 'Open Velskins',
  },
} as const;
