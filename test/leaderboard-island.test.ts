import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

import { leaderboardCopy } from '../src/copy/leaderboard.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import {
  formatSnapshotTimestamp,
  leaderboardPollIntervalMilliseconds,
  leaderboardSkeletonLimitMilliseconds,
  parseLeaderboardSnapshot,
  skeletonRemainingMilliseconds,
  updatedLine,
} from '../src/islands/leaderboard.ts';

test('E6-02 preserves exact snapshot counts and never pads a short board', () => {
  const snapshot = parseLeaderboardSnapshot({
    as_of: '2026-09-21T10:00:00.000Z',
    entries: [
      {
        confirmed_referrals: 7,
        display_handle: 'first-handle',
        rank: 1,
      },
      {
        confirmed_referrals: 3,
        display_handle: 'second-handle',
        rank: 2,
      },
    ],
  });

  assert.notEqual(snapshot, null);
  assert.equal(snapshot?.entries.length, 2);
  assert.deepEqual(
    snapshot?.entries.map((entry) => entry.confirmedReferrals),
    [7, 3],
  );
  // E5-09 named rewrite (founder-authorised 2026-12-28): the count shows
  // under its column header (design spec §4.9).
  assert.equal(leaderboardCopy.columns.referrals, 'Completed referrals');
});

test('E6-02 rejects malformed snapshot values instead of manufacturing display data', () => {
  for (const malformed of [
    null,
    { as_of: 'not-a-date', entries: [] },
    {
      as_of: '2026-09-21T10:00:00.000Z',
      entries: [
        { confirmed_referrals: 1.5, display_handle: 'handle', rank: 1 },
      ],
    },
    {
      as_of: '2026-09-21T10:00:00.000Z',
      entries: [{ confirmed_referrals: 1, display_handle: '', rank: 1 }],
    },
  ]) {
    assert.equal(parseLeaderboardSnapshot(malformed), null);
  }
});

// E5-09 named rewrite (founder-authorised 2026-12-28, D-249 Q1): the
// snapshot age goes with snapshotAgeSeconds; the Updated line and the 10 s
// skeleton limit are tested here with an injected clock.
test('E6-02 exposes the snapshot timestamp and the Updated line', () => {
  const asOf = '2026-09-21T10:00:00.000Z';
  assert.match(formatSnapshotTimestamp(asOf), /2026/u);
  assert.equal(
    leaderboardCopy.updated('Sep 21, 2026, 10:00 AM UTC'),
    'Updated Sep 21, 2026, 10:00 AM UTC',
  );
  assert.deepEqual(updatedLine(asOf), {
    line: `Updated ${formatSnapshotTimestamp(asOf)}`,
    time: formatSnapshotTimestamp(asOf),
  });
  // The line reads the snapshot's own time, never the clock.
  assert.notEqual(
    updatedLine('2026-09-21T10:15:00.000Z').time,
    updatedLine(asOf).time,
  );

  // Design spec §3.6: the skeleton for at most 10 s, then the error state.
  assert.equal(leaderboardSkeletonLimitMilliseconds, 10_000);
  const loadingSince = Date.parse('2026-09-21T10:00:00.000Z');
  for (const [elapsed, remaining] of [
    [0, 10_000],
    [1, 9_999],
    [4_250, 5_750],
    [9_999, 1],
    [10_000, 0],
    [60_000, 0],
  ] as const) {
    assert.equal(
      skeletonRemainingMilliseconds(loadingSince, loadingSince + elapsed),
      remaining,
      `${elapsed} ms`,
    );
  }
  // A clock that steps back never extends the limit.
  assert.equal(
    skeletonRemainingMilliseconds(loadingSince, loadingSince - 5_000),
    10_000,
  );
});

test('E6-02 polling cannot outlive the registered flag TTL', () => {
  assert.equal(leaderboardPollIntervalMilliseconds, flagCacheTtlMilliseconds);
});

test('E6-02 is one of the ADR-004 islands and has no personal-rank path', async () => {
  const islandDirectory = new URL('../src/islands/', import.meta.url);
  const islands = (await readdir(islandDirectory))
    .filter((path) => path.endsWith('.astro'))
    .sort();
  // E5-08 named rewrite (founder-authorised 2026-12-28): CopyLink.
  assert.deepEqual(islands, [
    'Comparison.astro',
    'CopyLink.astro',
    'Countdown.astro',
    'JoinBlock.astro',
    'Leaderboard.astro',
  ]);

  const [component, page] = await Promise.all([
    readFile(
      new URL('../src/islands/Leaderboard.astro', import.meta.url),
      'utf8',
    ),
    readFile(
      new URL('../src/pages/leaderboard.astro', import.meta.url),
      'utf8',
    ),
  ]);
  const source = `${component}\n${page}`;
  assert.doesNotMatch(source, /statusToken|verification\/|searchParams/u);
  assert.doesNotMatch(source, /server\/subscriber|FROM\s+subscriber/iu);
  assert.match(source, /\/api\/leaderboard/u);
});

test('E6-02 component styling uses portable tokens for visual values', async () => {
  const source = await readFile(
    new URL('../src/islands/Leaderboard.astro', import.meta.url),
    'utf8',
  );
  const literalColour = /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(/iu;
  const tokenisedProperties = [
    /\b(?:background-)?color\s*:\s*([^;]+)/giu,
    /\bfont(?:-family|-size)?\s*:\s*([^;]+)/giu,
    /\bline-height\s*:\s*([^;]+)/giu,
    /\bborder-radius\s*:\s*([^;]+)/giu,
    /\b(?:margin|padding|gap|inset|top|right|bottom|left|outline-offset)(?:-[\w-]+)?\s*:\s*([^;]+)/giu,
    /\b(?:animation|transition)-duration\s*:\s*([^;]+)/giu,
  ];

  assert.doesNotMatch(source, literalColour);
  for (const propertyPattern of tokenisedProperties) {
    for (const match of source.matchAll(propertyPattern)) {
      assert.match(
        match[1].trim(),
        /^(?:var\(|inherit\b|currentColor\b|transparent\b|0\b|none\b|auto\b)/u,
        `leaderboard island has a literal value in "${match[0]}"`,
      );
    }
  }
});
