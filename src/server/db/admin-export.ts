import { isVerifiedMember } from './verified-member.ts';
import type { DatabaseClient, DatabasePool } from './pool.ts';

export const adminExportBatchSize = 500;

export interface AdminExportRow {
  readonly id: string;
  readonly email: string;
  readonly email_normalised: string;
  readonly referral_code: string | null;
  readonly confirmed_referrals: number;
  readonly source: string | null;
  readonly marketing_consent_at: Date | null;
  readonly marketing_consent_version: string | null;
  readonly marketing_consent_source: string | null;
  /** E8-01 item 3: the member's own SteamID64, read as text. */
  readonly steam_id64: string;
}

export interface AdminExportSnapshot {
  readonly rowCount: number;
  page(
    afterId: string | null,
    limit: number,
  ): Promise<readonly AdminExportRow[]>;
  close(): Promise<void>;
}

export async function openAdminExportSnapshot(
  database: DatabasePool,
): Promise<AdminExportSnapshot> {
  const connection = await database.connect();
  let closed = false;

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    try {
      await connection.execute({ text: 'ROLLBACK' });
    } finally {
      connection.release();
    }
  }

  try {
    await connection.execute({
      text: 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',
    });
    const count = await connection.readOne<{ row_count: number }>({
      text: `SELECT count(*)::int AS row_count FROM subscriber s
        WHERE ${isVerifiedMember('s')} AND NOT EXISTS (
          SELECT 1 FROM suppression p WHERE p.email_normalised = s.email_normalised
        )`,
    });
    if (count === null)
      throw new Error('Export snapshot count was unavailable.');

    return {
      rowCount: count.row_count,
      async page(afterId, limit) {
        if (closed) throw new Error('Export snapshot is closed.');
        if (
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > adminExportBatchSize
        ) {
          throw new RangeError('Export page limit is outside its batch cap.');
        }
        return exportPage(connection, afterId, limit);
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

function exportPage(
  connection: DatabaseClient,
  afterId: string | null,
  limit: number,
): Promise<readonly AdminExportRow[]> {
  return connection.list<AdminExportRow>(
    {
      text: `SELECT s.id, s.email, s.email_normalised,
          s.referral_code, s.confirmed_referrals,
          s.source, s.marketing_consent_at, s.marketing_consent_version,
          s.marketing_consent_source, s.steam_id64::text AS steam_id64
        FROM subscriber s
        WHERE ${isVerifiedMember('s')}
          AND ($1::uuid IS NULL OR s.id > $1::uuid)
          AND NOT EXISTS (
            SELECT 1 FROM suppression p WHERE p.email_normalised = s.email_normalised
          )
        ORDER BY s.id`,
      values: [afterId],
    },
    limit,
  );
}
