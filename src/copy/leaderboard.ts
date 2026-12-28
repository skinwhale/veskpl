export const leaderboardCopy = {
  meta: {
    title: 'Velskins CS2 referral leaderboard', // BG §2.4, design spec §4.9
    description:
      'See the Velskins CS2 waitlist leaderboard, ranked by confirmed referrals.',
  },
  heading: 'Referral leaderboard',
  introduction: 'Ranked by confirmed referrals, up to the top 10.',
  // Announced to assistive technology while the skeleton shows (design
  // spec §3.6).
  loading: 'Loading the latest leaderboard snapshot.',
  // design spec §4.9 (the empty and error states)
  empty: 'The leaderboard fills as referrals are confirmed.',
  paused: 'The leaderboard is paused right now.',
  unavailable: 'The leaderboard is unavailable right now.',
  // design spec §4.9: Rank · Name (the Steam profile name, OQ-19) ·
  // completed referrals (PL-OQ-07 option 1). Net fee and prize columns are
  // not shown before launch.
  columns: {
    rank: 'Rank',
    name: 'Name',
    referrals: 'Completed referrals',
  },
  // design spec §4.9: the snapshot line "Updated {time}".
  updated(time: string): string {
    return `Updated ${time}`;
  },
  handle(handle: string): string {
    return `Anonymous ${handle}`;
  },
} as const;

// Server-rendered panels beside the board. A separate export keeps them out of
// the island's client bundle, which must stay small enough to inline.
export const leaderboardPanelCopy = {
  counts: {
    heading: 'What counts',
    lines: [
      'Only referrals who verified their email address count.',
      'Counts are exact. Each person shows as their Steam profile name, or an anonymous handle when none is stored.',
    ],
  },
  cta: {
    heading: 'Get your own referral link',
    join: 'Join the waitlist',
    member:
      'Already joined? Open your status page from the link in our emails.',
  },
} as const;
