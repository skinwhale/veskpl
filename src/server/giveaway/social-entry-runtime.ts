import { getConfig } from '../config.ts';
import { getDiscordProvider } from '../discord/index.ts';
import { getFlagService } from '../flags/app-service.ts';
import { getSessionDatabase } from '../session/runtime.ts';
import { getCampaignSettings } from '../settings/index.ts';

import { currentRulesFromFiles } from './current-rules-file.ts';
import {
  createSocialEntryService,
  type SocialEntryService,
} from './social-entry.ts';

let service: SocialEntryService | undefined;

/** The app's social-entry service, on the shared pool and the app's flags. */
export function getSocialEntryService(): SocialEntryService {
  if (service === undefined) {
    const config = getConfig();
    const settings = getCampaignSettings();
    service = createSocialEntryService(getSessionDatabase(), {
      flags: getFlagService(),
      currentRules: () => currentRulesFromFiles(),
      entries: settings.campaign.giveaway1.entries,
      discordCodeTtlMinutes: settings.giveaway.discordCodeTtlMinutes,
      pepper: config.ipPrefixPepper,
      discord: getDiscordProvider(config),
    });
  }
  return service;
}
