import type { PublishedLanguage, SiteLanguage } from './config.ts';
import { isSupportedLanguage } from './config.ts';
import type { LanguageCopy } from './copy.ts';

const permanentPages = new Set([
  '/',
  '/about',
  '/dsr',
  '/giveaway/award',
  '/giveaway/rules',
  '/guarantee',
  '/leaderboard',
  '/legit',
  '/me',
  '/partners',
  '/partners/apply',
  '/partners/dashboard',
  '/partners/dashboard/flyer',
  '/price-index',
  '/prices',
  '/privacy',
  '/privacy/storage',
  '/terms',
  '/trust-ledger',
  '/unsubscribe',
  '/verify',
]);

const slug = '[a-z0-9]+(?:-[a-z0-9]+)*';
const dataPage = new RegExp(
  `^(?:/giveaway/rules/VAL-GW-LAUNCH-[0-9]{8}-r[1-9][0-9]*|/price-index/[0-9]{4}-[0-9]{2}|/prices/${slug}(?:/${slug})?)$`,
  'u',
);

export function normalPagePath(path: string): string {
  return path.replace(/\/+$/u, '') || '/';
}

export function isLanguagePage(path: string): boolean {
  const normalized = normalPagePath(path);
  return permanentPages.has(normalized) || dataPage.test(normalized);
}

export function languageRoute(
  pathname: string,
): { language: PublishedLanguage; path: string } | null {
  const [, prefix, ...rest] = pathname.split('/');
  return isSupportedLanguage(prefix)
    ? { language: prefix, path: normalPagePath(`/${rest.join('/')}`) }
    : null;
}

export function languagePath(language: SiteLanguage, path: string): string {
  return language === 'en' ? path : `/${language}${path}`;
}

/** Only local page links take the language prefix. */
export function localPageHref(
  context: PageLanguage | undefined,
  href: string,
): string {
  const path = href.split(/[?#]/u, 1)[0];
  return context !== undefined &&
    path !== undefined &&
    isLanguagePage(path) &&
    href.startsWith('/') &&
    !href.startsWith('//')
    ? languagePath(context.language, href)
    : href;
}

/** A language switch can keep an opaque task link, never arbitrary query text. */
export function languageMenuHref(
  language: SiteLanguage,
  path: string,
  search: URLSearchParams,
): string {
  const params = new URLSearchParams();
  const tokenKey =
    path === '/verify' || path === '/partners/apply'
      ? 'token'
      : [
            '/me',
            '/dsr',
            '/unsubscribe',
            '/giveaway/award',
            '/partners/dashboard',
            '/partners/dashboard/flyer',
          ].includes(path)
        ? 't'
        : null;
  if (tokenKey !== null) {
    const token = search.get(tokenKey) ?? '';
    if (/^[A-Za-z0-9_-]{43}$/u.test(token)) params.set(tokenKey, token);
  }
  const award = search.get('award') ?? '';
  if (path === '/giveaway/award' && /^[a-f0-9-]{36}$/iu.test(award))
    params.set('award', award);
  const operation = search.get('operation');
  if (
    (path === '/dsr' && operation === 'delete') ||
    (path === '/partners/apply' && operation === 'dashboard-recovery')
  )
    params.set('operation', operation);
  const href = languagePath(language, path);
  return params.size === 0 ? href : `${href}?${params}`;
}

export interface PageLanguage {
  readonly language: SiteLanguage;
  readonly published: readonly PublishedLanguage[];
  readonly copy?: LanguageCopy;
}
