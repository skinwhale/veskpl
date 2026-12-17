import catalogue from '../../../config/catalogue.json';
import markets from '../../../config/markets.json';
import valstaraPrices from '../../../config/valstara-prices.json';
import changes from '../../../data/price-index/changes.json';
import ledger from '../../../data/price-index/published-urls.json';

import type { SiteLanguage } from '../languages/config.ts';
import type { PageLanguage } from '../languages/routes.ts';
import { priceCopyFor } from './language-copy.ts';
import { createPriceSite, type PriceSite } from './site.ts';

// The price data bundled into the server at build time (E11.6-10, D1). The
// pages render from these copies only: the running site never reads the
// repository's files, so nothing the price-index tool writes can reach it
// before the next build (epic rule 1). latest.json does not exist before the
// first `build-data`, so it is globbed, and no price page is generated.
const latestModules = import.meta.glob<unknown>(
  '/data/price-index/latest.json',
  { eager: true, import: 'default' },
);

// E11.6-13: the monthly reports, one file per month; none before the first.
const monthlyModules = import.meta.glob<unknown>(
  '/data/price-index/monthly/*.json',
  { eager: true, import: 'default' },
);

const sites = new Map<SiteLanguage, PriceSite>();

/** The build's price site, validated once per process. */
export function bundledPriceSite(context?: PageLanguage): PriceSite {
  const language = context?.language ?? 'en';
  const cached = sites.get(language);
  if (cached !== undefined) return cached;

  const site = createPriceSite(
    {
      latest: Object.values(latestModules)[0] ?? null,
      catalogue,
      markets,
      ledger,
      changes,
      valstaraPrices,
      monthly: Object.fromEntries(
        Object.entries(monthlyModules).map(([path, report]) => [
          path.slice(path.lastIndexOf('/') + 1),
          report,
        ]),
      ),
    },
    priceCopyFor(context),
    language,
  );
  sites.set(language, site);
  return site;
}
