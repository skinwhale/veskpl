import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../../../server/admin-auth/middleware.ts';
import { createAwardCheckHandler } from '../../../../../../server/giveaway/admin-http.ts';
import { getAdminAwardService } from '../../../../../../server/giveaway/admin-runtime.ts';
import type { createAwardService } from '../../../../../../server/giveaway/award.ts';

// E4-09 item 19 (decision 5): the founder records the winner's identity
// check, or from the end of the hold the trade check, passed or failed.
export function createAwardCheckRoute(
  service: Pick<
    ReturnType<typeof createAwardService>,
    'recordCheck' | 'replaceWinner'
  >,
): APIRoute {
  const handle = createAwardCheckHandler(service);
  return ({ locals, params, request }) =>
    handle({ actor: requireAdminActor(locals), id: params.id, request });
}

export const POST: APIRoute = (context) =>
  createAwardCheckRoute(getAdminAwardService())(context);
