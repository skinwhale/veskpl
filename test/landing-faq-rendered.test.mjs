import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { before } from 'node:test';

import { landingCopy } from '../src/copy/landing.ts';
import { landingFaq } from '../src/server/referral/ladder-presentation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

// E11.9-11, founder decision 1 (2026-12-01): the served landing page renders
// the questions its flags allow, in the Build's order, every one collapsed,
// with no hole, under all four combinations of referral.enabled and
// giveaway.open. Each render reads its flags from a real database.

// The current rules revision's figures, from its own frontmatter: the page
// takes them from currentRules(), which serves this revision.
const rulesSource = await readFile(
  new URL(
    '../src/content/giveaway-rules/VAL-GW-LAUNCH-20261126-r1.md',
    import.meta.url,
  ),
  'utf8',
);
const figure = (key) =>
  Number(new RegExp(`^${key}: (\\d+)$`, 'mu').exec(rulesSource)?.[1]);
const currentRules = {
  prizeCount: figure('prizeCount'),
  prizeApproxRetailValueEur: figure('prizeApproxRetailValueEur'),
};

before(async () => {
  await ensureAppBuild();
});

const decode = (value) =>
  value
    .replace(/<[^>]+>/gu, '')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/gu, ' ')
    .trim();

function faqSection(body) {
  const section = /<section\b[^>]*\bid="faq"[^>]*>([\s\S]*?)<\/section>/u.exec(
    body,
  )?.[1];
  assert.ok(section, 'the #faq section renders');
  return section;
}

const combinations = [
  { referral: true, giveaway: true, age13: false, count: 10 },
  { referral: true, giveaway: false, age13: false, count: 9 },
  { referral: false, giveaway: true, age13: false, count: 9 },
  { referral: false, giveaway: false, age13: false, count: 8 },
  { referral: true, giveaway: true, age13: true, count: 10 },
];

for (const { referral, giveaway, age13, count } of combinations) {
  test(`with referral.enabled ${referral ? 'on' : 'off'}, giveaway.open ${giveaway ? 'on' : 'off'} and waitlist.age_13 ${age13 ? 'on' : 'off'}, #faq renders ${count} collapsed questions in order, with no hole`, async () => {
    const { body } = await renderLanding({
      flags: [
        { key: 'referral.enabled', enabled: referral },
        { key: 'giveaway.open', enabled: giveaway },
        { key: 'waitlist.age_13', enabled: age13 },
      ],
    });
    const section = faqSection(body);
    const expected = landingFaq({
      referralEnabled: referral,
      giveawayOpen: giveaway,
      rules: giveaway ? currentRules : null,
      boxPolicy: giveaway
        ? {
            boxRequiredForEveryone: age13,
            referralEntryWithoutGiveawayBox: false,
          }
        : null,
    });
    assert.equal(expected.length, count);

    const details = [
      ...section.matchAll(/<details\b([^>]*)>([\s\S]*?)<\/details>/gu),
    ];
    assert.equal(details.length, count);
    const rendered = details.map(([, attributes, inner]) => ({
      open: /\sopen(?:[\s=>]|$)/u.test(attributes),
      question: decode(
        /<span class="accordion__question"[^>]*>([\s\S]*?)<\/span>/u.exec(
          inner,
        )?.[1] ?? '',
      ),
      answer: decode(
        /<div class="accordion__content"[^>]*>([\s\S]*?)<\/div>/u.exec(
          inner,
        )?.[1] ?? '',
      ),
    }));
    assert.deepEqual(
      rendered,
      expected.map(({ question, answer }) => ({
        open: false,
        question,
        answer,
      })),
    );
    for (const item of rendered) {
      assert.ok(item.question.length > 0 && item.answer.length > 0);
    }

    // The left column renders under every flag, and no photograph is
    // committed, so no image element renders.
    assert.ok(decode(section).includes(landingCopy.faq.heading));
    assert.match(section, /href="mailto:support@valstara\.com"/u);
    assert.match(section, /href="\/legit"/u);
    assert.match(section, /href="\/about"/u);
    assert.doesNotMatch(section, /<img\b/u);
    assert.doesNotMatch(section, /data-reveal/u);
  });
}
