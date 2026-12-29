import { normalPagePath } from '../http/page-path.ts';
import { campaignFlagRegistry } from '../flags/registry.ts';
import type { Flag } from '../flags/types.ts';
import {
  carriedLinkQuery,
  forwardedCaptureInputs,
  hasCarriedRef,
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
 * generation, plus the UTC day on the landing when comparison is on. It
 * never grows with distinct referral codes: the referral and campaign fields
 * the landing forms carry are bound per request, as the signed field and the
 * prefill are (pre-PR finding R1-B1), and so is the invite code every page's
 * own links carry to the next page and the signed field of every page's
 * header (E4-15).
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
  /**
   * The signed field the layout's header rendered on a page other than the
   * landing, or null for none (E4-15). The landing reports its own field in
   * `renderCache`.
   */
  layoutReferralField?: string | null;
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
  /**
   * The landing was rendered for a request whose forms carry referral or
   * campaign fields, so every place it put them is a slot each request fills.
   */
  readonly carriedSlots: boolean;
  /**
   * The page was rendered for a request whose links carry an invite code, so
   * every link that carried it holds a slot each request fills (E4-15).
   */
  readonly linkSlots: boolean;
}

/** A bound well above the five variants one flag generation can produce. */
export const renderCacheMaxEntries = 16;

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
  return flagEnabled(flags, 'auth.steam') &&
    flagEnabled(flags, 'referral.enabled') &&
    (capture.ref !== null || capture.utm !== null)
    ? service.signRef(capture)
    : null;
}

/**
 * The signed referral field of the header on a page other than the landing,
 * or null (E4-15). The layout and the cache both call this, so the field a
 * cached body receives is exactly the one a fresh render would have signed.
 * Unlike the landing, a page signs only a `ref` in the registry's format:
 * any other `ref` changes nothing on it.
 */
export function pageReferralField(
  service: Pick<ReferralCaptureService, 'capture' | 'signRef'>,
  url: URL,
  flags: readonly Flag[],
): string | null {
  return flagEnabled(flags, 'auth.steam') &&
    flagEnabled(flags, 'referral.enabled') &&
    hasCarriedRef(url.searchParams)
    ? service.signRef(service.capture(url))
    : null;
}

/**
 * The invite code a page's own links carry for this request, or '' (E4-15):
 * with `referral.enabled` off, no link carries one.
 */
export function pageLinkQuery(url: URL, flags: readonly Flag[]): string {
  return flagEnabled(flags, 'referral.enabled')
    ? carriedLinkQuery(url.searchParams)
    : '';
}

// A signed field is base64url, a dot and base64url: it needs no escaping in
// the attribute it fills, and the cache refuses anything else.
const signedFieldPattern = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u;
const prefillPattern =
  /(\bname="referral_(?:code|prefill)"[^>]*\bvalue=")[A-Z0-9]{0,16}(")/gu;

// Where a landing form's carried referral and campaign inputs stood in the
// stored body. A rendered page never contains it, and the cache refuses to
// store one that does.
const carriedSlot = '\u0000';
const carriedInputPattern =
  /<input\b[^>]*\bname="(?:ref|utm_(?:source|medium|campaign|content|term))"/u;

// Where a carried link query stood in the stored body (E4-15): after the
// link's `?`, or after the `&amp;` that follows a query of its own. A
// rendered page never contains either character, and the cache refuses to
// store one that does.
const linkQuerySlot = '\u0001';
const linkAmpersandSlot = '\u0002';
// A link that still carries a `ref` after the slots are cut out.
const carriedLinkPattern = /\bhref="[^"]*(?:\?|&amp;)ref=/u;

