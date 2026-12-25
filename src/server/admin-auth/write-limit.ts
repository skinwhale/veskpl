import type { DatabasePool } from '../db/pool.ts';
import { consumeRateLimitWithWindow } from '../ratelimit/consume.ts';
import { hashedIpPrefix } from '../ratelimit/ip-prefix.ts';

// E8-01 item 5: every admin write (any /api/admin/ request other than GET and
// HEAD) consumes one hit in `admin:write:ip:<hashed prefix>` before the
// credential is checked. The full address is truncated and hashed here and is
// never stored, logged or returned.

export const adminWriteLimit = 60;
export const adminWriteWindowMs = 15 * 60 * 1_000;

export type AdminWriteDecision =
  | { readonly kind: 'admitted' }
  | { readonly kind: 'limited'; readonly retryAfterSeconds: number }
  | { readonly kind: 'unavailable' };

/** Consumes one write for the client address and says whether it may run. */
export type AdminWriteLimiter = (
  clientAddress: string,
) => Promise<AdminWriteDecision>;

type ConsumeWindow = typeof consumeRateLimitWithWindow;

export function createAdminWriteLimiter(
  database: DatabasePool,
  pepper: string,
  clock: () => Date = () => new Date(),
  consume: ConsumeWindow = consumeRateLimitWithWindow,
): AdminWriteLimiter {
  return async (clientAddress) => {
    const prefix = hashedIpPrefix(clientAddress, pepper);
    if (prefix === null) return { kind: 'unavailable' };
    const now = clock();
    const { count, windowStart } = await consume(
      database,
      `admin:write:ip:${prefix}`,
      adminWriteWindowMs,
      now,
    );
    if (count <= adminWriteLimit) return { kind: 'admitted' };
    return {
      kind: 'limited',
      retryAfterSeconds: Math.max(
        1,
        Math.ceil(
          (windowStart.getTime() + adminWriteWindowMs - now.getTime()) / 1_000,
        ),
      ),
    };
  };
}
