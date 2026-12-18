import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readMovedLaunchAnswer } from './helpers/moved-launch-answer.ts';

import { giveawayBoxPolicy } from '../src/server/giveaway/age-policy.ts';
import {
  landingFaq,
  type LandingFaqState,
} from '../src/server/referral/landing-presentation.ts';

const five = [
  'When does Valstara open?',
  'How does the giveaway work?',
  'What does it cost to join?',
  'What do you do with my email?',
  'Can I leave the waitlist?',
];
const giveaway = 'How does the giveaway work?';
const launchAnswer =
  "The public launch is in July 2027. Join the waitlist and we'll email you when the store opens.";
// The current rules revision's figures, read from its own frontmatter (the
// catalog that currentRules() reads loads through Astro's content layer,
// which a plain test cannot import; the rendered suite reads it served).
function currentRulesFigures(): {
  prizeCount: number;
  prizeApproxRetailValueEur: number;
} {
  const source = readFileSync(
    new URL(
      '../src/content/giveaway-rules/VAL-GW-LAUNCH-20261126-r1.md',
      import.meta.url,
    ),
    'utf8',
  );
  const figure = (key: string) =>
    Number(new RegExp(`^${key}: (\\d+)$`, 'mu').exec(source)?.[1]);
  return {
    prizeCount: figure('prizeCount'),
    prizeApproxRetailValueEur: figure('prizeApproxRetailValueEur'),
  };
}
const rules = currentRulesFigures();
const legacyPolicy = {
  boxRequiredForEveryone: false,
  referralEntryWithoutGiveawayBox: false,
};

const states: ReadonlyArray<readonly [string, LandingFaqState, string[]]> = [
  [
    'both flags on',
    {
      giveawayOpen: true,
      rules,
      boxPolicy: legacyPolicy,
    },
    five,
  ],
  [
    'giveaway.open off (the default)',
    {
      giveawayOpen: false,
      rules: null,
      boxPolicy: null,
    },
    five.filter((question) => question !== giveaway),
  ],
  [
    'referral.enabled off',
    {
      giveawayOpen: true,
      rules,
      boxPolicy: legacyPolicy,
    },
    five,
  ],
  [
    'both flags off',
    {
      giveawayOpen: false,
      rules: null,
      boxPolicy: null,
    },
    five.filter((question) => question !== giveaway),
  ],
];

const answerTo = (items: ReturnType<typeof landingFaq>, question: string) =>
  items.find((item) => item.question === question)?.answer;

test('the questions follow their flags: five, four, five and four, in the Build order, with no hole', () => {
  for (const [label, state, expected] of states) {
    const items = landingFaq(state);
    assert.deepEqual(
      items.map(({ question }) => question),
      expected,
      label,
    );
    assert.equal(items.length, expected.length, label);
    for (const item of items) {
      assert.ok(item.question.trim().length > 0, `${label}: a question`);
      assert.ok(item.answer.trim().length > 0, `${label}: an answer`);
    }
  }
  assert.equal(landingFaq(states[0][1]).length, 5);
});

test('question 1 is the GATE-8 launch answer word for word under every flag', () => {
  for (const [label, state] of states)
    assert.equal(
      answerTo(landingFaq(state), 'When does Valstara open?'),
      launchAnswer,
      label,
    );
});

test('the open giveaway requires both its rules revision and its box policy', () => {
  assert.throws(
    () =>
      landingFaq({
        giveawayOpen: true,
        rules: null,
        boxPolicy: null,
      }),
    /requires its rules revision/u,
  );
  assert.throws(
    () =>
      landingFaq({
        giveawayOpen: true,
        rules,
        boxPolicy: null,
      }),
    /requires its giveaway box policy/u,
  );
});

test('the giveaway FAQ matches the box requirement in each policy state', async () => {
  const required = 'Verify and tick the separate giveaway box to get 1 entry.';
  const legacy =
    '1 entry when you verify. Members who joined under the 13+ policy also need a giveaway opt-in.';
  const cases = [
    {
      label: 'box required by the age flag',
      age13: true,
      ruleBox: false,
      entry: required,
    },
    { label: 'legacy rules', age13: false, ruleBox: false, entry: legacy },
    {
      label: 'rollback with rules requiring the box',
      age13: false,
      ruleBox: true,
      entry: required,
    },
  ];
  for (const { label, age13, ruleBox, entry } of cases) {
    const boxPolicy = await giveawayBoxPolicy(
      { isEnabled: async () => age13 },
      { entryRequiresGiveawayBox: ruleBox },
    );
    const state = {
      giveawayOpen: true,
      rules,
      boxPolicy,
    };
    const answer = answerTo(landingFaq(state), giveaway) ?? '';
    assert.ok(answer.startsWith(`${entry} `), `${label}: ${answer}`);
    assert.ok(answer.split(/\s+/u).length <= 45, label);
  }
});

test('the launch month and giveaway figures follow their sources', () => {
  const on: LandingFaqState = {
    giveawayOpen: true,
    rules,
    boxPolicy: legacyPolicy,
  };
  const baseline = landingFaq(on);
  assert.equal(
    answerTo(baseline, giveaway),
    '1 entry when you verify. Members who joined under the 13+ policy also need a giveaway opt-in. There are 5 prizes, each a bundle of digital goods worth approximately €300. No purchase necessary, 18 and over, one prize per person. See the giveaway rules.',
  );
  const revised = landingFaq({
    ...on,
    rules: { prizeCount: 4, prizeApproxRetailValueEur: 1_350 },
  });
  assert.match(
    answerTo(revised, giveaway) ?? '',
    /There are 4 prizes, each a bundle of digital goods worth approximately €1,350\./u,
  );
  assert.match(
    readMovedLaunchAnswer(),
    /The public launch is in March 2028\./u,
  );
});
