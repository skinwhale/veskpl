import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { fileURLToPath } from 'node:url';

import { landingCopy } from '../src/copy/landing.ts';
import { scanForbiddenCopy } from '../scripts/ci/security-gates.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

// The landing page's E5 sections, one block per section ticket, each read from
// the page the server renders against a real database (shared by E5-03 to
// E5-13, plan E5-03 Tests line).

const root = fileURLToPath(new URL('../', import.meta.url));
const policy = JSON.parse(
  await readFile(join(root, 'scripts/forbidden-copy.json'), 'utf8'),
);
const rules = await readFile(join(root, 'docs/brand/copy-rules.md'), 'utf8');

const decode = (value) =>
  value
    .replace(/<[^>]+>/gu, '')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/gu, ' ')
    .trim();

let page;

before(async () => {
  await ensureAppBuild();
  page = (await renderLanding()).body;
});

// --- E5-03 Trust strip (design spec §4.3, PL-OQ-12 a) ---------------------

function trustStrip(body) {
  const strips = [
    ...body.matchAll(/<div\b[^>]*\bdata-trust-strip\b[^>]*>([\s\S]*?<\/ul>)/gu),
  ];
  assert.equal(strips.length, 1, 'the page renders one trust strip');
  return strips[0];
}

test('E5-03: the trust strip renders the three answered statements, in order, each with a hidden line icon', () => {
  const [, inner] = trustStrip(page);
  const items = [...inner.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gu)];
  assert.deepEqual(
    items.map(([, attributes, content]) => [
      /data-trust="([^"]+)"/u.exec(attributes)?.[1],
      decode(content),
    ]),
    [
      ['api-key', 'We will never ask for your Steam API key.'],
      ['verify-url', 'Verify the exact URL: velskins.com'],
      [
        'no-gambling',
        'No gambling, ever. No gambling sponsors, partners or features.',
      ],
    ],
  );
  for (const [, , content] of items) {
    assert.match(content, /<svg\b[^>]*aria-hidden="true"/u);
  }
});

test('E5-03: the trust copy is the copy rules\u2019 required trust-strip phrase and PL-OQ-12 a\u2019s wording', () => {
  const row = rules
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('trust strip'));
  assert.ok(row, 'copy rules §3 names a trust-strip phrase');
  assert.ok(row.includes(`"${landingCopy.trust.apiKey}"`));
  assert.equal(landingCopy.trust.noGambling, 'No gambling, ever.');
  assert.equal(
    landingCopy.trust.noGamblingMore,
    'No gambling sponsors, partners or features.',
  );
});

test('E5-03: the trust strip stands after the hero and the join block, before How joining works', () => {
  const strip = trustStrip(page).index;
  const hero = page.search(/<h1\b/u);
  const join = page.search(/\bid="join"/u);
  const how = page.search(/<section\b[^>]*\bid="how/u);
  assert.ok(hero >= 0 && join >= 0 && how >= 0);
  assert.ok(hero < strip && join < strip && strip < how);
});

test('E5-03: the forbidden-word scan passes on the built trust strip', () => {
  const [html] = trustStrip(page);
  const asBuilt = { path: 'dist/client/index.html', content: html };
  assert.deepEqual(
    scanForbiddenCopy([asBuilt], policy, { builtHtml: true }),
    [],
  );
  // The scan reads this markup: a forbidden term in it is reported.
  const term = policy.entries[0].term;
  assert.equal(
    scanForbiddenCopy(
      [{ ...asBuilt, content: html.replace('</p>', ` ${term}</p>`) }],
      policy,
      { builtHtml: true },
    ).length,
    1,
  );
});

// --- E5-05 Built for traders who sell (design spec §4.5, PL-OQ-12 b) ------

const tradersSource = await readFile(
  join(root, 'src/components/landing/traders.astro'),
  'utf8',
);

function tradersSection(body) {
  const sections = [
    ...body.matchAll(
      /<section\b[^>]*\bid="traders"[^>]*>([\s\S]*?)<\/section>/gu,
    ),
  ];
  assert.equal(sections.length, 1, 'the page renders one traders section');
  return sections[0];
}

function tradersCards(inner) {
  return [
    ...inner.matchAll(
      /<li\b[^>]*data-trader-card="([^"]+)"[^>]*>([\s\S]*?)<\/li>/gu,
    ),
  ].map(([, key, content]) => ({ key, content }));
}

