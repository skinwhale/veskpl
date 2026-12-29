import { normalPagePath } from './server/http/page-path.ts';
import type { MiddlewareHandler } from 'astro';
import { defineMiddleware } from 'astro:middleware';

import { securityCopy } from './copy/security.ts';
import { createAdminAuthenticator } from './server/admin-auth/authenticate.ts';
import {
  createAdminAuthMiddleware,
  type AdminAuthMiddleware,
} from './server/admin-auth/middleware.ts';
import { adminWriteLimiter } from './server/admin-auth/write-limit-runtime.ts';
import { serveRender } from './server/cache/render-runtime.ts';
import { getConfig, getRelease } from './server/config.ts';
import { getFlagService } from './server/flags/app-service.ts';
import { withReleaseHeader } from './server/release-header.ts';
import { hasSessionCookie } from './server/session/cookie.ts';
import { resolveRenderSession } from './server/session/runtime.ts';
import { ensureMaintenanceWatchdog } from './server/subscriber/heartbeat-runtime.ts';

type RequestContext = Parameters<MiddlewareHandler>[0];

let middleware: AdminAuthMiddleware<RequestContext> | undefined;
let release: string | null | undefined;

function configuredMiddleware(): AdminAuthMiddleware<RequestContext> {
  if (middleware === undefined) {
    const configuration = getConfig().adminAuth;
    // E8-01 item 5: admin writes are limited per hashed IP prefix before the
    // credential check; reading the address may throw, which answers 503.
    middleware = createAdminAuthMiddleware<RequestContext>(
      createAdminAuthenticator(configuration),
      {
        limiter: adminWriteLimiter,
        clientAddress: (context) => context.clientAddress,
      },
    );
  }
  return middleware;
}

// A form write is same-origin only when its Origin is exactly the request's
// scheme plus its own Host header. Since Astro 7.4, context.url keeps the Host
// only when it matches security.allowedDomains and otherwise reads
// localhost:<port>, so it cannot stand for the request's origin (D-010). A
// missing or unparseable Host or Origin is never same-origin.
function requestOrigin(protocol: string, host: string | null): string | null {
  if (host === null || host === '' || /[/\\?#@\s]/u.test(host)) return null;
  try {
    const url = new URL(`${protocol}//${host}`);
    if (
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

// These native forms protect emailed links with no-referrer. Fetch Metadata
// distinguishes a same-origin navigation from a sandbox or cross-site form.
const privateNativeFormPaths = new Set([
  '/partners/apply',
  '/partners/signup',
  '/dsr',
  '/giveaway/award',
]);

// Giveaway 1's own pages and their /rules shortcut.
const isGiveawayPage = (path: string) =>
  path === '/rules' || path.startsWith('/giveaway/');

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await handleRequest(context, next);
  if (context.isPrerendered) return response;
  release ??= getRelease();
  return withReleaseHeader(response, release);
});

async function handleRequest(
  context: Parameters<MiddlewareHandler>[0],
  next: Parameters<MiddlewareHandler>[1],
): Promise<Response> {
  if (!context.isPrerendered) ensureMaintenanceWatchdog();
  const method = context.request.method;
  const path = normalPagePath(context.url.pathname);
  if (
    !context.isPrerendered &&
    method !== 'GET' &&
    method !== 'HEAD' &&
    method !== 'OPTIONS' &&
    !(context.url.pathname === '/api/unsubscribe' && method === 'POST') &&
    !(context.url.pathname.startsWith('/api/webhooks/') && method === 'POST')
  ) {
    const contentType = context.request.headers.get('content-type');
    const formLike =
      contentType !== null &&
      [
        'application/x-www-form-urlencoded',
        'multipart/form-data',
        'text/plain',
      ].some((type) => contentType.toLowerCase().includes(type));
    if (formLike || contentType === null) {
      const headers = context.request.headers;
      const origin = headers.get('origin');
      const expected = requestOrigin(context.url.protocol, headers.get('host'));
      const exact = expected !== null && origin === expected;
      // D-064: a native submission under no-referrer sends a literal null
      // Origin. The dashboard still authenticates its single-use token.
      if (
        !exact &&
        !(
          expected !== null &&
          origin === 'null' &&
          method === 'POST' &&
          headers.get('sec-fetch-site') === 'same-origin' &&
          (path === '/partners/dashboard' ||
            (privateNativeFormPaths.has(path) &&
              headers.get('sec-fetch-mode') === 'navigate' &&
              headers.get('sec-fetch-dest') === 'document'))
        )
      ) {
        return new Response(securityCopy.crossSiteForm, { status: 403 });
      }
    }
  }
  if (context.isPrerendered && (path === '/404' || path === '/500'))
    return next();

  // While the giveaway is hidden, its pages answer as an unknown page does.
  if (
    isGiveawayPage(path) &&
    !(await getFlagService().isEnabled('giveaway.visible'))
  )
    return new Response(null, { status: 404 });

  const hasMemberCookie = hasSessionCookie(context.request);
  if (path === '/me' && (method === 'GET' || method === 'HEAD')) {
    const session = await resolveRenderSession(context.cookies);
    context.locals.memberSession =
      session === null
        ? null
        : { steamId64: session.steamId64, csrf: session.csrf };
  }
  if (
    path === '/' &&
    hasMemberCookie &&
    (method === 'GET' || method === 'HEAD')
  ) {
    const session = await resolveRenderSession(context.cookies);
    if (session !== null)
      context.locals.landingSession = {
        steamId64: session.steamId64,
        csrf: session.csrf,
      };
  }

  return configuredMiddleware()(context, () =>
    serveRender(
      {
        method: context.request.method,
        url: context.url,
        locals: context.locals,
        bypassLanding: hasMemberCookie,
      },
      next,
    ),
  );
}
