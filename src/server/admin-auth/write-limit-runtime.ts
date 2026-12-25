import { getConfig } from '../config.ts';
import { createPool, type DatabasePool } from '../db/pool.ts';

import {
  createAdminWriteLimiter,
  type AdminWriteLimiter,
} from './write-limit.ts';

let database: DatabasePool | undefined;
let limiter: AdminWriteLimiter | undefined;

/**
 * The admin write limiter over the application's database (E8-01 item 5).
 * Built on its first admin write, so a configuration or database failure
 * reaches only admin writes, and the middleware answers those `503`.
 */
export const adminWriteLimiter: AdminWriteLimiter = (clientAddress) => {
  if (limiter === undefined) {
    const config = getConfig();
    database ??= createPool(config.databaseUrl);
    limiter = createAdminWriteLimiter(database, config.ipPrefixPepper);
  }
  return limiter(clientAddress);
};
