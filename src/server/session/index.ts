import { createHmac, randomUUID } from 'node:crypto';

import { createMemberSessionRepository } from '../db/member-session.ts';
import type { DatabaseConnection } from '../db/pool.ts';
import type { CampaignSettings } from '../settings/index.ts';
import type { SteamId64 } from '../steam/openid.ts';
import {
  equalDigest,
  hashSessionToken,
  newSessionToken,
  sessionTokenSchema,
} from './token.ts';

const dayMs = 24 * 60 * 60 * 1_000;

function csrfFor(token: string): string {
  return createHmac('sha256', Buffer.from(token, 'base64url'))
    .update('velskins/member-csrf/v1')
    .digest('base64url');
}

export function verifySessionCsrf(
  expected: string,
  submitted: unknown,
): boolean {
  const parsed = sessionTokenSchema.safeParse(submitted);
  return (
    parsed.success &&
    equalDigest(Buffer.from(expected), Buffer.from(parsed.data))
  );
}

export function createMemberSessionService(
  database: DatabaseConnection,
  settings: CampaignSettings['session'],
  clock = () => new Date(),
) {
  const sessions = createMemberSessionRepository(database);
  const absoluteMs = settings.maxAgeDays * dayMs;
  const idleMs = settings.idleDays * dayMs;
  return {
    async create(steamId64: SteamId64) {
      const now = clock();
      const token = newSessionToken();
      await sessions.insert(
        randomUUID(),
        hashSessionToken(token),
        steamId64,
        now,
        new Date(now.getTime() + Math.min(absoluteMs, idleMs)),
      );
      return { token, maxAgeSeconds: absoluteMs / 1_000 };
    },
    async resolve(token: string | undefined, touch = true) {
      if (token === undefined) return null;
      const now = clock();
      const hash = hashSessionToken(token);
      const session = await sessions.find(hash, now);
      if (
        session === null ||
        !equalDigest(hash, session.token_hash) ||
        session.created_at.getTime() + absoluteMs <= now.getTime() ||
        session.last_seen_at.getTime() + idleMs <= now.getTime()
      )
        return null;
      if (touch) await sessions.touch(session.id, now, absoluteMs, idleMs);
      return {
        id: session.id,
        steamId64: session.steam_id64,
        csrf: csrfFor(token),
      };
    },
    async end(token: string | undefined) {
      if (token === undefined) return false;
      return (await sessions.end(hashSessionToken(token))) === 1;
    },
  };
}
