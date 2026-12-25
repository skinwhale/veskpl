import { adminCopy } from '../../copy/admin.ts';
import type { AdminAuthenticator } from './authenticate.ts';
import type { AdminWriteLimiter } from './write-limit.ts';

export interface AdminAuthLocals {
  adminActor?: string;
}

export interface AdminAuthContext {
  readonly locals: AdminAuthLocals;
  readonly request: Request;
  readonly url: URL;
}

export type AdminAuthMiddleware<
  Context extends AdminAuthContext = AdminAuthContext,
> = (context: Context, next: () => Promise<Response>) => Promise<Response>;

/**
 * E8-01 item 13: the admin write limit's wiring. Either part missing, a client
 * address that is empty or throws when read, or a failing bucket store answers
 * `503 unavailable` to an admin write, so missing wiring never means unlimited.
 */
export interface AdminWriteGuard<
  Context extends AdminAuthContext = AdminAuthContext,
> {
  readonly limiter?: AdminWriteLimiter | undefined;
  readonly clientAddress?: ((context: Context) => string) | undefined;
}

export function isAdminPath(pathname: string): boolean {
  return pathname === '/api/admin' || pathname.startsWith('/api/admin/');
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

function unauthorizedResponse(): Response {
  return errorResponse(401, 'unauthorized', adminCopy.authenticationRequired, {
    'WWW-Authenticate': 'Bearer realm="Velskins admin"',
  });
}

/** Null when the write may go on to authentication; otherwise the answer. */
async function limitWrite<Context extends AdminAuthContext>(
  context: Context,
  guard: AdminWriteGuard<Context> | undefined,
): Promise<Response | null> {
  const unavailable = () =>
    errorResponse(503, 'unavailable', adminCopy.writeLimitUnavailable);
  const limiter = guard?.limiter;
  const readAddress = guard?.clientAddress;
  if (limiter === undefined || readAddress === undefined) return unavailable();
  try {
    const address = readAddress(context);
    if (typeof address !== 'string' || address.trim() === '')
      return unavailable();
    const decision = await limiter(address);
    if (decision.kind === 'admitted') return null;
    if (decision.kind === 'limited') {
      return errorResponse(429, 'rate_limited', adminCopy.writeRateLimited, {
        'Retry-After': String(decision.retryAfterSeconds),
      });
    }
    return unavailable();
  } catch {
    // The address and the store's error stay out of the answer and the log.
    return unavailable();
  }
}

export function createAdminAuthMiddleware<
  Context extends AdminAuthContext = AdminAuthContext,
>(
  authenticate: AdminAuthenticator,
  writeGuard?: AdminWriteGuard<Context>,
): AdminAuthMiddleware<Context> {
  return async (context, next) => {
    if (!isAdminPath(context.url.pathname)) return next();

    const method = context.request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      const refused = await limitWrite(context, writeGuard);
      if (refused !== null) return refused;
    }

    let actor: string | null;
    try {
      actor = authenticate(context.request);
    } catch {
      // Authentication must fail closed without disclosing configuration or
      // verifier detail in the response.
      return unauthorizedResponse();
    }
    if (actor === null) return unauthorizedResponse();

    context.locals.adminActor = actor;
    return next();
  };
}

export function requireAdminActor(locals: AdminAuthLocals): string {
  if (locals.adminActor === undefined) {
    throw new Error('Authenticated admin actor is required.');
  }
  return locals.adminActor;
}
