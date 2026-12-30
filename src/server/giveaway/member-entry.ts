import {
  createGiveawayEntryRepository,
  type GiveawayEntryLimits,
  type LiveEntriesByMethod,
} from '../db/giveaway-entry.ts';
import { createGiveawaySocialEntryRepository } from '../db/giveaway-social-entry.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { createRateLimitBucketRepository } from '../db/rate-limit-bucket.ts';
import { withTransaction } from '../db/transaction.ts';
import {
  createTransactionalEmailProducers,
  type TransactionalEmailProducers,
} from '../email/producers.ts';
import type { FlagService } from '../flags/types.ts';
import { getCampaignSettings, getFreezeAt } from '../settings/index.ts';
import { isoCountryCodes } from '../settings/schema.ts';
import {
  beforeClose,
  creditMemberInTransaction,
  entryPeriodEnd,
  entryPeriodStart,
  shippedOpenCountries,
  type CurrentGiveawayRules,
} from './accrue.ts';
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
    total: live.base + live.referral + live.xShare,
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

/**
 * The member's answer to the entry step, as the checklist shows it (E4-14):
 * `none` before they have entered, `open` when their country is in the
 * current `openCountries`, `closed` when it is not.
 */
export type EntryAnswerState = 'none' | 'open' | 'closed';

export async function entryAnswerState(
  database: DatabaseConnection,
  subscriberId: string,
  openCountries: readonly string[] = shippedOpenCountries(),
): Promise<EntryAnswerState> {
  const answer =
    await createGiveawayEntryRepository(database).entryCountry(subscriberId);
  return answer === null
    ? 'none'
    : openCountries.includes(answer.country)
      ? 'open'
      : 'closed';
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
  // E4-14: whether the verified member has entered, while entries are open.
  const answer: EntryAnswerState | null =
    open && !drawn && !closed && verifiedMemberId !== null
      ? await entryAnswerState(database, verifiedMemberId)
      : null;
  return { open, drawn, closed, entries, answer };
}

/** One country of the entry step's select: its code and English name. */
export interface CountryOption {
  readonly code: string;
  readonly name: string;
}

let countries: readonly CountryOption[] | undefined;

/**
 * Every ISO 3166-1 alpha-2 country, named by `Intl.DisplayNames` and sorted
 * by name (E4-14: one select with every country, no new dependency).
 */
export function countryOptions(): readonly CountryOption[] {
  if (countries === undefined) {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    const collator = new Intl.Collator('en');
    countries = Object.freeze(
      isoCountryCodes
        .map((code) => ({ code, name: names.of(code) ?? code }))
        .sort((left, right) => collator.compare(left.name, right.name)),
    );
  }
  return countries;
}

/** The entry step: 5 hits per member per 15 minutes. */
export const entryStepWindowMs = 15 * 60 * 1_000;
export const entryStepLimit = 5;

export type EntryStepRefusal = 'not_eligible' | 'invalid_country';

export type EntryStepOutcome =
  /** Stored, and the country is open: the credited entries' methods. */
  | {
      readonly kind: 'entered';
      readonly credited: readonly ('base' | 'referral')[];
    }
  /** Stored, and the country is not open: no entry. */
  | { readonly kind: 'country_not_open' }
  /** The member already has an answer; nothing changed. */
  | { readonly kind: 'already_answered' }
  | { readonly kind: 'refused'; readonly reason: EntryStepRefusal }
  /** `giveaway.open` is off: nothing is stored. */
  | { readonly kind: 'disabled' }
  | { readonly kind: 'no_member' }
  | { readonly kind: 'rate_limited'; readonly retryAfterSeconds: number };

export interface EntryStepDependencies {
  readonly flags: Pick<FlagService, 'isEnabled'>;
  readonly currentRules: () =>
    CurrentGiveawayRules | Promise<CurrentGiveawayRules>;
  /** `campaign.giveaway1.openCountries`; defaults to the settings. */
  readonly openCountries?: readonly string[];
  /** `campaign.giveaway1.entries`; defaults to the settings. */
  readonly entries?: GiveawayEntryLimits;
  readonly clock?: () => Date;
  /** Defaults to the start the current rules version derives (item 16). */
  readonly periodStart?: Date | null;
  /** Defaults to the freeze (E4-09 item 11). */
  readonly periodEnd?: Date | null;
  readonly receipt?: TransactionalEmailProducers['receipt'];
  /** `giveaway_entered`, once per credited entry, after the commit. */
  readonly onEntry?: (method: 'base' | 'referral') => void;
}

