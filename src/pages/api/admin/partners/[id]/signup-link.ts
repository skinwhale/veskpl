import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../../server/admin-auth/middleware.ts';
import { createPartnerSignupLinkHandler } from '../../../../../server/partner/review-http.ts';
import { getPartnerSignupIssuer } from '../../../../../server/partner/review-runtime.ts';

export function createPartnerSignupLinkRoute(
  issue: Parameters<typeof createPartnerSignupLinkHandler>[0],
): APIRoute {
  const handle = createPartnerSignupLinkHandler(issue);
  return ({ locals, params, request }) =>
    handle({ actor: requireAdminActor(locals), id: params.id, request });
}

export const POST: APIRoute = (context) =>
  createPartnerSignupLinkRoute(getPartnerSignupIssuer())(context);
