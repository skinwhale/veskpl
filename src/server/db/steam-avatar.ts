import type { DatabaseConnection } from './pool.ts';

/**
 * The statuses whose members are current: a member who left, or whose
 * erasure is pending or done, holds no stored avatar (E4-03 decision 10).
 * The migration's `release_steam_avatar` trigger uses the same list.
 */
export const steamAvatarHolderSql = `status NOT IN ('unsubscribed', 'erasure_pending', 'erased')`;

export function isSteamAvatarHolder(status: string): boolean {
  return !['unsubscribed', 'erasure_pending', 'erased'].includes(status);
}

/**
 * The data layer for `steam_avatar` (E4-03 decision 10): one JPEG per
 * Steam `avatarhash`, kept on the origin while a current member holds it.
 */
export function createSteamAvatarRepository(database: DatabaseConnection) {
  return {
    async exists(hash: string): Promise<boolean> {
      return (
        (await database.readOne({
          text: 'SELECT avatar_hash FROM steam_avatar WHERE avatar_hash = $1',
          values: [hash],
        })) !== null
      );
    },
    /**
     * The image for a hash, only while the member with this SteamID64 holds
     * it and is current. Every other case reads as `null`.
     */
    async findForMember(
      hash: string,
      steamId64: string,
    ): Promise<Buffer | null> {
      const row = await database.readOne<{ image: Buffer }>({
        text: `SELECT a.image FROM steam_avatar a
          JOIN subscriber s ON s.steam_avatar_ref = a.avatar_hash
          WHERE a.avatar_hash = $1 AND s.steam_id64 = $2 AND s.${steamAvatarHolderSql}`,
        values: [hash, steamId64],
      });
      return row?.image ?? null;
    },
    /**
     * Stores the image once per hash, and only while a current member still
     * holds it, so a hash released while it was being fetched stays absent.
     */
    async store(hash: string, image: Buffer, now: Date): Promise<boolean> {
      const inserted = await database.execute({
        text: `INSERT INTO steam_avatar (avatar_hash, image, fetched_at)
          SELECT $1, $2, $3 WHERE EXISTS (
            SELECT 1 FROM subscriber
            WHERE steam_avatar_ref = $1 AND ${steamAvatarHolderSql}
          )
          ON CONFLICT (avatar_hash) DO NOTHING`,
        values: [hash, image, now],
      });
      return inserted === 1;
    },
  };
}
