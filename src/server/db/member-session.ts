import type { DatabaseConnection } from './pool.ts';

export interface MemberSessionRow {
  readonly id: string;
  readonly token_hash: Buffer;
  readonly steam_id64: string;
  readonly created_at: Date;
  readonly last_seen_at: Date;
}

export function createMemberSessionRepository(database: DatabaseConnection) {
  return {
    async insert(
      id: string,
      hash: Buffer,
      steamId64: string,
      now: Date,
      expires: Date,
    ) {
      await database.execute({
        text: `INSERT INTO member_session
          (id, token_hash, steam_id64, created_at, last_seen_at, expires_at)
          VALUES ($1, $2, $3, $4, $4, $5)`,
        values: [id, hash, steamId64, now, expires],
      });
    },
    find(hash: Buffer, now: Date) {
      return database.readOne<MemberSessionRow>({
        text: `SELECT id, token_hash, steam_id64, created_at, last_seen_at FROM member_session
          WHERE token_hash = $1 AND expires_at > $2`,
        values: [hash, now],
      });
    },
    touch(id: string, now: Date, absoluteMs: number, idleMs: number) {
      return database.execute({
        text: `UPDATE member_session
          SET last_seen_at = $2,
              expires_at = LEAST(created_at + $3 * interval '1 millisecond',
                                 $2 + $4 * interval '1 millisecond')
          WHERE id = $1 AND expires_at > $2 AND last_seen_at < $2`,
        values: [id, now, absoluteMs, idleMs],
      });
    },
    end(hash: Buffer) {
      return database.execute({
        text: 'DELETE FROM member_session WHERE token_hash = $1',
        values: [hash],
      });
    },
    purgeExpired(now: Date, limit: number) {
      if (!Number.isSafeInteger(limit) || limit < 1)
        throw new RangeError('The session purge limit must be positive.');
      return database.execute({
        text: `DELETE FROM member_session WHERE id IN (
          SELECT id FROM member_session WHERE expires_at <= $1
          ORDER BY expires_at, id LIMIT $2 FOR UPDATE SKIP LOCKED
        )`,
        values: [now, limit],
      });
    },
  };
}
