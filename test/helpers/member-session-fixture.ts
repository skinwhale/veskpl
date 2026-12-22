import { randomUUID } from 'node:crypto';

import { createMemberSessionRepository } from '../../src/server/db/member-session.ts';
import {
  createPool,
  type DatabaseConnection,
} from '../../src/server/db/pool.ts';
import { createMemberSessionService } from '../../src/server/session/index.ts';
import {
  hashSessionToken,
  newSessionToken,
} from '../../src/server/session/token.ts';

export const fixtureSteamId = '76561201000000001';
export const fixtureSessionSettings = { maxAgeDays: 30, idleDays: 14 };

export async function seedMemberSession(
  target: string | DatabaseConnection,
  now = new Date(),
) {
  const pool = typeof target === 'string' ? createPool(target) : null;
  const database = typeof target === 'string' ? pool! : target;
  try {
    const id = randomUUID();
    const token = newSessionToken();
    await createMemberSessionRepository(database).insert(
      id,
      hashSessionToken(token),
      fixtureSteamId,
      now,
      new Date(now.getTime() + 86_400_000),
    );
    const session = await createMemberSessionService(
      database,
      fixtureSessionSettings,
      () => now,
    ).resolve(token, false);
    if (session === null) throw new Error('Fixture session did not resolve.');
    return {
      id,
      token,
      cookie: `__Host-velskins_session=${token}`,
      csrf: session.csrf,
    };
  } finally {
    await pool?.close();
  }
}
