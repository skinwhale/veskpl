import type { AstroCookies } from 'astro';

import { getConfig } from '../config.ts';
import { DatabaseUnavailableError } from '../db/errors.ts';
import { createPool, type DatabasePool } from '../db/pool.ts';
import { getCampaignSettings } from '../settings/index.ts';
import { readSessionCookie } from './cookie.ts';
import { createMemberSessionService } from './index.ts';

let database: DatabasePool | undefined;

export function getSessionDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

/**
 * The request's member session, or `null` without a valid one. A session-store
 * outage throws `DatabaseUnavailableError`, so a write route answers
 * `unavailable` rather than `session_required` (docs/architecture/fallbacks.md,
 * "Session store unavailable": writes refused honestly).
 */
export async function resolvePageSession(
  cookies: AstroCookies,
  touch = true,
  sessionDatabase?: DatabasePool,
) {
  const token = readSessionCookie(cookies);
  if (token === undefined) return null;
  return createMemberSessionService(
    sessionDatabase ?? getSessionDatabase(),
    getCampaignSettings().session,
  ).resolve(token, touch);
}

/**
 * The session for rendering a page: during a session-store outage the page
 * renders signed-out (docs/architecture/fallbacks.md).
 */
export async function resolveRenderSession(
  cookies: AstroCookies,
  touch = true,
  sessionDatabase?: DatabasePool,
) {
  try {
    return await resolvePageSession(cookies, touch, sessionDatabase);
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) return null;
    throw error;
  }
}
