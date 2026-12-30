import { randomUUID } from 'node:crypto';

import { getGiveawayEntryPeriodStart } from '../config.ts';
import {
  createGiveawayEntryRepository,
  type GiveawayEntryLimits,
} from '../db/giveaway-entry.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import {
  createTransactionalEmailProducers,
  type TransactionalEmailProducers,
} from '../email/producers.ts';
import type { FlagService } from '../flags/types.ts';
import { getCampaignSettings, getFreezeAt } from '../settings/index.ts';
import type { SteamLiftStep } from '../steam/profile.ts';

import { createGiveawayEligibilityService } from './eligibility.ts';

export interface CurrentGiveawayRules {
  rulesVersion: string;
  sha256: string;
  /**
   * The placeholder rules version (P-012, P-048). Absent counts as the
   * placeholder: `giveaway.open` cannot be switched on (E4-09 AC3).
   */
  placeholder?: boolean;
  /** The version's `entriesFrom`; absent or `null` gives no start (item 16). */
  entriesFrom?: string | null;
}

/**
 * The entry period's start for the rules in force: given, or derived from the
 * rules version (E4-09 item 16).
 */
export function entryPeriodStart(
  periodStart: Date | null | undefined,
  rules: CurrentGiveawayRules,
): Date | null {
  return periodStart === undefined
    ? getGiveawayEntryPeriodStart(process.env, rules)
    : periodStart;
}

/**
 * The entry period's close: given, or the freeze, 24 hours before
 * `launch.at` (E4-09 item 11); `null` while entries have no close yet.
 */
export function entryPeriodEnd(
  periodEnd: Date | null | undefined,
): Date | null {
  return periodEnd === undefined ? getFreezeAt() : periodEnd;
}

/** Whether `at` falls before the close; always while there is none. */
export function beforeClose(at: Date, periodEnd: Date | null): boolean {
  return periodEnd === null || at.getTime() < periodEnd.getTime();
}

/** `campaign.giveaway1.entries`, as the settings registry ships it. */
function shippedEntryLimits(): GiveawayEntryLimits {
  return getCampaignSettings().campaign.giveaway1.entries;
}

/**
 * `campaign.giveaway1.openCountries`, as the settings registry ships it
 * (E4-14). There is no fallback list: while it is empty nobody holds an
 * entry.
 */
export function shippedOpenCountries(): readonly string[] {
  return getCampaignSettings().campaign.giveaway1.openCountries;
}

type ReceiptStep = (
  connection: DatabaseConnection,
  subscriberId: string,
  rulesVersion: string,
) => Promise<boolean>;

export interface GiveawayAccrualService {
  accrue(
    subscriberId: string,
    method: 'base' | 'referral',
    sourceEdgeId?: string,
  ): Promise<boolean>;
  accrueForVerification(
    referredId: string,
  ): Promise<readonly ('base' | 'referral')[]>;
}

export function createGiveawayAccrualService(
  database: DatabasePool,
  flags: Pick<FlagService, 'isEnabled'>,
  currentRules: () => CurrentGiveawayRules,
  periodStart?: Date | null,
  clock: () => Date = () => new Date(),
  receiptEmail?: TransactionalEmailProducers['receipt'],
  onEntry?: (method: 'base' | 'referral') => void,
  entries: GiveawayEntryLimits = shippedEntryLimits(),
  periodEnd?: Date | null,
  openCountries: readonly string[] = shippedOpenCountries(),
): GiveawayAccrualService {
  const receipt =
    receiptEmail ?? createTransactionalEmailProducers(database, clock).receipt;
  return {
    async accrue(subscriberId, method, sourceEdgeId) {
      const inserted = await withTransaction(database, (connection) =>
        createGiveawayAccrualServiceInTransaction(
          connection,
          flags,
          currentRules,
          periodStart,
          receipt,
          entries,
          periodEnd,
          openCountries,
        ).accrue(subscriberId, method, sourceEdgeId),
      );
      if (inserted) {
        try {
          onEntry?.(method);
        } catch {
          /* Analytics never affects entry accrual. */
        }
      }
      return inserted;
    },
    async accrueForVerification(referredId) {
      const methods = await withTransaction(database, (connection) =>
        createGiveawayAccrualServiceInTransaction(
          connection,
          flags,
          currentRules,
          periodStart,
          receipt,
          entries,
          periodEnd,
          openCountries,
        ).accrueForVerification(referredId),
      );
      for (const method of methods) {
        try {
          onEntry?.(method);
        } catch {
          /* Analytics never affects entry accrual. */
        }
      }
      return methods;
    },
  };
}

