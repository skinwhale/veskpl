import assert from 'node:assert/strict';
import test from 'node:test';

import { giveawayAwardCopy as copy } from '../src/copy/giveaway-award.ts';
import {
  awardCardState,
  awardMessage,
} from '../src/server/giveaway/award-presentation.ts';

// E4-09 item 20 (P-050): the form's outcomes and the earlier award flow
// (substitution, cash, country) are gone; the page shows the status of the
// bearer's own award and asks for nothing.

test('the award card state follows the bearer’s own award', () => {
  assert.equal(awardCardState(null), 'unavailable');
  assert.equal(awardCardState({ id: 'award', state: 'replaced' }), 'replaced');
  for (const state of ['notified', 'confirmed', 'delivered'] as const)
    assert.equal(awardCardState({ id: 'award', state }), state);
});

test('every status page state shows its own line from the copy layer', () => {
  const states = [
    'unavailable',
    'replaced',
    'notified',
    'confirmed',
    'delivered',
  ] as const;
  for (const state of states) assert.equal(awardMessage(state), copy[state]);
  assert.equal(
    new Set(states.map((state) => awardMessage(state))).size,
    states.length,
  );
});
