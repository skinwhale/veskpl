import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../../../server/admin-auth/middleware.ts';
import { createAwardReplaceHandler } from '../../../../../../server/giveaway/admin-http.ts';
import { getAdminAwardService } from '../../../../../../server/giveaway/admin-runtime.ts';
import type { createAwardService } from '../../../../../../server/giveaway/award.ts';

// E4-09 items 14 and 19: the founder replaces a winner with a reason; the
// prize is then drawn again by a new draw through /api/admin/draw.
export function createAwardReplaceRoute(
  service: Pick<
    ReturnType<typeof createAwardService>,
    'recordCheck' | 'replaceWinner'
  >,
): APIRoute {
  const handle = createAwardReplaceHandler(service);
  return ({ locals, params, request }) =>
    handle({ actor: requireAdminActor(locals), id: params.id, request });
}

export const POST: APIRoute = (context) =>
  createAwardReplaceRoute(getAdminAwardService())(context);
