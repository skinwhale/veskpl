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

export async function resolvePageSession(
  cookies: AstroCookies,
  touch = true,
  sessionDatabase?: DatabasePool,
) {
  const token = readSessionCookie(cookies);
  if (token === undefined) return null;
  try {
    return await createMemberSessionService(
      sessionDatabase ?? getSessionDatabase(),
      getCampaignSettings().session,
    ).resolve(token, touch);
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) return null;
    throw error;
  }
}
