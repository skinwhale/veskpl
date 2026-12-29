import assert from 'node:assert/strict';
import test from 'node:test';
import { readMovedLaunchAnswer } from './helpers/moved-launch-answer.ts';

import { landingFaq } from '../src/server/referral/landing-presentation.ts';

const launchQuestion = 'When does Velskins launch?';
test('the landing FAQ answer follows the configured dates', () => {
  const answer = () =>
    landingFaq(true).find(({ question }) => question === launchQuestion)
      ?.answer;
  assert.equal(
    answer(),
    "The public launch is in July 2027. Join the waitlist and we'll email you when the store opens.",
  );
  assert.match(
    readMovedLaunchAnswer(),
    /The public launch is in March 2028\./u,
  );
});

test('the other FAQ answers are unchanged by the dates', () => {
  const questions = landingFaq(true).map(({ question }) => question);
  assert.deepEqual(questions, [
    'How are trades verified without API keys?',
    "What happens during Steam's 7-day Trade Protection?",
    'What are the seller and buyer fees?',
    'Can verified sellers get paid early?',
    'Why is Velskins strictly non-gambling?',
    'Giveaways or referral competition: what differs?',
    launchQuestion,
  ]);
});
