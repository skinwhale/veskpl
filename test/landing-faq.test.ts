import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { landingCopy } from '../src/copy/landing.ts';
import { layoutCopy } from '../src/copy/layout.ts';
import { resolveSupportPhoto } from '../src/content/support-photo.ts';
import { giveawayBoxPolicy } from '../src/server/giveaway/age-policy.ts';
import {
  ladderPresentationConfiguration,
  landingFaq,
  type LandingFaqState,
} from '../src/server/referral/ladder-presentation.ts';

// E11.9-11: the ten landing questions, collapsed, in the Build's order with
// every flag on. Founder decision 1 (2026-12-01): question 6 follows
// giveaway.open, and question 5 and question 4's referral way in follow
// referral.enabled; question 3's answer is word for word under every flag.

const ten = [
  'How can you sell below retail price?',
  'Is Valstara a real company?',
  'When does Valstara open?',
  'Who gets early access?',
  'How do the coupons work?',
  'How does the giveaway work?',
  'What does it cost to join?',
  'What do you do with my email?',
  'How fast is delivery after launch?',
  'Can I leave the waitlist?',
];
const coupons = 'How do the coupons work?';
const giveaway = 'How does the giveaway work?';
const launchAnswer =
  "Early access opens on 12 September 2027. The public launch is on 12 December 2027. Join the waitlist and we'll email you when the store opens.";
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
      referralEnabled: true,
      giveawayOpen: true,
      rules,
      boxPolicy: legacyPolicy,
    },
    ten,
  ],
  [
    'giveaway.open off (the default)',
    {
      referralEnabled: true,
      giveawayOpen: false,
      rules: null,
      boxPolicy: null,
    },
    ten.filter((question) => question !== giveaway),
  ],
  [
    'referral.enabled off',
    {
      referralEnabled: false,
      giveawayOpen: true,
      rules,
      boxPolicy: legacyPolicy,
    },
    ten.filter((question) => question !== coupons),
  ],
  [
    'both flags off',
    {
      referralEnabled: false,
      giveawayOpen: false,
      rules: null,
      boxPolicy: null,
    },
    ten.filter((question) => question !== coupons && question !== giveaway),
  ],
];

const answerTo = (items: ReturnType<typeof landingFaq>, question: string) =>
  items.find((item) => item.question === question)?.answer;

test('the questions follow their flags: ten, nine, nine and eight, in the Build order, with no hole', () => {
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
  assert.equal(landingFaq(states[0][1]).length, 10);
});

test('question 3 is the GATE-8 launch answer word for word under every flag', () => {
  for (const [label, state] of states)
    assert.equal(
      answerTo(landingFaq(state), 'When does Valstara open?'),
      launchAnswer,
      label,
    );
});

test('question 4 states the referral way in only while referral.enabled is on', () => {
  const firstMembers =
    'The first 1,000 members to join and confirm their email.';
  const referrals =
    'You can also get in by referring 3 friends who confirm. You only need one of the two.';
  for (const [label, state] of states) {
    const answer = answerTo(landingFaq(state), 'Who gets early access?');
    assert.equal(
      answer,
      state.referralEnabled ? `${firstMembers} ${referrals}` : firstMembers,
      label,
    );
    if (!state.referralEnabled) assert.doesNotMatch(answer ?? '', /referral/iu);
  }
});

