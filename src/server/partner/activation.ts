import { createPartnerAttributionRepository } from '../db/partner-attribution.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { createReferralRepository } from '../db/referral.ts';
import { withTransaction } from '../db/transaction.ts';
import {
  partnerAttributionEnabled,
  partnerAttributionEnabledForWrite,
} from '../referral/partner-attribution-flag.ts';

export const partnerActivationBatchLimit = 100;

/** The caller holds the linked subscriber lock before the partner lock. */
export async function activatePartnerCode(
  connection: DatabaseConnection,
  partnerId: string,
  subscriberId: string,
): Promise<boolean> {
  if (!(await partnerAttributionEnabledForWrite(connection))) return false;
  const repository = createPartnerAttributionRepository(connection);
  if ((await repository.findLivePartner(subscriberId, null))?.id === partnerId)
    return false;
  await repository.setCodeActive(partnerId, true);
  if ((await repository.findLivePartner(subscriberId, null))?.id !== partnerId)
    return false;
  await createReferralRepository(connection).recomputeReferralCounter(
    subscriberId,
  );
  return true;
}

export function createPartnerActivationJob(database: DatabasePool) {
  const repository = createPartnerAttributionRepository(database);

  return {
    async run(limit: number): Promise<number> {
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > partnerActivationBatchLimit
      ) {
        throw new RangeError('Invalid partner activation batch size.');
      }
      if (!(await partnerAttributionEnabled(database))) return 0;

      const partners = await repository.findDeferredPartners(limit);
      let changed = 0;
      for (const partner of partners) {
        const activated = await withTransaction(
          database,
          async (connection) => {
            await createReferralRepository(connection).lockSubscriber(
              partner.referrer_id,
            );
            return activatePartnerCode(
              connection,
              partner.partner_id,
              partner.referrer_id,
            );
          },
        );
        if (activated) changed += 1;
      }

      const remaining = limit - partners.length;
      if (remaining === 0) return changed;
      for (const edge of await repository.findRetroactiveEdges(remaining)) {
        const applied = await withTransaction(database, async (connection) => {
          const referrals = createReferralRepository(connection);
          // Confirmation and voids use the same friend, referrer, edge order.
          if (
            (await referrals.lockSubscriber(edge.referred_id))?.status !==
            'verified'
          )
            return false;
          await referrals.lockSubscriber(edge.referrer_id);
          if (!(await partnerAttributionEnabledForWrite(connection)))
            return false;
          const attribution = createPartnerAttributionRepository(connection);
          const eligible = await attribution.lockRetroactiveEdge(
            edge.id,
            edge.partner_id,
          );
          if (eligible === null) return false;
          if (
            (await attribution.attributeRetroactively(
              edge.id,
              edge.partner_id,
            )) !== 1
          ) {
            throw new Error('The retroactive referral could not be recorded.');
          }
          await referrals.recomputeReferralCounter(edge.referred_id);
          return true;
        });
        if (applied) changed += 1;
      }
      return changed;
    },
  };
}
