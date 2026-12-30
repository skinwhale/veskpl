import { randomUUID } from 'node:crypto';

import {
  createGiveawayEntryRepository,
  type GiveawayEntryLimits,
} from '../db/giveaway-entry.ts';
import {
  createGiveawaySocialEntryRepository,
  type SocialEntryKind,
} from '../db/giveaway-social-entry.ts';
import type { DatabasePool } from '../db/pool.ts';
import { createRateLimitBucketRepository } from '../db/rate-limit-bucket.ts';
import { withTransaction } from '../db/transaction.ts';
import type { FlagService } from '../flags/types.ts';

import {
  entryPeriodEnd,
  entryPeriodStart,
  shippedOpenCountries,
  type CurrentGiveawayRules,
} from './accrue.ts';
import { giveawayEntriesOpen } from './member-entry.ts';

export type { SocialEntryKind } from '../db/giveaway-social-entry.ts';

/**
 * The Giveaway 1 entry for sharing on X (E4-08, PL-OQ-05). It is granted at
 * once from the member's dialog on `/me` for an X post link of the right
 * form. The link is not fetched or checked further here; a drawn winner's X
 * link is read through `drawCheck` (E4-09, E8-03). This module tracks no
 * analytics event (E4-08 item 12).
 */

/** `POST /api/me/giveaway`: 5 hits per member per 15 minutes (item 3). */
export const socialEntryWindowMs = 15 * 60 * 1_000;
export const socialEntryLimit = 5;

/**
 * The canonical form of a pasted X post link, or `null` (E4-08 item 13):
 * https only; host exactly `x.com` or `twitter.com` in any case, with no
 * subdomain, port or user info; path exactly `/{handle}/status/{id}` with an
 * optional trailing `/`. A query string or fragment is dropped.
 */
