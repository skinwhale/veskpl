import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  findInlineProse,
  runSecurityGates,
} from '../scripts/ci/security-gates.mjs';
import { collections } from '../src/content.config.ts';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
// E4-09 item 22 (b): every rules version in the content directory keeps the
// permanent rules route.
const expectedTargets = new Map(
  readdirSync(join(projectRoot, 'src', 'content', 'giveaway-rules'))
    .filter((name) => name.endsWith('.md'))
    .map((name) => [name, '/giveaway/rules']),
);

async function markdownFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return markdownFiles(path);
      return entry.isFile() && entry.name.endsWith('.md') ? [path] : [];
    }),
  );
  return nested.flat();
}

async function assertPortTargets(directory) {
  const files = await markdownFiles(directory);
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(
      source,
    )?.[1];
    assert.ok(frontmatter, `${file} must have frontmatter`);
    const target = /^portTarget:\s*['"]?(\/[a-z0-9/-]+)['"]?\s*$/mu.exec(
      frontmatter,
    )?.[1];
    assert.ok(target, `${file} must declare a storefront portTarget`);
    const expected = expectedTargets.get(basename(file));
    if (expected) {
      assert.equal(target, expected, `${file} must keep its permanent route`);
    }
  }
  return files;
}

test('the port checklist is complete for every production content file', async () => {
  await assertPortTargets(join(projectRoot, 'src', 'content'));
});

test('the rules collection requires a port target in its route set', () => {
  assert.deepEqual(Object.keys(collections).sort(), ['giveawayRules']);
  assert.equal(collections.giveawayRules.schema.safeParse({}).success, false);
});

test('the inline-prose gate rejects a planted block and the source tree is clean', async () => {
  const hits = await findInlineProse(
    '<section><p>Planted prose block</p></section>',
  );
  assert.equal(hits.length, 1);
  const issues = await runSecurityGates({ audit: false });
  assert.deepEqual(
    issues.filter((issue) => issue.scan === 'inline-prose'),
    [],
  );
});
