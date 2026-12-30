import {
  flagVerifiedAddressConflict,
  hasOtherVerifiedOwner,
  lockVerifiedAddress,
} from '../db/verified-address.ts';
import { verifiedAddressHash } from '../subscriber/signup.ts';
import { hashEmailToken } from './token-derivation.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { createAuditService } from '../audit/service.ts';
import { createReferralRepository } from '../db/referral.ts';
import { createVerificationCompletionRepository } from '../db/verification-completion.ts';
import { withTransaction } from '../db/transaction.ts';
import {
  createTransactionalEmailProducers,
  type TransactionalEmailProducers,
} from '../email/producers.ts';
import { flagLinkedIpRange } from '../fraud/service.ts';
import { createReferralService } from '../referral/service.ts';
import type { ReferralStatus } from '../referral/status.ts';
import {
  createGiveawayAccrualServiceInTransaction,
  type CurrentGiveawayRules,
} from '../giveaway/accrue.ts';
import type { FlagService } from '../flags/types.ts';
import type { UtmParameters } from '../referral/capture.ts';
import { isFrozen } from '../settings/index.ts';

import { createVerificationService } from './service.ts';
import type { ConsumeResult } from './types.ts';

/**
 * Thrown inside the transaction when a first use arrives at or after the
 * freeze (E6-03), so everything it did rolls back, the token included.
 */
export class SignupsClosedError extends Error {
  public constructor() {
    super('Sign-ups are closed.');
    this.name = 'SignupsClosedError';
  }
}

export interface VerificationCompletion {
  /** `closed`: a link not used before the freeze (E6-03). */
  readonly outcome: ConsumeResult | 'closed';
  readonly referralCode: string | null;
  readonly referralStatus: ReferralStatus | null;
}

export interface VerificationCompletionDependencies {
  /** Called only after the containing transaction commits. */
  readonly onCommitted?: (events: {
    readonly verified: {
      readonly createdAt: Date;
      readonly verifiedAt: Date;
      readonly utm: UtmParameters | null;
      readonly hasRef: boolean;
    } | null;
    readonly referralConfirmed: 'confirmed' | null;
    readonly giveawayMethods: readonly ('base' | 'referral')[];
  }) => void;
  readonly emailProducers?: TransactionalEmailProducers;
  readonly clock?: () => Date;
  readonly addressPepper?: string;
  readonly referralEnabled?: boolean;
  /** The freeze (E6-03); absent, 24 hours before `launch.at`. */
  readonly freezeAt?: Date | null;
  readonly giveaway?: {
    flags: Pick<FlagService, 'isEnabled'>;
    currentRules: () => CurrentGiveawayRules;
    periodStart?: Date | null;
    periodEnd?: Date | null;
    /** `campaign.giveaway1.openCountries`; defaults to the settings. */
    openCountries?: readonly string[];
  };
  /** Test-only fault injection that proves the whole completion rolls back. */
  readonly afterStep?: (step: VerificationCompletionStep) => Promise<void>;
}

export type VerificationCompletionStep =
  'verified' | 'referral-code' | 'referral-confirmed';

export interface VerificationCompletionSteps {
  readonly verified: {
    readonly createdAt: Date;
    readonly verifiedAt: Date;
    readonly utm: UtmParameters | null;
    readonly hasRef: boolean;
  } | null;
  readonly referralConfirmed: 'confirmed' | null;
  readonly giveawayMethods: readonly ('base' | 'referral')[];
}

/**
 * The durable verification steps, inside the caller's transaction. A `fresh`
 * completion verifies a `pending` subscriber: it promotes pending marketing
 * consent, allocates the referral code,
 * confirms the referral edge, raises the linked-IP-range review flag when the
 * referrer's IP-prefix hash matches (E8-02), accrues the giveaway base entry and
 * queues the welcome email. A replay only repeats the idempotent code allocation and
 * edge confirmation. `/verify` runs it after consuming a `verify` token, and
 * the partner application's confirmation (E11.7-05, D-050) after consuming a
 * `partner_application` token for a `pending` subscriber, so a member created
 * by an application is identical to a waitlist signup. From the freeze on
 * (E6-03) a fresh completion throws `SignupsClosedError`: this is the only
 * place a member becomes verified, so nothing confirmed later counts.
 */
