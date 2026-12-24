import { randomBytes, randomUUID } from 'node:crypto';

import { createAuditService } from '../audit/service.ts';
import {
  getReferralAttributionConfiguration,
  type ReferralAttributionConfiguration,
} from '../config.ts';
import { createCampaignFlagRepository } from '../db/campaign-flags.ts';
import { createReferralAttributionHealthRepository } from '../db/referral-attribution-health.ts';
import {
  createReferralRepository,
  type ReferralRepository,
} from '../db/referral.ts';
import { createFraudFlagRepository } from '../db/fraud-flag.ts';
import { createReferralCodeRepository } from '../db/referral-code.ts';
import { createPartnerAttributionRepository } from '../db/partner-attribution.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { createFlagServiceWithDependencies } from '../flags/service.ts';

import { referralCodeAlphabet, referralCodeLength } from './config.ts';
import { referralPrefill } from './capture.ts';
import { normaliseReferralCodeForLookup } from './code-registry.ts';
import {
  partnerAttributionEnabled,
  partnerAttributionEnabledForWrite,
} from './partner-attribution-flag.ts';
import { computeReferralStatus, type ReferralStatus } from './status.ts';
import {
  createReferralAttributionHealth,
  type ReferralAttributionHealth,
} from './attribution-health.ts';

const maximumCodeAttempts = 10;
const attributableReferredStatuses = new Set(['signed_in', 'pending']);
export const referralCounterRepairMaximumLimit = 1_000;

export interface ReferralServiceDependencies {
  readonly attributionConfiguration?: ReferralAttributionConfiguration;
  readonly isReferralEnabled?: () => Promise<boolean>;
  readonly clock?: () => Date;
  readonly createCode?: () => string;
}

export interface ReferralCounterRepairResult {
  readonly checked: number;
  readonly corrected: number;
}

export type AttributeResult =
  | { readonly kind: 'attributed' }
  | { readonly kind: 'self_referral' }
  | { readonly kind: 'unavailable_code' }
  | { readonly kind: 'unattributed' };

export interface ReferralService {
  attributionHealth(): Promise<ReferralAttributionHealth>;
  attribute(
    referredId: string,
    code: string,
    allowAttribution?: boolean,
    method?: 'link' | 'code',
  ): Promise<AttributeResult>;
  /** 'confirmed' when this call confirmed the edge; null on a no-op. */
  confirm(referredId: string, now: Date): Promise<'confirmed' | null>;
  generateCode(subscriberId: string): Promise<string>;
  getReferralCode(subscriberId: string): Promise<string | null>;
  lookupCode(code: string): Promise<string | null>;
  recomputeCounters(limit: number): Promise<ReferralCounterRepairResult>;
  status(subscriberId: string): Promise<ReferralStatus>;
}

/**
 * Referral operations. Attribution writes the first-touch edge at the friend's
 * first Steam sign-in (E4-05); confirmation runs in the verification
 * transaction once the friend is a verified member.
 */
export function createReferralService(
  database: DatabaseConnection | DatabasePool,
  dependencies: ReferralServiceDependencies = {},
): ReferralService {
  const createCode = dependencies.createCode ?? createReferralCode;
  const clock = dependencies.clock ?? (() => new Date());
  const flagService = createFlagServiceWithDependencies(
    createCampaignFlagRepository(database),
    async () => {
      throw new Error('Referral health flag reader is read-only.');
    },
    { now: () => clock().getTime() },
  );
  const attributionHealth = createReferralAttributionHealth(
    createReferralAttributionHealthRepository(database),
    dependencies.attributionConfiguration ??
      getReferralAttributionConfiguration(),
    dependencies.isReferralEnabled ??
      (() => flagService.isEnabled('referral.enabled')),
    clock,
  );
  return createReferralServiceWithRepository(
    createReferralRepository(database),
    createCode,
    isDatabasePool(database)
      ? (operation) =>
          withTransaction(database, async (connection) => operation(connection))
      : async (operation) => operation(database),
    attributionHealth,
  );
}

type ReferralTransaction = <Result>(
  operation: (connection: DatabaseConnection) => Promise<Result>,
) => Promise<Result>;

