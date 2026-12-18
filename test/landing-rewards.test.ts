import assert from 'node:assert/strict';
import test from 'node:test';

import {
  agePolicyFor,
  giveawayBoxPolicy,
  holdsOwnEntries,
  referralEarnsEntry,
} from '../src/server/giveaway/age-policy.ts';
import { landingGiveaway } from '../src/server/giveaway/landing-presentation.ts';

const rules = {
  rulesVersion: 'VAL-GW-LAUNCH-20261126-r1',
  html: '<p>Winners are drawn on <strong>1 September 2027</strong> by a computer process.</p>',
  prizeCount: 5,
  prizeApproxRetailValueEur: 300,
};

test('the giveaway heading, tiles and draw date follow the active rules', () => {
  const policy = {
    boxRequiredForEveryone: false,
    referralEntryWithoutGiveawayBox: false,
  };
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
    policy,
  );
  assert.equal(changed.heading, '1 bundle worth about €349.5 each');
  assert.equal(changed.prizeCount, 1);
  assert.equal(changed.drawDate, 'Draw on 2 October 2027');
  assert.throws(
    () => landingGiveaway({ ...rules, html: '' }, true, policy),
    /missing the draw date/u,
  );
});

test('the giveaway row explains legacy entry, separate opt-in and rollback', async () => {
  const cases = [
    {
      age13: false,
      ruleBox: false,
      referral: true,
      setting: false,
      entry: '1 entry when you verify, 1 more for each friend who verifies.',
      bonus:
        'Friends who joined under the 13+ policy need a giveaway opt-in by confirmation.',
    },
    {
      age13: false,
      ruleBox: false,
      referral: true,
      setting: true,
      entry: '1 entry when you verify, 1 more for each friend who verifies.',
      bonus: null,
    },
    {
      age13: false,
      ruleBox: false,
      referral: false,
      setting: true,
      entry: '1 entry when you verify.',
      bonus: null,
    },
    {
      age13: true,
      ruleBox: false,
      referral: true,
      setting: false,
      entry: 'Verify and tick the separate giveaway box to get 1 entry.',
      bonus:
        'Get 1 more per friend who verifies and has opted in by confirmation.',
    },
    {
      age13: true,
      ruleBox: false,
      referral: true,
      setting: true,
      entry: 'Verify and tick the separate giveaway box to get 1 entry.',
      bonus:
        "Get 1 more per friend who verifies. Your friend's opt-in is optional.",
    },
    {
      age13: false,
      ruleBox: true,
      referral: true,
      setting: false,
      entry: 'Verify and tick the separate giveaway box to get 1 entry.',
      bonus:
        'Get 1 more per friend who verifies and has opted in by confirmation.',
    },
    {
      age13: true,
      ruleBox: false,
      referral: false,
      setting: false,
      entry: 'Verify and tick the separate giveaway box to get 1 entry.',
      bonus: null,
    },
  ];
  for (const { age13, ruleBox, referral, setting, entry, bonus } of cases) {
    const policy = await giveawayBoxPolicy(
      { isEnabled: async () => age13 },
      { entryRequiresGiveawayBox: ruleBox },
      {
        reviewedWordingInPlace: false,
        referralEntryWithoutGiveawayBox: setting,
      },
    );
    const row = landingGiveaway(rules, referral, policy);
    assert.equal(row.entry, entry);
    assert.equal(
      row.ownEntryCondition,
      age13 || ruleBox
        ? null
        : 'Members who joined under the 13+ policy also need a giveaway opt-in.',
    );
    assert.equal(row.referralEntry, bonus);
  }
});

test('legacy rollback explains the opt-in retained by a previously admitted 13+ friend', async () => {
  const friend = {
    admissionAgePolicy: agePolicyFor(true),
    giveawayOptInAt: null,
    giveawayOptInSource: null,
  };
  const policy = await giveawayBoxPolicy({ isEnabled: async () => false }, {});
  const confirmedAt = new Date('2027-01-01T00:00:00Z');

  assert.equal(policy.boxRequiredForEveryone, false);
  assert.equal(policy.referralEntryWithoutGiveawayBox, false);
  assert.equal(holdsOwnEntries(friend, policy), false);
  assert.equal(referralEarnsEntry(friend, confirmedAt, policy), false);

  const row = landingGiveaway(rules, true, policy);
  assert.equal(
    row.referralEntry,
    'Friends who joined under the 13+ policy need a giveaway opt-in by confirmation.',
  );
  assert.equal(
    row.ownEntryCondition,
    'Members who joined under the 13+ policy also need a giveaway opt-in.',
  );
});
