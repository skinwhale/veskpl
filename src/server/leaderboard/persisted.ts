import { randomUUID } from 'node:crypto';
import { setTimeout as systemSleep } from 'node:timers/promises';

import {
  createLeaderboardSnapshotRepository,
  withLeaderboardPublicationLock,
} from '../db/leaderboard-snapshot.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { createFlagService } from '../flags/service.ts';
import type { FlagService } from '../flags/types.ts';
import type { RankingIntegrityService } from '../referral/ranking.ts';

import { leaderboardShowsNames } from './public-name.ts';
import {
  createLeaderboardSnapshotCache,
  leaderboardRefreshMilliseconds,
  loadedLeaderboardSettings,
  type LeaderboardSettings,
  type LeaderboardSnapshot,
} from './snapshot.ts';

export interface SharedLeaderboardSnapshot extends LeaderboardSnapshot {
  readonly id: string;
}

function fromStored(
  row: Awaited<
    ReturnType<ReturnType<typeof createLeaderboardSnapshotRepository>['latest']>
  >,
): SharedLeaderboardSnapshot | null {
  if (row === null) return null;
  return {
    id: row.id,
    asOf: row.as_of.toISOString(),
    entries: row.entries.map((entry) => ({
      rank: entry.rank,
      displayHandle: entry.display_handle,
      ...(entry.public_name === undefined
        ? {}
        : { publicName: entry.public_name }),
      confirmedReferrals: entry.confirmed_referrals,
    })),
  };
}

export interface SharedLeaderboardSnapshotOptions {
  /** Read for `steam.profile` (P-045); defaults to the campaign flags. */
  readonly flags?: Pick<FlagService, 'isEnabled'>;
  readonly settings?: LeaderboardSettings;
}

export function createSharedLeaderboardSnapshotStore(
  database: DatabasePool,
  ranking: Pick<RankingIntegrityService, 'leaderboardCandidates'>,
  clock: () => Date,
  options: SharedLeaderboardSnapshotOptions = {},
) {
  const repository = createLeaderboardSnapshotRepository(database);
  const flags = options.flags ?? createFlagService(database);
  const computation = createLeaderboardSnapshotCache(
    ranking,
    { now: clock },
    {
      ...(options.settings === undefined ? {} : { settings: options.settings }),
      showNames: () => leaderboardShowsNames(flags),
    },
  );
  return {
    withPublication<Result>(
      operation: (connection: DatabaseConnection) => Promise<Result>,
      onFailure?: () => void,
    ): Promise<Result> {
      return withLeaderboardPublicationLock(database, operation, onFailure);
    },
    async refresh(): Promise<SharedLeaderboardSnapshot> {
      const computed = await computation.refresh();
      const id = randomUUID();
      const row = {
        id,
        as_of: new Date(computed.asOf),
        entries: computed.entries.map((entry) => ({
          rank: entry.rank,
          display_handle: entry.displayHandle,
          ...(entry.publicName === undefined
            ? {}
            : { public_name: entry.publicName }),
          confirmed_referrals: entry.confirmedReferrals,
        })),
      };
      await repository.insert(row);
      return { ...computed, id };
    },
    async latest(
      connection: DatabaseConnection = database,
    ): Promise<SharedLeaderboardSnapshot | null> {
      return fromStored(
        await createLeaderboardSnapshotRepository(connection).latest(),
      );
    },
    async served(
      connection: DatabaseConnection = database,
    ): Promise<SharedLeaderboardSnapshot | null> {
      return fromStored(
        await createLeaderboardSnapshotRepository(connection).served(),
      );
    },
    async publishServed(
      id: string,
      connection: DatabaseConnection = database,
    ): Promise<void> {
      await createLeaderboardSnapshotRepository(connection).publishServed(id);
    },
    async forSite(
      isoWeek: string | null,
      connection: DatabaseConnection = database,
    ): Promise<SharedLeaderboardSnapshot | null> {
      return fromStored(
        await createLeaderboardSnapshotRepository(connection).forSite(isoWeek),
      );
    },
    async byId(id: string): Promise<SharedLeaderboardSnapshot | null> {
      return fromStored(await repository.byId(id));
    },
    async purge(limit: number): Promise<number> {
      const before = new Date(clock().getTime() - 14 * 24 * 60 * 60 * 1_000);
      return repository.purge(before, limit);
    },
  };
}

export function createPersistedSnapshotCache(
  load: (
    connection: DatabaseConnection,
  ) => Promise<SharedLeaderboardSnapshot | null>,
  publish: (id: string, connection: DatabaseConnection) => Promise<void>,
  serialize: <Result>(
    operation: (connection: DatabaseConnection) => Promise<Result>,
    onFailure: () => void,
  ) => Promise<Result>,
  schedule: (
    callback: () => void,
    milliseconds: number,
  ) => { clear(): void; unref?(): void } = (callback, milliseconds) => {
    const timer = setInterval(callback, milliseconds);
    return { clear: () => clearInterval(timer), unref: () => timer.unref() };
  },
  settings: LeaderboardSettings = loadedLeaderboardSettings(),
) {
  let current: SharedLeaderboardSnapshot | null = null;
  const refresh = (): Promise<SharedLeaderboardSnapshot | null> => {
    let previous: SharedLeaderboardSnapshot | null = null;
    let changed = false;
    return serialize(
      async (connection) => {
        const loaded = await load(connection);
        if (loaded !== null) {
          await publish(loaded.id, connection);
          previous = current;
          current = loaded;
          changed = true;
        }
        return current;
      },
      () => {
        if (changed) current = previous;
      },
    );
  };
  const start = () => {
    void refresh().catch(() => undefined);
    const timer = schedule(() => {
      void refresh().catch(() => undefined);
    }, leaderboardRefreshMilliseconds(settings));
    timer.unref?.();
    return { stop: () => timer.clear() };
  };
  return {
    read: () => current,
    refresh,
    start,
    redact(handle: string) {
      if (current)
        current = {
          ...current,
          entries: current.entries
            .filter((e) => e.displayHandle !== handle)
            .map((e, i) => ({ ...e, rank: i + 1 })),
        };
    },
  };
}

export async function runSharedSnapshotRefresh(
  store: Pick<
    ReturnType<typeof createSharedLeaderboardSnapshotStore>,
    'refresh'
  >,
  signal: AbortSignal,
  reportFailure: () => Promise<void>,
  sleep: (ms: number, signal: AbortSignal) => Promise<void> = (ms, abort) =>
    systemSleep(ms, undefined, { signal: abort }),
  settings: LeaderboardSettings = loadedLeaderboardSettings(),
): Promise<void> {
  while (!signal.aborted) {
    try {
      await store.refresh();
    } catch {
      try {
        await reportFailure();
      } catch {
        process.stderr.write(
          `${JSON.stringify({ event: 'leaderboard_snapshot_alert_failed', code: 'alert_unavailable' })}\n`,
        );
      }
    }
    try {
      await sleep(leaderboardRefreshMilliseconds(settings), signal);
    } catch {
      return;
    }
  }
}
