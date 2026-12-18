import type { DatabaseConnection } from '../db/pool.ts';
import {
  createCampaignFlagRepository,
  lockPartnerActivationFlag,
} from '../db/campaign-flags.ts';
import { campaignFlagRegistry } from '../flags/registry.ts';

/** Read the live override during attribution and activation, without cache lag. */
export async function partnerAttributionEnabled(
  connection: DatabaseConnection,
): Promise<boolean> {
  const [row] = await createCampaignFlagRepository(connection).list([
    'partners.enabled',
  ]);
  return row?.enabled ?? campaignFlagRegistry['partners.enabled'];
}

/** Use inside the transaction that applies partner attribution or activation. */
export async function partnerAttributionEnabledForWrite(
  connection: DatabaseConnection,
): Promise<boolean> {
  await lockPartnerActivationFlag(connection);
  return partnerAttributionEnabled(connection);
}
