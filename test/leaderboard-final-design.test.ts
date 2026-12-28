import assert from 'node:assert/strict';
import test from 'node:test';

import { leaderboardCopy } from '../src/copy/leaderboard.ts';
import { splitOnFigure } from '../src/islands/leaderboard.ts';

// E11.5-11r: the meta line sets the snapshot time in mono by splitting the
// copy layer's sentence around it, never by rewording it. E5-09 named rewrite
// (founder-authorised 2026-12-28): the snapshot-age cases went with
// snapshotAgeSeconds and snapshotAgeFigure, and the split uses the "Updated"
// line (design spec §4.9).

test('E11.5-11r a sentence splits around its figure and joins back to the copy layer, unchanged', () => {
  assert.deepEqual(
    splitOnFigure(
      leaderboardCopy.updated('Oct 28, 2026, 06:40 AM UTC'),
      'Oct 28, 2026, 06:40 AM UTC',
    ),
    ['Updated ', 'Oct 28, 2026, 06:40 AM UTC', ''],
  );
  assert.deepEqual(
    splitOnFigure(leaderboardCopy.handle('k7Qx2LmP9aZb'), 'k7Qx2LmP9aZb'),
    ['Anonymous ', 'k7Qx2LmP9aZb', ''],
  );
});

test('E11.5-11r a sentence without the figure, or an empty figure, stays whole', () => {
  assert.deepEqual(splitOnFigure('Updated Oct 28, 2026, 06:40 AM UTC', '9'), [
    'Updated Oct 28, 2026, 06:40 AM UTC',
    '',
    '',
  ]);
  assert.deepEqual(splitOnFigure('Updated Oct 28, 2026, 06:40 AM UTC', ''), [
    'Updated Oct 28, 2026, 06:40 AM UTC',
    '',
    '',
  ]);
});