export async function completeVerificationInTransaction(
  connection: DatabaseConnection,
  subscriberId: string,
  fresh: boolean,
  dependencies: Omit<
    VerificationCompletionDependencies,
    'clock' | 'emailProducers' | 'onCommitted' | 'referralEnabled'
  > & {
    readonly clock: () => Date;
    readonly producers: TransactionalEmailProducers;
  },
): Promise<VerificationCompletionSteps> {
  const { clock, producers } = dependencies;
  const referral = createReferralService(connection);
  const completion = createVerificationCompletionRepository(connection);
  let verifiedEvent: VerificationCompletionSteps['verified'] = null;
  let giveawayMethods: readonly ('base' | 'referral')[] = [];

  if (fresh) {
    // Keep fresh completions serialised as they update verification, referral
    // counters and giveaway entries together.
    await completion.lockFreshCompletion();
    const verificationTime = clock();
    if (isFrozen(verificationTime, dependencies.freezeAt))
      throw new SignupsClosedError();
    const verified = await completion.markVerified(
      subscriberId,
      verificationTime,
    );
    if (verified !== 1) {
      throw new Error(
        'A fresh verification token did not verify a pending subscriber.',
      );
    }
    const source = await completion.sourceFacts(subscriberId);
    if (source !== null)
      verifiedEvent = { ...source, verifiedAt: verificationTime };
    const consentVersion = await completion.promotePendingMarketingConsent(
      subscriberId,
      verificationTime,
    );
    if (consentVersion !== null) {
      await createAuditService(connection).record({
        action: 'consent.marketing_granted',
        actor: 'subscriber',
        detail: { source: 'signup', version: consentVersion },
        subjectId: subscriberId,
        subjectType: 'subscriber',
      });
    }
    await dependencies.afterStep?.('verified');
  }

  // The flag gates only display/new attribution. Code allocation and an
  // already-recorded edge must continue to completion even while it is off;
  // running these idempotently on replay also repairs rows stranded by the
  // former flag-off behaviour.
  await referral.generateCode(subscriberId);
  await dependencies.afterStep?.('referral-code');
  const referralConfirmed = await referral.confirm(subscriberId, clock());
  await dependencies.afterStep?.('referral-confirmed');
  if (fresh) {
    // E8-02: the linked-IP-range review flag, in this transaction so a failure
    // rolls the completion back instead of losing the flag.
    await flagLinkedIpRange(subscriberId, connection);
  }
  if (verifiedEvent !== null && dependencies.giveaway !== undefined) {
    giveawayMethods = await createGiveawayAccrualServiceInTransaction(
      connection,
      dependencies.giveaway.flags,
      dependencies.giveaway.currentRules,
      dependencies.giveaway.periodStart,
      producers.receipt,
      undefined,
      dependencies.giveaway.periodEnd,
      dependencies.giveaway.openCountries,
    ).accrueForVerification(subscriberId);
  }
  if (fresh) {
    await producers.welcome(connection, subscriberId);
  }
  return { verified: verifiedEvent, referralConfirmed, giveawayMethods };
}

/**
 * The E3-07 completion boundary. A successful verification commits every
 * durable verification/referral mutation together. Replays retain the same
 * successful outcome without repeating fresh verification work.
 */
export function createVerificationCompletionService(
  database: DatabasePool,
  dependencies: VerificationCompletionDependencies = {},
): (token: string) => Promise<VerificationCompletion> {
  const clock = dependencies.clock ?? (() => new Date());
  const referralEnabled = dependencies.referralEnabled ?? true;
  const producers =
    dependencies.emailProducers ??
    createTransactionalEmailProducers(database, clock);

  return async (token) => {
    if (token === '') {
      return {
        outcome: 'invalid',
        referralCode: null,
        referralStatus: null,
      };
    }

    let verifiedEvent: {
      createdAt: Date;
      verifiedAt: Date;
      utm: UtmParameters | null;
      hasRef: boolean;
    } | null = null;
    let referralConfirmed: 'confirmed' | null = null;
    let giveawayMethods: readonly ('base' | 'referral')[] = [];
    const result = await withTransaction(database, async (connection) => {
      const completion = createVerificationCompletionRepository(connection);
      const subject = await completion.addressForVerification(
        hashEmailToken(token),
      );
      const address = subject?.email_normalised;
      if (subject?.steam_id64 != null && address != null) {
        await lockVerifiedAddress(connection, address);
        if (
          subject.status === 'pending' &&
          (await hasOtherVerifiedOwner(connection, subject.id, address))
        ) {
          await flagVerifiedAddressConflict(
            connection,
            subject.id,
            verifiedAddressHash(address, dependencies.addressPepper),
          );
          return {
            outcome: 'invalid' as const,
            referralCode: null,
            referralStatus: null,
          };
        }
      }
      const verification = createVerificationService(connection, { clock });
      const consumed = await verification.consumeForVerification(token);
      if (consumed.outcome === 'invalid' || consumed.outcome === 'expired') {
        return {
          outcome: consumed.outcome,
          referralCode: null,
          referralStatus: null,
        };
      }
      if (consumed.subscriberId === null) {
        throw new Error(
          'A successful verification consume requires a subscriber.',
        );
      }

      const subscriberId = consumed.subscriberId;
      const referral = createReferralService(connection);
      const repository = createReferralRepository(connection);

      const steps = await completeVerificationInTransaction(
        connection,
        subscriberId,
        consumed.outcome === 'verified',
        { ...dependencies, clock, producers },
      );
      verifiedEvent = steps.verified;
      referralConfirmed = steps.referralConfirmed;
      giveawayMethods = steps.giveawayMethods;

      const subscriber = await repository.findSubscriber(subscriberId);
      if (subscriber === null || subscriber.status !== 'verified') {
        throw new Error(
          'A successful verification subscriber could not be read.',
        );
      }

      return {
        outcome: consumed.outcome,
        referralCode: referralEnabled ? subscriber.referral_code : null,
        referralStatus: await referral.status(subscriberId),
      };
    }).catch((error: unknown) => {
      if (!(error instanceof SignupsClosedError)) throw error;
      return {
        outcome: 'closed' as const,
        referralCode: null,
        referralStatus: null,
      };
    });
    if (
      verifiedEvent !== null ||
      referralConfirmed !== null ||
      giveawayMethods.length > 0
    ) {
      try {
        dependencies.onCommitted?.({
          verified: verifiedEvent,
          referralConfirmed,
          giveawayMethods,
        });
      } catch {
        // A committed verification cannot fail because telemetry is unavailable.
      }
    }
    return result;
  };
}
