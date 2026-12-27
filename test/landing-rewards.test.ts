import assert from 'node:assert/strict';
import test from 'node:test';

import { landingGiveaway } from '../src/server/giveaway/landing-presentation.ts';

const rules = {
  rulesVersion: 'VAL-GW-LAUNCH-20261126-r1',
  html: '<p>Winners are drawn on <strong>1 September 2027</strong> by a computer process.</p>',
  prizeCount: 5,
  prizeApproxRetailValueEur: 300,
};

test('the giveaway heading, tiles and draw date follow the active rules', () => {
  const changed = landingGiveaway(
    {
      ...rules,
      html: rules.html
        .replace('<p>', '<p>The draw uses eligible entries.\n')
        .replace('1 September 2027', '2 October 2027'),
      prizeCount: 1,
      prizeApproxRetailValueEur: 349.5,
    },
    true,
  );
  assert.equal(changed.heading, '1 bundle worth about €349.5 each');
  assert.equal(changed.prizeCount, 1);
  assert.equal(changed.drawDate, 'Draw on 2 October 2027');
  assert.throws(
    () => landingGiveaway({ ...rules, html: '' }, true),
    /missing the draw date/u,
  );
});

test('the giveaway row states the entry, with no age or opt-in condition (E2-05)', () => {
  for (const [referral, entry] of [
    [true, '1 entry when you verify, 1 more for each friend who verifies.'],
    [false, '1 entry when you verify.'],
  ] as const) {
    const row = landingGiveaway(rules, referral);
    assert.equal(row.entry, entry);
    assert.deepEqual(Object.keys(row).sort(), [
      'drawDate',
      'entry',
      'heading',
      'prizeCount',
    ]);
  }
});
