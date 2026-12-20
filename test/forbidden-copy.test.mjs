import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  scanBuiltForbiddenCopy,
  scanForbiddenCopy,
} from '../scripts/ci/security-gates.mjs';
import {
  STEAM_API_KEY_WARNING,
  VERIFY_EXACT_URL,
} from '../src/copy/security.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const policyPath = 'scripts/forbidden-copy.json';
const policy = JSON.parse(await readFile(join(root, policyPath), 'utf8'));
const sharedPaths = [
  'src/copy/layout.ts',
  'src/copy/primitives.ts',
  'src/copy/error-pages.ts',
  'src/copy/security.ts',
  'src/copy/seo.ts',
];
const sourcePaths = execFileSync('git', ['ls-files', '-z'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\0')
  .filter(
    (path) =>
      path.startsWith('src/copy/') ||
      path.startsWith('src/content/') ||
      path.endsWith('.astro'),
  );

const rules = await readFile(join(root, 'docs/brand/copy-rules.md'), 'utf8');
const section = rules.split('## 4. Forbidden\n')[1].split('\n## ')[0];
const documented = new Map();
for (const row of section.matchAll(/^\| (.+?) \| (.+?) \| (BG .*?) \|$/gm)) {
  for (const term of row[1].split(' · ')) {
    assert.ok(!documented.has(term), `Duplicate brand row for ${term}`);
    documented.set(term, row[2]);
  }
}

test('forbidden-copy.json covers exactly the documented never-use terms', () => {
  assert.ok(documented.size > 0);
  assert.deepEqual(
    policy.entries.map(({ term }) => term).sort(),
    [...documented.keys()].sort(),
  );
});

test('every forbidden-copy entry names a replacement drawn from its brand row', () => {
  for (const { term, replacement } of policy.entries) {
    assert.equal(replacement, documented.get(term), term);
    assert.ok(replacement.trim(), term);
  }
});

for (const { term, replacement } of policy.entries) {
  test(`the source scan rejects "${term}" even in a negation`, () => {
    const fixture = {
      path: 'src/copy/security.ts',
      content: `We offer no ${term.toUpperCase()}.`,
    };
    assert.deepEqual(scanForbiddenCopy([fixture], policy), [
      {
        scan: 'forbidden-copy',
        path: fixture.path,
        message: `forbidden copy "${term}"; use "${replacement}"`,
      },
    ]);
  });
}

test('the source scan checks all shared modules and skips unapproved paths', () => {
  const approved = new Set(policy.approvedPaths);
  for (const path of [
    ...sharedPaths,
    'src/components/landing/faq-section.astro',
  ]) {
    assert.ok(approved.has(path), path);
  }
  assert.deepEqual(
    scanForbiddenCopy(
      [
        { path: 'src/copy/email.ts', content: 'Valstara' },
        { path: 'src/copy/security.ts', content: 'Better lucks' },
      ],
      policy,
    ),
    [],
  );
});

test('the local check and PR build both scan HTML after building', async () => {
  const command = 'node scripts/ci/security-gates.mjs --built-html';
  const { scripts } = JSON.parse(
    await readFile(join(root, 'package.json'), 'utf8'),
  );
  assert.ok(
    scripts.check.includes(
      `node scripts/ci/app-build.mjs --fresh && ${command}`,
    ),
  );
  const workflow = await readFile(
    join(root, '.github/workflows/pr.yml'),
    'utf8',
  );
  const build = workflow.split('\n  build:\n')[1].split(/\n {2}\w+:\n/u)[0];
  assert.ok(build.includes(`- run: npm run build\n      - run: ${command}`));
});

test('the built HTML scan requires output and scans nested HTML regardless of source approval', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-forbidden-copy-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await mkdir(join(fixture, 'scripts'));
  await writeFile(join(fixture, policyPath), JSON.stringify(policy));
  assert.match(
    (await scanBuiltForbiddenCopy(fixture))[0].message,
    /no built HTML found/u,
  );
  await mkdir(join(fixture, 'dist/client/nested'), { recursive: true });
  await writeFile(join(fixture, 'dist/client/nested/ignore.txt'), 'Valstara');
  const path = 'dist/client/nested/index.html';
  await writeFile(join(fixture, path), '<p>Better prices</p>');
  assert.deepEqual(await scanBuiltForbiddenCopy(fixture), []);
  await writeFile(join(fixture, path), '<p>No JACKPOT</p>');
  assert.deepEqual(
    (await scanBuiltForbiddenCopy(fixture)).map((issue) => issue.path),
    [path],
  );
});

test('the two required sign-in phrases each have one definition in the copy layer', async () => {
  assert.equal(VERIFY_EXACT_URL, 'Verify the exact URL: velskins.com');
  assert.equal(
    STEAM_API_KEY_WARNING,
    'We will never ask for your Steam API key.',
  );
  const files = await Promise.all(
    sourcePaths
      .filter((path) => path.startsWith('src/copy/'))
      .map((path) => readFile(join(root, path), 'utf8')),
  );
  for (const phrase of [VERIFY_EXACT_URL, STEAM_API_KEY_WARNING]) {
    assert.equal(
      files.reduce(
        (count, source) => count + source.split(phrase).length - 1,
        0,
      ),
      1,
      phrase,
    );
  }
});
