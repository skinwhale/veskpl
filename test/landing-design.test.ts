import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { sellerLetters } from '../src/components/landing/seller-letters.ts';
import landingHero from '../src/content/landing-hero.json' with { type: 'json' };
import { landingCopy } from '../src/copy/landing.ts';
import { landingGiveaway } from '../src/server/giveaway/landing-presentation.ts';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { signupCopy, signupFormCopy } from '../src/copy/signup.ts';
import { couponLadder } from '../src/server/referral/config.ts';
import {
  ladderPresentationConfiguration,
  landingFaq,
  landingEarlyAccessLine,
  landingHeroNote,
  landingLaunchLine,
  landingRewardLadder,
} from '../src/server/referral/ladder-presentation.ts';

const words = (value: string): number => value.trim().split(/\s+/u).length;

function landingRulesFigures(): {
  prizeCount: number;
  prizeApproxRetailValueEur: number;
} {
  const rulesSource = readFileSync(
    new URL(
      '../src/content/giveaway-rules/VAL-GW-LAUNCH-20261126-r1.md',
      import.meta.url,
    ),
    'utf8',
  );
  const prizeCount = Number(/^prizeCount: (\d+)$/mu.exec(rulesSource)?.[1]);
  const prizeApproxRetailValueEur = Number(
    /^prizeApproxRetailValueEur: (\d+)$/mu.exec(rulesSource)?.[1],
  );
  assert.ok(Number.isFinite(prizeCount));
  assert.ok(Number.isFinite(prizeApproxRetailValueEur));
  return { prizeCount, prizeApproxRetailValueEur };
}

const rewards = landingCopy.rewards;
const rewardLadder = landingRewardLadder();
const giveawayRules = {
  ...landingRulesFigures(),
  rulesVersion: 'VAL-GW-LAUNCH-20261126-r1',
  html: '<p>Winners are drawn on <strong>1 September 2027</strong> by a computer process.</p>',
};
const rewardEntryLines = [
  rewards.legacyEntries,
  rewards.legacyOwnEntry,
  rewards.legacyOwnEntryCondition,
  rewards.legacyFriendEntryCondition,
  rewards.optInEntry,
  rewards.friendOptInRequired,
  rewards.friendOptInOptional,
];
const rewardLines = {
  'landingRewardLadder().access.members': rewardLadder.access.members,
  'landingRewardLadder().access.referrals': rewardLadder.access.referrals,
  'landingRewardLadder().coupon.line': rewardLadder.coupon.line,
  'landingRewardLadder().coupon.equation': rewardLadder.coupon.equation,
  'landingRewardLadder().coupon.condition': rewardLadder.coupon.condition,
  'Rewards access': rewards.accessLine,
  'Rewards access alone': rewards.accessLineAlone,
  'Rewards first members': rewards.firstMembersLine,
  'Rewards referral access': rewards.referralAccessLine,
  'Rewards price term': rewards.couponEquation.price,
  'Rewards total term': rewards.couponEquation.total,
  ...Object.fromEntries(
    rewardEntryLines.map((line, index) => [`giveaway entry ${index}`, line]),
  ),
  'Rewards eligibility': `${rewards.freeEntry} · ${rewards.age}`,
  'Rewards rules link': rewards.rulesLink,
  'Rewards leaderboard link': rewards.leaderboardLink,
  'Rewards verified referrals': rewards.verifiedOnly,
};

// The landing card, step and badge text, by key, under the 15-word card
// budget, with the founder's third step as the only exception
// (2026-12-04).
const shareLineKey = 'landingCopy.how.shareLine()';
function landingCards(): ReadonlyArray<readonly [key: string, text: string]> {
  return [
    ...landingCopy.how.steps.map(
      (step, index) => [`landingCopy.how.steps[${index}]`, step] as const,
    ),
    [shareLineKey, landingCopy.how.shareLine(3, '1,000')],
    ...Object.entries(rewardLines),
    ['Rewards coupon scale', rewards.couponScale],
    ...rewardLadder.coupon.firstSteps.map(
      ({ count, percent }) =>
        [
          `Rewards coupon step ${count}`,
          rewards.couponStep(count, percent),
        ] as const,
    ),
    ...rewardLadder.coupon.laterCoupons.map(
      ({ name, count }) => [name, `${name} ${count}`] as const,
    ),
    ['Rewards draw date', rewards.draw('1 September 2027')],
    // E11.9-11 named rewrite (founder-authorised 2026-12-01, D-119 Q2 A):
    // the support card's response-time line, with no exception.
    ['landingCopy.faq.card.responseTime', landingCopy.faq.card.responseTime],
  ];
}

function landingCardsOverBudget(exceptions: readonly string[]): string[] {
  return landingCards()
    .filter(([key, text]) => words(text) > 15 && !exceptions.includes(key))
    .map(([key]) => key);
}

