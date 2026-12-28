import { createGiveawayEntryRepository } from '../db/giveaway-entry.ts';
import type { DatabaseConnection } from '../db/pool.ts';

import { beforeClose } from './accrue.ts';

/**
 * The member's credited Giveaway 1 entries that are not voided, for the
 * JoinBlock's Verified state (E4-07). The draw and the receipt count the
 * same rows.
 */
export function memberEntryCount(
  database: DatabaseConnection,
  steamId64: string,
): Promise<number> {
  return createGiveawayEntryRepository(database).liveEntryCount(steamId64);
}

/**
 * Entries are open from the period start until the close, the freeze
 * (E4-09 item 11); with no close yet, from the start on.
 */
export function giveawayEntriesOpen(
  now: Date,
  periodStart: Date | null,
  periodEnd: Date | null,
): boolean {
  return (
    periodStart !== null &&
    now.getTime() >= periodStart.getTime() &&
    beforeClose(now, periodEnd)
  );
}
