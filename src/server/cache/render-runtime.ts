import { getConfig } from '../config.ts';
import { getFlagService } from '../flags/app-service.ts';
import {
  carryLink,
  createReferralCaptureService,
  hasCarriedRef,
  isCapturePage,
} from '../referral/capture.ts';

import {
  createRenderCache,
  documentKinds,
  pageLinkQuery,
  pageReferralField,
  serveCachedRender,
  type RenderCacheDependencies,
  type RenderCacheRequest,
} from './render.ts';

let dependencies: RenderCacheDependencies | undefined;

/** The process-lifetime render cache the middleware serves through. */
export function serveRender(
  request: RenderCacheRequest,
  next: () => Promise<Response>,
): Promise<Response> {
  dependencies ??= {
    cache: createRenderCache(),
    clock: () => new Date(),
    documents: Object.fromEntries(
      documentKinds.map((kind) => [kind, createRenderCache()]),
    ) as NonNullable<RenderCacheDependencies['documents']>,
    flags: () => getFlagService().list(),
    referral: createReferralCaptureService(getConfig().referralSigningSecret),
  };
  return serveCachedRender(request, next, dependencies);
}

/** What a page renders to carry an invite code to the next page (E4-15). */
export interface PageCapture {
  /** The query its own links carry, or ''. */
  readonly linkQuery: string;
  /**
   * The signed field of its header's Steam forms on a page other than the
   * landing, or null. The landing signs its own (`landingReferralField`).
   */
  readonly field: string | null;
}

/** The parts of an Astro render context a page capture reads. */
export interface PageCaptureContext {
  readonly request: Request;
  readonly url: URL;
  readonly isPrerendered: boolean;
}

const noCapture: PageCapture = { linkQuery: '', field: null };
const pageCaptures = new WeakMap<Request, Promise<PageCapture>>();

/**
 * This render's page capture, worked out once per request from one flag
 * read, so the layout and every link on the page agree (E4-15). A page that
 * takes no part, a prerendered page, or a request without a `ref` in the
 * registry's format reads no flag and carries nothing.
 */
export function pageCapture(context: PageCaptureContext): Promise<PageCapture> {
  if (
    context.isPrerendered ||
    !isCapturePage(context.url.pathname) ||
    !hasCarriedRef(context.url.searchParams)
  )
    return Promise.resolve(noCapture);
  let capture = pageCaptures.get(context.request);
  if (capture === undefined) {
    capture = getFlagService()
      .list()
      .then((flags) => ({
        linkQuery: pageLinkQuery(context.url, flags),
        field:
          context.url.pathname === '/'
            ? null
            : pageReferralField(
                createReferralCaptureService(getConfig().referralSigningSecret),
                context.url,
                flags,
              ),
      }));
    pageCaptures.set(context.request, capture);
  }
  return capture;
}

/** `href` as this render's page links it: with the carried code, if any. */
export async function carriedHref(
  context: PageCaptureContext,
  href: string,
): Promise<string> {
  return carryLink(href, (await pageCapture(context)).linkQuery);
}
