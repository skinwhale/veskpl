import type { AstroCookies } from 'astro';

import { getConfig } from '../config.ts';
import type { DatabasePool } from '../db/pool.ts';
import {
  getCampaignSettings,
  type CampaignSettings,
} from '../settings/index.ts';
import { clearSessionCookie, readSessionCookie } from './cookie.ts';
import { createMemberSessionService, verifySessionCsrf } from './index.ts';
import { createAuthRateLimit } from './rate-limit.ts';
import { getSessionDatabase } from './runtime.ts';

interface SignOutOptions {
  readonly database: DatabasePool;
  readonly ipPrefixPepper: string;
  readonly settings: CampaignSettings['session'];
  readonly clock?: () => Date;
}

export function createSignOut(options: SignOutOptions) {
  const clock = options.clock ?? (() => new Date());
  const limit = createAuthRateLimit(options.database, options.ipPrefixPepper);
  const sessions = createMemberSessionService(
    options.database,
    options.settings,
    clock,
  );
  return async (input: {
    request: Request;
    cookies: AstroCookies;
    clientAddress: string;
  }) => {
    try {
      const retryAfter = await limit('sign-out', input.clientAddress, clock());
      if (retryAfter !== null)
        return { kind: 'rate_limited', retryAfter } as const;
      const token = readSessionCookie(input.cookies);
      const session = await sessions.resolve(token, false);
      if (session === null) return { kind: 'session_required' } as const;
      const body = await input.request.formData().catch(() => null);
      if (!verifySessionCsrf(session.csrf, body?.get('csrf')))
        return { kind: 'csrf_failed' } as const;
      await sessions.end(token);
      clearSessionCookie(input.cookies);
      return { kind: 'signed_out' } as const;
    } catch {
      return { kind: 'unavailable' } as const;
    }
  };
}

let signOut: ReturnType<typeof createSignOut> | undefined;

export function getSignOut() {
  signOut ??= createSignOut({
    database: getSessionDatabase(),
    ipPrefixPepper: getConfig().ipPrefixPepper,
    settings: getCampaignSettings().session,
  });
  return signOut;
}
