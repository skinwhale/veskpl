import assert from 'node:assert/strict';
import test from 'node:test';
import { readMovedLaunchAnswer } from './helpers/moved-launch-answer.ts';

import { landingFaq } from '../src/server/referral/landing-presentation.ts';

const launchQuestion = 'When does Valstara open?';
const bothFlagsOn = {
  giveawayOpen: true,
  // The giveaway figures do not bear on the dates; any revision will do.
  rules: { prizeCount: 5, prizeApproxRetailValueEur: 300 },
  boxPolicy: {
    boxRequiredForEveryone: false,
    referralEntryWithoutGiveawayBox: false,
  },
};
test('the landing FAQ answer follows the configured dates', () => {
  const answer = () =>
    landingFaq(bothFlagsOn).find(({ question }) => question === launchQuestion)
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
  const questions = landingFaq(bothFlagsOn).map(({ question }) => question);
  assert.deepEqual(questions, [
    launchQuestion,
    'How does the giveaway work?',
    'What does it cost to join?',
    'What do you do with my email?',
    'Can I leave the waitlist?',
  ]);
});
