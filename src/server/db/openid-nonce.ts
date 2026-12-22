import type { DatabaseConnection } from './pool.ts';

export function createOpenIdNonceRepository(database: DatabaseConnection) {
  return {
    async consume(nonce: string, now: Date, expires: Date): Promise<boolean> {
      return (
        (await database.execute({
          text: `INSERT INTO openid_nonce (nonce, seen_at, expires_at)
          VALUES ($1, $2, $3) ON CONFLICT (nonce) DO NOTHING`,
          values: [nonce, now, expires],
        })) === 1
      );
    },
    purgeExpired(now: Date, limit: number) {
      if (!Number.isSafeInteger(limit) || limit < 1)
        throw new RangeError('The OpenID nonce purge limit must be positive.');
      return database.execute({
        text: `DELETE FROM openid_nonce WHERE nonce IN (
          SELECT nonce FROM openid_nonce WHERE expires_at < $1
          ORDER BY expires_at, nonce LIMIT $2
        )`,
        values: [now, limit],
      });
    },
  };
}
