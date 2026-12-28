import {
  createGiveawayEntryRepository,
  type LiveEntriesByMethod,
} from '../db/giveaway-entry.ts';
import type { DatabaseConnection } from '../db/pool.ts';

import { getCampaignSettings, getFreezeAt } from '../settings/index.ts';
import { beforeClose } from './accrue.ts';
import { publishedDrawProofs } from './draw-proof.ts';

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

/** What the entries checklist shows for one member (E5-07). */
export interface MemberEntries {
  /** The joining entry is held. */
  readonly join: boolean;
  /** Friends' referral entries held, shown up to `referralMax`. */
  readonly referrals: number;
  readonly x: boolean;
  readonly discord: boolean;
  /** Every entry the member holds that is not voided. */
  readonly total: number;
}

/**
 * The checklist's ticks and count from the member's live entries by method
 * (E5-07 founder decision 2, design spec §2.6 and §4.7). Each tick and the
 * count come from its own method's rows; none is worked out from the total
 * minus other kinds, and a voided entry is never counted.
 */
export function presentMemberEntries(
  live: LiveEntriesByMethod,
  referralMax: number,
): MemberEntries {
  return {
    join: live.base > 0,
    referrals: Math.min(live.referral, Math.max(referralMax, 0)),
    x: live.xShare > 0,
    discord: live.discordJoin > 0,
    total: live.base + live.referral + live.xShare + live.discordJoin,
  };
}

/** The session member's own checklist, read by their own subscriber id. */
export async function memberEntries(
  database: DatabaseConnection,
  subscriberId: string,
  referralMax: number,
): Promise<MemberEntries> {
  return presentMemberEntries(
    await createGiveawayEntryRepository(database).liveEntriesByMethod(
      subscriberId,
    ),
    referralMax,
  );
}

export async function giveawayChecklist(
  database: DatabaseConnection,
  open: boolean,
  verifiedMemberId: string | null,
  clock: () => Date = () => new Date(),
) {
  const drawn = open && (await publishedDrawProofs(database)).length > 0;
  const closed = open && !drawn && !beforeClose(clock(), getFreezeAt());
  const entries =
    open && !drawn && verifiedMemberId !== null
      ? await memberEntries(
          database,
          verifiedMemberId,
          getCampaignSettings().campaign.giveaway1.entries.referralMax,
        )
      : null;
  return { open, drawn, closed, entries };
}

export function giveawayPrizeValue({
  prizeValueMinor,
  currency,
}: {
  prizeValueMinor: bigint | null;
  currency: string | null;
}): string | null {
  if (prizeValueMinor === null || currency === null) return null;
  const money = new Intl.NumberFormat('en', { style: 'currency', currency });
  const digits = money.resolvedOptions().maximumFractionDigits ?? 0;
  const scale = 10n ** BigInt(digits);
  const whole = prizeValueMinor / scale;
  const fraction = prizeValueMinor % scale;
  if (fraction === 0n) {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
    }).format(whole);
  }
  return money.format(
    `${whole}.${fraction.toString().padStart(digits, '0')}` as `${number}`,
  );
}
