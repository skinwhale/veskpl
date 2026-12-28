import { getCampaignSettings } from '../../src/server/settings/index.ts';

export function checkLoadTarget(baseUrl, requestOrigin) {
  if (!['localhost', '127.0.0.1'].includes(new URL(baseUrl).hostname)) {
    throw new Error('The E10-04 load runner accepts only a loopback target.');
  }
  if (
    new URL(requestOrigin).hostname !== getCampaignSettings().site.canonicalHost
  ) {
    throw new Error('The trusted-proxy probe must use site.canonicalHost.');
  }
}
