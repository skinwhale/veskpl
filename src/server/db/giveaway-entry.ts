import {
  confirmedReferralCredit,
  isVerifiedMember,
} from './verified-member.ts';
import type {
  AgePolicy,
  GiveawayBoxFacts,
  GiveawayBoxPolicy,
  GiveawayOptInSource,
} from '../giveaway/age-policy.ts';

import type { DatabaseConnection } from './pool.ts';

/**
 * The E11.8-06 box rule as SQL, for reconciliation: the same rule live
 * accrual applies in TypeScript (`src/server/giveaway/age-policy.ts`), and a
 * test holds the two to the same answer for every combination. `everyone` and
 * `withoutBox` are the bound parameters for `boxRequiredForEveryone` and
 * `referralEntryWithoutGiveawayBox`.
 */
export function holdsOwnEntriesSql(member: string, everyone: string): string {
  return `(${member}.giveaway_opt_in_at IS NOT NULL OR (NOT ${everyone} AND ${member}.admission_age_policy = '18_plus'))`;
}

export function referralEarnsEntrySql(
  referred: string,
  edge: string,
  everyone: string,
  withoutBox: string,
): string {
  return `(${withoutBox} OR (NOT ${everyone} AND ${referred}.admission_age_policy = '18_plus') OR (${referred}.giveaway_opt_in_at IS NOT NULL AND (${referred}.giveaway_opt_in_source = 'signup' OR ${referred}.giveaway_opt_in_at <= ${edge}.confirmed_at)))`;
}

interface BoxFactRow {
  admission_age_policy: AgePolicy | null;
  giveaway_opt_in_at: Date | null;
  giveaway_opt_in_source: GiveawayOptInSource | null;
}

function boxFacts(row: BoxFactRow): GiveawayBoxFacts {
  return {
    admissionAgePolicy: row.admission_age_policy,
    giveawayOptInAt: row.giveaway_opt_in_at,
    giveawayOptInSource: row.giveaway_opt_in_source,
  };
}

