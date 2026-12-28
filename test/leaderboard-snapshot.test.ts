import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createDefaultLeaderboardRoute,
  createLeaderboardRoute,
} from '../src/pages/api/leaderboard.ts';
import type {
  DatabasePool,
  DatabaseConnection,
} from '../src/server/db/pool.ts';
import { createPersistedSnapshotCache } from '../src/server/leaderboard/persisted.ts';
import {
  createLeaderboardSnapshotCache,
  startLeaderboardSnapshotScheduler,
  type LeaderboardSnapshot,
} from '../src/server/leaderboard/snapshot.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';

const candidates = [
  {
    confirmedReferrals: 4,
    rank: 1,
    subscriberId: '86d37cb5-4c51-4d0e-91ee-717ed62b0025',
  },
] as const;

test('E6-01 snapshot is bounded to the authorised top 10 and discards source IDs', async () => {
  const limits: number[] = [];
  const cache = createLeaderboardSnapshotCache(
    {
      async leaderboardCandidates(limit) {
        limits.push(limit);
        return candidates;
      },
    },
    { now: () => new Date('2026-09-20T10:00:00.000Z') },
  );

  const snapshot = await cache.refresh();
  assert.deepEqual(limits, [getCampaignSettings().leaderboard.publicRows]);
  assert.deepEqual(
    snapshot.entries.map((entry) => entry.rank),
    [1],
  );
  assert.equal(snapshot.entries[0]?.displayHandle.length, 12);
  assert.doesNotMatch(JSON.stringify(snapshot), /86d37cb5/u);
});

test('E4-12 snapshot takes its row limit from leaderboard.publicRows', async () => {
  const limits: number[] = [];
  const cache = createLeaderboardSnapshotCache(
    {
      async leaderboardCandidates(limit) {
        limits.push(limit);
        return candidates;
      },
    },
    { now: () => new Date('2026-09-20T10:00:00.000Z') },
    { settings: { publicRows: 3, snapshotMinutes: 15 } },
  );

  await cache.refresh();
  assert.deepEqual(limits, [3]);
});

test('E6-01 keeps the last good snapshot when a refresh fails', async () => {
  let shouldFail = false;
  const cache = createLeaderboardSnapshotCache(
    {
      async leaderboardCandidates() {
        if (shouldFail) throw new Error('database stopped');
        return candidates;
      },
    },
    { now: () => new Date('2026-09-20T10:00:00.000Z') },
  );
  const good = await cache.refresh();
  shouldFail = true;
  await assert.rejects(cache.refresh(), /database stopped/u);
  assert.deepEqual(cache.read(), good);
});

test('E6-01 scheduler refreshes immediately and every leaderboard.snapshotMinutes', async () => {
  let refreshes = 0;
  let scheduledAfter: number | undefined;
  let callback: (() => void) | undefined;
  const scheduler = startLeaderboardSnapshotScheduler(
    {
      read: () => null,
      async refresh() {
        refreshes += 1;
        return { asOf: '2026-09-20T10:00:00.000Z', entries: [] };
      },
    },
    {
      schedule(next, milliseconds) {
        callback = next;
        scheduledAfter = milliseconds;
        return { clear() {} };
      },
    },
  );
  await new Promise((resolve) => setImmediate(resolve));
  callback?.();
  await new Promise((resolve) => setImmediate(resolve));
  scheduler.stop();

  assert.equal(
    scheduledAfter,
    getCampaignSettings().leaderboard.snapshotMinutes * 60_000,
  );
  assert.equal(refreshes, 2);
});

test('E6-01 production route reads only the flag and supplied snapshot and exposes its safe response shape', async () => {
  const snapshot: LeaderboardSnapshot = {
    asOf: '2026-09-20T10:00:00.000Z',
    entries: [
      { confirmedReferrals: 4, displayHandle: 'BQBao_sEnxqw', rank: 1 },
    ],
  };
  let reads = 0;
  const databaseOperations: string[] = [];
  const database: DatabasePool = {
    async close() {},
    async connect() {
      throw new Error('The leaderboard route must not open a transaction.');
    },
    async execute(statement) {
      databaseOperations.push(`execute: ${statement.text}`);
      return 0;
    },
    async list(statement) {
      databaseOperations.push(
        `list: ${'cursor' in statement ? statement.cursor : statement.text}`,
      );
      // E4-12 (D-242 Q3): leaderboard.public is off by default; the stored
      // flag switches it on.
      return [{ key: 'leaderboard.public', enabled: true }] as never[];
    },
    async readOne(statement) {
      databaseOperations.push(`readOne: ${statement.text}`);
      return null;
    },
  };
  const route = createDefaultLeaderboardRoute(database, {
    read() {
      reads += 1;
      return snapshot;
    },
  });

  const response = await route({} as Parameters<typeof route>[0]);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(reads, 1);
  assert.equal(databaseOperations.length, 1);
  assert.match(databaseOperations[0] ?? '', /FROM\s+campaign_flag/iu);
  assert.doesNotMatch(databaseOperations[0] ?? '', /subscriber/iu);
  assert.deepEqual(body, {
    as_of: snapshot.asOf,
    entries: [
      { confirmed_referrals: 4, display_handle: 'BQBao_sEnxqw', rank: 1 },
    ],
  });
  assert.doesNotMatch(
    JSON.stringify(body),
    /email|country|referral_code|subscriber/i,
  );

  const routeSource = await readFile(
    new URL('../src/pages/api/leaderboard.ts', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(
    routeSource,
    /server\/(?:db\/)?subscriber|FROM\s+subscriber/iu,
  );
});

test('E6-01 flag-off route response is an honest 503 without reading the snapshot', async () => {
  const route = createLeaderboardRoute({
    flags: {
      async isEnabled() {
        return false;
      },
    },
    snapshot: {
      read() {
        throw new Error('flag-off must not read the snapshot');
      },
    },
  });

  const response = await route({} as Parameters<typeof route>[0]);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'unavailable',
      message: 'The leaderboard is paused right now.',
    },
  });
});

test('pending erasure redacts the live leaderboard cache and reranks remaining handles', async () => {
  const store = createPersistedSnapshotCache(
    async () => ({
      id: 'snapshot',
      asOf: '2026-10-02T12:00:00.000Z',
      entries: [
        { rank: 1, displayHandle: 'AAAAAAAAAAAA', confirmedReferrals: 5 },
        { rank: 2, displayHandle: 'BBBBBBBBBBBB', confirmedReferrals: 4 },
      ],
    }),
    async () => undefined,
    async (operation) => operation({} as DatabaseConnection),
  );
  await store.refresh();
  store.redact('AAAAAAAAAAAA');
  assert.deepEqual(store.read()?.entries, [
    { rank: 1, displayHandle: 'BBBBBBBBBBBB', confirmedReferrals: 4 },
  ]);
});
