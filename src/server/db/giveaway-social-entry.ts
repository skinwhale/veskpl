import { isVerifiedMember } from './verified-member.ts';

import type { DatabaseConnection } from './pool.ts';

/** The two Giveaway 1 entry kinds a member earns from `/me` (E4-08). */
export type SocialEntryKind = 'x_share' | 'discord_join';

/** At most this many expired codes are deleted each time a code is issued. */
export const expiredDiscordCodeBatch = 100;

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
  insertDiscordRecord(
    subscriberId: string,
    discordUserId: string,
    joinedAt: Date,
    now: Date,
  ): Promise<number>;
  insertEntry(input: {
    readonly id: string;
    readonly subscriberId: string;
    readonly kind: SocialEntryKind;
    readonly rulesVersion: string;
    readonly rulesSha256: Buffer;
  }): Promise<number>;
  /** An unexpired code's Discord user and join time, or `null`. */
  findCode(
    codeHash: Buffer,
    now: Date,
  ): Promise<{ discordUserId: string; joinedAt: Date } | null>;
  /**
   * Uses the code up: deletes it while it is unexpired and still names the
   * same Discord user. A concurrent redeemer waits on the row and then finds
   * nothing, so one code serves one member.
   */
  consumeCode(
    codeHash: Buffer,
    discordUserId: string,
    now: Date,
  ): Promise<boolean>;
  discordUserLinked(discordUserId: string): Promise<boolean>;
  deleteExpiredCodes(now: Date): Promise<number>;
  /** Deletes the Discord user's earlier code, then stores the new one. */
  replaceCode(input: {
    readonly codeHash: Buffer;
    readonly discordUserId: string;
    readonly joinedAt: Date;
    readonly expiresAt: Date;
  }): Promise<void>;
  /** What the draw check reads for a drawn winner. */
  drawRecord(subscriberId: string): Promise<{
    xPostUrl: string | null;
    discordUserId: string | null;
  }>;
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
    insertDiscordRecord(subscriberId, discordUserId, joinedAt, now) {
      return database.execute({
        text: `INSERT INTO giveaway_social_entry
                 (subscriber_id, kind, discord_user_id, discord_joined_at, created_at)
               VALUES ($1, 'discord_join', $2, $3, $4)
               ON CONFLICT DO NOTHING`,
        values: [subscriberId, discordUserId, joinedAt, now],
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
    async findCode(codeHash, now) {
      const row = await database.readOne<{
        discord_user_id: string;
        discord_joined_at: Date;
      }>({
        text: `SELECT discord_user_id, discord_joined_at
               FROM giveaway_discord_code
               WHERE code_hash = $1 AND expires_at > $2`,
        values: [codeHash, now],
      });
      return row === null
        ? null
        : {
            discordUserId: row.discord_user_id,
            joinedAt: row.discord_joined_at,
          };
    },
    async consumeCode(codeHash, discordUserId, now) {
      return (
        (await database.execute({
          text: `DELETE FROM giveaway_discord_code
                 WHERE code_hash = $1 AND discord_user_id = $2 AND expires_at > $3`,
          values: [codeHash, discordUserId, now],
        })) === 1
      );
    },
    async discordUserLinked(discordUserId) {
      const row = await database.readOne<{ present: boolean }>({
        text: `SELECT EXISTS (
                 SELECT 1 FROM giveaway_social_entry WHERE discord_user_id = $1
               ) AS present`,
        values: [discordUserId],
      });
      return row?.present ?? false;
    },
    deleteExpiredCodes(now) {
      return database.execute({
        text: `DELETE FROM giveaway_discord_code WHERE code_hash IN (
                 SELECT code_hash FROM giveaway_discord_code
                 WHERE expires_at <= $1
                 ORDER BY expires_at, code_hash
                 LIMIT $2
               )`,
        values: [now, expiredDiscordCodeBatch],
      });
    },
    async replaceCode(input) {
      await database.execute({
        text: 'DELETE FROM giveaway_discord_code WHERE discord_user_id = $1',
        values: [input.discordUserId],
      });
      await database.execute({
        text: `INSERT INTO giveaway_discord_code
                 (code_hash, discord_user_id, discord_joined_at, expires_at)
               VALUES ($1, $2, $3, $4)`,
        values: [
          input.codeHash,
          input.discordUserId,
          input.joinedAt,
          input.expiresAt,
        ],
      });
    },
    async drawRecord(subscriberId) {
      const row = await database.readOne<{
        x_post_url: string | null;
        discord_user_id: string | null;
      }>({
        text: `SELECT
                 max(x_post_url) FILTER (WHERE kind = 'x_share') AS x_post_url,
                 max(discord_user_id) FILTER (WHERE kind = 'discord_join') AS discord_user_id
               FROM giveaway_social_entry WHERE subscriber_id = $1`,
        values: [subscriberId],
      });
      return {
        xPostUrl: row?.x_post_url ?? null,
        discordUserId: row?.discord_user_id ?? null,
      };
    },
  };
}