export interface GiveawayEntryRepository {
  lockSubscriber(subscriberId: string): Promise<
    | ({
        status: string;
        isVerified: boolean;
        giveawayRulesVersion: string | null;
        verifiedAt: Date | null;
      } & GiveawayBoxFacts)
    | null
  >;
  confirmedEdgeBelongsTo(
    sourceEdgeId: string,
    referrerId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<boolean>;
  /**
   * A confirmed, non-voided edge of this referrer inside the period, with
   * its confirmation time and the referred member's box facts; null when the
   * edge is not one, or its referred member's row is gone.
   */
  confirmedEdgeFacts(
    sourceEdgeId: string,
    referrerId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<{ confirmedAt: Date; referred: GiveawayBoxFacts } | null>;
  insertEntry(input: {
    id: string;
    subscriberId: string;
    method: 'base' | 'referral';
    sourceEdgeId: string | null;
    rulesVersion: string;
    rulesSha256: Buffer;
  }): Promise<number>;
  hasEntryForRulesVersion(
    subscriberId: string,
    rulesVersion: string,
  ): Promise<boolean>;
  stampFirstRulesVersion(
    subscriberId: string,
    rulesVersion: string,
  ): Promise<number>;
  confirmedEdgeFor(
    referredId: string,
  ): Promise<{ id: string; referrerId: string } | null>;
  /**
   * Entitlements with no ledger row yet, chosen by the box rule. Without a
   * policy, the rule is the flag-off one under rules that permit entry by
   * verification: only members admitted under the 13+ policy need the box.
   */
  missingEntitlements(
    start: Date,
    end: Date,
    limit: number,
    policy?: GiveawayBoxPolicy,
  ): Promise<
    readonly {
      subscriberId: string;
      method: 'base' | 'referral';
      sourceEdgeId: string | null;
    }[]
  >;
}

export function createGiveawayEntryRepository(
  database: DatabaseConnection,
): GiveawayEntryRepository {
  return {
    async lockSubscriber(subscriberId) {
      const row = await database.readOne<
        {
          status: string;
          is_verified: boolean;
          giveaway_rules_version: string | null;
          verified_at: Date | null;
        } & BoxFactRow
      >({
        text: `SELECT status, giveaway_rules_version, verified_at, ${isVerifiedMember('subscriber')} AS is_verified,
                      admission_age_policy, giveaway_opt_in_at,
                      giveaway_opt_in_source
               FROM subscriber WHERE id = $1 FOR UPDATE`,
        values: [subscriberId],
      });
      return row === null
        ? null
        : {
            status: row.status,
            isVerified: row.is_verified,
            giveawayRulesVersion: row.giveaway_rules_version,
            verifiedAt: row.verified_at,
            ...boxFacts(row),
          };
    },
    async confirmedEdgeBelongsTo(
      sourceEdgeId,
      referrerId,
      periodStart,
      periodEnd,
    ) {
      const row = await database.readOne<{ present: boolean }>({
        text: `SELECT EXISTS (
                 SELECT 1 FROM referral_edge e LEFT JOIN subscriber friend ON friend.id = e.referred_id
                 WHERE e.id = $1 AND e.referrer_id = $2 AND ${confirmedReferralCredit('e', 'friend')}
                   AND e.confirmed_at >= $3 AND e.confirmed_at < $4
               ) AS present`,
        values: [sourceEdgeId, referrerId, periodStart, periodEnd],
      });
      return row?.present ?? false;
    },
    async confirmedEdgeFacts(sourceEdgeId, referrerId, periodStart, periodEnd) {
      const row = await database.readOne<{ confirmed_at: Date } & BoxFactRow>({
        text: `SELECT e.confirmed_at, referred.admission_age_policy,
                        referred.giveaway_opt_in_at,
                        referred.giveaway_opt_in_source
                 FROM referral_edge e
                 JOIN subscriber referred ON referred.id = e.referred_id
                 WHERE e.id = $1 AND e.referrer_id = $2
                   AND ${confirmedReferralCredit('e', 'referred')}
                   AND e.confirmed_at >= $3 AND e.confirmed_at < $4`,
        values: [sourceEdgeId, referrerId, periodStart, periodEnd],
      });
      return row === null
        ? null
        : { confirmedAt: row.confirmed_at, referred: boxFacts(row) };
    },
    insertEntry(input) {
      return database.execute({
        text: `INSERT INTO giveaway_entry
                 (id, subscriber_id, method, entries, rules_version,
                  rules_sha256, source_edge_id)
               VALUES ($1, $2, $3, 1, $4, $5, $6)
               ON CONFLICT ON CONSTRAINT uq_giveaway_entry_subscriber_method_source_edge
               DO NOTHING`,
        values: [
          input.id,
          input.subscriberId,
          input.method,
          input.rulesVersion,
          input.rulesSha256,
          input.sourceEdgeId,
        ],
      });
    },
    async hasEntryForRulesVersion(subscriberId, rulesVersion) {
      const row = await database.readOne<{ present: boolean }>({
        text: `SELECT EXISTS (
          SELECT 1 FROM giveaway_entry
          WHERE subscriber_id = $1 AND rules_version = $2
        ) AS present`,
        values: [subscriberId, rulesVersion],
      });
      return row?.present ?? false;
    },
    stampFirstRulesVersion(subscriberId, rulesVersion) {
      return database.execute({
        text: `UPDATE subscriber SET giveaway_rules_version = $2
               WHERE id = $1 AND giveaway_rules_version IS NULL`,
        values: [subscriberId, rulesVersion],
      });
    },
    async confirmedEdgeFor(referredId) {
      const row = await database.readOne<{ id: string; referrer_id: string }>({
        text: `SELECT e.id::text, e.referrer_id::text FROM referral_edge e
               JOIN subscriber referred ON referred.id = e.referred_id
               WHERE e.referred_id = $1 AND ${confirmedReferralCredit('e', 'referred')}`,
        values: [referredId],
      });
      return row === null ? null : { id: row.id, referrerId: row.referrer_id };
    },
    async missingEntitlements(
      start,
      end,
      limit,
      policy = {
        boxRequiredForEveryone: false,
        referralEntryWithoutGiveawayBox: false,
      },
    ) {
      const rows = await database.list<{
        subscriber_id: string;
        method: 'base' | 'referral';
        source_edge_id: string | null;
      }>(
        {
          text: `SELECT subscriber_id, method, source_edge_id FROM (
          SELECT s.id AS subscriber_id, 'base'::text AS method,
                 NULL::uuid AS source_edge_id, s.verified_at AS earned_at
          FROM subscriber s
          WHERE ${isVerifiedMember('s')} AND s.verified_at >= $1
            AND s.verified_at < $2
            AND ${holdsOwnEntriesSql('s', '$3::boolean')}
            AND NOT EXISTS (
              SELECT 1 FROM giveaway_entry ge
              WHERE ge.subscriber_id = s.id AND ge.method = 'base'
            )
          UNION ALL
          SELECT e.referrer_id AS subscriber_id, 'referral'::text AS method,
                 e.id AS source_edge_id, e.confirmed_at AS earned_at
          FROM referral_edge e
          JOIN subscriber s ON s.id = e.referrer_id
          JOIN subscriber referred ON referred.id = e.referred_id
          WHERE ${confirmedReferralCredit('e', 'referred')}
            AND e.confirmed_at >= $1
            AND e.confirmed_at < $2 AND ${isVerifiedMember('s')}
            AND s.verified_at >= $1 AND s.verified_at < $2
            AND referred.verified_at >= $1 AND referred.verified_at < $2
            AND ${holdsOwnEntriesSql('s', '$3::boolean')}
            AND ${referralEarnsEntrySql('referred', 'e', '$3::boolean', '$4::boolean')}
            AND NOT EXISTS (
              SELECT 1 FROM giveaway_entry ge
              WHERE ge.subscriber_id = e.referrer_id AND ge.method = 'referral'
                AND ge.source_edge_id = e.id
            )
        ) entitled ORDER BY earned_at, subscriber_id, method, source_edge_id`,
          values: [
            start,
            end,
            policy.boxRequiredForEveryone,
            policy.referralEntryWithoutGiveawayBox,
          ],
        },
        limit,
      );
      return rows.map((row) => ({
        subscriberId: row.subscriber_id,
        method: row.method,
        sourceEdgeId: row.source_edge_id,
      }));
    },
  };
}
