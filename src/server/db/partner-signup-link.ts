import type { DatabaseConnection } from './pool.ts';

const eligible = `p.status IN ('active', 'paused')
  AND p.personal_data_purged_at IS NULL AND p.steam_id64 IS NULL`;

export function createPartnerSignupLinkRepository(db: DatabaseConnection) {
  return {
    lockEligiblePartner(id: string) {
      return db.readOne<{ id: string }>({
        text: `SELECT p.id FROM partner p WHERE p.id = $1 AND ${eligible} FOR UPDATE`,
        values: [id],
      });
    },

    async issue(
      id: string,
      partnerId: string,
      hash: Buffer,
      now: Date,
      expiresAt: Date,
    ) {
      await db.execute({
        text: `INSERT INTO partner_signup_link
          (id, partner_id, token_hash, issued_at, expires_at)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (partner_id) DO UPDATE SET
            id = EXCLUDED.id, token_hash = EXCLUDED.token_hash,
            issued_at = EXCLUDED.issued_at, expires_at = EXCLUDED.expires_at, consumed_at = NULL`,
        values: [id, partnerId, hash, now, expiresAt],
      });
    },

    findUsableByHash(hash: Buffer, now: Date) {
      return db.readOne<{ id: string }>({
        text: `SELECT l.id FROM partner_signup_link l JOIN partner p ON p.id = l.partner_id
          WHERE l.token_hash = $1 AND l.consumed_at IS NULL AND l.expires_at > $2
            AND ${eligible}`,
        values: [hash, now],
      });
    },

    findPartnerId(id: string) {
      return db.readOne<{ partner_id: string }>({
        text: 'SELECT partner_id FROM partner_signup_link WHERE id = $1',
        values: [id],
      });
    },

    async bind(
      partnerId: string,
      linkId: string,
      steamId64: string,
      now: Date,
    ) {
      return db.execute({
        text: `UPDATE partner p SET steam_id64 = $3
          WHERE p.id = $1 AND ${eligible}
            AND NOT EXISTS (SELECT 1 FROM partner WHERE steam_id64 = $3)
            AND EXISTS (SELECT 1 FROM partner_signup_link
              WHERE id = $2 AND partner_id = p.id AND consumed_at IS NULL AND expires_at > $4)`,
        values: [partnerId, linkId, steamId64, now],
      });
    },

    consume(id: string, now: Date) {
      return db.execute({
        text: 'UPDATE partner_signup_link SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL',
        values: [id, now],
      });
    },
  };
}
