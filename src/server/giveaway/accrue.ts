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
import { getCampaignSettings } from '../settings/index.ts';
import type { SteamLiftStep } from '../steam/profile.ts';

import { createGiveawayEligibilityService } from './eligibility.ts';

export interface CurrentGiveawayRules {
  rulesVersion: string;
  sha256: string;
}

/**
 * The first instant after entries close: the current rules revision's Section
 * 4 closes them at 23:59:59 UTC on 31 August 2027 (E11.8-05). A test compares
 * this with the revision, so the prose and the code cannot drift apart.
 */
export const giveawayEntryPeriodEnd = new Date('2027-09-01T00:00:00.000Z');

/** `campaign.giveaway1.entries`, as the settings registry ships it. */
function shippedEntryLimits(): GiveawayEntryLimits {
  return getCampaignSettings().campaign.giveaway1.entries;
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
  periodStart: Date | null = getGiveawayEntryPeriodStart(),
  clock: () => Date = () => new Date(),
  receiptEmail?: TransactionalEmailProducers['receipt'],
  onEntry?: (method: 'base' | 'referral') => void,
  entries: GiveawayEntryLimits = shippedEntryLimits(),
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
  periodStart: Date | null = getGiveawayEntryPeriodStart(),
  receipt?: ReceiptStep,
  entries: GiveawayEntryLimits = shippedEntryLimits(),
): GiveawayAccrualService {
  const repository = createGiveawayEntryRepository(database);
  const eligibility = createGiveawayEligibilityService(database, flags);

  async function accrue(
    subscriberId: string,
    method: 'base' | 'referral',
    sourceEdgeId?: string,
  ): Promise<boolean> {
    if (!(await eligibility.isEligible(subscriberId))) return false;
    if (periodStart === null) return false;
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
    if ((method === 'base' ? entries.join : entries.referralPerFriend) !== 1)
      return false;
    if (
      subscriber.verifiedAt === null ||
      subscriber.verifiedAt < periodStart ||
      subscriber.verifiedAt >= giveawayEntryPeriodEnd
    )
      return false;
    if (
      sourceEdgeId !== undefined &&
      !(await repository.confirmedEdgeBelongsTo(
        sourceEdgeId,
        subscriberId,
        periodStart,
        giveawayEntryPeriodEnd,
        true,
      ))
    )
      return false;
    const counts = await repository.limitCounts(subscriberId);
    if (counts.entryRows >= entries.cap) return false;
    if (method === 'referral' && counts.referralRows >= entries.referralMax)
      return false;

    const rules = currentRules();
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
  readonly receipt?: ReceiptStep;
  readonly entries?: GiveawayEntryLimits;
  /** `giveaway_entered`, once per credited entry, after the commit. */
  readonly onEntry?: (method: 'base' | 'referral') => void;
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
    const entries = options.entries ?? shippedEntryLimits();
    const periodStart =
      options.periodStart === undefined
        ? getGiveawayEntryPeriodStart()
        : options.periodStart;
    const repository = createGiveawayEntryRepository(connection);
    if ((await repository.lockSubscriber(subscriberId)) === null)
      return () => {};
    const rules = await options.currentRules();
    const service = createGiveawayAccrualServiceInTransaction(
      connection,
      options.flags,
      () => rules,
      periodStart,
      options.receipt,
      entries,
    );
    const methods: ('base' | 'referral')[] = [];
    if (await service.accrue(subscriberId, 'base')) methods.push('base');
    if (periodStart !== null && entries.referralMax > 0) {
      const edges = await repository.uncreditedEdges(
        subscriberId,
        periodStart,
        giveawayEntryPeriodEnd,
        entries.referralMax,
      );
      for (const edgeId of edges) {
        if (await service.accrue(subscriberId, 'referral', edgeId))
          methods.push('referral');
      }
    }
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
