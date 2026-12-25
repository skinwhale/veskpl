import type { DatabaseConnection } from './pool.ts';

// E8-01 items 2 and 4: the admin member lookup and the SteamID64 resolution of
// the referral void and unvoid commands. Only the columns the lookup may
// answer with are read; a pending address is never selected.

export interface MemberLookupRow {
  readonly id: string;
  readonly steam_id64: string;
  readonly status: string;
  /** The address only when it is verified; never a pending address. */
  readonly verified_email: string | null;
}

export interface MemberLookupRepository {
  /** The Steam member with exactly this SteamID64, whatever its status. */
  findBySteamId64(steamId64: string): Promise<MemberLookupRow | null>;
  /** The one Steam member whose verified address normalises to this. */
  findByVerifiedEmail(emailNormalised: string): Promise<MemberLookupRow | null>;
}

const selectedColumns = `s.id::text AS id, s.steam_id64, s.status,
  CASE WHEN s.verified_at IS NOT NULL THEN s.email END AS verified_email`;

export function createMemberLookupRepository(
  database: DatabaseConnection,
): MemberLookupRepository {
  return {
    findBySteamId64(steamId64) {
      return database.readOne<MemberLookupRow>({
        text: `SELECT ${selectedColumns} FROM subscriber s
          WHERE s.steam_id64 = $1::text`,
        values: [steamId64],
      });
    },
    findByVerifiedEmail(emailNormalised) {
      // uq_subscriber_steam_verified_address allows at most one such row.
      return database.readOne<MemberLookupRow>({
        text: `SELECT ${selectedColumns} FROM subscriber s
          WHERE s.email_normalised = $1::text
            AND s.steam_id64 IS NOT NULL AND s.verified_at IS NOT NULL`,
        values: [emailNormalised],
      });
    },
  };
}
