// GATE-3 run 1, test gap G3-1-T1 (pass 7, docs/engineering/prompts/03-integrated-qa.md).
// Design spec §8 says the E5 tests assert that none of the mock-up's
// placeholder values appears in the built site, but only the hero carried such
// a check (`test/landing-hero.test.mjs`, scoped to the hero by E5-06 item 3).
// This scan covers every shipped source, setting, public asset and fixture,
// and the build output when it is present.
//
// Values the comparison engine can compute from the settings (the €500 receipt
// and €488.55, E5-06 item 3 and design spec §8) are left out of the rendered
// scan; their literals are still refused in source, copy, content, settings
// and fixtures, which is what §8 bans.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const self = relative(root, fileURLToPath(import.meta.url));

// Design spec §8, written as it lists them. A value that can only come from
// the mock-up, never from a setting or the engine.
const mockUpOnly = [
  'Butterfly Knife',
  'Fade (Factory New)',
  '~$1,500',
  '198 : 14 : 32 : 05',
  'Your entries: 0 / 10',
  '$1,420.00',
  '$5,000.00',
  '+$3,580.00',
  '@Anomaly',
  '@TradeLink',
  '@Skins_EU',
  '@Kev_CS2',
  '@NeedleTr',
  'Releases Tue 30 Mar',
  '14:32 CET',
];
// Figures the engine may compute (§8's added paragraph): refused only as
// literals in what is written by hand.
const computableLiterals = ['488.55'];

const textExtension =
  /\.(?:astro|[cm]?[jt]sx?|json|md|mdx|css|html|txt|xml|svg|ya?ml)$/u;

/** Tracked files under the hand-written roots, except this file. */
function writtenFiles() {
  const listed = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--',
      'src',
      'config',
      'public',
      'scripts',
      'test/fixtures',
      'test/helpers',
    ],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\0')
    .filter((path) => path !== '' && path !== self && textExtension.test(path));
  return listed.filter((path) => existsSync(join(root, path)));
}

/** Every text file of the build, when one exists. */
function builtFiles() {
  const dist = join(root, 'dist');
  if (!existsSync(dist)) return [];
  const files = [];
  const walk = (directory) => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (textExtension.test(name) || name.endsWith('.mjs'))
        files.push(relative(root, path));
    }
  };
  walk(dist);
  return files;
}

/** Each `[file, value]` pair where a file carries one of the values. */
function findMockUpValues(
  files,
  values,
  read = (path) => readFileSync(join(root, path), 'utf8'),
) {
  const found = [];
  for (const path of files) {
    const text = read(path);
    for (const value of values)
      if (text.includes(value)) found.push([path, value]);
  }
  return found;
}

test('the scan finds a planted mock-up value and passes a clean file', () => {
  const files = {
    'planted.astro': '<p>Butterfly Knife | Fade (Factory New)</p>',
    'clean.ts': 'export const x = 1;',
  };
  assert.deepEqual(
    findMockUpValues(Object.keys(files), mockUpOnly, (path) => files[path]),
    [
      ['planted.astro', 'Butterfly Knife'],
      ['planted.astro', 'Fade (Factory New)'],
    ],
  );
});

test('no shipped source, setting, asset, fixture or built file carries a mock-up placeholder value (design spec §8)', () => {
  const files = writtenFiles();
  assert.ok(
    files.some((path) => path.startsWith('src/copy/')) &&
      files.some((path) => path.startsWith('config/')),
    'the scan reads the copy layer and the settings',
  );
  assert.deepEqual(
    findMockUpValues(files, [...mockUpOnly, ...computableLiterals]),
    [],
  );
  // The build, when present, may carry an engine-computed figure (§8), so only
  // the mock-up-only values are refused there.
  assert.deepEqual(findMockUpValues(builtFiles(), mockUpOnly), []);
});
