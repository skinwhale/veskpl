// FOUNDER-INPUT P-049: stand-in wording for the public draw proof page
// (E4-09 item 18). The founder decides whether the page also offers a
// downloadable anonymous entry list, and whether the privacy notice says so
// (PL-OQ-06 c, P-011).
export const giveawayDrawCopy = {
  meta: {
    title: 'Giveaway 1 draw',
    description:
      'The evidence of each published Giveaway 1 draw, so anyone can check it.',
  },
  heading: 'Giveaway 1 draw',
  introduction:
    'Each published draw and the evidence to check it: the entry snapshot it committed to, the drand round it waited for and the seed that round gave.',
  none: 'No draw has been published yet.',
  draw: (position: number) => `Draw ${position}`,
  labels: {
    rulesVersion: 'Rules version',
    rulesHash: 'Rules SHA-256',
    entryCount: 'Entries in the snapshot',
    committedAt: 'Snapshot committed',
    snapshotHash: 'Snapshot SHA-256',
    chain: 'drand chain',
    round: 'drand round',
    randomness: 'Beacon randomness',
    signature: 'Beacon signature',
    seed: 'Seed',
    winningEntries: 'Winning entry ID',
    replaces: 'Replaces',
  },
} as const;