test('the open giveaway requires both its rules revision and its box policy', () => {
  assert.throws(
    () =>
      landingFaq({
        referralEnabled: true,
        giveawayOpen: true,
        rules: null,
        boxPolicy: null,
      }),
    /requires its rules revision/u,
  );
  assert.throws(
    () =>
      landingFaq({
        referralEnabled: true,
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
      referralEnabled: true,
      giveawayOpen: true,
      rules,
      boxPolicy,
    };
    const answer = answerTo(landingFaq(state), giveaway) ?? '';
    assert.ok(answer.startsWith(`${entry} `), `${label}: ${answer}`);
    assert.ok(answer.split(/\s+/u).length <= 45, label);
  }
});

test('every figure is derived: the ladder, wave 1, the launch date, the rules revision and the guarantee', () => {
  const on: LandingFaqState = {
    referralEnabled: true,
    giveawayOpen: true,
    rules,
    boxPolicy: legacyPolicy,
  };
  const baseline = landingFaq(on);
  assert.equal(
    answerTo(baseline, coupons),
    '3 confirmed referrals earn Coupon 1: 5% extra off. Each coupon rises 5% every 3 more confirmed referrals, up to 30%. Coupons 2 and 3 start at 21 and 39. Coupons apply once a referred friend places a first order, for 5 years after launch.',
  );
  assert.equal(
    answerTo(baseline, giveaway),
    '1 entry when you verify. Members who joined under the 13+ policy also need a giveaway opt-in. There are 5 prizes, each a bundle of digital goods worth approximately €300. No purchase necessary, 18 and over, one prize per person. See the giveaway rules.',
  );
  assert.equal(
    answerTo(baseline, 'How fast is delivery after launch?'),
    `${landingCopy.trust.promises[0].line} It is the first promise of the Triple Guarantee.`,
  );
  assert.equal(
    answerTo(baseline, 'Is Valstara a real company?'),
    `Yes. ${layoutCopy.legalLine} The company's registration details, and how to check us for yourself, are at valstara.com/legit.`,
  );

  // A changed configuration and rules revision change every figure.
  const moved = {
    ...ladderPresentationConfiguration,
    ladder: {
      ...ladderPresentationConfiguration.ladder,
      unlocks: [4, 20],
      stepReferrals: 2,
      stepPercent: 10,
      maximumPercent: 40,
      expiryYears: 3,
      publicLaunchDate: '2028-03-15',
    },
    waveOneReferrals: 6,
    bands: ladderPresentationConfiguration.bands.map((band) =>
      band.window === 'wave-1'
        ? { ...band, maximumVerificationOrder: 1_250 }
        : band,
    ),
  };
  const revised = landingFaq(
    { ...on, rules: { prizeCount: 4, prizeApproxRetailValueEur: 1_350 } },
    moved,
  );
  assert.equal(
    answerTo(revised, coupons),
    '4 confirmed referrals earn Coupon 1: 10% extra off. Each coupon rises 10% every 2 more confirmed referrals, up to 40%. Coupon 2 starts at 20. Coupons apply once a referred friend places a first order, for 3 years after launch.',
  );
  assert.equal(
    answerTo(revised, 'Who gets early access?'),
    'The first 1,250 members to join and confirm their email. You can also get in by referring 6 friends who confirm. You only need one of the two.',
  );
  assert.match(
    answerTo(revised, giveaway) ?? '',
    /There are 4 prizes, each a bundle of digital goods worth approximately €1,350\./u,
  );
  assert.match(
    answerTo(revised, 'When does Valstara open?') ?? '',
    /The public launch is on 15 March 2028\./u,
  );
});

test('every coupon answer carries the first-order condition', () => {
  const answer = answerTo(
    landingFaq({
      referralEnabled: true,
      giveawayOpen: false,
      rules: null,
      boxPolicy: null,
    }),
    coupons,
  );
  assert.match(answer ?? '', /once a referred friend places a first order/u);
});

test('the support photograph resolves to one same-origin image with its size, or to none', () => {
  assert.equal(resolveSupportPhoto({}), null);
  assert.deepEqual(
    resolveSupportPhoto({
      '/src/assets/support/support.jpg': {
        src: '/_astro/support.abc123.jpg',
        width: 960,
        height: 1200,
        format: 'jpg',
      },
    }),
    { src: '/_astro/support.abc123.jpg', width: 960, height: 1200 },
  );
  assert.throws(
    () =>
      resolveSupportPhoto({
        '/src/assets/support/a.jpg': { src: '/a.jpg', width: 1, height: 1 },
        '/src/assets/support/b.jpg': { src: '/b.jpg', width: 1, height: 1 },
      }),
    /must be one file; found 2/u,
  );
  for (const image of [
    { src: 'https://example.com/a.jpg', width: 10, height: 10 },
    { src: '//cdn.example.com/a.jpg', width: 10, height: 10 },
    { src: '/a.jpg', width: 0, height: 10 },
    { src: '/a.jpg', width: 10 },
    null,
  ])
    assert.throws(
      () => resolveSupportPhoto({ '/src/assets/support/a.jpg': image }),
      /same-origin source and its intrinsic size/u,
    );
});