// D-116 and D-127 name two supporting lines over 20 words; the founder's
// hero lead of 2026-12-04 is the third. The form note left the exceptions
// with S-02 (founder, 2026-12-08): it now says only that joining is free,
// and the early-access offer is the banner line, both inside the budget.
const heroLeadKey = 'landingCopy.hero.lead()';
const sellerLineKey = 'landingCopy.seller.supportingLine';
const promiseThreeKey = 'landingCopy.trust.promises[2].line';
const landingLineBudgetExceptions = [
  heroLeadKey,
  sellerLineKey,
  promiseThreeKey,
];

function landingLinesOverBudget(exceptions: readonly string[]): string[] {
  const lines = {
    [heroLeadKey]: landingCopy.hero.lead(
      landingCopy.hero.leadProviders,
      landingHero.more_products,
    ),
    'landingHeroNote()': landingHeroNote(),
    'landingEarlyAccessLine()': landingEarlyAccessLine(true),
    'landingEarlyAccessLine() without referrals': landingEarlyAccessLine(false),
    'landingCopy.paused.body': landingCopy.paused.body,
    'landingCopy.catalogue.body': landingCopy.catalogue.body,
    [sellerLineKey]: landingCopy.seller.supportingLine,
    ...rewardLines,
    ...Object.fromEntries(
      Object.entries(rewards.supporting).map(([key, line]) => [
        `Rewards supporting line ${key}`,
        typeof line === 'function' ? line(landingHero.discount) : line,
      ]),
    ),
    'landingCopy.trust.intro': landingCopy.trust.intro,
    'landingLaunchLine()': landingLaunchLine(),
    ...Object.fromEntries(
      landingCopy.trust.promises.map((promise, index) => [
        `landingCopy.trust.promises[${index}].line`,
        promise.line,
      ]),
    ),
    // E11.9-11 named rewrite (founder-authorised 2026-12-01): #faq's line and
    // link labels join the line budget, its heading the heading budget.
    'landingCopy.faq.line': landingCopy.faq.line,
    'landingCopy.faq.emailAction': landingCopy.faq.emailAction,
    ...Object.fromEntries(
      landingCopy.faq.links.map((link, index) => [
        `landingCopy.faq.links[${index}].label`,
        link.label,
      ]),
    ),
  };
  return Object.entries(lines)
    .filter(([key, line]) => words(line) > 20 && !exceptions.includes(key))
    .map(([key]) => key);
}

test('landing marketing copy stays inside its heading, line, card and FAQ budgets', () => {
  const headings = [
    landingCopy.hero.heading(landingHero.discount),
    landingCopy.hero.headingWithoutOffers,
    landingCopy.paused.heading,
    landingCopy.catalogue.heading,
    landingCopy.seller.heading,
    landingCopy.how.heading,
    landingCopy.rewards.heading,
    landingCopy.rewards.accessHeading,
    rewardLadder.coupon.heading,
    rewards.prize(giveawayRules),
    landingCopy.trust.heading,
    landingCopy.faq.heading,
    landingCopy.final.headingWithoutOffers,
    ...landingCopy.trust.promises.map((promise) => promise.title),
  ];
  for (const heading of headings) assert.ok(words(heading) <= 7, heading);
  // The founder's closing heading (2026-12-04), one word over.
  assert.equal(words(landingCopy.final.heading(landingHero.discount)), 8);

  assert.deepEqual(landingLinesOverBudget(landingLineBudgetExceptions), []);

  assert.deepEqual(landingCardsOverBudget([shareLineKey]), []);
  assert.deepEqual(landingCardsOverBudget([]), [shareLineKey]);
  // All ten questions, with every flag on.
  const faq = landingFaq({
    referralEnabled: true,
    giveawayOpen: true,
    rules: landingRulesFigures(),
    boxPolicy: {
      boxRequiredForEveryone: false,
      referralEntryWithoutGiveawayBox: false,
    },
  });
  assert.equal(faq.length, 10);
  for (const item of faq) {
    assert.ok(words(item.question) <= 7, item.question);
    assert.ok(words(item.answer) <= 45, item.answer);
  }
});

test('only the named hero lead, seller and Promise III supporting lines exceed the line budget', () => {
  assert.deepEqual(landingLineBudgetExceptions, [
    'landingCopy.hero.lead()',
    'landingCopy.seller.supportingLine',
    'landingCopy.trust.promises[2].line',
  ]);
  assert.equal(
    landingCopy.seller.supportingLine,
    "Marketplaces connect you with sellers you don't know. Here, Valstara is the seller. You pay us, we deliver your order, and if something goes wrong, we fix it.",
  );
  assert.equal(words(landingCopy.seller.supportingLine), 28);
  assert.equal(
    landingCopy.trust.promises[2].line,
    "If anything goes wrong at any point in your subscription period, we fix it. If we can't fix it, we replace it. If we can't replace it, we refund you. In that order, without argument.",
  );
  assert.equal(words(landingCopy.trust.promises[2].line), 35);
  assert.deepEqual(
    landingLinesOverBudget([]).sort(),
    [...landingLineBudgetExceptions].sort(),
  );
});

