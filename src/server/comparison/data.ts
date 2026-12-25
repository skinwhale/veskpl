import { readFileSync } from 'node:fs';

import { getCampaignSettings } from '../settings/index.ts';

import { freshMarketplaces } from './freshness.ts';
import {
  ComparisonDataError,
  parseComparisonJson,
  rejectFutureCheckedOn,
  type Marketplace,
} from './schema.ts';

let marketplaces: readonly Marketplace[] | undefined;

export function getComparisonMarketplaces(): readonly Marketplace[] {
  if (marketplaces === undefined) {
    let raw: string;
    try {
      raw = readFileSync('config/comparison.json', 'utf8');
    } catch {
      throw new ComparisonDataError('<root>', 'could not read file');
    }
    const parsed = parseComparisonJson(raw);
    rejectFutureCheckedOn(parsed, new Date());
    freshMarketplaces(parsed, getCampaignSettings().comparison.maxAgeDays);
    marketplaces = parsed;
  }
  return marketplaces;
}
