import { purgedPersonalFields } from './partner.ts';
import type { DatabaseConnection } from './pool.ts';

export function createDsrPartnerRepository(db: DatabaseConnection) {
  return {
    // FOUNDER-INPUT P-029: the linked Steam session may download its partner record.
    exportLinked(steamId64: string) {
      return db.readOne<{ data: Record<string, unknown> }>({
        text: `SELECT to_jsonb(p) AS data FROM partner p
          WHERE p.steam_id64 = $1 AND p.personal_data_purged_at IS NULL`,
        values: [steamId64],
      });
    },

    // FOUNDER-INPUT P-029: erasure through the linked session also unlinks Steam.
    purgeLinked(steamId64: string, now: Date) {
      return db.execute({
        text: `UPDATE partner SET ${purgedPersonalFields}, steam_id64 = NULL,
          personal_data_purged_at = COALESCE(personal_data_purged_at, $2)
          WHERE steam_id64 = $1`,
        values: [steamId64, now],
      });
    },
  };
}
