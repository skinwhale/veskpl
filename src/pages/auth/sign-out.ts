import type { APIRoute } from 'astro';

import { securityCopy } from '../../copy/security.ts';
import { getSignOut } from '../../server/session/sign-out.ts';

const errors = {
  rate_limited: [429, securityCopy.rateLimited],
  session_required: [401, securityCopy.sessionRequired],
  csrf_failed: [403, securityCopy.csrfFailed],
  unavailable: [503, securityCopy.signOutUnavailable],
} as const;

export const POST: APIRoute = async (context) => {
  const result = await getSignOut()(context);
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  if (result.kind === 'signed_out') {
    headers.set('Location', '/me');
    return new Response(null, { status: 303, headers });
  }
  if (result.kind === 'rate_limited')
    headers.set('Retry-After', String(result.retryAfter));
  const [status, message] = errors[result.kind];
  return Response.json(
    { error: { code: result.kind, message } },
    { status, headers },
  );
};