export interface EntryStepService {
  enter(input: {
    readonly steamId64: string;
    readonly country: unknown;
  }): Promise<EntryStepOutcome>;
}

const isoCountries = new Set(isoCountryCodes);

/**
 * The "Enter the giveaway" step on `/me` (E4-14): a verified member whose
 * Steam account is not limited states their country of residence while
 * `giveaway.open` is on and entries are open. In one transaction it consumes
 * one hit in `giveaway:enter:subscriber:<id>`, checks the country, locks the
 * member's row and stores the answer once with the time and the rules
 * version and hash in force. When the country is in the current
 * `openCountries`, the joining entry and the entries for friends who already
 * count are credited by the one accrual path. The country is never logged.
 */
export function createEntryStepService(
  database: DatabasePool,
  dependencies: EntryStepDependencies,
): EntryStepService {
  const clock = dependencies.clock ?? (() => new Date());
  const openCountries = dependencies.openCountries ?? shippedOpenCountries();
  const receipt =
    dependencies.receipt ??
    createTransactionalEmailProducers(database, clock).receipt;

  return {
    async enter({ steamId64, country }) {
      const memberId =
        await createGiveawaySocialEntryRepository(database).memberId(steamId64);
      if (memberId === null) return { kind: 'no_member' };
      if (!(await dependencies.flags.isEnabled('giveaway.open')))
        return { kind: 'disabled' };
      const now = clock();
      // Read before the transaction: a rules file is not a database step.
      const rules = await dependencies.currentRules();
      if (!/^[a-f0-9]{64}$/u.test(rules.sha256))
        throw new Error('The current giveaway rules hash is invalid.');
      const periodStart = entryPeriodStart(dependencies.periodStart, rules);
      const periodEnd = entryPeriodEnd(dependencies.periodEnd);

      const outcome = await withTransaction(
        database,
        async (connection): Promise<EntryStepOutcome> => {
          // A refusal commits only the rate-limit hit; a failure stores
          // nothing at all.
          const hit = await createRateLimitBucketRepository(
            connection,
          ).consumeWithWindow(
            `giveaway:enter:subscriber:${memberId}`,
            now,
            new Date(now.getTime() - entryStepWindowMs),
          );
          if (hit.count > entryStepLimit)
            return {
              kind: 'rate_limited',
              retryAfterSeconds: Math.max(
                1,
                Math.ceil(
                  (hit.windowStart.getTime() +
                    entryStepWindowMs -
                    now.getTime()) /
                    1_000,
                ),
              ),
            };
          if (typeof country !== 'string' || !isoCountries.has(country))
            return { kind: 'refused', reason: 'invalid_country' };

          const ledger = createGiveawayEntryRepository(connection);
          // The member's row lock serialises the answer and every accrual
          // for them, so two submissions store one answer.
          const member = await ledger.lockSubscriber(memberId);
          if (member === null) return { kind: 'no_member' };
          if (
            !member.isVerified ||
            member.steamLimited === true ||
            !giveawayEntriesOpen(now, periodStart, periodEnd)
          )
            return { kind: 'refused', reason: 'not_eligible' };
          if ((await ledger.entryCountry(memberId)) !== null)
            return { kind: 'already_answered' };
          if (
            (await ledger.insertEntryCountry({
              subscriberId: memberId,
              country,
              rulesVersion: rules.rulesVersion,
              rulesSha256: Buffer.from(rules.sha256, 'hex'),
              answeredAt: now,
            })) !== 1
          )
            return { kind: 'already_answered' };
          if (!openCountries.includes(country))
            return { kind: 'country_not_open' };
          return {
            kind: 'entered',
            credited: await creditMemberInTransaction(connection, memberId, {
              flags: dependencies.flags,
              rules,
              periodStart,
              periodEnd,
              receipt,
              openCountries,
              ...(dependencies.entries === undefined
                ? {}
                : { entries: dependencies.entries }),
            }),
          };
        },
      );
      if (outcome.kind === 'entered') {
        for (const method of outcome.credited) {
          try {
            dependencies.onEntry?.(method);
          } catch {
            /* Analytics never affects entry accrual. */
          }
        }
      }
      return outcome;
    },
  };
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