test('the fixed seed gives the seller letters bounded, staggered offsets in reading order', () => {
  const heading = landingCopy.seller.heading;
  const letters = sellerLetters(heading);
  assert.equal(
    letters.map((word) => word.map(({ glyph }) => glyph).join('')).join(' '),
    heading,
  );
  assert.deepEqual(sellerLetters(heading), letters);
  const glyphs = letters.flat();
  assert.ok(new Set(glyphs.map(({ turn }) => turn)).size > 1);
  for (const [index, { order, x, y, turn }] of glyphs.entries()) {
    assert.equal(order, index / glyphs.length);
    assert.ok(Math.abs(x) <= 0.175);
    assert.ok(y >= 0.4 && y <= 1.6);
    assert.ok(Math.abs(turn) <= 16);
  }
});

// E11.5-11g: the signup states' copy, by key, under the marketing-surface
// budgets: a heading at most 7 words, every other line at most 20.
const signupStateHeadings = {
  'signupFormCopy.successHeading': signupFormCopy.successHeading,
} as const;
const signupStateLines = {
  'signupFormCopy.emailRequired': signupFormCopy.emailRequired,
  'signupCopy.invalidEmail': signupCopy.invalidEmail,
  'signupCopy.blockedDomain': signupCopy.blockedDomain,
  'signupFormCopy.challengePending': signupFormCopy.challengePending,
  'signupFormCopy.submitting': signupFormCopy.submitting,
  'signupCopy.challengeFailed': signupCopy.challengeFailed,
  'signupFormCopy.connection': signupFormCopy.connection,
  'signupCopy.unavailable': signupCopy.unavailable,
  'signupCopy.rateLimitedWait': signupCopy.rateLimitedWait(15),
  'signupFormCopy.successStep': signupFormCopy.successStep,
  'signupFormCopy.differentAddress': signupFormCopy.differentAddress,
  'signupFormCopy.resendLink': signupFormCopy.resendLink,
  'resendVerificationCopy.accepted': resendVerificationCopy.accepted,
  'signupFormCopy.javaScriptRequired': signupFormCopy.javaScriptRequired,
} as const;
// Founder-authorised 2026-10-26: the success-panel body is 21 words. It is
// the only exception, and only to the line budget.
const signupStateBudgetExceptions = ['signupFormCopy.successStep'];

function signupStateOverBudget(exceptions: readonly string[]): string[] {
  return [
    ...Object.entries(signupStateHeadings).filter(
      ([, heading]) => words(heading) > 7,
    ),
    ...Object.entries(signupStateLines).filter(
      ([key, line]) => words(line) > 20 && !exceptions.includes(key),
    ),
  ].map(([key]) => key);
}

test('signup state copy stays inside its budgets, with one named exception', () => {
  assert.deepEqual(signupStateOverBudget(signupStateBudgetExceptions), []);
});

test('the signup copy-budget exception is narrow: without it the success body fails', () => {
  assert.deepEqual(signupStateBudgetExceptions, ['signupFormCopy.successStep']);
  assert.equal(words(signupFormCopy.successStep), 21);
  assert.deepEqual(signupStateOverBudget([]), ['signupFormCopy.successStep']);
});

test('referral and prize copy derives its figures from injected source values', () => {
  assert.equal(rewardLadder.coupon.firstSteps[0]?.count, 3);
  assert.equal(rewardLadder.coupon.firstSteps[0]?.percent, '5%');
  const changed = landingRewardLadder({
    ...ladderPresentationConfiguration,
    ladder: {
      ...couponLadder,
      unlocks: [4, 25, 46],
      stepPercent: 6,
      stepReferrals: 4,
      maximumPercent: 24,
      expiryYears: 6,
    },
    waveOneReferrals: 7,
  });
  assert.equal(changed.access.referrals, 'Refer 7 friends');
  assert.equal(changed.coupon.firstSteps[0]?.count, 4);
  assert.equal(changed.coupon.firstSteps[0]?.percent, '6%');
  assert.equal(changed.coupon.heading, 'Up to 24% extra off');
  assert.deepEqual(
    changed.coupon.laterCoupons.map(({ count }) => count),
    ['25 referrals', '46 referrals'],
  );
  assert.match(changed.coupon.condition, /their first order/u);
  const policy = {
    boxRequiredForEveryone: false,
    referralEntryWithoutGiveawayBox: false,
  };
  const renderedPrize = landingGiveaway(giveawayRules, true, policy);
  assert.equal(renderedPrize.heading, '5 bundles worth about €300 each');
  const updatedPrize = landingGiveaway(
    {
      ...giveawayRules,
      prizeCount: 7,
      prizeApproxRetailValueEur: 400,
      html: giveawayRules.html.replace('1 September', '2 September'),
    },
    true,
    policy,
  );
  assert.equal(updatedPrize.heading, '7 bundles worth about €400 each');
  assert.equal(updatedPrize.prizeCount, 7);
  assert.equal(updatedPrize.drawDate, 'Draw on 2 September 2027');
});

test('landing copy and markup carry no countdown, scarcity, position or exit-intent mechanic', async () => {
  const sources = await Promise.all([
    readFile(new URL('../src/copy/landing.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/index.astro', import.meta.url), 'utf8'),
  ]);
  for (const source of sources) {
    assert.doesNotMatch(
      source,
      /countdown|limited spots|spots left|your position|exit.intent/iu,
    );
  }
});
