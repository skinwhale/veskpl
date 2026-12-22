import type { DatabaseConnection } from './pool.ts';

export function createSteamOpenIdOutageRepository(
  database: DatabaseConnection,
) {
  return {
    async fail(at: Date): Promise<void> {
      await database.execute({
        text: `UPDATE steam_openid_outage
          SET observed_at = $1, started_at = COALESCE(started_at, $1)
          WHERE singleton AND observed_at <= $1`,
        values: [at],
      });
    },
    async recover(at: Date): Promise<void> {
      await database.execute({
        text: `UPDATE steam_openid_outage
          SET observed_at = $1, started_at = NULL, p2_alerted_at = NULL, p1_alerted_at = NULL
          WHERE singleton AND observed_at <= $1`,
        values: [at],
      });
    },
    async claimP2(at: Date): Promise<boolean> {
      return (
        (await database.execute({
          text: `UPDATE steam_openid_outage SET p2_alerted_at = $1
          WHERE singleton AND started_at <= $1 AND p2_alerted_at IS NULL`,
          values: [at],
        })) === 1
      );
    },
    async claimP1(at: Date, startedBefore: Date): Promise<boolean> {
      return (
        (await database.execute({
          text: `UPDATE steam_openid_outage SET p1_alerted_at = $1
          WHERE singleton AND started_at <= $2 AND p1_alerted_at IS NULL`,
          values: [at, startedBefore],
        })) === 1
      );
    },
    async releaseP2(at: Date): Promise<void> {
      await database.execute({
        text: `UPDATE steam_openid_outage SET p2_alerted_at = NULL
          WHERE singleton AND p2_alerted_at = $1`,
        values: [at],
      });
    },
    async releaseP1(at: Date): Promise<void> {
      await database.execute({
        text: `UPDATE steam_openid_outage SET p1_alerted_at = NULL
          WHERE singleton AND p1_alerted_at = $1`,
        values: [at],
      });
    },
  };
}
