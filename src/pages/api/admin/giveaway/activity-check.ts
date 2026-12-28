import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../server/admin-auth/middleware.ts';
import type { createActivityCheckService } from '../../../../server/giveaway/activity-check.ts';
import { createActivityCheckHandler } from '../../../../server/giveaway/admin-http.ts';
import { getActivityCheckService } from '../../../../server/giveaway/admin-runtime.ts';

// E4-09 item 19: records the activity check as done, with the authenticated
// actor and the time (OQ-18, docs/api/README.md#admin-routes).
export function createActivityCheckRoute(
  service: ReturnType<typeof createActivityCheckService>,
): APIRoute {
  const handle = createActivityCheckHandler(service);
  return ({ locals, request }) =>
    handle({ actor: requireAdminActor(locals), request });
}

export const POST: APIRoute = (context) =>
  createActivityCheckRoute(getActivityCheckService())(context);
