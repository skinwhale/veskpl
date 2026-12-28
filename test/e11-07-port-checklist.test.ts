import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

import { validateRulesCatalog } from '../src/server/giveaway/rules.ts';

const root = new URL('../', import.meta.url);
const source = (path: string) => new URL(path, root);

function frontmatterValue(markdown: string, key: string): string {
  const frontmatter = /^---\n(?<body>[\s\S]*?)\n---/u.exec(markdown)?.groups
    ?.body;
  assert.ok(frontmatter, 'Markdown frontmatter is required');
  const value = new RegExp(`^${key}: ['"]?(?<value>[^'"\n]+)['"]?$`, 'mu').exec(
    frontmatter,
  )?.groups?.value;
  assert.ok(value, `${key} is required`);
  return value;
}

// E4-09 item 30: the cutover fixture and its runbook assertions are gone.
test('the rules catalog validates the content files and currentRules() returns its current version', async () => {
  const files = (await readdir(source('src/content/giveaway-rules'))).filter(
    (file) => file.endsWith('.md'),
  );
  const nullable = (value: string) => (value === 'null' ? null : value);
  const revisions = await Promise.all(
    files.map(async (file) => {
      const markdown = await readFile(
        source(`src/content/giveaway-rules/${file}`),
        'utf8',
      );
      const prizeCount = nullable(frontmatterValue(markdown, 'prizeCount'));
      const prizeValueUsd = nullable(
        frontmatterValue(markdown, 'prizeValueUsd'),
      );
      return {
        rulesVersion: frontmatterValue(markdown, 'rulesVersion'),
        publishedOn: frontmatterValue(markdown, 'publishedOn'),
        revision: Number(frontmatterValue(markdown, 'revision')),
        sha256: frontmatterValue(markdown, 'sha256'),
        html: '',
        title: '',
        description: '',
        prizeCount: prizeCount === null ? null : Number(prizeCount),
        prizeValueUsd: prizeValueUsd === null ? null : Number(prizeValueUsd),
        placeholder: frontmatterValue(markdown, 'placeholder') === 'true',
        entriesFrom: nullable(frontmatterValue(markdown, 'entriesFrom')),
      };
    }),
  );
  const current = validateRulesCatalog(revisions).current;
  assert.ok(files.includes(`${current.rulesVersion}.md`));
  const catalog = await readFile(
    source('src/server/giveaway/rules-catalog.ts'),
    'utf8',
  );
  assert.match(
    catalog,
    /export function currentRules\(\)\s*\{\s*return catalog\.current;/u,
  );
});

test('the token file is directly copyable and every font URL has a bundled asset', async () => {
  const css = await readFile(source('src/styles/tokens.css'), 'utf8');
  assert.doesNotMatch(css, /@import\b|@apply\b|@tailwind\b|theme\(/u);
  const urls = [...css.matchAll(/url\(['"]?(\/fonts\/[^)'"\s]+)['"]?\)/gu)].map(
    (match) => match[1],
  );
  assert.equal(urls.length, 7);
  const assets = (await readdir(source('public/fonts'))).sort();
  assert.deepEqual(assets, [
    'LICENSES.md',
    'OFL-IBM-Plex-Mono.txt',
    'OFL-IBM-Plex-Sans.txt',
    'OFL-Schibsted-Grotesk.txt',
    'ibm-plex-mono-latin-ext-wght-normal.woff2',
    'ibm-plex-mono-latin-wght-normal.woff2',
    'ibm-plex-sans-latin-ext-wght-normal.woff2',
    'ibm-plex-sans-latin-wght-normal.woff2',
    'schibsted-grotesk-latin-ext-wght-normal.woff2',
    'schibsted-grotesk-latin-wght-normal.woff',
    'schibsted-grotesk-latin-wght-normal.woff2',
  ]);
  for (const url of urls) {
    assert.ok(assets.includes(url.split('/').at(-1) ?? ''));
  }
});