export function canonicalXPostUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  // The URL parser drops tabs and newlines silently, so refuse them first.
  if (text.length === 0 || text.length > 2_048 || /[\s\p{Cc}]/u.test(text))
    return null;
  try {
    new URL(text);
  } catch {
    return null;
  }
  const match =
    /^https:\/\/(x\.com|twitter\.com)(\/[^?#]*)(?:[?#][\s\S]*)?$/iu.exec(text);
  if (match === null) return null;
  const path = /^\/([A-Za-z0-9_]{1,15})\/status\/([0-9]{1,20})\/?$/u.exec(
    match[2] ?? '',
  );
  if (path === null) return null;
  return `https://${(match[1] ?? '').toLowerCase()}/${path[1] ?? ''}/status/${path[2] ?? ''}`;
}

export type SocialEntryRefusal =
  'not_eligible' | 'invalid_link' | 'already_entered' | 'cap_reached';

export type SocialEntryOutcome =
  | { readonly kind: 'granted'; readonly entry: SocialEntryKind }
  | { readonly kind: 'refused'; readonly reason: SocialEntryRefusal }
  | { readonly kind: 'disabled' }
  | { readonly kind: 'no_member' }
  | { readonly kind: 'rate_limited'; readonly retryAfterSeconds: number };

export interface DrawCheck {
  /** The stored canonical X post link, or `null` without an X entry. */
  readonly xPostUrl: string | null;
}

export interface SocialEntryService {
  submit(input: {
    readonly steamId64: string;
    readonly entry: SocialEntryKind;
    readonly value: unknown;
  }): Promise<SocialEntryOutcome>;
  /** The member's social entries, for `/me`. */
  entryKinds(steamId64: string): Promise<readonly SocialEntryKind[]>;
  drawCheck(subscriberId: string): Promise<DrawCheck>;
}

export interface SocialEntryDependencies {
  readonly flags: Pick<FlagService, 'isEnabled'>;
  readonly currentRules: () =>
    CurrentGiveawayRules | Promise<CurrentGiveawayRules>;
  /** `campaign.giveaway1.entries`. */
  readonly entries: GiveawayEntryLimits & { readonly xShare: number };
  readonly clock?: () => Date;
  /** Defaults to the start the current rules version derives (item 16). */
  readonly periodStart?: Date | null;
  /** Defaults to the freeze (E4-09 item 11). */
  readonly periodEnd?: Date | null;
  /** `campaign.giveaway1.openCountries`; defaults to the settings (E4-14). */
  readonly openCountries?: readonly string[];
}

export function createSocialEntryService(
  database: DatabasePool,
  dependencies: SocialEntryDependencies,
): SocialEntryService {
  const clock = dependencies.clock ?? (() => new Date());
  const openCountries = dependencies.openCountries ?? shippedOpenCountries();

  return {
    async submit({ steamId64, entry, value }) {
      const memberId =
        await createGiveawaySocialEntryRepository(database).memberId(steamId64);
      if (memberId === null) return { kind: 'no_member' };
      if (!(await dependencies.flags.isEnabled('giveaway.social_entries')))
        return { kind: 'disabled' };
      const now = clock();
      // Read before the transaction: a rules file is not a database step.
      const rules = await dependencies.currentRules();
      if (!/^[a-f0-9]{64}$/u.test(rules.sha256))
        throw new Error('The current giveaway rules hash is invalid.');
      const periodStart = entryPeriodStart(dependencies.periodStart, rules);
      const periodEnd = entryPeriodEnd(dependencies.periodEnd);
      const open = await dependencies.flags.isEnabled('giveaway.open');
      const setting = dependencies.entries.xShare;

      return withTransaction(
        database,
        async (connection): Promise<SocialEntryOutcome> => {
          // One transaction: a refusal commits only the rate-limit hit, and
          // a failure stores nothing at all.
          const hit = await createRateLimitBucketRepository(
            connection,
          ).consumeWithWindow(
            `giveaway:social:subscriber:${memberId}`,
            now,
            new Date(now.getTime() - socialEntryWindowMs),
          );
          if (hit.count > socialEntryLimit)
            return {
              kind: 'rate_limited',
              retryAfterSeconds: Math.max(
                1,
                Math.ceil(
                  (hit.windowStart.getTime() +
                    socialEntryWindowMs -
                    now.getTime()) /
                    1_000,
                ),
              ),
            };
          // After the limit and before any lookup (item 3).
          const link = canonicalXPostUrl(value);
          if (link === null) return { kind: 'refused', reason: 'invalid_link' };

          const records = createGiveawaySocialEntryRepository(connection);
          const ledger = createGiveawayEntryRepository(connection);
          // The member's row lock serialises every accrual for them, so the
          // cap and the one-entry-per-kind rule hold under concurrency.
          const member = await records.lockMember(steamId64);
          if (member === null) return { kind: 'no_member' };
          // As E4-07's accrual: a verified member whose `steam_limited` is
          // not `true`, while Giveaway 1 is open and the kind is on.
          if (
            !member.isVerified ||
            member.steamLimited === true ||
            !open ||
            setting !== 1 ||
            !giveawayEntriesOpen(now, periodStart, periodEnd) ||
            // E4-14: no X entry before the member has entered with a
            // country that is open now.
            !(await ledger.enteredFromOpenCountry(member.id, openCountries))
          )
            return { kind: 'refused', reason: 'not_eligible' };
          if (await records.hasEntry(member.id, entry))
            return { kind: 'refused', reason: 'already_entered' };
          const counts = await ledger.limitCounts(member.id);
          if (counts.entryRows >= dependencies.entries.cap)
            return { kind: 'refused', reason: 'cap_reached' };

          if ((await records.insertXRecord(member.id, link, now)) !== 1)
            return { kind: 'refused', reason: 'already_entered' };
          if (
            (await records.insertEntry({
              id: randomUUID(),
              subscriberId: member.id,
              kind: entry,
              rulesVersion: rules.rulesVersion,
              rulesSha256: Buffer.from(rules.sha256, 'hex'),
            })) !== 1
          )
            throw new Error('The social giveaway entry was not stored.');
          if (
            member.giveawayRulesVersion === null &&
            (await ledger.stampFirstRulesVersion(
              member.id,
              rules.rulesVersion,
            )) !== 1
          )
            throw new Error(
              'The subscriber first-entry rules version could not be recorded.',
            );
          return { kind: 'granted', entry };
        },
      );
    },

    async entryKinds(steamId64) {
      const records = createGiveawaySocialEntryRepository(database);
      const memberId = await records.memberId(steamId64);
      return memberId === null ? [] : records.entryKinds(memberId);
    },

    async drawCheck(subscriberId) {
      const record =
        await createGiveawaySocialEntryRepository(database).drawRecord(
          subscriberId,
        );
      return { xPostUrl: record.xPostUrl };
    },
  };
}
