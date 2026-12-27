import { createAuditService } from '../audit/service.ts';
import { createMarketingRepository } from '../db/marketing.ts';
import type { DatabasePool } from '../db/pool.ts';
import { createRateLimitBucketRepository } from '../db/rate-limit-bucket.ts';
import { withTransaction } from '../db/transaction.ts';
import type { FlagService } from '../flags/types.ts';
import { createSubscriberRepository } from '../db/subscriber.ts';

export const marketingWindowMs = 15 * 60 * 1_000;
export const marketingIpLimit = 5;
export const marketingSubscriberLimit = 5;

export interface MarketingChangeInput {
  readonly ipPrefixHash: string;
  readonly marketing: 'on' | 'off';
  readonly steamId64: string;
  /** The wording version the page shows. */
  readonly version: string;
}

export type MarketingChangeOutcome = 'accepted' | 'disabled' | 'rate_limited';

export interface MarketingService {
  change(input: MarketingChangeInput): Promise<MarketingChangeOutcome>;
  preference(subscriberId: string): Promise<boolean>;
}

export async function hasMarketingMember(
  database: DatabasePool,
  steamId64: string,
) {
  return (
    (await createSubscriberRepository(database).findSteamMember(steamId64)) !==
    null
  );
}

export function createMarketingService(
  database: DatabasePool,
  dependencies: {
    readonly flags: Pick<FlagService, 'isEnabled'>;
    readonly clock?: () => Date;
    readonly onWithdrawal?: () => void;
  },
): MarketingService {
  const clock = dependencies.clock ?? (() => new Date());
  return {
    async preference(subscriberId) {
      const row =
        await createMarketingRepository(database).findPreference(subscriberId);
      return row?.verified === true && row.marketing_consent_at !== null;
    },
    async change(input) {
      if (!(await dependencies.flags.isEnabled('member.dashboard')))
        return 'disabled';
      if (input.ipPrefixHash === '') return 'rate_limited';

      let withdrawn = false;
      const outcome = await withTransaction(database, async (connection) => {
        const now = clock();
        const windowThreshold = new Date(now.getTime() - marketingWindowMs);
        const limits = createRateLimitBucketRepository(connection);
        const ipCount = await limits.consume(
          `marketing:ip:${input.ipPrefixHash}`,
          now,
          windowThreshold,
        );
        if (ipCount > marketingIpLimit) return 'rate_limited';

        const member = await createSubscriberRepository(
          connection,
        ).findSteamMember(input.steamId64, true);
        if (member === null) return 'accepted';
        const subscriberId = member.id;
        const subscriberCount = await limits.consume(
          `marketing:subscriber:${subscriberId}`,
          now,
          windowThreshold,
        );
        if (subscriberCount > marketingSubscriberLimit) return 'rate_limited';

        const marketing = createMarketingRepository(connection);
        const preference = await marketing.findPreference(subscriberId, true);
        if (preference?.verified !== true) return 'accepted';

        const currentlyOn = preference.marketing_consent_at !== null;
        if ((input.marketing === 'on') === currentlyOn) return 'accepted';

        const audit = createAuditService(connection);
        if (input.marketing === 'on') {
          await marketing.grant(subscriberId, input.version, now);
          await audit.record({
            action: 'consent.marketing_granted',
            actor: 'subscriber',
            detail: { source: 'member_status', version: input.version },
            subjectId: subscriberId,
            subjectType: 'subscriber',
          });
        } else {
          await marketing.withdraw(subscriberId, now);
          await audit.record({
            action: 'consent.marketing_withdrawn',
            actor: 'subscriber',
            detail: { source: 'member_status' },
            subjectId: subscriberId,
            subjectType: 'subscriber',
          });
          withdrawn = true;
        }
        return 'accepted';
      });
      if (withdrawn) {
        try {
          dependencies.onWithdrawal?.();
        } catch {
          // A committed preference cannot fail because telemetry is unavailable.
        }
      }
      return outcome;
    },
  };
}