/** A link query as it stands in an attribute: Astro escapes its `&`. */
function attributeQuery(query: string): string {
  return query.replaceAll('&', '&amp;');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** Cuts every link's carried query out of `body`, leaving its slot. */
function unbindLinks(body: string, query: string): string {
  const carried = new RegExp(
    `(\\?|&amp;)${escapeRegExp(attributeQuery(query))}(?=["#])`,
    'gu',
  );
  return body.replace(carried, (_match, separator: string) =>
    separator === '?' ? linkQuerySlot : linkAmpersandSlot,
  );
}

/** Fills each link slot with this request's own query, or with nothing. */
function bindLinks(body: string, query: string): string {
  const value = attributeQuery(query);
  return body
    .split(linkQuerySlot)
    .join(query === '' ? '' : `?${value}`)
    .split(linkAmpersandSlot)
    .join(query === '' ? '' : `&amp;${value}`);
}

/** The cache stores empty form attributes, never the first request's code. */
function bindPrefill(body: string, code: string): string {
  return body.replace(
    prefillPattern,
    (_match, start, end) => start + code + end,
  );
}

export interface RenderCacheRequest {
  readonly bypassLanding?: boolean;
  readonly method: string;
  readonly url: URL;
  readonly locals: RenderCacheLocals;
}

export interface RenderCacheDependencies {
  readonly cache: RenderCache;
  readonly clock: () => Date;
  readonly documents?: Readonly<Record<DocumentKind, RenderCache>>;
  readonly flags: () => Promise<readonly Flag[]>;
  readonly referral: Pick<ReferralCaptureService, 'capture' | 'signRef'>;
}

function toHeaders(entries: readonly (readonly [string, string])[]): Headers {
  const headers = new Headers();
  for (const [name, value] of entries) headers.append(name, value);
  return headers;
}

export const documentKinds = ['legal', 'rules', 'partners'] as const;
type DocumentKind = (typeof documentKinds)[number];

function documentKind(path: string): DocumentKind | null {
  if (path === '/privacy' || path === '/terms') return 'legal';
  if (path === '/giveaway/rules' || path.startsWith('/giveaway/rules/'))
    return 'rules';
  if (path === '/partners') return 'partners';
  return null;
}

// The Astro Node static handler used the send library's default cache header.
export const documentCacheControl = 'public, max-age=0';

export function hasComparisonQuery(url: URL): boolean {
  return ['price', 'competitor', 'shown'].some((key) =>
    url.searchParams.has(key),
  );
}

function cacheRoute(url: URL): 'landing' | 'leaderboard' | null {
  if (url.pathname === '/') return 'landing';
  if (url.pathname === '/leaderboard') return 'leaderboard';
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
  if (
    route === 'landing' &&
    (request.bypassLanding ||
      request.url.searchParams.has('join') ||
      hasComparisonQuery(request.url))
  )
    return next();
  if (route === null && documentCache === undefined) return next();

  const flags = await dependencies.flags();
  const generation = landingFlagGeneration(flags);
  const field =
    route === 'landing'
      ? landingReferralField(dependencies.referral, request.url, flags)
      : pageReferralField(dependencies.referral, request.url, flags);
  if (field !== null && !signedFieldPattern.test(field)) return next();
  const carried =
    route === 'landing' ? forwardedCaptureInputs(request.url.searchParams) : '';
  const links = pageLinkQuery(request.url, flags);
  const key = [
    documentCache !== undefined ? path : route,
    field === null ? 'plain' : 'field',
    request.url.searchParams.has('ref') ? 'ref' : 'no-ref',
    generation,
    ...(route === 'landing' && flagEnabled(flags, 'comparison.enabled')
      ? [dependencies.clock().toISOString().slice(0, 10)]
      : []),
  ].join('|');

  const cache = documentCache ?? dependencies.cache;
  const cached = cache.get(key);
  // A render made without carried fields or links has no slot for them:
  // render this request afresh, and store it in place of that entry.
  if (
    cached !== undefined &&
    (carried === '' || cached.carriedSlots) &&
    (links === '' || cached.linkSlots)
  ) {
    const body = bindLinks(
      cached.parts
        .join(field ?? '')
        .split(carriedSlot)
        .join(carried),
      links,
    );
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
  // Every page but the landing reports the field its layout's header
  // rendered (E4-15); the document pages report no generation of their own.
  const pageReport =
    documentCache === undefined
      ? request.locals.renderCache
      : { generation, field: null };
  const report =
    pageReport === undefined || route === 'landing'
      ? pageReport
      : { ...pageReport, field: request.locals.layoutReferralField ?? null };
  if (report === undefined || report.generation !== generation) return rendered;
  if ((report.field === null) !== (field === null)) return rendered;
  // Each signup form has two matching inputs, and the landing has two forms.
  if (report.prefill !== undefined) {
    const inputs = [...body.matchAll(prefillPattern)].length;
    if (inputs === 0 || inputs % 2 !== 0) return rendered;
  }
  // Each request binds its own carried inputs and links; a body that still
  // holds any after this, or already held a slot, is not stored. A page
  // rendered for a carried query has at least its home link carrying it.
  if (
    [carriedSlot, linkQuerySlot, linkAmpersandSlot].some((slot) =>
      body.includes(slot),
    )
  )
    return rendered;
  const unboundInputs =
    carried === '' ? body : body.split(carried).join(carriedSlot);
  const unbound =
    links === '' ? unboundInputs : unbindLinks(unboundInputs, links);
  if (links !== '' && unbound === unboundInputs) return rendered;
  if (carriedInputPattern.test(unbound) || carriedLinkPattern.test(unbound))
    return rendered;
  const cacheBody =
    report.prefill !== undefined && report.prefill !== ''
      ? bindPrefill(unbound, '')
      : unbound;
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
    carriedSlots: carried !== '',
    linkSlots: links !== '',
  });
  return rendered;
}