export function createReferralCode(): string {
  let code = '';
  const unbiasedMaximum = 256 - (256 % referralCodeAlphabet.length);

  while (code.length < referralCodeLength) {
    const remaining = referralCodeLength - code.length;
    for (const value of randomBytes(remaining)) {
      if (value >= unbiasedMaximum) {
        continue;
      }
      code += referralCodeAlphabet.charAt(value % referralCodeAlphabet.length);
      if (code.length === referralCodeLength) {
        break;
      }
    }
  }
  return code;
}

function createReferralServiceWithRepository(
  repository: ReferralRepository,
  createCode: () => string,
  runTransaction: ReferralTransaction,
  attributionHealth: () => Promise<ReferralAttributionHealth>,
): ReferralService {
  return {
    attributionHealth,
    async attribute(
      referredId,
      code,
      allowAttribution = true,
      method = 'link',
    ) {
      const unavailable = {
        kind: method === 'code' ? 'unavailable_code' : 'unattributed',
      } as const;
      if (method === 'code' && referralPrefill(code) === '') return unavailable;
      return runTransaction(async (connection) => {
        const transactionalRepository = createReferralRepository(connection);
        const attribution = createPartnerAttributionRepository(connection);
        const normalised = normaliseReferralCodeForLookup(code);
        const owner = await attribution.findCodeOwner(normalised);
        if (owner === null) {
          return unavailable;
        }
        const referrerId = owner.referrer_id;
        const partnerCode = owner.owner_kind === 'partner' ? normalised : null;
        // A member is keyed by its unique SteamID64, so a code its own member
        // holds is a self-referral by SteamID64.
        const selfReferral = referrerId === referredId;
        if (selfReferral || !allowAttribution) {
          if (
            (selfReferral || method === 'code') &&
            partnerCode !== null &&
            (!(await partnerAttributionEnabled(connection)) ||
              (await attribution.findLivePartner(referrerId, partnerCode)) ===
                null)
          ) {
            return unavailable;
          }
          if (!selfReferral) return { kind: 'unattributed' };
          await createFraudFlagRepository(connection).insertSelfReferralFlag({
            id: randomUUID(),
            subscriberId: referredId,
          });
          return { kind: 'self_referral' };
        }

        // Verification takes the referred row before the referrer. Hold that
        // order here, then take the same referrer lock as confirms and voids.
        // E4-05: the edge is written at the friend's first Steam sign-in
        // (`signed_in`); a friend who has not yet verified may still carry it.
        const referred =
          await transactionalRepository.lockSubscriber(referredId);
        if (
          referred === null ||
          !attributableReferredStatuses.has(referred.status)
        )
          return { kind: 'unattributed' };
        const referrer =
          await transactionalRepository.lockSubscriber(referrerId);
        if (
          referrer === null ||
          referrer.status === 'erasure_pending' ||
          referrer.status === 'erased'
        ) {
          return unavailable;
        }
        const partner = (await partnerAttributionEnabledForWrite(connection))
          ? await attribution.findLivePartner(referrerId, partnerCode)
          : null;
        if (partnerCode !== null && partner === null) return unavailable;

        const count =
          await transactionalRepository.countConfirmedEdges(referrerId);
        const inserted = await transactionalRepository.insertAttributedEdge(
          randomUUID(),
          referrerId,
          referredId,
          count,
          partner?.id ?? null,
          method,
        );
        if (inserted === 0) {
          return { kind: 'unattributed' };
        }

        const assigned = await transactionalRepository.assignReferrer(
          referredId,
          referrerId,
        );
        if (assigned !== 1) {
          throw new Error(
            'Referral attribution could not assign its referrer.',
          );
        }
        return { kind: 'attributed' };
      });
    },
    async confirm(referredId, now) {
      return runTransaction(async (connection) => {
        const transactionalRepository = createReferralRepository(connection);
        const referred =
          await transactionalRepository.lockSubscriber(referredId);
        if (referred?.status !== 'verified') return null;
        const candidate =
          await transactionalRepository.findEdgeForConfirmation(referredId);
        if (candidate === null) {
          return null;
        }

        // Serialising confirmations for one referrer ensures two real people
        // verifying together each see the other's edge in the recompute.
        const current = await transactionalRepository.lockSubscriber(
          candidate.referrer_id,
        );
        if (current === null) {
          throw new Error('The referral edge referrer could not be read.');
        }

        // Outgoing erasure may have cleared this edge while the lock waited.
        const edge =
          await transactionalRepository.findEdgeForConfirmation(referredId);
        if (edge === null) return null;
        const confirmed = await transactionalRepository.confirmEdge(
          referredId,
          now,
        );
        if (confirmed !== 1) {
          throw new Error('The referral edge could not be confirmed.');
        }

        await transactionalRepository.recomputeReferralCounter(
          edge.referrer_id,
        );
        if (edge.partner_id !== null) {
          await transactionalRepository.recomputeReferralCounter(referredId);
        }
        return 'confirmed';
      });
    },

    async generateCode(subscriberId) {
      return runTransaction(async (connection) => {
        const transactionalRepository = createReferralRepository(connection);
        const registry = createReferralCodeRepository(connection);
        // The row lock serialises concurrent allocation for one subscriber, so
        // a replay waits and then returns the code the first call assigned.
        const subscriber =
          await transactionalRepository.lockSubscriber(subscriberId);
        if (subscriber === null) {
          throw new Error('A referral code requires an existing subscriber.');
        }
        if (subscriber.referral_code !== null) {
          return subscriber.referral_code;
        }
        if (subscriber.status !== 'verified') {
          throw new Error('A referral code requires a verified subscriber.');
        }

        for (let attempt = 0; attempt < maximumCodeAttempts; attempt += 1) {
          const code = createCode();
          // The shared registry (E11.7-01) is the one namespace for member and
          // partner codes: a code any owner holds, in any case, is regenerated.
          if (!(await registry.claimMemberCode(code, subscriberId))) {
            continue;
          }
          if (
            (await transactionalRepository.assignReferralCode(
              subscriberId,
              code,
            )) !== 1
          ) {
            throw new Error('The claimed referral code could not be assigned.');
          }
          return code;
        }

        throw new Error('Could not allocate a unique referral code.');
      });
    },

    async getReferralCode(subscriberId) {
      return repository.findCode(subscriberId);
    },

    async lookupCode(code) {
      return runTransaction(async (connection) => {
        const attribution = createPartnerAttributionRepository(connection);
        const normalised = normaliseReferralCodeForLookup(code);
        const owner = await attribution.findCodeOwner(normalised);
        if (owner === null || owner.owner_kind === 'member')
          return owner?.referrer_id ?? null;
        if (!(await partnerAttributionEnabled(connection))) return null;
        const partner = await attribution.findLivePartner(
          owner.referrer_id,
          normalised,
        );
        return partner === null ? null : owner.referrer_id;
      });
    },

    async recomputeCounters(limit) {
      assertCounterRepairLimit(limit);
      return runTransaction(async (connection) => {
        const transactionalRepository = createReferralRepository(connection);
        const subscriberIds =
          await transactionalRepository.findSubscriberIdsForCounterRepair(
            limit,
          );
        let corrected = 0;
        for (const subscriberId of subscriberIds) {
          if (
            await transactionalRepository.recomputeReferralCounter(subscriberId)
          ) {
            corrected += 1;
          }
        }
        await createAuditService(connection).record({
          action: 'referral.counters_repaired',
          actor: 'system:referral-counter-repair',
          detail: { checked: subscriberIds.length, corrected, limit },
          subjectId: 'daily',
          subjectType: 'referral_counter_repair',
        });
        return { checked: subscriberIds.length, corrected };
      });
    },

    async status(subscriberId) {
      const subscriber = await repository.findSubscriber(subscriberId);
      if (
        subscriber === null ||
        subscriber.status !== 'verified' ||
        subscriber.referral_code === null
      ) {
        throw new Error(
          'Referral status requires a verified subscriber with a referral code.',
        );
      }

      const [giveawayEntries, ownRank] = await Promise.all([
        repository.findGiveawayEntryTotal(subscriberId),
        repository.findOwnReferralRank(subscriberId),
      ]);

      return computeReferralStatus(
        subscriber.confirmed_referrals,
        subscriber.referral_code,
        {
          giveawayEntries,
          ownRank,
        },
      );
    },
  };
}

function assertCounterRepairLimit(limit: number): void {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > referralCounterRepairMaximumLimit
  ) {
    throw new RangeError(
      `A counter repair limit must be between 1 and ${referralCounterRepairMaximumLimit}.`,
    );
  }
}

function isDatabasePool(
  database: DatabaseConnection | DatabasePool,
): database is DatabasePool {
  return 'connect' in database;
}
