import { getFlagService } from '../flags/app-service.ts';
import { allRulesRevisions } from '../giveaway/rules-catalog.ts';
import { bundledPriceSite } from '../prices/bundled.ts';
import { sitemapPaths } from '../seo.ts';
import { bundledTrustLedger } from '../trust-ledger/bundled.ts';
import { trustLedgerPath, trustLedgerVisible } from '../trust-ledger/route.ts';
import type { PublishedLanguage } from './config.ts';
import { languagePath } from './routes.ts';

const ownPaths = sitemapPaths(
  Object.keys(import.meta.glob('/src/pages/**/*.astro')),
  allRulesRevisions().map(({ rulesVersion }) => rulesVersion),
);
let entries: readonly { path: string; lastmod?: string }[] | undefined;
let indexable: ReadonlySet<string> | undefined;

function staticEntries() {
  if (entries !== undefined) return entries;
  const prices = bundledPriceSite();
  entries = [
    ...ownPaths.map((path) => ({ path })),
    ...prices.sitemap,
    ...prices.hubSitemaps.index,
    ...prices.hubSitemaps.services,
    ...prices.hubSitemaps.markets,
    ...prices.monthlySitemap,
  ];
  return entries;
}

export function languageSitemapPath(language: PublishedLanguage): string {
  return `/sitemaps/language/${language}.xml`;
}

export async function languageSitemapEntries(language: PublishedLanguage) {
  const paths = staticEntries();
  const ledger = trustLedgerVisible(
    await getFlagService().list(),
    bundledTrustLedger(),
  );
  return (ledger ? [...paths, { path: trustLedgerPath }] : paths).map(
    ({ path, lastmod }) => ({ path: languagePath(language, path), lastmod }),
  );
}

export function hasLanguageAlternates(path: string, status: number) {
  if (status !== 200) return false;
  if (path === trustLedgerPath) return true;
  indexable ??= new Set(staticEntries().map((entry) => entry.path));
  return indexable.has(path);
}
