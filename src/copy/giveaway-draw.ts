// The public draw proof page, `/giveaway/draw` (E4-09 item 18, E8-05): the
// evidence of each published draw, a download of its anonymous entry list
// (an entry ID and one random pseudonym per person per draw), and the steps
// that recompute the winning entries from that list and the evidence.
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
  // D-271 item 4: one download per published draw.
  download: (position: number) =>
    `Download the entry list of draw ${position} (CSV)`,
  // D-271 item 1: the file's SHA-256 is the snapshot hash; the scores and
  // the selection are those of `entrySelectionScore` and the draw
  // (src/server/giveaway/draw.ts).
  check: {
    heading: 'Check a draw yourself',
    steps: [
      'Download the draw’s entry list. Each line holds an entry ID and the pseudonym of the person it belongs to: one random pseudonym per person, new for every draw. The file holds no name, Steam ID or member ID.',
      'Check the file first. Its SHA-256 (for example, run sha256sum on the file) must equal the draw’s Snapshot SHA-256, which was committed before the drand round existed.',
      'Score each entry. Compute HMAC-SHA256 with the seed, read as 32 bytes of hex, as the key, over the text velskins-giveaway-entry-v1: followed by the entry ID. Read the first 13 hex digits of the result as a number n. The score is −ln((n + 0.5) / 2⁵²).',
      'Keep each pseudonym’s entry with the lowest score. On equal scores, the lower entry ID comes first.',
      'Order those entries by score, lowest first. The first ones, as many as the draw’s winning entry IDs, are the winning entries, in the order the page lists them.',
    ],
  },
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
