import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { scanForbiddenCopy } from '../scripts/ci/security-gates.mjs';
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

test('the source scan checks all eligible tracked paths and skips unapproved paths', async () => {
  const approved = new Set(policy.approvedPaths);
  for (const path of [
    ...sharedPaths,
    'src/components/landing/faq-section.astro',
  ]) {
    assert.ok(approved.has(path), path);
  }
  const sources = await Promise.all(
    sourcePaths.map(async (path) => ({
      path,
      content: await readFile(join(root, path), 'utf8'),
    })),
  );
  const matchingPaths = new Set(
    scanForbiddenCopy(sources, {
      ...policy,
      approvedPaths: [...policy.approvedPaths, ...sourcePaths],
    }).map((issue) => issue.path),
  );
  assert.deepEqual(
    sourcePaths.filter(
      (path) => !matchingPaths.has(path) && !approved.has(path),
    ),
    [],
    'Clean tracked sources missing from approvedPaths',
  );
  assert.deepEqual(
    scanForbiddenCopy(
      [
        { path: 'src/copy/not-on-the-approved-list.ts', content: 'Valstara' },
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

test('the built HTML CLI requires output and rejects forbidden copy in nested HTML', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-forbidden-copy-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await cp(join(root, 'scripts/ci'), join(fixture, 'scripts/ci'), {
    recursive: true,
  });
  await symlink(join(root, 'node_modules'), join(fixture, 'node_modules'));
  await writeFile(join(fixture, policyPath), JSON.stringify(policy));
  const run = () =>
    spawnSync(
      process.execPath,
      ['scripts/ci/security-gates.mjs', '--built-html'],
      {
        cwd: fixture,
        encoding: 'utf8',
      },
    );

  await mkdir(join(fixture, 'dist/client/nested'), { recursive: true });
  await writeFile(join(fixture, 'dist/client/nested/ignore.txt'), 'Valstara');
  const path = 'dist/client/nested/index.html';
  await t.test('a plain forbidden word fails', async () => {
    await writeFile(join(fixture, path), '<p>No JACKPOT</p>');
    const result = run();
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.match(
      result.stderr,
      /\[forbidden-copy\] dist\/client\/nested\/index\.html: forbidden copy "jackpot"/u,
    );
  });
  for (const [name, html] of [
    ['character entities', '<p>No w&#105;n&nbsp;big</p>'],
    ['inline markup', '<p>No <strong>win</strong> <em>big</em></p>'],
    ['markup inside a word', '<p>No w<span>in</span> b<em>ig</em></p>'],
    ['encoded image alt text', '<img alt="No w&#105;n&nbsp;big">'],
    [
      'encoded accessible label',
      '<button aria-label="No w&#105;n&nbsp;big"></button>',
    ],
    [
      'encoded option label attribute',
      '<select><option label="No w&#105;n&nbsp;big">Choose</option></select>',
    ],
    [
      'encoded option text',
      '<select><option>No w&#105;n&nbsp;big</option></select>',
    ],
    [
      'encoded submit input caption',
      '<input type="submit" value="No w&#105;n&nbsp;big">',
    ],
    [
      'encoded reset input caption',
      '<input type="reset" value="No w&#105;n&nbsp;big">',
    ],
    [
      'encoded button input caption',
      '<input type="BuTtOn" value="No w&#105;n&nbsp;big">',
    ],
  ]) {
    await t.test(name, async () => {
      await writeFile(join(fixture, path), html);
      const result = run();
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(
        result.stderr,
        /\[forbidden-copy\] dist\/client\/nested\/index\.html: forbidden copy "win big"/u,
      );
    });
  }
  await t.test('independent attribute values pass', async () => {
    await writeFile(
      join(fixture, path),
      '<img alt="w&#105;n&nbsp;" title="big"><button aria-label="w&#105;n&nbsp;">big</button>',
    );
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Built HTML copy scan passed/u);
  });
  await t.test('independent option labels pass', async () => {
    await writeFile(
      join(fixture, path),
      '<select><option>win\n</option><option>big</option></select>',
    );
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Built HTML copy scan passed/u);
  });
  await t.test(
    'input captions are independent and hidden values are skipped',
    async () => {
      await writeFile(
        join(fixture, path),
        '<input type="submit" value="w&#105;n&nbsp;"><input type="reset" value="big"><input type="hidden" value="w&#105;n&nbsp;big">',
      );
      const result = run();
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Built HTML copy scan passed/u);
    },
  );
  await t.test('adjacent blocks and longer words pass', async () => {
    await writeFile(
      join(fixture, path),
      '<p>win</p><p>big</p><p>jack<span>pots</span></p>',
    );
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Built HTML copy scan passed/u);
  });
  await t.test('missing HTML fails', async () => {
    await rm(join(fixture, path));
    const result = run();
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.match(result.stderr, /no built HTML found/u);
  });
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
