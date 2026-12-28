import type { APIRoute } from 'astro';

import { requireAdminActor } from '../../../../server/admin-auth/middleware.ts';
import {
  createActivityImportHandler,
  createActivityListHandler,
  getActivityImportService,
  type ActivityImportService,
} from '../../../../server/giveaway/activity-import.ts';

// E8-03 (D-263 items 2 to 6): a person imports the main platform's activity
// file (OQ-18), and reads the list of referral entries to check.
export function createActivityImportRoute(
  service: ActivityImportService,
): APIRoute {
  const handle = createActivityImportHandler(service);
  return ({ locals, request }) =>
    handle({ actor: requireAdminActor(locals), request });
}

export function createActivityListRoute(
  service: ActivityImportService,
): APIRoute {
  const handle = createActivityListHandler(service);
  return ({ locals, url }) => {
    requireAdminActor(locals);
    return handle({ url });
  };
}

export const POST: APIRoute = async (context) =>
  createActivityImportRoute(await getActivityImportService())(context);

export const GET: APIRoute = async (context) =>
  createActivityListRoute(await getActivityImportService())(context);
