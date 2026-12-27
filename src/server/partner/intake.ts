import { randomUUID } from 'node:crypto';
import { setTimeout as systemSleep } from 'node:timers/promises';

import {
  createCampaignFlagRepository,
  lockPartnerActivationFlag,
} from '../db/campaign-flags.ts';
import {
  createPartnerIntakeRepository,
  type PartnerIntakeInput,
  type PartnerIntakeRow,
} from '../db/partner-intake.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { createRateLimitBucketRepository } from '../db/rate-limit-bucket.ts';
import { tryInSavepoint, withTransaction } from '../db/transaction.ts';
import { campaignFlagRegistry } from '../flags/registry.ts';
import { maintenanceLoopIntervalMs } from '../subscriber/heartbeat-file.ts';
import { deriveEmailToken } from '../verification/token-derivation.ts';

import { emailApplicationSchema } from './fields.ts';
import {
  partnerApplicationMailLimit,
  partnerApplicationMailWindowMs,
} from './config.ts';

export const partnerIntakeResponseTargetMs = 500;
export const partnerIntakeBatchLimit = 100;
const retryDelaysMinutes = [1, 5, 30, 120] as const;

export function intakeResponseFloor(
  monotonicClock = () => Number(process.hrtime.bigint() / 1_000_000n),
  sleep: (milliseconds: number) => Promise<void> = systemSleep,
) {
  const started = monotonicClock();
  return async () => {
    const remaining =
      partnerIntakeResponseTargetMs - (monotonicClock() - started);
    if (remaining > 0) await sleep(Math.ceil(remaining));
  };
}

export async function recordPartnerIntake(
  database: DatabasePool,
  input: PartnerIntakeInput,
  now: Date,
  secret: string,
  challengeToken?: string,
): Promise<boolean> {
  return withTransaction(database, async (connection) => {
    const repository = createPartnerIntakeRepository(connection);
    await repository.lockIntakeAddress(input.email);
    const scope = `partner-form-intake:${input.kind}:${input.email}`;
    const windowThreshold = new Date(
      now.getTime() - partnerApplicationMailWindowMs,
    );
    const buckets = createRateLimitBucketRepository(connection);
    // A retry of the same accepted challenge stays neutral through the mail
    // window, including after the worker has removed the temporary payload.
    const receiptKey = challengeToken
      ? `partner-intake-receipt:${deriveEmailToken(`${scope}:${challengeToken}`, secret)}`
      : null;
    if (
      receiptKey !== null &&
      (await buckets.hasFreshWindow(receiptKey, windowThreshold))
    )
      return true;
    const addressKey = deriveEmailToken(scope, secret);
    const count = await buckets.consume(
      `partner-intake:${input.kind}:${addressKey}`,
      now,
      windowThreshold,
    );
    if (count > partnerApplicationMailLimit) return false;
    await repository.insert(randomUUID(), input, now);
    if (receiptKey !== null)
      await buckets.consume(receiptKey, now, windowThreshold);
    return true;
  });
}

/**
 * A processor may return work to run only once its transaction has committed
 * (E9-01's `partner_applied`). Work from a rolled-back attempt never runs.
 */
export type AfterIntakeCommit = () => void;

type ProcessIntake = (
  connection: DatabaseConnection,
  intake: PartnerIntakeRow,
) => Promise<void | AfterIntakeCommit>;

export function createPartnerIntakeJob(
  database: DatabasePool,
  dependencies: {
    readonly clock: () => Date;
    readonly application: ProcessIntake;
    readonly reportFailure: () => Promise<void>;
    readonly isEnabled?: (connection: DatabaseConnection) => Promise<boolean>;
  },
) {
  return {
    async run(limit = partnerIntakeBatchLimit) {
      const repository = createPartnerIntakeRepository(database);
      const now = dependencies.clock();
      await repository.purgeExpired(now, limit);
      for (const candidate of await repository.due(now, limit)) {
        let afterCommit: AfterIntakeCommit | undefined;
        const result = await withTransaction(database, async (connection) => {
          afterCommit = undefined;
          const work = createPartnerIntakeRepository(connection);
          // Erasure acquires the subscriber before purging intake for its address.
          const subject = await work.lockSubject(candidate.email_normalised);
          const item = await work.claim(candidate.id, dependencies.clock());
          if (item === null) return null;
          if (
            item.kind !== 'application' ||
            !emailApplicationSchema.safeParse(item.application).success
          ) {
            await work.remove(item.id);
            return false;
          }
          const succeeded = await tryInSavepoint(connection, async () => {
            await lockPartnerActivationFlag(connection);
            const enabled = dependencies.isEnabled
              ? await dependencies.isEnabled(connection)
              : ((
                  await createCampaignFlagRepository(connection).list([
                    'partners.enabled',
                  ])
                )[0]?.enabled ?? campaignFlagRegistry['partners.enabled']);
            if (
              enabled &&
              (subject === null ||
                subject.status === 'pending' ||
                subject.status === 'verified') &&
              !(await work.suppressed(item.email_normalised))?.suppressed
            ) {
              afterCommit =
                (await dependencies.application(connection, item)) ?? undefined;
            }
            return true;
          });
          const delay = retryDelaysMinutes[item.attempts];
          if (!succeeded) afterCommit = undefined;
          if (!succeeded && delay !== undefined) {
            const next = new Date(
              dependencies.clock().getTime() + delay * 60_000,
            );
            if (next < item.expires_at) {
              await work.retry(item.id, next);
              return null;
            }
          }
          await work.remove(item.id);
          return succeeded;
        });
        try {
          afterCommit?.();
        } catch {
          // Post-commit work is best-effort and never fails the intake.
        }
        if (result === false) await dependencies.reportFailure();
      }
    },
  };
}

export async function runPartnerIntake(
  job: ReturnType<typeof createPartnerIntakeJob>,
  reportFailure: () => Promise<void>,
  signal: AbortSignal,
) {
  while (!signal.aborted) {
    try {
      await job.run();
    } catch {
      await reportFailure();
    }
    try {
      await systemSleep(maintenanceLoopIntervalMs.email_dispatch, undefined, {
        signal,
      });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
