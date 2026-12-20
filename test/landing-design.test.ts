import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { landingCopy } from '../src/copy/landing.ts';
import { landingGiveaway } from '../src/server/giveaway/landing-presentation.ts';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { signupCopy, signupFormCopy } from '../src/copy/signup.ts';
import {
  landingFaq,
  landingHeroNote,
  landingLaunchLine,
} from '../src/server/referral/landing-presentation.ts';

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
  ...Object.fromEntries(
    rewardEntryLines.map((line, index) => [`giveaway entry ${index}`, line]),
  ),
  'Rewards eligibility': `${rewards.freeEntry} · ${rewards.age}`,
  'Rewards rules link': rewards.rulesLink,
  'Rewards leaderboard link': rewards.leaderboardLink,
  'Rewards verified referrals': rewards.verifiedOnly,
};

// The landing card, step and badge text, by key, under the 15-word card
// budget.
function landingCards(): ReadonlyArray<readonly [key: string, text: string]> {
  return [
    ...landingCopy.how.steps.map(
      (step, index) => [`landingCopy.how.steps[${index}]`, step] as const,
    ),
    ...Object.entries(rewardLines),
    ['Rewards draw date', rewards.draw('1 September 2027')],
  ];
}

function landingCardsOverBudget(exceptions: readonly string[]): string[] {
  return landingCards()
    .filter(([key, text]) => words(text) > 15 && !exceptions.includes(key))
    .map(([key]) => key);
}

function landingLinesOverBudget(exceptions: readonly string[]): string[] {
  const lines = {
    'landingHeroNote()': landingHeroNote(),
    'landingCopy.paused.body': landingCopy.paused.body,
    ...rewardLines,
    'landingLaunchLine()': landingLaunchLine(),
    'landingCopy.faq.line': landingCopy.faq.line,
    'landingCopy.faq.emailAction': landingCopy.faq.emailAction,
  };
  return Object.entries(lines)
    .filter(([key, line]) => words(line) > 20 && !exceptions.includes(key))
    .map(([key]) => key);
}

test('landing marketing copy stays inside its heading, line, card and FAQ budgets', () => {
  const headings = [
    landingCopy.hero.headingWithoutOffers,
    landingCopy.paused.heading,
    landingCopy.how.heading,
    landingCopy.rewards.heading,
    rewards.prize(giveawayRules),
    landingCopy.faq.heading,
    landingCopy.final.headingWithoutOffers,
  ];
  for (const heading of headings) assert.ok(words(heading) <= 7, heading);

  assert.deepEqual(landingLinesOverBudget([]), []);

  assert.deepEqual(landingCardsOverBudget([]), []);
  // All five questions, with the giveaway open.
  const faq = landingFaq({
    giveawayOpen: true,
    rules: landingRulesFigures(),
    boxPolicy: {
      boxRequiredForEveryone: false,
      referralEntryWithoutGiveawayBox: false,
    },
  });
  assert.equal(faq.length, 5);
  for (const item of faq) {
    assert.ok(words(item.question) <= 7, item.question);
    assert.ok(words(item.answer) <= 45, item.answer);
  }
});

test('no landing supporting line exceeds the line budget', () => {
  assert.deepEqual(landingLinesOverBudget([]), []);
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

test('prize copy derives its figures from injected source values', () => {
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

test('landing copy and markup carry no countdown outside the launch countdown keys, scarcity, position or exit-intent mechanic', async () => {
  const [copy, markup] = await Promise.all([
    readFile(new URL('../src/copy/landing.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/index.astro', import.meta.url), 'utf8'),
  ]);
  const forbidden =
    /countdown|limited spots|spots left|your position|exit.intent/iu;
  assert.doesNotMatch(markup, forbidden);
  const blocks = [...copy.matchAll(/^ {2}countdown: \{[\s\S]*?^ {2}\},/gmu)];
  assert.equal(blocks.length, 1, 'one countdown copy block');
  const [block] = blocks[0];
  assert.doesNotMatch(copy.replace(block, ''), forbidden);
  assert.doesNotMatch(
    block,
    /limited spots|spots left|your position|exit.intent/iu,
  );
});
