import { randomUUID } from 'node:crypto';
import type { DatabaseConnection } from './pool.ts';
import type { UtmParameters } from '../referral/capture.ts';

export interface PendingSubscriberInsert {
  readonly id: string;
  readonly email: string;
  readonly emailNormalised: string;
  readonly emailDomain: string;
  readonly marketingOptInVersion: string | null;
  readonly signupIpPrefixHash: Buffer | null;
  readonly utm: UtmParameters | null;
  readonly signupHadRef: boolean;
}

export interface SubscriberIdentity {
  readonly id: string;
  readonly status: string;
}

export interface SteamMember {
  readonly id: string;
  readonly steam_id64: string;
  readonly status: string;
  readonly verified_at: Date | null;
  readonly email: string | null;
  readonly email_normalised: string | null;
  readonly email_submitted_at: Date | null;
  readonly utm: UtmParameters | null;
  readonly signup_had_ref: boolean;
}

/** A Steam member with the profile columns E4-03 adds. */
export interface SteamProfileMember extends SteamMember {
  readonly steam_persona: string | null;
  readonly steam_avatar_ref: string | null;
  readonly steam_limited: boolean | null;
  readonly steam_checked_at: Date | null;
}

/** Steam's ban flags as stored in `subscriber.steam_bans` (E4-03 decision 5). */
export interface SteamBans {
  readonly communityBanned: boolean;
  readonly vacBanned: boolean;
  readonly numberOfVacBans: number;
  readonly daysSinceLastBan: number;
  readonly numberOfGameBans: number;
  readonly economyBan: string;
}

/** The Steam profile a joining member is created with (E4-03). */
export interface SteamJoiningProfile {
  readonly persona: string | null;
  readonly avatarRef: string | null;
  readonly bans: SteamBans | null;
  readonly limited: boolean | null;
  readonly limitedAckAt: Date | null;
  readonly checkedAt: Date;
}

/** A sign-in refresh: `null` parts keep what is stored (decision 9). */
export interface SteamProfileRefresh {
  readonly summary: {
    readonly persona: string;
    readonly avatarRef: string;
  } | null;
  readonly bans: SteamBans | null;
  readonly checkedAt: Date;
}

export interface SubscriberRepository {
  /** True only when this call's INSERT created the member (E4-05). */
  createSteamMember(
    steamId64: string,
    capture: { utm: UtmParameters | null; ref: string | null } | null,
    now: Date,
    profile?: SteamJoiningProfile,
  ): Promise<boolean>;
  /** Persona, avatar and ban flags only; never `steam_limited` (decision 9). */
  refreshSteamProfile(id: string, refresh: SteamProfileRefresh): Promise<void>;
  /** The member's re-check lifted the limit (decision 3); rows changed. */
  liftSteamLimit(id: string, now: Date): Promise<number>;
  findSteamMember(
    steamId64: string,
    lock?: boolean,
  ): Promise<SteamProfileMember | null>;
  acceptEmail(
    member: SteamMember,
    input: {
      readonly email: string;
      readonly emailNormalised: string;
      readonly emailDomain: string;
      readonly marketingVersion: string | null;
      readonly prefixHash: Buffer | null;
      readonly now: Date;
    },
  ): Promise<number>;

  lockPendingAddress(id: string, address: string): Promise<boolean>;
  /** Inserts a `pending` row, doing nothing on the `email_normalised` conflict; returns rows affected. */
  insertPending(input: PendingSubscriberInsert): Promise<number>;
  findByNormalised(emailNormalised: string): Promise<SubscriberIdentity | null>;
  setPendingMarketingOptIn(
    subscriberId: string,
    version: string,
  ): Promise<void>;
}

/**
 * The data layer for the subscriber signup write path. All of its SQL lives
 * here because `src/server/db` is the only place SQL may (`docs/architecture/
 * modules.md`); the subscriber service orchestrates the transaction and the
 * business decisions, and calls these methods over the transaction connection.
 */
