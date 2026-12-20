import type { Marketplace } from './schema.ts';

const millisecondsPerDay = 86_400_000;

interface StaleMarketplace {
  readonly event: 'comparison_marketplace_stale';
  readonly severity: 'P3';
  readonly marketplace: string;
  readonly checked_on: string;
  readonly max_age_days: number;
  readonly occurred_at: string;
}

interface FreshnessDependencies {
  readonly clock?: () => Date;
  readonly report?: (event: StaleMarketplace) => void;
}

export function createMarketplaceFreshness({
  clock = () => new Date(),
  report = (event) => process.stderr.write(`${JSON.stringify(event)}\n`),
}: FreshnessDependencies = {}) {
  const lastReportedDay = new Map<string, string>();
  return (marketplaces: readonly Marketplace[], maxAgeDays: number) => {
    const occurredAt = clock().toISOString();
    const today = occurredAt.slice(0, 10);
    const oldest = Date.parse(today) - maxAgeDays * millisecondsPerDay;

    return marketplaces.filter(({ id, checkedOn }) => {
      if (Date.parse(checkedOn) >= oldest) return true;
      if ((lastReportedDay.get(id) ?? '') < today) {
        lastReportedDay.set(id, today);
        report({
          event: 'comparison_marketplace_stale',
          severity: 'P3',
          marketplace: id,
          checked_on: checkedOn,
          max_age_days: maxAgeDays,
          occurred_at: occurredAt,
        });
      }
      return false;
    });
  };
}

// Boot validation and all comparisons in this process share the report history.
export const freshMarketplaces = createMarketplaceFreshness();
