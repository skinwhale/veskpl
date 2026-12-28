import { getConfig } from '../config.ts';
import { createPool, type DatabasePool } from '../db/pool.ts';
import { getFlagService } from '../flags/app-service.ts';

import { createActivityCheckService } from './activity-check.ts';
import { createAwardService } from './award.ts';

let database: DatabasePool | undefined;

function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

/** The admin routes' activity-check service, on one shared pool. */
export function getActivityCheckService() {
  return createActivityCheckService(getDatabase(), {
    flags: getFlagService(),
  });
}

/** The admin routes' award service, on one shared pool. */
export function getAdminAwardService() {
  return createAwardService(getDatabase(), { flags: getFlagService() });
}
