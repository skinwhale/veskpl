import { isVerifiedMember } from './verified-member.ts';

import type { DatabaseConnection } from './pool.ts';

/** The Giveaway 1 entry kind a member earns from `/me` (E4-08). */
export type SocialEntryKind = 'x_share';

export interface LockedSocialMember {
  readonly id: string;
  readonly isVerified: boolean;
  readonly steamLimited: boolean | null;
  readonly giveawayRulesVersion: string | null;
}

export interface GiveawaySocialEntryRepository {
  /** The session member's row, locked: it serialises every accrual for them. */
  lockMember(steamId64: string): Promise<LockedSocialMember | null>;
  /** The member's id, unlocked, for the rate-limit key. */
  memberId(steamId64: string): Promise<string | null>;
  hasEntry(subscriberId: string, kind: SocialEntryKind): Promise<boolean>;
  /** The member's social entries, for `/me`. */
  entryKinds(subscriberId: string): Promise<readonly SocialEntryKind[]>;
  /** Inserts the member's record; `0` when a unique key refuses it. */
  insertXRecord(
    subscriberId: string,
    postUrl: string,
    now: Date,
  ): Promise<number>;
  insertEntry(input: {
    readonly id: string;
    readonly subscriberId: string;
    readonly kind: SocialEntryKind;
    readonly rulesVersion: string;
    readonly rulesSha256: Buffer;
  }): Promise<number>;
  /** What the draw check reads for a drawn winner. */
  drawRecord(subscriberId: string): Promise<{ xPostUrl: string | null }>;
}

export function createGiveawaySocialEntryRepository(
  database: DatabaseConnection,
): GiveawaySocialEntryRepository {
  return {
    async lockMember(steamId64) {
      const row = await database.readOne<{
        id: string;
        is_verified: boolean;
        steam_limited: boolean | null;
        giveaway_rules_version: string | null;
      }>({
        text: `SELECT id::text, steam_limited, giveaway_rules_version,
                      ${isVerifiedMember('subscriber')} AS is_verified
               FROM subscriber WHERE steam_id64 = $1 FOR UPDATE`,
        values: [steamId64],
      });
      return row === null
        ? null
        : {
            id: row.id,
            isVerified: row.is_verified,
            steamLimited: row.steam_limited,
            giveawayRulesVersion: row.giveaway_rules_version,
          };
    },
    async memberId(steamId64) {
      const row = await database.readOne<{ id: string }>({
        text: 'SELECT id::text FROM subscriber WHERE steam_id64 = $1',
        values: [steamId64],
      });
      return row?.id ?? null;
    },
    async hasEntry(subscriberId, kind) {
      const row = await database.readOne<{ present: boolean }>({
        text: `SELECT (
                 EXISTS (SELECT 1 FROM giveaway_entry
                         WHERE subscriber_id = $1 AND method = $2)
                 OR EXISTS (SELECT 1 FROM giveaway_social_entry
                            WHERE subscriber_id = $1 AND kind = $2)
               ) AS present`,
        values: [subscriberId, kind],
      });
      return row?.present ?? false;
    },
    async entryKinds(subscriberId) {
      const rows = await database.list<{ kind: SocialEntryKind }>(
        {
          text: `SELECT kind FROM giveaway_social_entry
                 WHERE subscriber_id = $1 ORDER BY kind`,
          values: [subscriberId],
        },
        2,
      );
      return rows.map((row) => row.kind);
    },
    insertXRecord(subscriberId, postUrl, now) {
      return database.execute({
        text: `INSERT INTO giveaway_social_entry
                 (subscriber_id, kind, x_post_url, created_at)
               VALUES ($1, 'x_share', $2, $3)
               ON CONFLICT DO NOTHING`,
        values: [subscriberId, postUrl, now],
      });
    },
    insertEntry(input) {
      return database.execute({
        text: `INSERT INTO giveaway_entry
                 (id, subscriber_id, method, entries, rules_version,
                  rules_sha256, source_edge_id)
               VALUES ($1, $2, $3, 1, $4, $5, NULL)
               ON CONFLICT ON CONSTRAINT uq_giveaway_entry_subscriber_method_source_edge
               DO NOTHING`,
        values: [
          input.id,
          input.subscriberId,
          input.kind,
          input.rulesVersion,
          input.rulesSha256,
        ],
      });
    },
    async drawRecord(subscriberId) {
      const row = await database.readOne<{ x_post_url: string | null }>({
        text: `SELECT
                 max(x_post_url) FILTER (WHERE kind = 'x_share') AS x_post_url
               FROM giveaway_social_entry WHERE subscriber_id = $1`,
        values: [subscriberId],
      });
      return { xPostUrl: row?.x_post_url ?? null };
    },
  };
}
