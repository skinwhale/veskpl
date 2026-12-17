import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { referralLadderCopy as englishLadder } from '../src/copy/referral-ladder.ts';
import { referralLadderCopy as deLadder } from '../src/copy/languages/de/referral-ladder.ts';
import { referralLadderCopy as esLadder } from '../src/copy/languages/es/referral-ladder.ts';
import { referralLadderCopy as frLadder } from '../src/copy/languages/fr/referral-ladder.ts';
import { referralLadderCopy as itLadder } from '../src/copy/languages/it/referral-ladder.ts';
import { referralLadderCopy as plLadder } from '../src/copy/languages/pl/referral-ladder.ts';
import { referralLadderCopy as svLadder } from '../src/copy/languages/sv/referral-ladder.ts';
import type { PageLanguage } from '../src/server/languages/routes.ts';
import { earlyAccessDate } from '../src/server/referral/config.ts';
import {
  ladderPresentationConfiguration,
  landingFaq,
  launchDates,
  type LaunchDates,
} from '../src/server/referral/ladder-presentation.ts';

// The founder fixed the dates on 2026-12-12: early access opens on
// 12 September 2027 for every member who holds it, and the public launch is on
// 12 December 2027. This replaces D-090 Q1 A's conditional early access ("after
// the giveaway awards are resolved"). The FAQ fills both dates from the
// configuration; the About page, the referral sentence and the compact label
// are prose, so this checks them against the same dates in every language.
// E11.9-11 named rewrite (founder-authorised 2026-12-01): the question is
// "When does Valstara open?", and the list is the Build's ten with both flags
// on.
const launchQuestion = 'When does Valstara open?';
const bothFlagsOn = {
  referralEnabled: true,
  giveawayOpen: true,
  // Question 6's figures do not bear on the dates; any revision will do.
  rules: { prizeCount: 5, prizeApproxRetailValueEur: 300 },
  boxPolicy: {
    boxRequiredForEveryone: false,
    referralEntryWithoutGiveawayBox: false,
  },
};
const datedSentence = ({ earlyAccess, publicLaunch }: LaunchDates) =>
  `Early access opens on ${earlyAccess}. The public launch is on ${publicLaunch}.`;

test('the configured launch dates are 12 September and 12 December 2027', () => {
  assert.equal(earlyAccessDate, '2027-09-12');
  assert.deepEqual(launchDates(), {
    earlyAccess: '12 September 2027',
    publicLaunch: '12 December 2027',
  });
});

test('the landing FAQ answer follows the configured dates', () => {
  const answer = (configuration = ladderPresentationConfiguration) =>
    landingFaq(bothFlagsOn, configuration).find(
      ({ question }) => question === launchQuestion,
    )?.answer;
  assert.equal(
    answer(),
    "Early access opens on 12 September 2027. The public launch is on 12 December 2027. Join the waitlist and we'll email you when the store opens.",
  );
  const moved = {
    ...ladderPresentationConfiguration,
    ladder: {
      ...ladderPresentationConfiguration.ladder,
      publicLaunchDate: '2028-03-15',
    },
  };
  assert.ok(
    answer(moved)?.startsWith(
      'Early access opens on 12 September 2027. The public launch is on 15 March 2028.',
    ),
  );
});

test('every language names the configured early-access date in its referral sentence and compact label', () => {
  const languages = {
    en: englishLadder,
    de: deLadder,
    fr: frLadder,
    sv: svLadder,
    pl: plLadder,
    it: itLadder,
    es: esLadder,
  };
  for (const [language, copy] of Object.entries(languages)) {
    const { earlyAccess } = launchDates({
      ...ladderPresentationConfiguration,
      pageLanguage: { language } as PageLanguage,
    });
    assert.ok(copy.earlyAccessOpens.includes(earlyAccess), language);
    // The compact label is the same date with a short month.
    assert.equal(
      copy.afterHandover,
      new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${earlyAccessDate}T00:00:00Z`)),
      language,
    );
  }
});

test('the other FAQ answers are unchanged by the dates', () => {
  const questions = landingFaq(bothFlagsOn).map(({ question }) => question);
  assert.deepEqual(questions, [
    'How can you sell below retail price?',
    'Is Valstara a real company?',
    launchQuestion,
    'Who gets early access?',
    'How do the coupons work?',
    'How does the giveaway work?',
    'What does it cost to join?',
    'What do you do with my email?',
    'How fast is delivery after launch?',
    'Can I leave the waitlist?',
  ]);
});

test('an invalid public-launch date, or early access on or after it, is refused', () => {
  assert.throws(
    () =>
      launchDates({
        ...ladderPresentationConfiguration,
        ladder: {
          ...ladderPresentationConfiguration.ladder,
          publicLaunchDate: '2027-02-30',
        },
      }),
    /valid YYYY-MM-DD/u,
  );
  assert.throws(
    () => launchDates(ladderPresentationConfiguration, '2027-09-31'),
    /valid YYYY-MM-DD/u,
  );
  assert.throws(
    () => launchDates(ladderPresentationConfiguration, '2027-12-12'),
    /before the public launch/u,
  );
});

test('the About page states the configured launch dates', async () => {
  const about = await readFile(
    new URL('../src/content/about.md', import.meta.url),
    'utf8',
  );
  const section = (about.split('## When we open')[1] ?? '').split('\n## ')[0];
  const expected = datedSentence(launchDates());
  assert.ok(section.includes(expected), `"When we open" says "${expected}"`);
  assert.doesNotMatch(section, /giveaway awards|handover/u);
});
