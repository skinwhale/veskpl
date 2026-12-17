import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  access,
  copyFile,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { inputDigest } from '../../scripts/ci/app-build.mjs';
import {
  writeInstalledLanguageFixture,
  writeLanguageFixture,
} from './language-fixture.mjs';

const executeFile = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../..', import.meta.url));
const buildInputs = [
  'src',
  'public',
  'astro.config.mjs',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'scripts/ci/seo-build-check.ts',
  'scripts/ci/language-check.ts',
  // E11.7-11: the partner kit check runs before the build.
  'scripts/ci/partner-kit-check.ts',
  // E11.7-16: the partner announcements check runs before the build.
  'scripts/ci/partner-announcements-check.ts',
  // E11.8-01: the Trust Ledger entries check runs before the build.
  'scripts/ci/trust-ledger-check.ts',
  // E11.8-03: the weekly notes check runs before the build.
  'scripts/ci/weekly-notes-check.ts',
  'scripts/forbidden-copy.json',
  'config',
];

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function priceFixtureSite({ languageFixture = false } = {}) {
  // This module's own source is part of the key: a change to what the copy
  // takes from the repository must rebuild, never reuse an older tree.
  // The language fixture shapes every copy, the default one included.
  const hash = createHash('sha256')
    .update(await inputDigest(projectRoot, process.env))
    .update(await readFile(fileURLToPath(import.meta.url)))
    .update(await readFile(new URL('./language-fixture.mjs', import.meta.url)));
  if (Array.isArray(languageFixture))
    hash.update(JSON.stringify(languageFixture));
  else if (languageFixture) hash.update(String(languageFixture));
  const root = join(
    tmpdir(),
    `velskins-price-fixture-${hash.digest('hex').slice(0, 16)}`,
  );
  const marker = join(root, '.price-fixture-built');
  if (await exists(marker)) return { root };

  await rm(root, { recursive: true, force: true });
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      ...buildInputs,
    ],
    { cwd: projectRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\0')
    .filter(Boolean);
  for (const file of files) {
    if (!(await exists(join(projectRoot, file)))) continue;
    await mkdir(dirname(join(root, file)), { recursive: true });
    await copyFile(join(projectRoot, file), join(root, file));
  }
  await symlink(join(projectRoot, 'node_modules'), join(root, 'node_modules'));
  const installedLanguages = new Map([
    ['german', 'de'],
    ['french', 'fr'],
    ['polish', 'pl'],
    ['swedish', 'sv'],
    ['italian', 'it'],
    ['spanish', 'es'],
  ]);
  const language = installedLanguages.get(languageFixture);
  if (Array.isArray(languageFixture)) {
    await writeFile(
      join(root, 'config/languages.json'),
      JSON.stringify(languageFixture),
    );
  } else if (language !== undefined) {
    await writeInstalledLanguageFixture(root, language);
  } else if (languageFixture) await writeLanguageFixture(root);
  try {
    await executeFile('npm', ['run', 'build'], {
      cwd: root,
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    const failed = /** @type {{ stdout?: string; stderr?: string }} */ (error);
    throw new Error(
      `The language fixture site did not build:\n${failed.stdout ?? ''}\n${failed.stderr ?? ''}`,
      { cause: error },
    );
  }
  await writeFile(marker, 'built\n');
  return { root };
}