/** Use only from a caller that already owns the surrounding transaction. */
export function createGiveawayAccrualServiceInTransaction(
  database: DatabaseConnection,
  flags: Pick<FlagService, 'isEnabled'>,
  currentRules: () => CurrentGiveawayRules,
  periodStart?: Date | null,
  receipt?: ReceiptStep,
  entries: GiveawayEntryLimits = shippedEntryLimits(),
  periodEnd?: Date | null,
  openCountries: readonly string[] = shippedOpenCountries(),
): GiveawayAccrualService {
  const close = entryPeriodEnd(periodEnd);
  const repository = createGiveawayEntryRepository(database);
  const eligibility = createGiveawayEligibilityService(database, flags);

  async function accrue(
    subscriberId: string,
    method: 'base' | 'referral',
    sourceEdgeId?: string,
  ): Promise<boolean> {
    if (!(await eligibility.isEligible(subscriberId))) return false;
    const rules = currentRules();
    const start = entryPeriodStart(periodStart, rules);
    if (start === null) return false;
    if ((method === 'base') !== (sourceEdgeId === undefined)) {
      throw new TypeError(
        'A referral entry requires an edge; a base entry cannot carry one.',
      );
    }
    // The member's row lock serialises every accrual for them, so the
    // limits below hold under concurrency (E4-07, Security).
    const subscriber = await repository.lockSubscriber(subscriberId);
    if (!subscriber?.isVerified) return false;
    // `true` is not eligible; `false` and `null` are (E4-03 decisions 3, 4).
    if (subscriber.steamLimited === true) return false;
    // E4-14: no entry of any kind before the member has entered with a
    // country that is open now (D-273 item 1).
    if (!(await repository.enteredFromOpenCountry(subscriberId, openCountries)))
      return false;
    if ((method === 'base' ? entries.join : entries.referralPerFriend) !== 1)
      return false;
    if (
      subscriber.verifiedAt === null ||
      subscriber.verifiedAt < start ||
      !beforeClose(subscriber.verifiedAt, close)
    )
      return false;
    if (
      sourceEdgeId !== undefined &&
      !(await repository.confirmedEdgeBelongsTo(
        sourceEdgeId,
        subscriberId,
        start,
        close,
        true,
      ))
    )
      return false;
    const counts = await repository.limitCounts(subscriberId);
    if (counts.entryRows >= entries.cap) return false;
    if (method === 'referral' && counts.referralRows >= entries.referralMax)
      return false;

    if (!/^[a-f0-9]{64}$/u.test(rules.sha256)) {
      throw new Error('The current giveaway rules hash is invalid.');
    }
    const alreadyEnteredUnderVersion = await repository.hasEntryForRulesVersion(
      subscriberId,
      rules.rulesVersion,
    );
    const inserted = await repository.insertEntry({
      id: randomUUID(),
      subscriberId,
      method,
      sourceEdgeId: sourceEdgeId ?? null,
      rulesVersion: rules.rulesVersion,
      rulesSha256: Buffer.from(rules.sha256, 'hex'),
    });
    if (
      inserted === 1 &&
      subscriber.giveawayRulesVersion === null &&
      (await repository.stampFirstRulesVersion(
        subscriberId,
        rules.rulesVersion,
      )) !== 1
    ) {
      throw new Error(
        'The subscriber first-entry rules version could not be recorded.',
      );
    }
    if (
      inserted === 1 &&
      !alreadyEnteredUnderVersion &&
      receipt !== undefined
    ) {
      await receipt(database, subscriberId, rules.rulesVersion);
    }
    return inserted === 1;
  }

  return {
    accrue,
    async accrueForVerification(referredId) {
      if (!(await flags.isEnabled('giveaway.open'))) return [];
      const methods: ('base' | 'referral')[] = [];
      if (await accrue(referredId, 'base')) methods.push('base');
      const edge = await repository.confirmedEdgeFor(referredId);
      if (edge !== null && (await accrue(edge.referrerId, 'referral', edge.id)))
        methods.push('referral');
      return methods;
    },
  };
}

