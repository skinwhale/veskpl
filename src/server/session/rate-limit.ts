import type { DatabasePool } from '../db/pool.ts';
import { consumeRateLimitWithWindow } from '../ratelimit/consume.ts';
import { hashedIpPrefix } from '../ratelimit/ip-prefix.ts';

export const authRequestLimit = 10;
export const authRateWindowMs = 15 * 60 * 1_000;

export function createAuthRateLimit(database: DatabasePool, pepper: string) {
  return async (
    bucket: 'steam-start' | 'steam-callback' | 'sign-out',
    address: string,
    now: Date,
  ): Promise<number | null> => {
    const prefix = hashedIpPrefix(address, pepper);
    if (prefix === null) return authRateWindowMs / 1_000;
    const { count, windowStart } = await consumeRateLimitWithWindow(
      database,
      `auth:${bucket}:ip:${prefix}`,
      authRateWindowMs,
      now,
    );
    if (count <= authRequestLimit) return null;
    return Math.max(
      1,
      Math.ceil(
        (windowStart.getTime() + authRateWindowMs - now.getTime()) / 1_000,
      ),
    );
  };
}
