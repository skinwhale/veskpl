import {
  confirmedReferralCredit,
  isVerifiedMember,
} from './verified-member.ts';

import type { DatabaseConnection } from './pool.ts';

/**
 * The `campaign.giveaway1.entries` values accrual and reconciliation apply
 * (E4-07). The caller passes the loaded settings; this module reads none.
 */
export interface GiveawayEntryLimits {
  /** `1` credits the joining entry, `0` credits none (E4-07 item 4). */
  readonly join: number;
  /** `1` credits one entry per referred friend, `0` none (item 4). */
  readonly referralPerFriend: number;
  /** The most friends whose referral entry a member can hold. */
  readonly referralMax: number;
  /** The most entry rows a member can hold. */
  readonly cap: number;
}

/**
 * FOUNDER-INPUT P-034: the one place that counts a member's entry rows
 * towards `referralMax` and `cap`, for accrual and `missingEntitlements`
 * alike (E4-07 item 9). Every `giveaway_entry` row counts, voided or not, so
 * a void (a referral void or an erasure) frees no place and an un-void can
 * never take a member over either limit. Whether a friend's entry cancelled
 * as fake should free its place is the founder's to decide (PL-OQ-06 (g));
 * counting only rows whose `voided_at` is null here would make it so.
 */
function entryLimitCounts(subscriber: string): string {
  return `(SELECT count(*)::int AS entry_rows,
                  count(*) FILTER (WHERE counted.method = 'referral')::int AS referral_rows
           FROM giveaway_entry counted
           WHERE counted.subscriber_id = ${subscriber})`;
}

/**
 * E4-14 (D-273 item 1): the member has entered Giveaway 1 with a country that
 * is open now. The stored answer is compared with the current
 * `campaign.giveaway1.openCountries`, which the caller passes as the text
 * array parameter `countries`; this module reads no settings. Accrual,
 * `missingEntitlements` and the draw population use this one fragment.
 */
export function enteredFromOpenCountry(
  subscriber: string,
  countries: string,
): string {
  return `EXISTS (SELECT 1 FROM giveaway_entry_country answer
             WHERE answer.subscriber_id = ${subscriber}
               AND answer.country = ANY(${countries}::text[]))`;
}

/** The member's stored answer to the entry step (E4-14). */
export interface GiveawayEntryCountryAnswer {
  readonly country: string;
  readonly answeredAt: Date;
}

/** A member's live entries by `giveaway_entry.method` (E5-07). */
export interface LiveEntriesByMethod {
  readonly base: number;
  readonly referral: number;
  readonly xShare: number;
}