test('E5-05: the traders section renders its heading and the six cards in the design spec order', () => {
  const [, inner] = tradersSection(page);
  assert.equal(
    decode(/<h2\b[^>]*>([\s\S]*?)<\/h2>/u.exec(inner)[1]),
    'Built for traders who sell',
  );
  const { cards } = landingCopy.traders;
  assert.deepEqual(
    tradersCards(inner).map(({ key, content }) => [
      key,
      decode(/<h3\b[^>]*>([\s\S]*?)<\/h3>/u.exec(content)[1]),
    ]),
    [
      // The default `fees.*` settings (BP §5): 180, 0 and 50 basis points.
      ['fees', '1.8% to sell, 0% to buy'],
      ['inventory', cards.inventory.title],
      ['verified', cards.verified.title],
      ['payouts', cards.payouts.title],
      ['early', cards.early.title],
      ['no-api-key', cards.noApiKey.title],
    ],
  );
  const fees = tradersCards(inner)[0].content;
  assert.match(
    decode(fees),
    /Bank withdrawals at 0\.5%\. Fee figures are targets/u,
  );
});

test('E5-05: teal appears only on the verified chip; the fee chip is the neutral outlined Target chip', () => {
  const [, inner] = tradersSection(page);
  const chips = tradersCards(inner).flatMap(({ key, content }) =>
    [
      ...content.matchAll(
        /<span\b[^>]*class="([^"]*\bpill\b[^"]*)"[^>]*>([\s\S]*?)<\/span>/gu,
      ),
    ].map(([, classes, text]) => [
      key,
      classes
        .split(/\s+/u)
        .filter((c) => c.startsWith('pill--') || c.startsWith('traders__chip')),
      decode(text),
    ]),
  );
  assert.deepEqual(
    chips.map(([key, classes, text]) => [key, classes.sort(), text]),
    [
      [
        'fees',
        ['pill--neutral', 'traders__chip', 'traders__chip--outlined'],
        'Target',
      ],
      ['verified', ['pill--verified', 'traders__chip'], 'Verified'],
    ],
  );
  // Only the verified pill is teal (`pill.astro`), and nothing else in the
  // section names a teal token.
  assert.equal((inner.match(/pill--verified/gu) ?? []).length, 1);
  assert.doesNotMatch(
    tradersSource,
    /teal/u,
    'the section sets no teal of its own',
  );
});

test('E5-05: every card claim has a source comment beside its copy key', async () => {
  const copy = await readFile(join(root, 'src/copy/landing.ts'), 'utf8');
  const block = copy.slice(
    copy.indexOf('  traders: {'),
    copy.indexOf('  final: {'),
  );
  for (const key of Object.keys(landingCopy.traders.cards)) {
    const at = block.indexOf(`      ${key}: {`);
    assert.ok(at > 0, `traders.cards.${key} exists`);
    const before = block.slice(0, at).trimEnd().split('\n').at(-1);
    assert.match(
      before,
      /\/\/ Source: (BP|BG) §/u,
      `traders.cards.${key} names its source`,
    );
  }
});

test('E5-05: the section stands after How joining works and before the comparison', () => {
  const traders = tradersSection(page).index;
  const how = page.search(/<section\b[^>]*\bid="how/u);
  assert.ok(how >= 0 && how < traders);
  const comparison = page.search(/<section\b[^>]*\bid="comparison"/u);
  if (comparison >= 0) assert.ok(traders < comparison);
});

test('E5-05: the forbidden-word scan passes on the built traders section, and no "instant payout" claim ships', () => {
  const [html] = tradersSection(page);
  assert.deepEqual(
    scanForbiddenCopy(
      [{ path: 'dist/client/index.html', content: html }],
      policy,
      { builtHtml: true },
    ),
    [],
  );
  assert.doesNotMatch(decode(html), /instant payout/iu);
});