export interface RecheckAccrualOptions {
  readonly flags: Pick<FlagService, 'isEnabled'>;
  /** Read once per lift, as the reconciliation reads them once per run. */
  readonly currentRules: () =>
    CurrentGiveawayRules | Promise<CurrentGiveawayRules>;
  readonly periodStart?: Date | null;
  /** The close; defaults to the freeze (E4-09 item 11). */
  readonly periodEnd?: Date | null;
  readonly receipt?: ReceiptStep;
  readonly entries?: GiveawayEntryLimits;
  /** `campaign.giveaway1.openCountries`; defaults to the settings (E4-14). */
  readonly openCountries?: readonly string[];
  /** `giveaway_entered`, once per credited entry, after the commit. */
  readonly onEntry?: (method: 'base' | 'referral') => void;
}

/**
 * Credits, in the caller's transaction and under the member's row lock, the
 * member's joining entry and one referral entry for each friend who already
 * counts, oldest first, within `referralMax` and `cap`, by the one accrual
 * path: what a lifted Steam limit (E4-07 item 2) and entering the giveaway
 * (E4-14) credit. The caller has checked `giveaway.open`.
 */
export async function creditMemberInTransaction(
  connection: DatabaseConnection,
  subscriberId: string,
  options: Omit<RecheckAccrualOptions, 'currentRules' | 'onEntry'> & {
    readonly rules: CurrentGiveawayRules;
  },
): Promise<('base' | 'referral')[]> {
  const entries = options.entries ?? shippedEntryLimits();
  const repository = createGiveawayEntryRepository(connection);
  if ((await repository.lockSubscriber(subscriberId)) === null) return [];
  const periodStart = entryPeriodStart(options.periodStart, options.rules);
  const periodEnd = entryPeriodEnd(options.periodEnd);
  const service = createGiveawayAccrualServiceInTransaction(
    connection,
    options.flags,
    () => options.rules,
    periodStart,
    options.receipt,
    entries,
    periodEnd,
    options.openCountries ?? shippedOpenCountries(),
  );
  const methods: ('base' | 'referral')[] = [];
  if (await service.accrue(subscriberId, 'base')) methods.push('base');
  if (periodStart !== null && entries.referralMax > 0) {
    const edges = await repository.uncreditedEdges(
      subscriberId,
      periodStart,
      periodEnd,
      entries.referralMax,
    );
    for (const edgeId of edges) {
      if (await service.accrue(subscriberId, 'referral', edgeId))
        methods.push('referral');
    }
  }
  return methods;
}

/**
 * The step a lifted Steam limit runs in its own transaction (E4-07 item 2,
 * PL-OQ-12): with `giveaway.open` on, it locks the member's row and credits
 * the joining entry and one referral entry for each friend who had already
 * become a verified member through the member's link, oldest first, within
 * `referralMax` and `cap`, each stamped with the rules in force. With the
 * flag off it credits nothing. A throw rolls the lift back with it. The
 * returned function fires the events and runs only after the commit.
 */
export function accrueForRecheck(
  options: RecheckAccrualOptions,
): SteamLiftStep {
  return async (connection, subscriberId) => {
    if (!(await options.flags.isEnabled('giveaway.open'))) return () => {};
    if (
      (await createGiveawayEntryRepository(connection).lockSubscriber(
        subscriberId,
      )) === null
    )
      return () => {};
    const methods = await creditMemberInTransaction(connection, subscriberId, {
      ...options,
      rules: await options.currentRules(),
    });
    return () => {
      for (const method of methods) {
        try {
          options.onEntry?.(method);
        } catch {
          /* Analytics never affects entry accrual. */
        }
      }
    };
  };
}
