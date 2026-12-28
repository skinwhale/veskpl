import { randomUUID } from 'node:crypto';
import { resolveMx } from 'node:dns/promises';
import { domainToASCII } from 'node:url';

import { createAuditService } from '../audit/service.ts';
import { createDomainAllowRepository } from '../db/domain-allow.ts';
import { findDuplicateIdentityMatches } from '../db/duplicate-identity.ts';
import { createFraudFlagRepository } from '../db/fraud-flag.ts';
import { createIpVelocityRepository } from '../db/ip-velocity.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';

import { isBlocklistedDomain } from './blocklist.ts';
import { createFraudReviewService, type FraudReviewService } from './review.ts';

export const mxLookupTimeoutMs = 1_500;
export const mxCacheTtlMs = 15 * 60 * 1_000;
export const mxCacheMaximumEntries = 10_000;
export const duplicateIdentityEvidenceLimit = 20;
export const duplicateIdentityRuleVersion = 1;
export const linkedIpRangeRuleVersion = 1;

export type FraudScreenReject = 'blocked_domain' | 'invalid_email';
export type FraudScreenFlag = 'no_mx';

export interface IpVelocityConfiguration {
  readonly threshold: number;
  readonly windowMinutes: number;
}

export interface ScreenInput {
  readonly domain: string;
}

export interface ScreenResult {
  readonly reject?: FraudScreenReject;
  readonly flags: readonly FraudScreenFlag[];
}

export interface FraudService extends FraudReviewService {
  allowDomain(domain: string, actor: string): Promise<void>;
  flagDuplicateIdentity(
    subscriberId: string,
    connection?: DatabaseConnection,
  ): Promise<boolean>;
  raise(
    subscriberId: string,
    kind: FraudScreenFlag,
    detail: Readonly<Record<string, string>>,
    connection?: DatabaseConnection,
  ): Promise<void>;
  screen(input: ScreenInput): Promise<ScreenResult>;
  flagIpVelocity(
    subscriberId: string,
    prefixHash: Buffer,
    configuration: IpVelocityConfiguration,
    connection?: DatabaseConnection,
  ): Promise<boolean>;
  purgeIpHashes(before: Date, limit: number): Promise<number>;
  flagLinkedIpRange(
    subscriberId: string,
    connection: DatabaseConnection,
  ): Promise<boolean>;
}

type MxLookupResult = 'deliverable' | 'no_mx' | 'timeout';

export interface FraudServiceOptions {
  readonly cacheMaximumEntries?: number;
  readonly cacheTtlMs?: number;
  readonly clock?: () => Date;
  readonly mxResolver?: (domain: string) => Promise<readonly unknown[]>;
  readonly timeoutMs?: number;
  readonly withTimeout?: <Result>(
    operation: Promise<Result>,
    milliseconds: number,
  ) => Promise<Result | 'timeout'>;
}

interface CachedMxResult {
  readonly expiresAt: number;
  readonly result: MxLookupResult;
}

function normaliseDomain(domain: string): string | null {
  const ascii = domainToASCII(domain.trim().toLowerCase());
  if (
    ascii === '' ||
    ascii.length > 253 ||
    !ascii.includes('.') ||
    ascii
      .split('.')
      .some(
        (label) =>
          label.length === 0 ||
          label.length > 63 ||
          !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label),
      )
  ) {
    return null;
  }
  return ascii;
}

function isNoMxError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'ENODATA' || error.code === 'ENOTFOUND')
  );
}

async function bounded<Result>(
  operation: Promise<Result>,
  milliseconds: number,
): Promise<Result | 'timeout'> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), milliseconds);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * The linked-IP-range signal (E8-02, D-245 items 1 and 3). Runs inside the
 * verification completion's transaction when a referred member becomes
 * verified: when their stored IP-prefix hash equals their referrer's, one
 * `linked_ip_range` flag is raised on the referred member. A missing or
 * differing hash, or no referral edge, raises nothing. The flag changes no
 * attribution, entry or status by itself; a person decides through the review
 * service. Returns whether a new flag was written.
 */
export async function flagLinkedIpRange(
  subscriberId: string,
  connection: DatabaseConnection,
): Promise<boolean> {
  const pair =
    await createIpVelocityRepository(connection).findReferralPrefixHashes(
      subscriberId,
    );
  // FOUNDER-INPUT P-047: an open linked_ip_range flag keeps the referred
  // member off the leaderboards until it is reviewed, like every other kind;
  // the three ranking queries are unchanged (docs/open-questions.md §6).
  if (
    pair === null ||
    pair.referred_hash === null ||
    pair.referrer_hash === null ||
    pair.referred_hash.length === 0 ||
    !pair.referred_hash.equals(pair.referrer_hash)
  ) {
    return false;
  }
  const written = await createFraudFlagRepository(
    connection,
  ).insertLinkedIpRangeFlag({
    id: randomUUID(),
    referrerSubscriberId: pair.referrer_id,
    ruleVersion: linkedIpRangeRuleVersion,
    subscriberId,
  });
  return written === 1;
}

