import { loadCampaignSettings } from './load.ts';
import type { CampaignSettings } from './schema.ts';

export type { CampaignSettings } from './schema.ts';

let settings: CampaignSettings | undefined;

export function getCampaignSettings(): CampaignSettings {
  settings ??= loadCampaignSettings();
  return settings;
}

/**
 * How long before `launch.at` the site freezes (PL-OQ-15, founder
 * 2026-12-28): one hard deadline for sign-ups, referrals and entries.
 */
export const freezeLeadMs = 24 * 60 * 60 * 1_000;

/** The freeze: 24 hours before `launch.at`, or null while that is empty. */
export function getFreezeAt(): Date | null {
  const { launch } = getCampaignSettings();
  return launch.at === null
    ? null
    : new Date(Date.parse(launch.at) - freezeLeadMs);
}

/** Whether `now` is at or after the freeze. Without a launch time, never. */
export function isFrozen(
  now: Date,
  freezeAt: Date | null = getFreezeAt(),
): boolean {
  return freezeAt !== null && now.getTime() >= freezeAt.getTime();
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
