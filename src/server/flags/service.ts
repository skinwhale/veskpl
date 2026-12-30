import { createAuditService, type AuditService } from '../audit/service.ts';
import type { AuditDetailValue } from '../audit/types.ts';
import {
  ConfigurationError,
  getEmailQuotaConfiguration,
  getGiveawayEntryPeriodStart,
  type EmailQuotaConfiguration,
} from '../config.ts';
import {
  createCampaignFlagRepository,
  type CampaignFlagRepository,
} from '../db/campaign-flags.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { currentRulesFromFiles } from '../giveaway/current-rules-file.ts';
import { createGiveawayEntryReconciliationJob } from '../giveaway/reconcile.ts';
import {
  shippedOpenCountries,
  type CurrentGiveawayRules,
} from '../giveaway/accrue.ts';

import {
  campaignFlagKeys,
  campaignFlagRegistry,
  isFlagKey,
  type FlagKey,
} from './registry.ts';
import type { Flag, FlagClock, FlagService } from './types.ts';

export const flagCacheTtlMilliseconds = 5_000;

type FlagValues = Readonly<Record<FlagKey, boolean>>;

interface CacheEntry {
  readonly expiresAt: number;
  readonly values: FlagValues;
}

type FlagChangeOperation = (
  repository: CampaignFlagRepository,
  audit: Pick<AuditService, 'record'>,
) => Promise<void>;

type RunFlagChange = (operation: FlagChangeOperation) => Promise<void>;

const systemClock: FlagClock = {
  now: () => Date.now(),
};

export function createFlagService(
  database: DatabasePool,
  giveaway: {
    currentRules?: () => Promise<CurrentGiveawayRules>;
    periodStart?: Date;
    emailQuota?: EmailQuotaConfiguration;
    onGiveawayEntry?: (method: 'base' | 'referral') => void;
    /** `campaign.giveaway1.openCountries`; defaults to the settings. */
    openCountries?: readonly string[];
  } = {},
): FlagService {
  const service = createFlagServiceWithDependencies(
    createCampaignFlagRepository(database),
    async (operation) => {
      await withTransaction(database, async (connection) => {
        await operation(
          createCampaignFlagRepository(connection),
          createAuditService(connection),
        );
      });
    },
  );
  async function refuseEnable(
    key: FlagKey,
    actor: string,
    detail: Readonly<Record<string, AuditDetailValue>>,
  ): Promise<void> {
    if (actor.trim() === '')
      throw new TypeError('A campaign flag change requires an actor.');
    await withTransaction(database, async (connection) => {
      await createAuditService(connection).record({
        action: 'flag.enable_refused',
        actor,
        detail,
        subjectId: key,
        subjectType: 'campaign_flag',
      });
    });
  }

  return {
    ...service,
    async set(key, enabled, actor) {
      // E8-09, amended by the founder on 2026-12-12: the giveaway's own
      // mail (receipts, winner notices) goes through Resend, so only the
      // Resend tier gates it. Brevo carries broadcasts and may stay on its
      // free plan until marketing campaigns start (P5 stays open).
      if (key === 'giveaway.open' && enabled) {
        const quota = giveaway.emailQuota ?? getEmailQuotaConfiguration();
        if (quota.resend.tier !== 'paid') {
          await refuseEnable(key, actor, {
            reason: 'email_free_tier',
            providers: ['resend'],
          });
          throw new Error('giveaway_open_requires_paid_resend_tier');
        }
      }
      const currentRules = giveaway.currentRules ?? currentRulesFromFiles;
      let periodStart: Date | null = null;
      if (key === 'giveaway.open' && enabled) {
        // E4-09 AC3: never while the published rules version is the
        // placeholder (P-012, P-048).
        const rules = await currentRules();
        if (rules.placeholder !== false) {
          await refuseEnable(key, actor, {
            reason: 'rules_placeholder',
            rules_version: rules.rulesVersion,
          });
          throw new Error('giveaway_open_requires_published_rules');
        }
        // E4-14 AC3: never while no country is open, so nobody could hold
        // an entry (FOUNDER-INPUT P-056: the list is still to come).
        if ((giveaway.openCountries ?? shippedOpenCountries()).length === 0) {
          await refuseEnable(key, actor, { reason: 'open_countries_empty' });
          throw new Error('giveaway_open_requires_open_countries');
        }
        periodStart =
          giveaway.periodStart ??
          getGiveawayEntryPeriodStart(process.env, rules);
        if (periodStart === null) {
          throw new ConfigurationError(
            'WAITLIST_LIVE_AT',
            'and a rules version with entriesFrom are required before giveaway.open is enabled',
          );
        }
      }
      await service.set(key, enabled, actor);
      if (key === 'giveaway.open' && enabled) {
        const job = createGiveawayEntryReconciliationJob(
          database,
          service,
          currentRules,
          periodStart,
          undefined,
          giveaway.onGiveawayEntry,
          undefined,
          giveaway.openCountries ?? shippedOpenCountries(),
        );
        let checked: number;
        do {
          ({ checked } = await job.run(1_000));
        } while (
          checked === 1_000 &&
          (await service.isEnabled('giveaway.open'))
        );
      }
    },
  };
}

export function createFlagServiceWithDependencies(
  repository: CampaignFlagRepository,
  runFlagChange: RunFlagChange,
  clock: FlagClock = systemClock,
): FlagService {
  let cache: CacheEntry | null = null;

  async function effectiveValues(): Promise<FlagValues> {
    const now = clock.now();
    if (cache !== null && now < cache.expiresAt) {
      return cache.values;
    }

    const values = await readValues(repository);
    cache = {
      expiresAt: clock.now() + flagCacheTtlMilliseconds,
      values,
    };
    return values;
  }

  return {
    async isEnabled(key) {
      assertFlagKey(key);
      return (await effectiveValues())[key];
    },
    async list() {
      const values = await effectiveValues();
      return campaignFlagKeys.map<Flag>((key) => ({
        enabled: values[key],
        key,
      }));
    },
    async set(key, enabled, actor) {
      assertFlagKey(key);
      assertEnabled(enabled);
      assertActor(actor);

      await runFlagChange(async (transactionRepository, transactionAudit) => {
        await transactionRepository.set(key, enabled, actor);
        await transactionAudit.record({
          action: 'flag.changed',
          actor,
          detail: { enabled },
          subjectId: key,
          subjectType: 'campaign_flag',
        });
      });
      cache = null;
    },
  };
}

async function readValues(
  repository: CampaignFlagRepository,
): Promise<FlagValues> {
  try {
    const rows = await repository.list(campaignFlagKeys);
    const values: Record<FlagKey, boolean> = { ...campaignFlagRegistry };

    for (const row of rows) {
      assertFlagKey(row.key);
      values[row.key] = row.enabled;
    }

    return Object.freeze(values);
  } catch {
    return campaignFlagRegistry;
  }
}

function assertFlagKey(key: string): asserts key is FlagKey {
  if (!isFlagKey(key)) {
    throw new RangeError(`Unregistered campaign flag: ${key}`);
  }
}

function assertEnabled(enabled: boolean): void {
  if (typeof enabled !== 'boolean') {
    throw new TypeError('A campaign flag value must be boolean.');
  }
}

function assertActor(actor: string): void {
  if (actor.trim().length === 0) {
    throw new TypeError('A campaign flag change requires an actor.');
  }
}
