import { campaignFlagRegistry } from '../flags/registry.ts';
import type { Flag } from '../flags/types.ts';
import { normalPagePath, type PageLanguage } from '../languages/routes.ts';
import {
  referralPrefill,
  type ReferralCaptureService,
} from '../referral/capture.ts';

import { landingFlagGeneration } from './landing.ts';

/**
 * The origin render cache (QA gate 7, G7-1-I4; founder decision 2026-11-14 on
 * E11-01). Referral-link landings and the /leaderboard page are private,
 * no-store renders that reach the origin on every view. This cache renders
 * each page once per flag generation and serves the stored body, with each
 * request's own freshly signed referral field substituted, so a referral
 * spike costs the box a lookup and an HMAC rather than a page render.
 *
 * It changes no response header and holds no visitor data: the key is the
 * route, whether the page carries a signed field, whether the URL has a `ref`
 * parameter (which decides the landing's Cache-Control), and the flag
 * generation. It never grows with distinct referral codes.
 *
 * The service × market price pages (E11.6-10, D1) render through it too, with
 * the landing's signed field, keyed by their path as well. They are hundreds
 * of routes, so they have their own bounded cache: a crawl of every price
 * page can never evict the landing's or the leaderboard's entries. Only a
 * 200 is stored, so an unknown pair (404) or the `prices.pages` off state
 * (503) never takes a slot.
 */

/** What a cacheable page reports about its own render, through locals. */
export interface RenderCacheReport {
  readonly generation: string;
  /** The signed referral field the page rendered, or null for none. */
  readonly field: string | null;
  /** Each landing form's two matching referral inputs, when it renders them. */
  readonly prefill?: string;
}

export interface RenderCacheLocals {
  renderCache?: RenderCacheReport;
  pageLanguage?: PageLanguage;
}

interface CachedRender {
  readonly status: number;
  readonly headers: readonly (readonly [string, string])[];
  /**
   * One part when the page has no field; else the body around each copy of
   * the field. The landing's two signup forms each carry one.
   */
  readonly parts: readonly string[];
  readonly hasPrefill: boolean;
}

/** A bound well above the five variants one flag generation can produce. */
export const renderCacheMaxEntries = 16;

/**
 * The price pages' own bound (E11.6-10): the hot pages of a referral spike
 * and their variants, at a few tens of kilobytes each, so a few megabytes at
 * most of the app's memory.
 */
export const priceRenderCacheMaxEntries = 64;

export interface RenderCache {
  get(key: string): CachedRender | undefined;
  set(key: string, value: CachedRender): void;
  readonly size: number;
}

/** A least-recently-used map with a fixed entry bound. */
export function createRenderCache(
  maxEntries: number = renderCacheMaxEntries,
): RenderCache {
  const entries = new Map<string, CachedRender>();
  return {
    get(key) {
      const entry = entries.get(key);
      if (entry !== undefined) {
        entries.delete(key);
        entries.set(key, entry);
      }
      return entry;
    },
    set(key, value) {
      entries.delete(key);
      entries.set(key, value);
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next();
        if (oldest.done === true) break;
        entries.delete(oldest.value);
      }
    },
    get size() {
      return entries.size;
    },
  };
}

function flagEnabled(
  flags: readonly Flag[],
  key: keyof typeof campaignFlagRegistry,
): boolean {
  return (
    flags.find((flag) => flag.key === key)?.enabled ?? campaignFlagRegistry[key]
  );
}

/**
 * The landing's signed referral form field for this request, or null. The
 * landing page and the cache both call this, so the field a cached body
 * receives is exactly the one a fresh render would have signed.
 */
export function landingReferralField(
  service: Pick<ReferralCaptureService, 'capture' | 'signRef'>,
  url: URL,
  flags: readonly Flag[],
): string | null {
  const capture = service.capture(url);
  return flagEnabled(flags, 'referral.enabled') &&
    (capture.ref !== null || capture.utm !== null)
    ? service.signRef(capture)
    : null;
}

// A signed field is base64url, a dot and base64url: it needs no escaping in
// the attribute it fills, and the cache refuses anything else.
const signedFieldPattern = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u;
const prefillPattern =
  /(\bname="referral_(?:code|prefill)"[^>]*\bvalue=")[A-Z0-9]{0,16}(")/gu;

/** The cache stores empty form attributes, never the first request's code. */
function bindPrefill(body: string, code: string): string {
  return body.replace(
    prefillPattern,
    (_match, start, end) => start + code + end,
  );
}

export interface RenderCacheRequest {
  readonly method: string;
  readonly url: URL;
  readonly locals: RenderCacheLocals;
}

export interface RenderCacheDependencies {
  readonly cache: RenderCache;
  /** The service × market price pages' own cache (E11.6-10). */
  readonly priceCache: RenderCache;
  readonly documents?: Readonly<Record<DocumentKind, RenderCache>>;
  readonly flags: () => Promise<readonly Flag[]>;
  readonly referral: Pick<ReferralCaptureService, 'capture' | 'signRef'>;
}

