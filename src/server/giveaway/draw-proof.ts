import { giveawayDrawCopy } from '../../copy/giveaway-draw.ts';
import {
  createGiveawayDrawRepository,
  type PublishedDrawEvidence,
} from '../db/giveaway-draw.ts';
import type { DatabaseConnection } from '../db/pool.ts';

/** At most this many draws are listed (AGENTS.md §3 rule 11). */
export const drawProofLimit = 100;

export interface DrawProof {
  readonly heading: string;
  readonly replaces: string | null;
  readonly fields: readonly {
    readonly label: string;
    readonly value: string;
    readonly datetime?: string;
  }[];
}

/**
 * The evidence of each published draw for `/giveaway/draw` (E4-09 item 18,
 * FOUNDER-INPUT P-049): only the rules version and hash, the entry count,
 * the commit time, the drand chain, round and beacon, the seed, the snapshot
 * hash, the winning entry IDs and the draw it replaces. No entry list, no
 * download, no subscriber ID and no name.
 */
export function presentDrawProofs(
  draws: readonly PublishedDrawEvidence[],
  copy = giveawayDrawCopy,
): readonly DrawProof[] {
  const position = new Map(draws.map((draw, index) => [draw.id, index + 1]));
  return draws.map((draw, index) => {
    const replaced =
      draw.replaces_draw_id === null
        ? undefined
        : position.get(draw.replaces_draw_id);
    const labels = copy.labels;
    return {
      heading: copy.draw(index + 1),
      replaces: replaced === undefined ? null : copy.draw(replaced),
      fields: [
        { label: labels.rulesVersion, value: draw.rules_version },
        { label: labels.rulesHash, value: draw.rules_sha256.toString('hex') },
        { label: labels.entryCount, value: draw.snapshot_count },
        {
          label: labels.committedAt,
          value: draw.snapshot_committed_at.toISOString(),
          datetime: draw.snapshot_committed_at.toISOString(),
        },
        {
          label: labels.snapshotHash,
          value: draw.entry_snapshot_hash.toString('hex'),
        },
        { label: labels.chain, value: draw.drand_chain_hash.toString('hex') },
        { label: labels.round, value: draw.beacon_round },
        {
          label: labels.randomness,
          value: draw.beacon_randomness.toString('hex'),
        },
        {
          label: labels.signature,
          value: draw.beacon_signature.toString('hex'),
        },
        { label: labels.seed, value: draw.seed },
        ...draw.winning_entry_ids.map((id) => ({
          label: labels.winningEntries,
          value: id,
        })),
      ],
    };
  });
}

export async function publishedDrawProofs(
  database: DatabaseConnection,
): Promise<readonly DrawProof[]> {
  return presentDrawProofs(
    await createGiveawayDrawRepository(database).publishedEvidence(
      drawProofLimit,
    ),
  );
}
