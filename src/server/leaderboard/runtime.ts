import { createHash } from 'node:crypto';
import { getConfig, getWeeklySendConfiguration } from '../config.ts';
import { createPool, type DatabasePool } from '../db/pool.ts';
import { weeklyWindow } from '../email/weekly-campaign.ts';
import { createRankingIntegrityService } from '../referral/ranking.ts';
import { getCampaignSettings } from '../settings/index.ts';

import {
  createPersistedSnapshotCache,
  createSharedLeaderboardSnapshotStore,
} from './persisted.ts';

let database: DatabasePool | undefined;
let snapshot: ReturnType<typeof createPersistedSnapshotCache> | undefined;
let started = false;
let store: ReturnType<typeof createSharedLeaderboardSnapshotStore> | undefined;

function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

export function getLeaderboardSnapshot(): ReturnType<
  typeof createPersistedSnapshotCache
> {
  const settings = getCampaignSettings().leaderboard;
  store ??= createSharedLeaderboardSnapshotStore(
    getDatabase(),
    createRankingIntegrityService(getDatabase()),
    () => new Date(),
    { settings },
  );
  snapshot ??= createPersistedSnapshotCache(
    (connection) => {
      const now = new Date();
      const window = weeklyWindow(now, getWeeklySendConfiguration());
      return store!.forSite(
        now >= window.startsAt && now < window.endsAt ? window.isoWeek : null,
        connection,
      );
    },
    (id, connection) => store!.publishServed(id, connection),
    (operation, onFailure) => store!.withPublication(operation, onFailure),
    undefined,
    settings,
  );
  if (!started) {
    snapshot.start();
    started = true;
  }
  return snapshot;
}

export function redactLeaderboardSubject(id: string): void {
  snapshot?.redact(
    createHash('sha256').update(id).digest('base64url').slice(0, 12),
  );
}
