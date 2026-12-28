import type { DatabaseConnection } from './pool.ts';

export interface ReferralPrefixHashes {
  readonly referrer_id: string;
  readonly referred_hash: Buffer | null;
  readonly referrer_hash: Buffer | null;
}

export interface IpVelocityRepository {
  countSince(prefixHash: Buffer, since: Date): Promise<number>;
  /**
   * The stored IP-prefix hashes of a referred member and of the referrer on
   * their referral edge (E8-02), or `null` when the member has no edge with a
   * referring member. Only hashes leave the database, never an address.
   */
  findReferralPrefixHashes(
    referredId: string,
  ): Promise<ReferralPrefixHashes | null>;
  purgeBefore(before: Date, limit: number): Promise<number>;
}

export function createIpVelocityRepository(
  database: DatabaseConnection,
): IpVelocityRepository {
  return {
    async countSince(prefixHash, since) {
      const row = await database.readOne<{ readonly count: string }>({
        text: `SELECT count(*)::text AS count FROM subscriber
               WHERE signup_ip_prefix_hash = $1 AND created_at >= $2`,
        values: [prefixHash, since],
      });
      return Number(row?.count ?? '0');
    },
    findReferralPrefixHashes(referredId) {
      return database.readOne<ReferralPrefixHashes>({
        text: `SELECT e.referrer_id::text AS referrer_id,
                 referred.signup_ip_prefix_hash AS referred_hash,
                 referrer.signup_ip_prefix_hash AS referrer_hash
               FROM referral_edge e
               JOIN subscriber referred ON referred.id = e.referred_id
               JOIN subscriber referrer ON referrer.id = e.referrer_id
               WHERE e.referred_id = $1`,
        values: [referredId],
      });
    },
    async purgeBefore(before, limit) {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError('An IP-prefix retention limit must be positive.');
      }
      return database.execute({
        text: `UPDATE subscriber
               SET signup_ip_prefix_hash = NULL, updated_at = CURRENT_TIMESTAMP
               WHERE id IN (
                 SELECT id FROM (
                   SELECT id FROM subscriber
                   WHERE signup_ip_prefix_hash IS NOT NULL AND created_at < $1
                   ORDER BY created_at ASC
                   LIMIT $2
                 ) AS expired
               )`,
        values: [before, limit],
      });
    },
  };
}
