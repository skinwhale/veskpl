import { canonicalUrl } from '../seo.ts';
import type { PublishedLanguage, SiteLanguage } from './config.ts';
import { languagePath } from './routes.ts';

export interface LanguageAlternate {
  readonly language: SiteLanguage | 'x-default';
  readonly href: string;
}

export function languageAlternates(
  path: string,
  published: readonly PublishedLanguage[],
): LanguageAlternate[] {
  if (published.length === 0) return [];
  const codes = ['en', ...published, 'x-default'] as const;
  return codes.map((language) => ({
    language,
    href: canonicalUrl(
      languagePath(language === 'x-default' ? 'en' : language, path),
    ),
  }));
}

export interface LanguageSearchPage {
  readonly href: string;
  readonly language: SiteLanguage;
  readonly alternates: readonly LanguageAlternate[];
}

/** Check a set of indexable pages as one graph, regardless of its language order. */
export function checkLanguagePairs(pages: readonly LanguageSearchPage[]): void {
  const byHref = new Map(pages.map((page) => [page.href, page]));
  if (byHref.size !== pages.length)
    throw new Error('Duplicate language canonical');
  for (const page of pages) {
    const links = new Map(
      page.alternates.map((link) => [link.language, link.href]),
    );
    if (
      links.size !== page.alternates.length ||
      links.get(page.language) !== page.href ||
      !links.has('en') ||
      links.get('x-default') !== links.get('en')
    )
      throw new Error(`Invalid language alternates from ${page.href}`);
    for (const [language, href] of links) {
      const target = byHref.get(href);
      if (target === undefined)
        throw new Error(`Missing language page ${href}`);
      if (target.language !== (language === 'x-default' ? 'en' : language))
        throw new Error(`Wrong lang at ${href}`);
      if (
        !target.alternates.some(
          (link) => link.language === page.language && link.href === page.href,
        )
      )
        throw new Error(
          `Nonreciprocal language link from ${page.href} to ${href}`,
        );
    }
  }
}
