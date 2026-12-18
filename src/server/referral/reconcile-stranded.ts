import { createReferralRepository } from '../db/referral.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';

import { createReferralService } from './service.ts';

export interface StrandedReferralReconciliationDependencies {
  readonly clock?: () => Date;
  readonly onConfirmed?: () => void;
}

/** Repairs only the legacy shape created by the former flag-off completion bug. */
export function createStrandedReferralReconciliationJob(
  database: DatabasePool,
  dependencies: StrandedReferralReconciliationDependencies = {},
): { run(limit: number): Promise<number> } {
  const clock = dependencies.clock ?? (() => new Date());
  return {
    async run(limit) {
      const referredIds =
        await createReferralRepository(
          database,
        ).findStrandedVerifiedReferralIds(limit);
      for (const referredId of referredIds) {
        const confirmed = await withTransaction(
          database,
          async (connection) => {
            return createReferralService(connection).confirm(
              referredId,
              clock(),
            );
          },
        );
        if (confirmed !== null) {
          try {
            dependencies.onConfirmed?.();
          } catch {
            /* Repair remains committed. */
          }
        }
      }
      return referredIds.length;
    },
  };
}
