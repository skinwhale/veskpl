import assert from 'node:assert/strict';
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';

import { landingCopy } from '../src/copy/landing.ts';
import { landingFaq } from '../src/server/referral/landing-presentation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { faqPageIssues } from './helpers/faq-page-data.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

// E5-12 (founder decisions 1 and 2, 2026-12-26): the served landing page
// renders the seven questions of design spec §4.12, in its order, every one
// collapsed, under every combination of referral.enabled, giveaway.open and
// waitlist.age_13, with FAQPage structured data built from the same items.
// Each render reads its flags from a real database.

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const contactEmail = 'support@example.test';
let contactRoot;
let emptyContactRoot;

// A root whose config/campaign.json sets contact.email to the given value; the
// server reads config/campaign.json from its working directory at boot.
async function rootWithContactEmail(email) {
  const root = await mkdtemp(join(tmpdir(), 'velskins-faq-contact-'));
  await cp(join(projectRoot, 'config'), join(root, 'config'), {
    recursive: true,
  });
  for (const linked of ['dist', 'node_modules', 'package.json']) {
    await symlink(join(projectRoot, linked), join(root, linked));
  }
  const configPath = join(root, 'config/campaign.json');
  const campaign = JSON.parse(await readFile(configPath, 'utf8'));
  campaign.contact.email = email;
  await writeFile(configPath, JSON.stringify(campaign));
  return root;
}

before(async () => {
  await ensureAppBuild();
  contactRoot = await rootWithContactEmail(contactEmail);
  // The flag matrix sets contact.email to null itself, so the hidden-while-
  // empty case does not depend on the shipped value (E4-03 may set one).
  emptyContactRoot = await rootWithContactEmail(null);
});

after(async () => {
  for (const root of [contactRoot, emptyContactRoot]) {
    if (root) await rm(root, { recursive: true, force: true });
  }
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

function renderedItems(section) {
  return [...section.matchAll(/<details\b([^>]*)>([\s\S]*?)<\/details>/gu)].map(
    ([, attributes, inner]) => ({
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
    }),
  );
}

function faqPageData(section) {
  const blocks = [
    ...section.matchAll(
      /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gu,
    ),
  ];
  assert.equal(blocks.length, 1, 'one FAQPage block in #faq');
  return JSON.parse(blocks[0][1]);
}

const combinations = [
  { referral: true, giveaway: true, age13: false },
  { referral: true, giveaway: false, age13: false },
  { referral: false, giveaway: true, age13: false },
  { referral: false, giveaway: false, age13: false },
  { referral: true, giveaway: true, age13: true },
];

for (const { referral, giveaway, age13 } of combinations) {
  test(`with referral.enabled ${referral ? 'on' : 'off'}, giveaway.open ${giveaway ? 'on' : 'off'} and waitlist.age_13 ${age13 ? 'on' : 'off'}, #faq renders the seven collapsed questions in order, with their FAQPage data`, async () => {
    const { body } = await renderLanding({
      root: emptyContactRoot,
      flags: [
        { key: 'referral.enabled', enabled: referral },
        { key: 'giveaway.open', enabled: giveaway },
        { key: 'waitlist.age_13', enabled: age13 },
      ],
    });
    const section = faqSection(body);
    const expected = landingFaq();
    assert.equal(expected.length, 7);

    const rendered = renderedItems(section);
    assert.deepEqual(
      rendered,
      expected.map(({ question, answer }) => ({
        open: false,
        question,
        answer,
      })),
    );

    const data = faqPageData(section);
    assert.deepEqual(faqPageIssues(data), []);
    assert.deepEqual(
      data.mainEntity.map((entry) => [entry.name, entry.acceptedAnswer.text]),
      rendered.map(({ question, answer }) => [question, answer]),
    );

    assert.ok(decode(section).includes(landingCopy.faq.heading));
    // contact.email is null in this root: no support line.
    assert.doesNotMatch(section, /mailto:/u);
    assert.ok(!decode(section).includes(landingCopy.faq.line));
    assert.doesNotMatch(section, /valstara/iu);
    assert.doesNotMatch(section, /data-reveal/u);
  });
}

test('with contact.email set, #faq shows the support line and links to that address', async () => {
  const { body } = await renderLanding({ root: contactRoot });
  const section = faqSection(body);
  assert.ok(decode(section).includes(landingCopy.faq.line));
  assert.match(
    section,
    new RegExp(`href="mailto:${contactEmail.replace('.', '\\.')}"`, 'u'),
  );
  assert.ok(decode(section).includes(landingCopy.faq.emailAction));
  assert.equal(renderedItems(section).length, 7);
});