function toHeaders(entries: readonly (readonly [string, string])[]): Headers {
  const headers = new Headers();
  for (const [name, value] of entries) headers.append(name, value);
  return headers;
}

// `/prices/{service}/{country}`: two lower-case kebab-case segments, exactly
// the paths the price route can answer with a page.
const servicePricePath =
  /^\/prices\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export const documentKinds = ['trust', 'legal', 'rules', 'partners'] as const;
type DocumentKind = (typeof documentKinds)[number];

function documentKind(path: string): DocumentKind | null {
  if (path === '/about' || path === '/guarantee') return 'trust';
  if (path === '/privacy' || path === '/privacy/storage' || path === '/terms')
    return 'legal';
  if (path === '/giveaway/rules' || path.startsWith('/giveaway/rules/'))
    return 'rules';
  if (path === '/partners') return 'partners';
  return null;
}

// The Astro Node static handler used the send library's default cache header.
export const documentCacheControl = 'public, max-age=0';

function cacheRoute(url: URL): 'landing' | 'leaderboard' | 'prices' | null {
  if (url.pathname === '/') return 'landing';
  if (url.pathname === '/leaderboard') return 'leaderboard';
  if (servicePricePath.test(url.pathname)) return 'prices';
  return null;
}

/**
 * Serves a cacheable GET or renders it with `next` and stores the result.
 */
export async function serveCachedRender(
  request: RenderCacheRequest,
  next: () => Promise<Response>,
  dependencies: RenderCacheDependencies,
): Promise<Response> {
  const path = normalPagePath(request.url.pathname);
  const document = documentKind(path);
  const documentCache =
    document === null ? undefined : dependencies.documents?.[document];
  if (request.method !== 'GET') {
    const response = await next();
    if (documentCache !== undefined && request.method === 'HEAD')
      response.headers.set('Cache-Control', documentCacheControl);
    return response;
  }
  const route = cacheRoute(request.url);
  if (route === null && documentCache === undefined) return next();

  const flags = await dependencies.flags();
  const generation = landingFlagGeneration(flags);
  // A price page carries the landing's signed referral field (D1, E4-02).
  const field =
    route === 'landing' || route === 'prices'
      ? landingReferralField(dependencies.referral, request.url, flags)
      : null;
  if (field !== null && !signedFieldPattern.test(field)) return next();
  const key = [
    route === 'prices' || documentCache !== undefined ? path : route,
    request.locals.pageLanguage?.language ?? 'en',
    request.locals.pageLanguage?.published.join(',') ?? '',
    field === null ? 'plain' : 'field',
    request.url.searchParams.has('ref') ? 'ref' : 'no-ref',
    generation,
  ].join('|');
  const cache =
    documentCache ??
    (route === 'prices' ? dependencies.priceCache : dependencies.cache);

  const cached = cache.get(key);
  if (cached !== undefined) {
    const body = cached.parts.join(field ?? '');
    const prefill =
      cached.hasPrefill && field !== null
        ? referralPrefill(request.url.searchParams.get('ref'))
        : '';
    return new Response(prefill === '' ? body : bindPrefill(body, prefill), {
      status: cached.status,
      headers: toHeaders(cached.headers),
    });
  }

  const response = await next();
  if (documentCache !== undefined)
    response.headers.set('Cache-Control', documentCacheControl);
  const contentType = response.headers.get('content-type') ?? '';
  if (
    response.status !== 200 ||
    !contentType.startsWith('text/html') ||
    response.headers.has('set-cookie')
  )
    return response;
  const body = await response.text();
  const headers = [...response.headers.entries()];
  const rendered = new Response(body, {
    status: response.status,
    headers: toHeaders(headers),
  });

  // Store only a render that matches this request's key: the page saw the
  // same flag generation and signed a field exactly when this request needs
  // one. A flag flip between the two reads simply skips the store.
  const report =
    documentCache === undefined
      ? request.locals.renderCache
      : { generation, field: null };
  if (report === undefined || report.generation !== generation) return rendered;
  if ((report.field === null) !== (field === null)) return rendered;
  // Each signup form has two matching inputs, and the landing has two forms.
  if (report.prefill !== undefined) {
    const inputs = [...body.matchAll(prefillPattern)].length;
    if (inputs === 0 || inputs % 2 !== 0) return rendered;
  }
  const cacheBody =
    report.prefill !== undefined && report.prefill !== ''
      ? bindPrefill(body, '')
      : body;
  let parts: CachedRender['parts'];
  if (report.field === null) {
    parts = [cacheBody];
  } else {
    if (!signedFieldPattern.test(report.field)) return rendered;
    const split = cacheBody.split(report.field);
    if (split.length < 2) return rendered;
    parts = split;
  }
  cache.set(key, {
    status: response.status,
    headers,
    parts,
    hasPrefill: report.prefill !== undefined,
  });
  return rendered;
}
