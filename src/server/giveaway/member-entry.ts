import { giveawayEntryPeriodEnd } from './accrue.ts';

/** Entries are open from the period start until the close (E11.8-05). */
export function giveawayEntriesOpen(
  now: Date,
  periodStart: Date | null,
): boolean {
  return (
    periodStart !== null &&
    now.getTime() >= periodStart.getTime() &&
    now.getTime() < giveawayEntryPeriodEnd.getTime()
  );
}
