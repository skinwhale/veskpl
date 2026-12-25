import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../server/admin-auth/middleware.ts';
import {
  createMemberLookupHandler,
  createMemberLookupService,
  type MemberLookupService,
} from '../../../../server/admin/member-lookup.ts';
import { getConfig } from '../../../../server/config.ts';
import { createPool, type DatabasePool } from '../../../../server/db/pool.ts';

let database: DatabasePool | undefined;

function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

// E8-01: POST { steam_id64 } or { email } answers { member } with the
// SteamID64, status and verified address, or { member: null }; audited as
// `subscriber.looked_up` (docs/api/README.md#admin-routes).
export function createMemberLookupRoute(
  service: MemberLookupService,
): APIRoute {
  const handle = createMemberLookupHandler(service);
  return ({ locals, request }) =>
    handle({ actor: requireAdminActor(locals), request });
}

export const POST: APIRoute = (context) =>
  createMemberLookupRoute(createMemberLookupService(getDatabase()))(context);
