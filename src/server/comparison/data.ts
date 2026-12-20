import { readFileSync } from 'node:fs';

import { getCampaignSettings } from '../settings/index.ts';

import { freshMarketplaces } from './freshness.ts';
import {
  ComparisonDataError,
  parseComparisonData,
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
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      throw new ComparisonDataError('<root>', 'expected valid JSON');
    }
    const parsed = parseComparisonData(input);
    freshMarketplaces(parsed, getCampaignSettings().comparison.maxAgeDays);
    marketplaces = parsed;
  }
  return marketplaces;
}
