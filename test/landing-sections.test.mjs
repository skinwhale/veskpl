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
