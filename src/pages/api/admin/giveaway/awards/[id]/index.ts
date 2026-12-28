import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../../../server/admin-auth/middleware.ts';
import {
  createAwardReviewHandler,
  getActivityImportService,
  type ActivityImportService,
} from '../../../../../../server/giveaway/activity-import.ts';

// E8-03 (D-263 item 3): the winner view. A drawn winner's stored X link,
// E4-08's Discord draw check and the recorded X post outcome.
export function createAwardReviewRoute(
  service: ActivityImportService,
): APIRoute {
  const handle = createAwardReviewHandler(service);
  return ({ locals, params }) => {
    requireAdminActor(locals);
    return handle({ id: params.id });
  };
}

export const GET: APIRoute = async (context) =>
  createAwardReviewRoute(await getActivityImportService())(context);
