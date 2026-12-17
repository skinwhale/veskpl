import { createAuditService } from '../audit/service.ts';
import { assertCutoverEligible, lockHandoffFreeze } from '../db/handoff.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { createFlagService } from '../flags/service.ts';

export async function recordHandoffFreeze(
  database: DatabasePool,
  actor: string,
  mode: 'operational' | 'local_rehearsal',
): Promise<void> {
  if (!actor.trim()) throw new Error('A named freeze operator is required.');
  if (await createFlagService(database).isEnabled('signup.enabled'))
    throw new Error('Close signups before recording the full freeze.');
  await withTransaction(database, async (connection) => {
    await lockHandoffFreeze(connection);
    await assertCutoverEligible(connection);
    await createAuditService(connection).record({
      action: 'handoff.frozen',
      actor,
      subjectType: 'handoff',
      subjectId: null,
      detail: { mode },
    });
  });
}
