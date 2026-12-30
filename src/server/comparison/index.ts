import { z } from 'zod';

import { getFlagService } from '../flags/app-service.ts';
import { campaignFlagRegistry } from '../flags/registry.ts';
import type { FlagService } from '../flags/types.ts';
import {
  getCampaignSettings,
  type CampaignSettings,
} from '../settings/index.ts';

import { getComparisonMarketplaces } from './data.ts';
import { freshMarketplaces } from './freshness.ts';
import type { Marketplace } from './schema.ts';

type ComparisonSettings = Pick<CampaignSettings, 'comparison' | 'fees'>;
type Rounding = ComparisonSettings['comparison']['rounding'];

interface ComparisonDependencies {
  readonly settings: ComparisonSettings;
  readonly marketplaces: readonly Marketplace[];
  readonly isEnabled?: FlagService['isEnabled'];
  readonly fresh?: typeof freshMarketplaces;
}

function fee(
  amount: bigint,
  bps: number,
  mode: Rounding[keyof Rounding],
): bigint {
  const divisor = 10_000n;
  const offset = mode === 'half_up' ? divisor / 2n : 0n;
  return (amount * BigInt(bps) + offset) / divisor;
}

function payout(
  listPriceMinor: bigint,
  sellerFeeBps: number,
  withdrawal: Marketplace['withdrawal'],
  conversion: Marketplace['conversion'],
  rounding: Rounding,
) {
  const sellerFeeMinor = fee(listPriceMinor, sellerFeeBps, rounding.sellerFee);
  const netMinor = listPriceMinor - sellerFeeMinor;
  const withdrawalFeeMinor =
    fee(netMinor, withdrawal.bps ?? 0, rounding.withdrawalFee) +
    (withdrawal.fixedMinor ?? 0n);
  const conversionFeeMinor = fee(
    netMinor,
    conversion.bps ?? 0,
    rounding.conversionFee,
  );
  return {
    listPriceMinor,
    sellerFeeBps,
    sellerFeeMinor,
    netMinor,
    withdrawalFeeBps: withdrawal.bps ?? 0,
    withdrawalFeeMinor,
    conversionFeeMinor,
    landedMinor: netMinor - withdrawalFeeMinor - conversionFeeMinor,
  };
}

function competitorPayout(
  {
    id,
    displayName,
    sellerFeeTiers,
    withdrawal,
    conversion,
    checkedOn,
    sourceUrl,
    sourceLabel,
    note,
  }: Marketplace,
  price: bigint,
  rounding: Rounding,
) {
  const tier = sellerFeeTiers.find(
    ({ fromMinor, toMinor }) =>
      price >= fromMinor && (toMinor === undefined || price <= toMinor),
  );
  if (tier === undefined) return [];

  const amounts = payout(price, tier.bps, withdrawal, conversion, rounding);
  // Omit the competitor when cash-out would cost more than its net proceeds
  // (founder decision 2026-12-29, P-008).
  if (amounts.landedMinor < 0n) return [];

  return [
    {
      id,
      displayName,
      checkedOn,
      sourceUrl,
      sourceLabel,
      note,
      kind: 'estimate' as const,
      ...amounts,
    },
  ];
}

export function createComparisonEngine({
  settings: { comparison, fees },
  marketplaces,
  isEnabled = async () => campaignFlagRegistry['comparison.enabled'],
  fresh = freshMarketplaces,
}: ComparisonDependencies) {
  const priceSchema = z
    .bigint()
    .min(comparison.minPriceMinor)
    .max(comparison.maxPriceMinor);

  async function availableMarketplaces() {
    if (marketplaces.length === 0) return [];
    let enabled: boolean;
    try {
      enabled = await isEnabled('comparison.enabled');
    } catch {
      enabled = campaignFlagRegistry['comparison.enabled'];
    }
    return enabled ? fresh(marketplaces, comparison.maxAgeDays) : [];
  }

  function compare(price: bigint, available: readonly Marketplace[]) {
    return {
      currency: comparison.currency,
      // FOUNDER-INPUT P-009: exact configured targets. Public claims remain subject to OQ-04.
      velskins: {
        id: 'velskins' as const,
        kind: 'target' as const,
        ...payout(
          price,
          fees.sellerFeeBps,
          { bps: fees.withdrawalFeeBps },
          {},
          comparison.rounding,
        ),
      },
      competitors: available.flatMap((marketplace) =>
        competitorPayout(marketplace, price, comparison.rounding),
      ),
    };
  }

  return {
    async atPrice(price = comparison.defaultPriceMinor) {
      return compare(priceSchema.parse(price), await availableMarketplaces());
    },
    async presets() {
      const available = await availableMarketplaces();
      return comparison.pricePresetsMinor.map((price) =>
        compare(price, available),
      );
    },
  };
}

let engine: ReturnType<typeof createComparisonEngine> | undefined;

export function getComparisonEngine() {
  engine ??= createComparisonEngine({
    settings: getCampaignSettings(),
    marketplaces: getComparisonMarketplaces(),
    isEnabled: (key) => getFlagService().isEnabled(key),
  });
  return engine;
}
