import { loadCampaignSettings } from './load.ts';
import type { CampaignSettings } from './schema.ts';

export type { CampaignSettings } from './schema.ts';

let settings: CampaignSettings | undefined;

export function getCampaignSettings(): CampaignSettings {
  settings ??= loadCampaignSettings();
  return settings;
}
