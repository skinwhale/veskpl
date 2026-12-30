import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readMovedLaunchAnswer } from './helpers/moved-launch-answer.ts';
import { faqPageIssues } from './helpers/faq-page-data.mjs';

import { landingCopy } from '../src/copy/landing.ts';
import {
  landingFaq,
  landingFaqPageData,
} from '../src/server/referral/landing-presentation.ts';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(
  ({ replacement }: { replacement: string }) => replacement === 'Velskins',
).term;

// Design spec §4.12, in its order (E5-12 founder decision 1).
const seven = [
  'How are trades verified without API keys?',
  "What happens during Steam's 7-day Trade Protection?",
  'What are the seller and buyer fees?',
  'Can verified sellers get paid early?',
  'Why is Velskins strictly non-gambling?',
  'Giveaways or referral competition: what differs?',
  'When does Velskins launch?',
];
const launchAnswer =
  "The public launch is in July 2027. Join the waitlist and we'll email you when the store opens.";

const answerTo = (items: ReturnType<typeof landingFaq>, question: string) =>
  items.find((item) => item.question === question)?.answer ?? '';

test('the FAQ is the seven questions of the design spec, in its order, with an answer each', () => {
  const items = landingFaq(true);
  assert.deepEqual(
    items.map(({ question }) => question),
    seven,
  );
  for (const item of items) {
    assert.ok(item.answer.trim().length > 0, item.question);
    assert.ok(item.question.split(/\s+/u).length <= 7, item.question);
    assert.ok(item.answer.split(/\s+/u).length <= 45, item.question);
  }
});

test('while the giveaway is hidden, the FAQ leaves out only the question that names giveaways', () => {
  assert.deepEqual(
    landingFaq(false),
    landingFaq(true).filter(({ question }) => question !== seven[5]),
  );
  assert.equal(landingFaq(false).length, 6);
  assert.doesNotMatch(JSON.stringify(landingFaq(false)), /giveaway/iu);
  assert.deepEqual(landingFaq(), landingFaq(false), 'hidden by default');
});

test('the launch answer is word for word, from launch.month', () => {
  assert.equal(answerTo(landingFaq(true), seven[6]), launchAnswer);
  assert.match(
    readMovedLaunchAnswer(),
    /The public launch is in March 2028\./u,
  );
});

test('the fee answer states the configured fees as targets', () => {
  assert.equal(
    answerTo(landingFaq(true), seven[2]),
    'Our targets are a 1.8% seller fee, a 0% buyer fee and 0.5% on withdrawals. Deposit fees are passed on at cost. The final rates are set before launch.',
  );
  // Moved settings move the answer: the rates are read, not written in.
  const root = new URL('../', import.meta.url);
  const directory = mkdtempSync(join(tmpdir(), 'velskins-faq-fees-'));
  try {
    const campaign = JSON.parse(
      readFileSync(new URL('config/campaign.json', root), 'utf8'),
    );
    campaign.fees = {
      sellerFeeBps: 225,
      buyerFeeBps: 10,
      withdrawalFeeBps: 75,
    };
    mkdirSync(join(directory, 'config'));
    writeFileSync(
      join(directory, 'config/campaign.json'),
      JSON.stringify(campaign),
    );
    copyFileSync(
      new URL('config/comparison.json', root),
      join(directory, 'config/comparison.json'),
    );
    const tsx = fileURLToPath(new URL('node_modules/tsx/dist/cli.mjs', root));
    const presentation = new URL(
      'src/server/referral/landing-presentation.ts',
      root,
    );
    const answer = execFileSync(
      process.execPath,
      [
        tsx,
        '-e',
        `
      import { landingFaq } from ${JSON.stringify(presentation.href)};
      console.log(landingFaq(true).find((item) => item.question === ${JSON.stringify(seven[2])}).answer);
    `,
      ],
      { cwd: directory, encoding: 'utf8' },
    );
    assert.match(
      answer,
      /^Our targets are a 2\.25% seller fee, a 0\.1% buyer fee and 0\.75% on withdrawals\./u,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the early-payout answer is in words only, from BP §4.7', () => {
  const answer = answerTo(landingFaq(true), seven[3]);
  assert.match(answer, /Your early payout limit grows with every sale\./u);
  assert.match(answer, /identity-verified sellers/u);
  assert.match(answer, /A fee applies to the amount paid early\./u);
  assert.doesNotMatch(answer, /\d|%|instant/iu);
});

test('the giveaway and competition answer carries no figure and no claim that referrals count now', () => {
  const answer = answerTo(landingFaq(true), seven[5]);
  assert.doesNotMatch(answer, /\d|[$€]/u);
  assert.match(answer, /after launch/u);
  assert.match(answer, /separate/u);
});

test('no answer names the retired brand and the support address is not in the copy', () => {
  const serialized = JSON.stringify(landingFaq(true));
  assert.doesNotMatch(serialized, new RegExp(legacyName, 'iu'));
  assert.equal('supportEmail' in landingCopy.faq, false);
});

test('the FAQPage structured data is valid and follows the items in order', () => {
  const items = landingFaq(true);
  const data = landingFaqPageData(items);
  assert.deepEqual(faqPageIssues(data), []);
  assert.deepEqual(
    data.mainEntity.map((entry) => [entry.name, entry.acceptedAnswer.text]),
    items.map((item) => [item.question, item.answer]),
  );
});
