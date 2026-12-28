import type { DatabasePool } from '../db/pool.ts';
import {
  createSubscriberMaintenanceRepository,
  type SubscriberMaintenanceRepository,
  type VerificationReminderOffsetHours,
} from '../db/subscriber-maintenance.ts';
import { withTransaction } from '../db/transaction.ts';
import { createEmailRepository } from '../db/email.ts';
import { createEmailQueue } from '../email/queue.ts';
import { isFrozen } from '../settings/index.ts';
import { createVerificationService } from '../verification/service.ts';

export const verificationReminderOffsetsHours = [1, 24, 72] as const;

export interface VerificationReminderRun {
  readonly queued: number;
  readonly scanned: number;
}

export interface VerificationReminderJob {
  run(limit: number): Promise<VerificationReminderRun>;
}

export interface VerificationReminderDependencies {
  readonly clock?: () => Date;
  /** The freeze (E6-03); absent, 24 hours before `launch.at`. */
  readonly freezeAt?: Date | null;
}

export function verificationReminderBusinessKey(
  subscriberId: string,
  offsetHours: VerificationReminderOffsetHours,
  submissionSuffix = '',
): string {
  return `verify-reminder:${subscriberId}:${offsetHours}h${submissionSuffix}`;
}

export function createVerificationReminderJob(
  database: DatabasePool,
  dependencies: VerificationReminderDependencies = {},
): VerificationReminderJob {
  return createVerificationReminderJobWithRepository(
    createSubscriberMaintenanceRepository(database),
    database,
    dependencies.clock ?? (() => new Date()),
    dependencies.freezeAt,
  );
}

function createVerificationReminderJobWithRepository(
  repository: SubscriberMaintenanceRepository,
  database: DatabasePool,
  clock: () => Date,
  freezeAt?: Date | null,
): VerificationReminderJob {
  return {
    async run(limit) {
      // E6-03: a link sent from the freeze on could not be used.
      if (isFrozen(clock(), freezeAt)) return { queued: 0, scanned: 0 };
      const due = await repository.listDueVerificationReminders(clock(), limit);
      let queued = 0;

      for (const reminder of due) {
        queued += Number(
          await withTransaction(database, async (connection) => {
            if (
              !(await createSubscriberMaintenanceRepository(
                connection,
              ).lockPendingSubscriber(reminder))
            )
              return false;
            const businessKey = verificationReminderBusinessKey(
              reminder.subscriber_id,
              reminder.offset_hours,
              reminder.submission_suffix,
            );
            if (
              await createEmailRepository(connection).findByBusinessKey(
                businessKey,
              )
            ) {
              return false;
            }
            const issued = await createVerificationService(connection, {
              clock,
            }).issue(reminder.subscriber_id, 'verify');
            return createEmailQueue(database, clock).queue(
              {
                subscriberId: reminder.subscriber_id,
                businessKey,
                template: 'verification_reminder',
                provider: 'resend',
                payload: { token_id: issued.id },
              },
              connection,
            );
          }),
        );
      }

      return { queued, scanned: due.length };
    },
  };
}