export interface GiveawayEntryRepository {
  lockSubscriber(subscriberId: string): Promise<{
    status: string;
    isVerified: boolean;
    giveawayRulesVersion: string | null;
    verifiedAt: Date | null;
    steamLimited: boolean | null;
  } | null>;
  /** The member's stored entry-step answer, or `null` (E4-14). */
  entryCountry(
    subscriberId: string,
  ): Promise<GiveawayEntryCountryAnswer | null>;
  /** Whether the member has entered with a country in `openCountries`. */
  enteredFromOpenCountry(
    subscriberId: string,
    openCountries: readonly string[],
  ): Promise<boolean>;
  /**
   * Stores the member's answer once (E4-14): `1` when stored, `0` when the
   * member already has one.
   */
  insertEntryCountry(input: {
    subscriberId: string;
    country: string;
    rulesVersion: string;
    rulesSha256: Buffer;
    answeredAt: Date;
  }): Promise<number>;
  /** The member's rows as P-034 counts them towards the limits. */
  limitCounts(
    subscriberId: string,
  ): Promise<{ entryRows: number; referralRows: number }>;
  /**
   * The member's confirmed edges, to attached friends, with no entry yet,
   * oldest first: what a lifted limit credits (E4-07 item 2).
   */
  uncreditedEdges(
    referrerId: string,
    periodStart: Date,
    /** The close (E4-09 item 11); `null` while entries have no close yet. */
    periodEnd: Date | null,
    limit: number,
  ): Promise<readonly string[]>;
  /** The entries a Steam member holds that are not voided (E4-07). */
  liveEntryCount(steamId64: string): Promise<number>;
  /**
   * The member's own entries that are not voided, counted by method (E5-07
   * founder decision 2): the entries checklist ticks each row from these.
   */
  liveEntriesByMethod(subscriberId: string): Promise<LiveEntriesByMethod>;
  confirmedEdgeBelongsTo(
    sourceEdgeId: string,
    referrerId: string,
    periodStart: Date,
    periodEnd: Date | null,
    requireAttachedFriend?: boolean,
  ): Promise<boolean>;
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
   * Entitlements with no ledger row yet that `accrue()` would credit: none
   * for a limited member, for a kind set to `0`, beyond `referralMax`
   * friends or at `cap` (E4-07 item 8), and none for a member who has not
   * entered with a country in `openCountries` (E4-14).
   */
  missingEntitlements(
    start: Date,
    /** The close (E4-09 item 11); `null` while entries have no close yet. */
    end: Date | null,
    limit: number,
    entries: GiveawayEntryLimits,
    /** The current `campaign.giveaway1.openCountries` (E4-14). */
    openCountries: readonly string[],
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
      const row = await database.readOne<{
        status: string;
        is_verified: boolean;
        giveaway_rules_version: string | null;
        verified_at: Date | null;
        steam_limited: boolean | null;
      }>({
        text: `SELECT status, giveaway_rules_version, verified_at, steam_limited,
                      ${isVerifiedMember('subscriber')} AS is_verified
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
            steamLimited: row.steam_limited,
          };
    },
    async entryCountry(subscriberId) {
      const row = await database.readOne<{
        country: string;
        answered_at: Date;
      }>({
        text: `SELECT country, answered_at FROM giveaway_entry_country
               WHERE subscriber_id = $1`,
        values: [subscriberId],
      });
      return row === null
        ? null
        : { country: row.country, answeredAt: row.answered_at };
    },
    async enteredFromOpenCountry(subscriberId, openCountries) {
      const row = await database.readOne<{ entered: boolean }>({
        text: `SELECT ${enteredFromOpenCountry('$1::uuid', '$2')} AS entered`,
        values: [subscriberId, [...openCountries]],
      });
      return row?.entered ?? false;
    },
    insertEntryCountry(input) {
      return database.execute({
        text: `INSERT INTO giveaway_entry_country
                 (subscriber_id, country, rules_version, rules_sha256, answered_at)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (subscriber_id) DO NOTHING`,
        values: [
          input.subscriberId,
          input.country,
          input.rulesVersion,
          input.rulesSha256,
          input.answeredAt,
        ],
      });
    },
    async limitCounts(subscriberId) {
      const row = await database.readOne<{
        entry_rows: number;
        referral_rows: number;
      }>({
        text: `SELECT counts.entry_rows, counts.referral_rows
               FROM ${entryLimitCounts('$1')} counts`,
        values: [subscriberId],
      });
      return {
        entryRows: row?.entry_rows ?? 0,
        referralRows: row?.referral_rows ?? 0,
      };
    },
    async uncreditedEdges(referrerId, periodStart, periodEnd, limit) {
      const rows = await database.list<{ id: string }>(
        {
          text: `SELECT e.id::text FROM referral_edge e
                 JOIN subscriber friend ON friend.id = e.referred_id
                 WHERE e.referrer_id = $1 AND ${confirmedReferralCredit('e', 'friend')}
                   AND e.confirmed_at >= $2
                   AND ($3::timestamptz IS NULL OR e.confirmed_at < $3)
                   AND NOT EXISTS (
                     SELECT 1 FROM giveaway_entry ge
                     WHERE ge.subscriber_id = e.referrer_id
                       AND ge.method = 'referral' AND ge.source_edge_id = e.id
                   )
                 ORDER BY e.confirmed_at, e.id`,
          values: [referrerId, periodStart, periodEnd],
        },
        limit,
      );
      return rows.map((row) => row.id);
    },
    async liveEntryCount(steamId64) {
      const row = await database.readOne<{ entries: number }>({
        text: `SELECT count(ge.id)::int AS entries
               FROM subscriber s
               JOIN giveaway_entry ge ON ge.subscriber_id = s.id
               WHERE s.steam_id64 = $1 AND ge.voided_at IS NULL`,
        values: [steamId64],
      });
      return row?.entries ?? 0;
    },
    async liveEntriesByMethod(subscriberId) {
      const row = await database.readOne<{
        base: number;
        referral: number;
        x_share: number;
      }>({
        text: `SELECT count(*) FILTER (WHERE method = 'base')::int AS base,
                      count(*) FILTER (WHERE method = 'referral')::int AS referral,
                      count(*) FILTER (WHERE method = 'x_share')::int AS x_share
               FROM giveaway_entry
               WHERE subscriber_id = $1 AND voided_at IS NULL`,
        values: [subscriberId],
      });
      return {
        base: row?.base ?? 0,
        referral: row?.referral ?? 0,
        xShare: row?.x_share ?? 0,
      };
    },
    async confirmedEdgeBelongsTo(
      sourceEdgeId,
      referrerId,
      periodStart,
      periodEnd,
      requireAttachedFriend = false,
    ) {
      const row = await database.readOne<{ present: boolean }>({
        text: `SELECT EXISTS (
                 SELECT 1 FROM referral_edge e LEFT JOIN subscriber friend ON friend.id = e.referred_id
                 WHERE e.id = $1 AND e.referrer_id = $2 AND ${confirmedReferralCredit('e', 'friend')}
                   AND e.confirmed_at >= $3
                   AND ($4::timestamptz IS NULL OR e.confirmed_at < $4)
                   AND (NOT $5::boolean OR friend.id IS NOT NULL)
               ) AS present`,
        values: [
          sourceEdgeId,
          referrerId,
          periodStart,
          periodEnd,
          requireAttachedFriend,
        ],
      });
      return row?.present ?? false;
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
    async missingEntitlements(start, end, limit, entries, openCountries) {
      // The same order the reconciliation accrues in, so each member's
      // candidates are ranked as accrual meets them: referral candidates
      // beyond `referralMax`, then any candidate beyond `cap`, are left out.
      const rows = await database.list<{
        subscriber_id: string;
        method: 'base' | 'referral';
        source_edge_id: string | null;
      }>(
        {
          text: `WITH entitled AS (
          SELECT s.id AS subscriber_id, 'base'::text AS method,
                 NULL::uuid AS source_edge_id, s.verified_at AS earned_at
          FROM subscriber s
          WHERE $3::int = 1 AND ${isVerifiedMember('s')}
            AND s.steam_limited IS NOT TRUE
            AND s.verified_at >= $1
            AND ($2::timestamptz IS NULL OR s.verified_at < $2)
            AND ${enteredFromOpenCountry('s.id', '$7')}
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
          WHERE $4::int = 1 AND ${confirmedReferralCredit('e', 'referred')}
            AND e.confirmed_at >= $1
            AND ($2::timestamptz IS NULL OR e.confirmed_at < $2)
            AND ${isVerifiedMember('s')}
            AND s.steam_limited IS NOT TRUE
            AND s.verified_at >= $1
            AND ($2::timestamptz IS NULL OR s.verified_at < $2)
            AND ${enteredFromOpenCountry('s.id', '$7')}
            AND referred.verified_at >= $1
            AND ($2::timestamptz IS NULL OR referred.verified_at < $2)
            AND NOT EXISTS (
              SELECT 1 FROM giveaway_entry ge
              WHERE ge.subscriber_id = e.referrer_id AND ge.method = 'referral'
                AND ge.source_edge_id = e.id
            )
        ), counted AS (
          SELECT entitled.*, counts.entry_rows, counts.referral_rows,
                 row_number() OVER (
                   PARTITION BY entitled.subscriber_id, entitled.method
                   ORDER BY entitled.earned_at, entitled.source_edge_id
                 ) AS kind_rank
          FROM entitled
          CROSS JOIN LATERAL ${entryLimitCounts('entitled.subscriber_id')} counts
        ), within_referral_max AS (
          SELECT counted.*,
                 row_number() OVER (
                   PARTITION BY counted.subscriber_id
                   ORDER BY counted.earned_at, counted.method,
                            counted.source_edge_id
                 ) AS member_rank
          FROM counted
          WHERE counted.method <> 'referral'
             OR counted.referral_rows + counted.kind_rank <= $5::int
        )
        SELECT subscriber_id, method, source_edge_id FROM within_referral_max
        WHERE entry_rows + member_rank <= $6::int
        ORDER BY earned_at, subscriber_id, method, source_edge_id`,
          values: [
            start,
            end,
            entries.join,
            entries.referralPerFriend,
            entries.referralMax,
            entries.cap,
            [...openCountries],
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
