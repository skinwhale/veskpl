import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { normaliseReferralCodeForLookup } from './code-registry.ts';

/** A referral field is a landing-request handoff, not a visitor identifier. */
export const referralCaptureTtlMs = 24 * 60 * 60 * 1_000;

const acceptedUtmParameters = [
  ['utm_source', 'source'],
  ['utm_medium', 'medium'],
  ['utm_campaign', 'campaign'],
  ['utm_content', 'content'],
  ['utm_term', 'term'],
] as const;
const maximumUtmValueLength = 128;
const maximumUtmSerializedBytes = 512;

export interface UtmParameters {
  readonly source?: string;
  readonly medium?: string;
  readonly campaign?: string;
  readonly content?: string;
  readonly term?: string;
}

export interface ReferralCapture {
  readonly ref: string | null;
  readonly utm: UtmParameters | null;
}

interface ReferralEnvelope extends ReferralCapture {
  readonly exp: number;
  readonly iat: number;
}

export interface ReferralCaptureService {
  capture(url: URL): ReferralCapture;
  signRef(capture: ReferralCapture): string;
  verifyRef(signed: string | null): ReferralCapture | null;
}

export interface ReferralCaptureDependencies {
  readonly clock?: () => Date;
}

/** Only registry-shaped codes can be carried into rendered form attributes. */
export function referralPrefill(ref: string | null): string {
  return ref !== null && /^[A-Za-z0-9]{4,16}$/u.test(ref)
    ? normaliseReferralCodeForLookup(ref)
    : '';
}

/** The `ref` a same-page form may carry: the prefill's registry shape. */
const forwardedRefSchema = z.string().regex(/^[A-Za-z0-9]{4,16}$/u);

/**
 * The landing query fields a form on the landing page carries to the page it
 * opens, so that page signs the same capture (QA finding G3-1-B1): `ref` when
 * it has the prefill's shape, then the `utm_*` values `captureUtm` accepts.
 */
export function forwardedCaptureQuery(
  searchParams: URLSearchParams,
): readonly (readonly [string, string])[] {
  const ref = forwardedRefSchema.safeParse(searchParams.get('ref'));
  const utm: Partial<Record<string, string>> = { ...captureUtm(searchParams) };
  return [
    ...(ref.success ? [['ref', ref.data] as const] : []),
    ...acceptedUtmParameters.flatMap(([queryKey, storedKey]) => {
      const value = utm[storedKey];
      return value === undefined ? [] : [[queryKey, value] as const];
    }),
  ];
}

const attributeEscapes: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '"': '&quot;',
  "'": '&#39;',
  '<': '&lt;',
  '>': '&gt;',
};

/**
 * The hidden inputs that carry `forwardedCaptureQuery` in a landing form. The
 * comparison section renders this markup and the origin render cache binds
 * the same markup per request, so a cached landing never serves one visitor's
 * referral or campaign fields to another (pre-PR finding R1-B1).
 */
export function forwardedCaptureInputs(searchParams: URLSearchParams): string {
  return forwardedCaptureQuery(searchParams)
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${name}" value="${value.replace(
          /[&"'<>]/gu,
          (character) => attributeEscapes[character] ?? character,
        )}">`,
    )
    .join('');
}

/**
 * The public pages that take part in carrying an invite code (E4-15): a page
 * opened with a valid `ref` signs it into its header's Steam forms, and its
 * own links to these pages carry it on. `/me`, admin, the partner dashboard
 * and the e-mail token pages (`/verify`, `/dsr`, `/unsubscribe`,
 * `/giveaway/award`, `/partners/signup`) do not; neither do the prerendered
 * 404 and 500 pages, which are built without a request (E5-01 item 10).
 */
const capturePages = new Set([
  '/',
  '/leaderboard',
  '/partners',
  '/partners/apply',
  '/privacy',
  '/terms',
  '/giveaway/draw',
  '/giveaway/rules',
]);

/** Whether `pathname` is a page that carries an invite code (E4-15). */
export function isCapturePage(pathname: string): boolean {
  const path = pathname === '/' ? '/' : pathname.replace(/\/+$/u, '');
  return capturePages.has(path) || /^\/giveaway\/rules\/[^/]+$/u.test(path);
}

/**
 * Whether the request's `ref` is a code in the registry's format (ADR-005),
 * the only `ref` a page carries to another page (E4-15).
 */
export function hasCarriedRef(searchParams: URLSearchParams): boolean {
  const ref = searchParams.get('ref');
  return (
    ref !== null &&
    carriedReferralCodePattern.test(normaliseReferralCodeForLookup(ref))
  );
}

/**
 * The query a page's own links carry to the next page (E4-15): the request's
 * `forwardedCaptureQuery` when its `ref` is in the registry's format, else
 * nothing. URL-encoded, so it holds no character an attribute must escape
 * but the `&` between its parameters.
 */
export function carriedLinkQuery(searchParams: URLSearchParams): string {
  return hasCarriedRef(searchParams)
    ? new URLSearchParams(
        forwardedCaptureQuery(searchParams).map(([name, value]) => [
          name,
          value,
        ]),
      ).toString()
    : '';
}

/**
 * `href` with `query` appended, when it is a link to a page that carries an
 * invite code (E4-15). A link within the page (`#…`), to another site, or
 * to any other page stays as it is, and so does every link when `query` is
 * empty. The query goes last, before the fragment, so the render cache finds
 * it in one place.
 */
