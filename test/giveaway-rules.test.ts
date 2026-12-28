import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import {
  giveawayRulesSchema,
  renderRulesArticle,
  validateRulesCatalog,
  validateRulesRevision,
  type GiveawayRulesData,
} from '../src/server/giveaway/rules.ts';

// E4-09 item 22 (a): a fixture version in the Velskins pattern (P-048).
const rulesVersion = 'VS-GW1-20270115-r1';
// E4-09 item 22 (b): the body is the current version's, read from the
// content directory.
const contentDirectory = new URL(
  '../src/content/giveaway-rules/',
  import.meta.url,
);
const currentFile = readdirSync(contentDirectory)
  .filter((name) => name.endsWith('.md'))
  .map((name) => {
    const match = /-(\d{8})-r([1-9]\d*)\.md$/u.exec(name);
    assert.ok(match, name);
    return { name, date: match[1], revision: Number(match[2]) };
  })
  .sort((left, right) =>
    left.date === right.date
      ? left.revision - right.revision
      : left.date.localeCompare(right.date),
  )
  .at(-1);
assert.ok(currentFile);
const source = readFileSync(
  new URL(currentFile.name, contentDirectory),
  'utf8',
);
const body = source.slice(source.indexOf('\n---\n') + '\n---\n'.length);
const baseData = {
  rulesVersion,
  portTarget: '/giveaway/rules',
  publishedOn: '2027-01-15',
  revision: 1,
  title: 'Velskins Giveaway 1 rules',
  description: 'The rules for Velskins Giveaway 1.',
  versionLabel: 'Rules version:',
  earlierVersionsNote:
    'Earlier versions stay available at their own permanent addresses.',
  prizeCount: 5,
  prizeValueUsd: 300,
  placeholder: false,
  entriesFrom: null,
} as const;

function fixture(
  overrides: {
    data?: Partial<GiveawayRulesData>;
    body?: string;
    renderedHtml?: string;
    mismatchedHash?: boolean;
  } = {},
) {
  const data = { ...baseData, ...overrides.data };
  const renderedHtml = overrides.renderedHtml ?? '<h2>Rendered rules</h2>';
  const sha256 = createHash('sha256')
    .update(renderRulesArticle(data, renderedHtml), 'utf8')
    .digest('hex');
  return {
    filePath: `src/content/giveaway-rules/${rulesVersion}.md`,
    data: {
      ...data,
      sha256: overrides.mismatchedHash ? '0'.repeat(64) : sha256,
    },
    body: overrides.body ?? body,
    renderedHtml,
  };
}

test('a valid revision returns its version, date and prize values', () => {
  const revision = validateRulesRevision(fixture());
  assert.equal(revision.rulesVersion, rulesVersion);
  assert.equal(revision.publishedOn, '2027-01-15');
  assert.equal(revision.prizeCount, baseData.prizeCount);
  assert.equal(revision.prizeValueUsd, baseData.prizeValueUsd);
});

test('placeholders are rejected while the approved unannounced contents are allowed', () => {
  assert.doesNotThrow(() => validateRulesRevision(fixture()));
  assert.throws(
    () =>
      validateRulesRevision(fixture({ body: `${body}\nTODO: add product` })),
    /placeholder/u,
  );
  assert.throws(
    () =>
      validateRulesRevision(
        fixture({ body: `${body}\n[set by E7-02 at publication]` }),
      ),
    /placeholder/u,
  );
  assert.doesNotMatch(source, /\bdummy product\b|^\s*-\s*placeholder/imu);
});

test('the US$5,000 pool limit is enforced from structured values on a published version', () => {
  assert.doesNotThrow(() =>
    validateRulesRevision(fixture({ data: { prizeValueUsd: 999.99 } })),
  );
  assert.throws(
    () => validateRulesRevision(fixture({ data: { prizeValueUsd: 1000 } })),
    /below US\$5,000/u,
  );
  assert.throws(
    () => validateRulesRevision(fixture({ data: { prizeCount: null } })),
    /prize count and value/u,
  );
  assert.throws(
    () => validateRulesRevision(fixture({ data: { prizeValueUsd: null } })),
    /prize count and value/u,
  );
  // The placeholder version (P-012) states no prize, and the limit waits for
  // a published version.
  assert.doesNotThrow(() =>
    validateRulesRevision(
      fixture({
        data: { placeholder: true, prizeCount: null, prizeValueUsd: null },
      }),
    ),
  );
});

test('a published revision cannot change rendered content under its recorded hash', () => {
  const published = fixture();
  assert.throws(
    () =>
      validateRulesRevision({
        ...published,
        renderedHtml: '<h2>Edited published rules</h2>',
      }),
    /SHA-256 mismatch/u,
  );
  assert.throws(
    () => validateRulesRevision(fixture({ mismatchedHash: true })),
    /SHA-256 mismatch/u,
  );
  assert.throws(
    () =>
      validateRulesRevision({
        ...fixture(),
        filePath: 'src/content/giveaway-rules/overwritten.md',
      }),
    /filename/u,
  );
});

test('catalogue selects the latest appended revision and preserves old versions', () => {
  const first = validateRulesRevision(fixture());
  assert.equal(
    validateRulesCatalog([first]).current.rulesVersion,
    rulesVersion,
  );
  const nextVersion = 'VS-GW1-20270115-r2';
  const nextInput = fixture({
    data: { rulesVersion: nextVersion, revision: 2 },
  });
  const second = validateRulesRevision({
    ...nextInput,
    filePath: `src/content/giveaway-rules/${nextVersion}.md`,
  });
  const catalogue = validateRulesCatalog([second, first]);
  assert.equal(catalogue.current.rulesVersion, nextVersion);
  assert.equal(catalogue.byVersion.get(rulesVersion), first);
  assert.throws(() => validateRulesCatalog([]), /At least one/u);
  assert.throws(() => validateRulesCatalog([first, first]), /unique/u);
  assert.throws(
    () =>
      validateRulesCatalog([
        first,
        { ...first, rulesVersion: 'VS-GW1-20270114-r9' },
      ]),
    /publication date and revision must be unique/u,
  );
});

test('frontmatter schema requires the permanent target, version and hash', () => {
  assert.equal(
    giveawayRulesSchema.safeParse({ ...baseData, sha256: '0'.repeat(64) })
      .success,
    true,
  );
  assert.equal(giveawayRulesSchema.safeParse(baseData).success, false);
  assert.equal(
    giveawayRulesSchema.safeParse({
      ...baseData,
      portTarget: '/giveaway/other',
      sha256: '0'.repeat(64),
    }).success,
    false,
  );
});
