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

const freezeLeadMilliseconds = 24 * 60 * 60 * 1_000;

/**
 * The freeze: 24 hours before `launch.at`, one hard deadline (PL-OQ-15,
 * E6-03 decision 1). Giveaway 1 entries close at this instant (E4-09 item
 * 11). `null` while `launch.at` is empty.
 */
export function getFreezeAt(
  settings: Pick<CampaignSettings, 'launch'> = getCampaignSettings(),
): Date | null {
  if (settings.launch.at === null) return null;
  return new Date(Date.parse(settings.launch.at) - freezeLeadMilliseconds);
}

/** Whether `now` is at or after the freeze. Without a launch time, never. */
export function isFrozen(
  now: Date,
  freezeAt: Date | null = getFreezeAt(),
): boolean {
  return freezeAt !== null && now.getTime() >= freezeAt.getTime();
}