export function createSubscriberRepository(
  database: DatabaseConnection,
): SubscriberRepository {
  return {
    async createSteamMember(steamId64, capture, now, profile) {
      const inserted = await database.execute({
        text: `INSERT INTO subscriber
          (id, steam_id64, status, utm, signup_had_ref,
            created_at, updated_at, steam_persona, steam_avatar_ref, steam_bans,
            steam_limited, steam_limited_ack_at, steam_checked_at)
          VALUES ($1, $2, 'signed_in', $3, $4, $5, $5, $6, $7, $8, $9,
            $10, $11)
          ON CONFLICT (steam_id64) DO NOTHING`,
        values: [
          randomUUID(),
          steamId64,
          capture?.utm ?? null,
          capture?.ref != null,
          now,
          profile?.persona ?? null,
          profile?.avatarRef ?? null,
          profile?.bans == null ? null : JSON.stringify(profile.bans),
          profile?.limited ?? null,
          profile?.limitedAckAt ?? null,
          profile?.checkedAt ?? null,
        ],
      });
      return inserted === 1;
    },
    findSteamMember(steamId64, lock = false) {
      return database.readOne<SteamProfileMember>({
        text: `SELECT id, steam_id64, status, verified_at, email, email_normalised,
          email_submitted_at, utm, signup_had_ref,
          steam_persona, steam_avatar_ref, steam_limited, steam_checked_at
          FROM subscriber WHERE steam_id64 = $1 ${lock ? 'FOR UPDATE' : ''}`,
        values: [steamId64],
      });
    },
    async refreshSteamProfile(id, refresh) {
      await database.execute({
        text: `UPDATE subscriber SET
          steam_persona = CASE WHEN $2 THEN $3 ELSE steam_persona END,
          steam_avatar_ref = CASE WHEN $2 THEN $4 ELSE steam_avatar_ref END,
          steam_bans = COALESCE($5::jsonb, steam_bans),
          steam_checked_at = $6
          WHERE id = $1 AND steam_id64 IS NOT NULL AND status <> 'erased'`,
        values: [
          id,
          refresh.summary !== null,
          refresh.summary?.persona ?? null,
          refresh.summary?.avatarRef ?? null,
          refresh.bans === null ? null : JSON.stringify(refresh.bans),
          refresh.checkedAt,
        ],
      });
    },
    liftSteamLimit(id, now) {
      return database.execute({
        text: `UPDATE subscriber SET steam_limited = false, steam_rechecked_at = $2
          WHERE id = $1 AND steam_limited IS TRUE`,
        values: [id, now],
      });
    },
    acceptEmail(member, input) {
      return database.execute({
        text: `UPDATE subscriber SET email = $2, email_normalised = $3,
          email_domain = $4, status = 'pending', email_submitted_at = $5,
          updated_at = $5, signup_ip_prefix_hash = $6,
          marketing_opt_in_pending = $7::text IS NOT NULL,
          marketing_opt_in_pending_version = $7
          WHERE id = $1 AND status = 'signed_in' AND steam_id64 IS NOT NULL`,
        values: [
          member.id,
          input.email,
          input.emailNormalised,
          input.emailDomain,
          input.now,
          input.prefixHash,
          input.marketingVersion,
        ],
      });
    },
    async lockPendingAddress(id, address) {
      return (
        (await database.readOne({
          text: `SELECT id FROM subscriber
          WHERE id=$1 AND email_normalised=$2 AND status='pending'
          FOR UPDATE`,
          values: [id, address],
        })) !== null
      );
    },
    async insertPending(input) {
      return database.execute({
        text: `
          INSERT INTO subscriber (
            id,
            email,
            email_normalised,
            email_domain,
            marketing_opt_in_pending,
            marketing_opt_in_pending_version,
            signup_ip_prefix_hash,
            signup_had_ref,
            utm,
            status
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
          ON CONFLICT (email_normalised) WHERE steam_id64 IS NULL DO NOTHING
        `,
        values: [
          input.id,
          input.email,
          input.emailNormalised,
          input.emailDomain,
          input.marketingOptInVersion !== null,
          input.marketingOptInVersion,
          input.signupIpPrefixHash,
          input.signupHadRef,
          input.utm === null ? null : JSON.stringify(input.utm),
        ],
      });
    },
    async findByNormalised(emailNormalised) {
      const row = await database.readOne<{
        id: string;
        status: string;
      }>({
        text: `SELECT id, status FROM subscriber
               WHERE email_normalised = $1 AND steam_id64 IS NULL`,
        values: [emailNormalised],
      });
      return row === null
        ? null
        : {
            id: row.id,
            status: row.status,
          };
    },
    async setPendingMarketingOptIn(subscriberId, version) {
      await database.execute({
        text: `
          UPDATE subscriber
          SET marketing_opt_in_pending = true,
              marketing_opt_in_pending_version = $2,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 AND status = 'pending' AND marketing_consent_at IS NULL
        `,
        values: [subscriberId, version],
      });
    },
  };
}