export function createFraudService(
  database: DatabasePool,
  options: FraudServiceOptions = {},
): FraudService {
  const cache = new Map<string, CachedMxResult>();
  const cacheMaximumEntries =
    options.cacheMaximumEntries ?? mxCacheMaximumEntries;
  const cacheTtl = options.cacheTtlMs ?? mxCacheTtlMs;
  const clock = options.clock ?? (() => new Date());
  const resolver = options.mxResolver ?? resolveMx;
  const timeout = options.timeoutMs ?? mxLookupTimeoutMs;
  const withTimeout = options.withTimeout ?? bounded;
  const reviewService = createFraudReviewService(database);

  if (!Number.isInteger(cacheMaximumEntries) || cacheMaximumEntries < 1) {
    throw new RangeError('MX cache size must be a positive integer.');
  }

  async function lookupMx(domain: string): Promise<MxLookupResult> {
    const now = clock().getTime();
    const cached = cache.get(domain);
    if (cached !== undefined && cached.expiresAt > now) {
      return cached.result;
    }

    let result: MxLookupResult;
    try {
      const records = await withTimeout(resolver(domain), timeout);
      result =
        records === 'timeout'
          ? 'timeout'
          : records.length === 0
            ? 'no_mx'
            : 'deliverable';
    } catch (error) {
      // ENODATA/ENOTFOUND is a definitive no-MX answer. Other resolver errors
      // are transient and get the same accept-and-flag treatment as a timeout.
      result = isNoMxError(error) ? 'no_mx' : 'timeout';
    }

    if (!cache.has(domain) && cache.size >= cacheMaximumEntries) {
      const oldestDomain = cache.keys().next().value;
      if (oldestDomain !== undefined) {
        cache.delete(oldestDomain);
      }
    }
    cache.set(domain, { expiresAt: now + cacheTtl, result });
    return result;
  }

  return {
    async allowDomain(rawDomain, rawActor) {
      const domain = normaliseDomain(rawDomain);
      if (domain === null) {
        throw new RangeError('Domain must be a valid mail domain.');
      }
      const actor = rawActor.trim();
      if (actor === '') {
        throw new RangeError('An actor is required to allow a domain.');
      }

      await withTransaction(database, async (connection) => {
        const inserted = await createDomainAllowRepository(connection).insert(
          domain,
          actor,
        );
        await createAuditService(connection).record({
          action: 'fraud.domain_allowed',
          actor,
          detail: { created: inserted === 1 },
          subjectId: domain,
          subjectType: 'email_domain',
        });
      });
    },
    async flagDuplicateIdentity(subscriberId, transaction) {
      const flag = async (connection: DatabaseConnection) => {
        const matches = await findDuplicateIdentityMatches(connection, {
          limit: duplicateIdentityEvidenceLimit,
          subscriberId,
        });
        const firstMatch = matches[0];
        if (firstMatch === undefined) {
          return false;
        }

        await createFraudFlagRepository(connection).insertDuplicateIdentityFlag(
          {
            detail: {
              local_part: firstMatch.local_part,
              match_count: Number(firstMatch.match_count),
              matched_subscriber_ids: matches.map((match) => match.id),
              rule: 'shared_local_part_across_domains',
              rule_version: duplicateIdentityRuleVersion,
            },
            id: randomUUID(),
            subscriberId,
          },
        );
        return true;
      };
      return transaction === undefined
        ? withTransaction(database, flag)
        : flag(transaction);
    },
    async raise(subscriberId, kind, detail, connection = database) {
      if (kind !== 'no_mx') {
        throw new RangeError('Unsupported fraud flag kind.');
      }
      await createFraudFlagRepository(connection).insertNoMxFlag({
        detail,
        id: randomUUID(),
        subscriberId,
      });
    },
    async screen(input) {
      const domain = normaliseDomain(input.domain);
      if (domain === null) {
        return { flags: [], reject: 'invalid_email' };
      }

      const allowed =
        await createDomainAllowRepository(database).contains(domain);
      if (!allowed && isBlocklistedDomain(domain)) {
        return { flags: [], reject: 'blocked_domain' };
      }

      const mx = await lookupMx(domain);
      if (mx === 'no_mx') {
        return { flags: [], reject: 'invalid_email' };
      }
      if (mx === 'timeout') {
        return { flags: ['no_mx'] };
      }
      return { flags: [] };
    },
    async flagIpVelocity(
      subscriberId,
      prefixHash,
      configuration,
      connection = database,
    ) {
      const windowMs = configuration.windowMinutes * 60 * 1_000;
      const count = await createIpVelocityRepository(connection).countSince(
        prefixHash,
        new Date(clock().getTime() - windowMs),
      );
      if (count < configuration.threshold) return false;
      await createFraudFlagRepository(connection).insertIpVelocityFlag({
        detail: {
          count,
          prefix_hash: prefixHash.toString('hex'),
          window_minutes: configuration.windowMinutes,
        },
        id: randomUUID(),
        subscriberId,
      });
      return true;
    },
    flagLinkedIpRange,
    openFlags: (limit) => reviewService.openFlags(limit),
    purgeIpHashes(before, limit) {
      return createIpVelocityRepository(database).purgeBefore(before, limit);
    },
    review: (flagId, outcome, actor) =>
      reviewService.review(flagId, outcome, actor),
  };
}
