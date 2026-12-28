import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../../../server/admin-auth/middleware.ts';
import type { createActivityCheckService } from '../../../../../../server/giveaway/activity-check.ts';
import { createEntryReviewHandler } from '../../../../../../server/giveaway/admin-http.ts';
import { getActivityCheckService } from '../../../../../../server/giveaway/admin-runtime.ts';

// E4-09 items 13 and 19: a person keeps or excludes one referral entry in
// the activity check, audited with the authenticated actor.
export function createEntryReviewRoute(
  service: ReturnType<typeof createActivityCheckService>,
): APIRoute {
  const handle = createEntryReviewHandler(service);
  return ({ locals, params, request }) =>
    handle({ actor: requireAdminActor(locals), id: params.id, request });
}

export const POST: APIRoute = (context) =>
  createEntryReviewRoute(getActivityCheckService())(context);
