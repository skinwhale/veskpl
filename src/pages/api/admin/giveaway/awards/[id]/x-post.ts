import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../../../server/admin-auth/middleware.ts';
import {
  createXPostCheckHandler,
  getActivityImportService,
  type ActivityImportService,
} from '../../../../../../server/giveaway/activity-import.ts';

// E8-03 (D-263 item 3): a person records whether the winner's X post
// passed, once, audited as `giveaway.award_checked` with the actor.
export function createXPostCheckRoute(
  service: ActivityImportService,
): APIRoute {
  const handle = createXPostCheckHandler(service);
  return ({ locals, params, request }) =>
    handle({ actor: requireAdminActor(locals), id: params.id, request });
}

export const POST: APIRoute = async (context) =>
  createXPostCheckRoute(await getActivityImportService())(context);
