import { allRulesRevisions } from '../giveaway/rules-catalog.ts';
import { sitemapPaths } from '../seo.ts';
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
  entries = ownPaths.map((path) => ({ path }));
  return entries;
}

export function languageSitemapPath(language: PublishedLanguage): string {
  return `/sitemaps/language/${language}.xml`;
}

export async function languageSitemapEntries(language: PublishedLanguage) {
  return staticEntries().map(({ path, lastmod }) => ({
    path: languagePath(language, path),
    lastmod,
  }));
}

export function hasLanguageAlternates(path: string, status: number) {
  if (status !== 200) return false;
  indexable ??= new Set(staticEntries().map((entry) => entry.path));
  return indexable.has(path);
}
