import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { landingCopy } from '../src/copy/landing.ts';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { signupCopy, signupFormCopy } from '../src/copy/join.ts';
import {
  landingCloseHeading,
  landingFaq,
} from '../src/server/referral/landing-presentation.ts';

const words = (value: string): number => value.trim().split(/\s+/u).length;

const rewards = landingCopy.rewards;
// E4-09 item 28: the giveaway card's lines leave with the card.
const rewardLines = {
  'Rewards leaderboard link': rewards.leaderboardLink,
  'Rewards verified referrals': rewards.verifiedOnly,
};

const { joining } = landingCopy;

// The landing card, step and badge text, by key, under the 15-word card
// budget.
function landingCards(): ReadonlyArray<readonly [key: string, text: string]> {
  return [
    // E5-04 named rewrite (founder-authorised 2026-12-27): the
    // `landing.joining.*` step titles.
    ['landingCopy.joining.steps.steam.title', joining.steps.steam.title],
    ['landingCopy.joining.steps.email.title', joining.steps.email.title],
    ...Object.entries(joining.steps.claim).map(
      ([key, step]) =>
        [`landingCopy.joining.steps.claim.${key}.title`, step.title] as const,
    ),
    ...Object.entries(rewardLines),
  ];
}

function landingCardsOverBudget(exceptions: readonly string[]): string[] {
  return landingCards()
    .filter(([key, text]) => words(text) > 15 && !exceptions.includes(key))
    .map(([key]) => key);
}

function landingLinesOverBudget(exceptions: readonly string[]): string[] {
  const lines = {
    'landingCopy.close.line': landingCopy.close.line,
    'landingCopy.paused.body': landingCopy.paused.body,
    ...rewardLines,
    'landingCopy.faq.line': landingCopy.faq.line,
    'landingCopy.faq.emailAction': landingCopy.faq.emailAction,
  };
  return Object.entries(lines)
    .filter(([key, line]) => words(line) > 20 && !exceptions.includes(key))
    .map(([key]) => key);
}

test('landing marketing copy stays inside its heading, line, card and FAQ budgets', () => {
  const headings = [
    landingCopy.hero.heading,
    landingCopy.paused.heading,
    landingCopy.joining.heading,
    landingCopy.rewards.heading,
    landingCopy.faq.heading,
    landingCloseHeading(),
  ];
  for (const heading of headings) assert.ok(words(heading) <= 7, heading);

  assert.deepEqual(landingLinesOverBudget([]), []);

  assert.deepEqual(landingCardsOverBudget([]), []);
  // All seven questions, in every flag state (E5-12).
  const faq = landingFaq();
  assert.equal(faq.length, 7);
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
  'signupFormCopy.resendLink': signupFormCopy.resendLink,
  'resendVerificationCopy.accepted': resendVerificationCopy.accepted,
  'signupFormCopy.javaScriptRequired': signupFormCopy.javaScriptRequired,
} as const;
// E4-02 holds every JoinBlock state line to the same word budget.
const signupStateBudgetExceptions: readonly string[] = [];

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

test('signup state copy stays inside its budgets, with no exception', () => {
  assert.deepEqual(signupStateOverBudget(signupStateBudgetExceptions), []);
});

test('every signup state line meets the budget without an exception', () => {
  assert.deepEqual(signupStateBudgetExceptions, []);
  assert.deepEqual(signupStateOverBudget([]), []);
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
