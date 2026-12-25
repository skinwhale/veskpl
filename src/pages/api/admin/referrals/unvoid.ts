import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../server/admin-auth/middleware.ts';
import { getConfig } from '../../../../server/config.ts';
import { createPool, type DatabasePool } from '../../../../server/db/pool.ts';
import {
  createReferralVoidService,
  createReferredSteamId64Resolver,
  type ReferralVoidService,
} from '../../../../server/referral/void.ts';
import {
  createReferralVoidHandler,
  type ReferredSteamId64Resolver,
} from '../../../../server/referral/void-http.ts';

let database: DatabasePool | undefined;

function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

// E11.7-02, E8-01: POST { steam_id64, reason } un-voids the referral of the
// referred member with that SteamID64, audited with the authenticated actor
// (docs/api/README.md).
export function createUnvoidReferralRoute(
  service: ReferralVoidService,
  resolveReferred: ReferredSteamId64Resolver,
): APIRoute {
  const handle = createReferralVoidHandler(service, resolveReferred, 'unvoid');
  return ({ locals, request }) =>
    handle({ actor: requireAdminActor(locals), request });
}

export const POST: APIRoute = (context) => {
  const pool = getDatabase();
  return createUnvoidReferralRoute(
    createReferralVoidService(pool),
    createReferredSteamId64Resolver(pool),
  )(context);
};