export function carryLink(href: string, query: string): string {
  if (query === '' || !href.startsWith('/') || href.startsWith('//'))
    return href;
  const hashAt = href.indexOf('#');
  const beforeHash = hashAt === -1 ? href : href.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : href.slice(hashAt);
  const queryAt = beforeHash.indexOf('?');
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  if (!isCapturePage(path)) return href;
  const separator =
    queryAt === -1 ? '?' : queryAt === beforeHash.length - 1 ? '' : '&';
  return `${beforeHash}${separator}${query}${hash}`;
}

export function submittedReferral(
  form: FormData,
  capture: ReferralCapture | null,
): { code: string | null; method: 'link' | 'code' } {
  const signedCode = capture?.ref ?? null;
  const value = form.get('referral_code');
  if (typeof value !== 'string') return { code: signedCode, method: 'link' };

  const typed = normaliseReferralCodeForLookup(value.trim());
  // The original value lets an untouched field fail closed even if its
  // capture is missing or expired. It can veto attribution, never grant it.
  const original = form.get('referral_prefill');
  if (typed !== '' && typed === referralPrefill(signedCode)) {
    return { code: signedCode, method: 'link' };
  }
  if (typed === '' || typeof original !== 'string' || typed === original)
    return { code: null, method: 'link' };
  return { code: typed, method: 'code' };
}

/**
 * The registry's code format (ADR-005). A code outside it cannot name an owner
 * (the `referral_code_format` check), so Steam sign-in carries none.
 */
export const carriedReferralCodePattern = /^[A-HJ-NP-Z2-9]{6,16}$/u;

export interface CarriedReferral {
  readonly code: string;
  readonly method: 'link' | 'code';
}

/**
 * What `POST /auth/steam/start` carries into the OpenID state: the
 * `submittedReferral` result, upper-cased, when it holds a code in the
 * registry's format; otherwise nothing.
 */
export function carriedReferral(
  form: FormData,
  capture: ReferralCapture | null,
): CarriedReferral | null {
  const { code, method } = submittedReferral(form, capture);
  if (code === null) return null;
  const normalised = normaliseReferralCodeForLookup(code);
  return carriedReferralCodePattern.test(normalised)
    ? { code: normalised, method }
    : null;
}

/** Server-only query capture and signed-form verification. */
export function createReferralCaptureService(
  secret: string,
  dependencies: ReferralCaptureDependencies = {},
): ReferralCaptureService {
  const clock = dependencies.clock ?? (() => new Date());
  return {
    capture(url) {
      const rawRef = url.searchParams.get('ref');
      return {
        ref: rawRef === null || rawRef === '' ? null : rawRef,
        utm: captureUtm(url.searchParams),
      };
    },
    signRef(capture) {
      const iat = clock().getTime();
      const payload = Buffer.from(
        JSON.stringify({
          exp: iat + referralCaptureTtlMs,
          iat,
          ref: capture.ref,
          utm: capture.utm,
        } satisfies ReferralEnvelope),
      ).toString('base64url');
      return `${payload}.${sign(payload, secret)}`;
    },
    verifyRef(signed) {
      if (signed === null) return null;
      const [payload, signature, extra] = signed.split('.');
      if (
        payload === undefined ||
        signature === undefined ||
        extra !== undefined ||
        !signatureMatches(payload, signature, secret)
      )
        return null;
      let envelope: unknown;
      try {
        envelope = JSON.parse(
          Buffer.from(payload, 'base64url').toString('utf8'),
        );
      } catch {
        return null;
      }
      if (!isReferralEnvelope(envelope) || envelope.exp < clock().getTime())
        return null;
      return { ref: envelope.ref, utm: envelope.utm };
    },
  };
}

export function captureUtm(
  searchParams: URLSearchParams,
): UtmParameters | null {
  const utm: Record<string, string> = {};
  for (const [queryKey, storedKey] of acceptedUtmParameters) {
    const value = searchParams.get(queryKey)?.trim();
    if (
      value === undefined ||
      value === '' ||
      value.length > maximumUtmValueLength ||
      /\p{Cc}/u.test(value)
    )
      continue;
    const candidate = { ...utm, [storedKey]: value };
    if (
      Buffer.byteLength(JSON.stringify(candidate), 'utf8') <=
      maximumUtmSerializedBytes
    )
      utm[storedKey] = value;
  }
  return Object.keys(utm).length === 0 ? null : (utm as UtmParameters);
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function signatureMatches(
  payload: string,
  signature: string,
  secret: string,
): boolean {
  const expected = Buffer.from(sign(payload, secret), 'base64url');
  const provided = Buffer.from(signature, 'base64url');
  return (
    expected.length === provided.length && timingSafeEqual(expected, provided)
  );
}

function isReferralEnvelope(value: unknown): value is ReferralEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const envelope = value as Record<string, unknown>;
  if (
    typeof envelope.exp !== 'number' ||
    !Number.isSafeInteger(envelope.exp) ||
    typeof envelope.iat !== 'number' ||
    !Number.isSafeInteger(envelope.iat) ||
    (typeof envelope.ref !== 'string' && envelope.ref !== null) ||
    (typeof envelope.utm !== 'object' && envelope.utm !== null)
  )
    return false;
  const utm = envelope.utm as Record<string, unknown> | null;
  if (
    utm !== null &&
    Object.values(utm).some((entry) => typeof entry !== 'string')
  )
    return false;
  const query = new URLSearchParams(
    Object.entries(utm ?? {}).map(([key, entry]) => [
      `utm_${key}`,
      entry as string,
    ]),
  );
  return JSON.stringify(captureUtm(query)) === JSON.stringify(envelope.utm);
}
