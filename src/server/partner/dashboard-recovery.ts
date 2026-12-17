import { randomUUID } from 'node:crypto';

import { createEmailRepository } from '../db/email.ts';
import { createFraudFlagRepository } from '../db/fraud-flag.ts';
import { createPartnerDashboardRepository } from '../db/partner-dashboard.ts';
import type { PartnerIntakeRow } from '../db/partner-intake.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { createEmailQueue } from '../email/queue.ts';
import { consumeRateLimit } from '../ratelimit/consume.ts';
import { normaliseEmail } from '../subscriber/normalise-email.ts';
import type { TurnstileOutcome } from '../turnstile/verify.ts';
import { createVerificationService } from '../verification/service.ts';

import { intakeResponseFloor, recordPartnerIntake } from './intake.ts';
import {
  partnerApplicationIpLimit,
  partnerApplicationIpWindowMs,
  partnerApplicationLimits,
  partnerApplicationStrictIpLimit,
  partnerDashboardRecoveryTemplate,
} from './config.ts';

export type DashboardRecoveryOutcome =
  | 'accepted'
  | 'challenge_failed'
  | 'invalid_email'
  | 'paused'
  | 'rate_limited'
  | 'unavailable';

interface RecoveryDependencies {
  readonly clock?: () => Date;
  readonly monotonicClock?: () => number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly isEnabled: () => Promise<boolean>;
  readonly hashIpPrefix: (address: string) => string | null;
  readonly verifyTurnstile: (token: string) => Promise<TurnstileOutcome>;
  readonly tokenSecret: string;
}

export function createPartnerDashboardRecovery(
  database: DatabasePool,
  dependencies: RecoveryDependencies,
) {
  const clock = dependencies.clock ?? (() => new Date());

  return async (
    form: FormData,
    clientAddress: string,
  ): Promise<DashboardRecoveryOutcome> => {
    const value = form.get('turnstile_token');
    const challengeToken = typeof value === 'string' ? value : '';
    const challenge = await dependencies
      .verifyTurnstile(challengeToken)
      .catch(() => 'unavailable' as const);
    if (challenge === 'rejected') return 'challenge_failed';
    if (!(await dependencies.isEnabled())) return 'paused';

    const start = clock();
    const strict = challenge === 'unavailable';
    const prefix = dependencies.hashIpPrefix(clientAddress);
    if (
      prefix === null ||
      (await consumeRateLimit(
        database,
        `partner-dashboard:recover:ip:${strict ? 'strict:' : ''}${prefix}`,
        partnerApplicationIpWindowMs,
        start,
      )) >
        (strict ? partnerApplicationStrictIpLimit : partnerApplicationIpLimit)
    ) {
      return 'rate_limited';
    }

    const raw = form.get('email_address');
    const address =
      typeof raw === 'string' && raw.length <= partnerApplicationLimits.email
        ? normaliseEmail(raw)
        : null;
    if (address === null) return 'invalid_email';

    const waitForFloor = intakeResponseFloor(
      dependencies.monotonicClock,
      dependencies.sleep,
    );
    try {
      const recorded = await recordPartnerIntake(
        database,
        {
          kind: 'recovery',
          email: address.normalised,
          challengeTimedOut: strict,
        },
        clock(),
        dependencies.tokenSecret,
        challengeToken,
      );
      return recorded ? 'accepted' : 'rate_limited';
    } catch {
      return 'unavailable';
    } finally {
      await waitForFloor();
    }
  };
}

export function createPartnerRecoveryProcessor(
  database: DatabasePool,
  clock: () => Date,
  tokenSecret: string,
) {
  return async (connection: DatabaseConnection, intake: PartnerIntakeRow) => {
    const repository = createPartnerDashboardRepository(connection);
    const subscriber = await repository.lockSubscriberForRecovery(
      intake.email_normalised,
    );
    if (subscriber === null) return;
    const owner = await repository.lockEligibleOwner(subscriber.id);
    if (owner === null) return;
    const recipient = await createEmailRepository(connection).recipient(
      subscriber.id,
    );
    if (recipient === null || recipient.suppressed) return;

    const issued = await createVerificationService(connection, {
      clock,
      tokenSecret: tokenSecret,
    }).issue(subscriber.id, 'partner_dashboard');
    const queued = await createEmailQueue(database, clock).queue(
      {
        businessKey: `partner-dashboard-link:${issued.id}`,
        subscriberId: subscriber.id,
        template: partnerDashboardRecoveryTemplate,
        provider: 'resend',
        payload: { token_id: issued.id },
        expiresAt: issued.expiresAt,
      },
      connection,
    );
    if (
      !queued ||
      (await repository.setCurrentLink(owner.id, issued.id)) !== 1
    ) {
      throw new Error('The dashboard link could not be queued.');
    }
    if (intake.challenge_timed_out) {
      await createFraudFlagRepository(connection).insertChallengeTimeoutFlag({
        id: randomUUID(),
        subscriberId: subscriber.id,
      });
    }
  };
}
