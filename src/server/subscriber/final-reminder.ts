import type { DatabasePool } from '../db/pool.ts';
import { createSubscriberMaintenanceRepository } from '../db/subscriber-maintenance.ts';
import { createEmailRepository } from '../db/email.ts';
import { withTransaction } from '../db/transaction.ts';
import { createEmailQueue } from '../email/queue.ts';
import { createVerificationService } from '../verification/service.ts';

export const finalReminderBatchSize = 500;

const finalReminderWindowMs = 24 * 60 * 60 * 1_000;

/**
 * The final reminder goes out in the day before the freeze (E6-03, founder
 * 2026-12-28), while a confirmation still counts. Outside that day it throws.
 */
export function assertFinalReminderWindow(
  now: Date,
  freezeAt: Date | null,
): void {
  if (freezeAt === null)
    throw new Error('launch.at is empty, so there is no freeze to remind of.');
  const left = freezeAt.getTime() - now.getTime();
  if (left <= 0)
    throw new Error(
      `The freeze was at ${freezeAt.toISOString()}; a confirmation no longer counts.`,
    );
  if (left > finalReminderWindowMs)
    throw new Error(
      `Send the final reminder in the 24 hours before the freeze at ${freezeAt.toISOString()}.`,
    );
}

export function createFinalReminderJob(
  database: DatabasePool,
  clock: () => Date,
) {
  return {
    async run(afterId: string | null, limit = finalReminderBatchSize) {
      const rows = await createSubscriberMaintenanceRepository(
        database,
      ).listFinalReminderCandidates(afterId, limit);
      let queued = 0;
      for (const row of rows) {
        queued += Number(
          await withTransaction(database, async (connection) => {
            if (
              !(await createSubscriberMaintenanceRepository(
                connection,
              ).lockFinalReminderCandidate(row))
            )
              return false;
            const businessKey = `verify-reminder-final:${row.subscriber_id}${row.submission_suffix}`;
            if (
              await createEmailRepository(connection).findByBusinessKey(
                businessKey,
              )
            )
              return false;
            const token = await createVerificationService(connection, {
              clock,
            }).issue(row.subscriber_id, 'verify');
            return createEmailQueue(database, clock).queue(
              {
                subscriberId: row.subscriber_id,
                businessKey,
                template: 'verification_reminder',
                provider: 'resend',
                payload: { token_id: token.id },
              },
              connection,
            );
          }),
        );
      }
      return {
        scanned: rows.length,
        queued,
        afterId: rows.at(-1)?.subscriber_id ?? afterId,
      };
    },
  };
}
