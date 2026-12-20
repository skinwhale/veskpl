import { loadCampaignSettings } from './load.ts';
import type { CampaignSettings } from './schema.ts';

export type { CampaignSettings } from './schema.ts';

let settings: CampaignSettings | undefined;

export function getCampaignSettings(): CampaignSettings {
  settings ??= loadCampaignSettings();
  return settings;
}

export function getLaunchCountdown(clock: () => number = Date.now) {
  const { launch, site } = getCampaignSettings();
  if (launch.at === null) return null;

  return {
    at: launch.at,
    remainingMilliseconds: Date.parse(launch.at) - clock(),
    marketplaceUrl: site.marketplaceUrl,
  };
}
