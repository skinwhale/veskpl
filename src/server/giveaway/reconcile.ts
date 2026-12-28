import { createAuditService } from '../audit/service.ts';
import { ConfigurationError } from '../config.ts';
import { createGiveawayEntryRepository } from '../db/giveaway-entry.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { createTransactionalEmailProducers } from '../email/producers.ts';
import type { FlagService } from '../flags/types.ts';
import { getCampaignSettings } from '../settings/index.ts';

import {
  createGiveawayAccrualServiceInTransaction,
  entryPeriodEnd,
  entryPeriodStart,
  type CurrentGiveawayRules,
} from './accrue.ts';

export const giveawayReconciliationMaximumLimit = 1_000;

export function createGiveawayEntryReconciliationJob(
  database: DatabasePool,
  flags: Pick<FlagService, 'isEnabled'>,
  currentRules: () => Promise<CurrentGiveawayRules>,
  periodStart?: Date | null,
  clock: () => Date = () => new Date(),
  onEntry?: (method: 'base' | 'referral') => void,
  periodEnd?: Date | null,
): { run(limit: number): Promise<{ checked: number; accrued: number }> } {
  const receipt = createTransactionalEmailProducers(database, clock).receipt;
  return {
    async run(limit) {
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > giveawayReconciliationMaximumLimit
      ) {
        throw new RangeError(
          'Giveaway reconciliation limit must be 1 to 1000.',
        );
      }
      const entered: ('base' | 'referral')[] = [];
      const result = await withTransaction(database, async (connection) => {
        const enabled = await flags.isEnabled('giveaway.open');
        const rules = enabled ? await currentRules() : null;
        const start =
          rules === null ? null : entryPeriodStart(periodStart, rules);
        if (rules !== null && start === null) {
          throw new ConfigurationError(
            'WAITLIST_LIVE_AT',
            'and a rules version with entriesFrom are required while giveaway.open is on',
          );
        }
        // Only what was earned before the close is credited (item 11).
        const close = entryPeriodEnd(periodEnd);
        const candidates =
          rules !== null && start !== null
            ? await createGiveawayEntryRepository(
                connection,
              ).missingEntitlements(
                start,
                close,
                limit,
                getCampaignSettings().campaign.giveaway1.entries,
              )
            : [];
        let accrued = 0;
        if (rules !== null && candidates.length > 0) {
          const service = createGiveawayAccrualServiceInTransaction(
            connection,
            flags,
            () => rules,
            start,
            receipt,
            undefined,
            close,
          );
          for (const candidate of candidates) {
            if (
              await service.accrue(
                candidate.subscriberId,
                candidate.method,
                candidate.sourceEdgeId ?? undefined,
              )
            ) {
              accrued += 1;
              entered.push(candidate.method);
            }
          }
        }
        await createAuditService(connection).record({
          action: 'giveaway.entries_backfilled',
          actor: 'system:giveaway-reconciliation',
          subjectId: 'giveaway-entry-ledger',
          subjectType: 'giveaway_entry',
          detail: { checked: candidates.length, accrued, limit, enabled },
        });
        return { checked: candidates.length, accrued };
      });
      for (const method of entered) {
        try {
          onEntry?.(method);
        } catch {
          /* Ledger commit is authoritative. */
        }
      }
      return result;
    },
  };
}
