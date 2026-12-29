import { giveawayDrawCopy } from '../../copy/giveaway-draw.ts';
import {
  createGiveawayDrawRepository,
  drawBatchLimit,
  type PublishedDrawEvidence,
} from '../db/giveaway-draw.ts';
import type { DatabaseConnection } from '../db/pool.ts';

import { entryListHeader, snapshotLine } from './draw.ts';

/** At most this many draws are listed (AGENTS.md §3 rule 11). */
export const drawProofLimit = 100;

/** A draw ID as the download path carries it: a UUID. */
const drawIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** The draw ID of a download path in its stored form, or `null`. */
export function entryListDrawId(value: string | undefined): string | null {
  return value !== undefined && drawIdPattern.test(value)
    ? value.toLowerCase()
    : null;
}

export interface DrawProof {
  readonly heading: string;
  readonly replaces: string | null;
  readonly fields: readonly {
    readonly label: string;
    readonly value: string;
    readonly datetime?: string;
  }[];
  /** The draw's anonymous entry list (E8-05). */
  readonly entryList: { readonly href: string; readonly label: string };
}

/** `GET /giveaway/draw/<draw ID>/entries.csv` (E8-05, D-271 item 4). */
export function entryListPath(drawId: string): string {
  return `/giveaway/draw/${drawId}/entries.csv`;
}

/** The download's file name (E8-05, D-271 item 4). */
export function entryListFileName(drawId: string): string {
  return `velskins-draw-${drawId}-entries.csv`;
}

/**
 * The evidence of each published draw for `/giveaway/draw` (E4-09 item 18,
 * E8-05): the rules version and hash, the entry count, the commit time, the
 * drand chain, round and beacon, the seed, the snapshot hash, the winning
 * entry IDs, the draw it replaces, and a link to its anonymous entry list.
 * No subscriber ID and no name.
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
      entryList: {
        href: entryListPath(draw.id),
        label: copy.download(index + 1),
      },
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

/**
 * The anonymous entry list of a published draw (E8-05, D-271 items 1 and 4):
 * the header, then one `<entry id>,<pseudonym>` line per snapshot entry in
 * entry-ID order: exactly the bytes the snapshot hash covers. The rows are
 * read in batches of `drawBatchLimit`. `null` for a draw that is unknown or
 * not published; `drawId` is the stored form (`entryListDrawId`).
 */
export async function publishedEntryList(
  database: DatabaseConnection,
  drawId: string,
): Promise<ReadableStream<Uint8Array> | null> {
  const repository = createGiveawayDrawRepository(database);
  if (!(await repository.isPublished(drawId))) return null;
  const encoder = new TextEncoder();
  let afterId: string | null = null;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(entryListHeader));
    },
    async pull(controller) {
      const page = await repository.entryListPage(drawId, afterId);
      let lines = '';
      for (const row of page) {
        // A published draw reproduced with every pseudonym (reproduceDraw),
        // so a missing one is a broken invariant, never a shorter file.
        if (row.pseudonym === null)
          throw new Error('A published snapshot entry has no pseudonym.');
        lines += snapshotLine(row.entry_id, row.pseudonym);
      }
      if (lines !== '') controller.enqueue(encoder.encode(lines));
      if (page.length < drawBatchLimit) {
        controller.close();
        return;
      }
      afterId = page[page.length - 1]!.entry_id;
    },
  });
}
