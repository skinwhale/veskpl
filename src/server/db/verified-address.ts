import { randomUUID } from 'node:crypto';
import type { DatabaseConnection } from './pool.ts';

/** Serialises verified-address ownership with queue and dispatch checks. */
export async function lockVerifiedAddress(
  database: DatabaseConnection,
  address: string,
) {
  await database.readOne({
    text: 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    values: [`velskins:verified-address:${address}`],
  });
}

export async function hasOtherVerifiedOwner(
  database: DatabaseConnection,
  memberId: string,
  address: string,
): Promise<boolean> {
  const owner = await database.readOne({
    text: `SELECT id FROM subscriber
      WHERE email_normalised = $1 AND steam_id64 IS NOT NULL
        AND verified_at IS NOT NULL AND id <> $2`,
    values: [address, memberId],
  });
  return owner !== null;
}

export async function flagVerifiedAddressConflict(
  database: DatabaseConnection,
  memberId: string,
  addressHash: string,
) {
  await database.execute({
    text: `INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
      VALUES ($1, $2, 'verified_address_conflict', $3, 'open') ON CONFLICT DO NOTHING`,
    values: [
      randomUUID(),
      memberId,
      { reason: 'verified_address_conflict', address_hash: addressHash },
    ],
  });
}
