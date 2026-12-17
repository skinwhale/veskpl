import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  access,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { inputDigest, inputPaths } from '../../scripts/ci/app-build.mjs';
import {
  fixturePublishedLanguages,
  writeInstalledLanguageFixture,
  writeLanguageFixture,
} from './language-fixture.mjs';

// E11.8-01: the site built with Trust Ledger entries committed. The
// repository commits no entry until December 2026 (D-076 Q2), so the page,
// its links and its sitemap are proven on a copy of the build inputs
// (scripts/ci/app-build.mjs inputPaths) with the test fixtures in
// src/content/trust-ledger/: P11 Part 2 word for word as 2026-12.json, and a
// synthetic 2027-01.json for the ordering and archive. Called with no months,
// it builds the site with no entry committed, for the no-entry case once the
// repository commits its own. The repository's own files are never touched. The build is keyed by the repository's build
// inputs and the fixture files, so the test files that need it share one
// build in a run. Exports only: node --test runs every file under test/,
// helpers included.

const executeFile = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../..', import.meta.url));
export const trustLedgerFixtureDirectory = join(
  projectRoot,
  'test/fixtures/trust-ledger',
);
export const trustLedgerFixtureMonths = ['2027-01', '2026-12'];

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** The fixture entries, parsed, keyed by file name. */
export async function trustLedgerFixtureEntries() {
  const entries = {};
  for (const month of trustLedgerFixtureMonths) {
    entries[`${month}.json`] = JSON.parse(
      await readFile(
        join(trustLedgerFixtureDirectory, `${month}.json`),
        'utf8',
      ),
    );
  }
  return entries;
}

/**
 * The root of a built copy of the site with exactly the fixture entries of
 * `months` committed (every fixture by default, none with `[]`). Built once
 * per distinct set of inputs; a later call reuses it.
 */
export async function trustLedgerFixtureSite(
  months = trustLedgerFixtureMonths,
  { languageFixture = false } = {},
) {
  const updatedHowWeCount = months.includes('2026-12')
    ? (
        await readFile(
          join(
            projectRoot,
            'test/fixtures/legacy/trust-ledger-approved-copy.txt',
          ),
          'utf8',
        )
      ).match(/^### Launch status\n\n([^\n]+)\n/mu)?.[1]
    : undefined;
  if (months.includes('2026-12') && updatedHowWeCount === undefined)
    throw new Error('P11 must supply the revised Launch status paragraph.');
  // The language fixture shapes every copy, the default one included.
  const hash = createHash('sha256')
    .update(await inputDigest(projectRoot, process.env))
    .update(await readFile(fileURLToPath(import.meta.url)))
    .update(await readFile(new URL('./language-fixture.mjs', import.meta.url)))
    .update(`${months.length}\0`)
    .update(updatedHowWeCount ?? '');
  if (languageFixture) hash.update(String(languageFixture));
  for (const month of months) {
    hash
      .update(`${month}\0`)
      .update(
        await readFile(join(trustLedgerFixtureDirectory, `${month}.json`)),
      );
  }
  const root = join(
    tmpdir(),
    `velskins-trust-ledger-fixture-${hash.digest('hex').slice(0, 16)}`,
  );
  const marker = join(root, '.trust-ledger-fixture-built');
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
      ...inputPaths,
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
  // Exactly the fixture entries of `months`, whatever the repository commits.
  const entryDirectory = join(root, 'src/content/trust-ledger');
  await mkdir(entryDirectory, { recursive: true });
  for (const name of await readdir(entryDirectory))
    if (name.endsWith('.json')) await rm(join(entryDirectory, name));
  const reviews = {};
  for (const month of months) {
    const name = `${month}.json`;
    const source = await readFile(join(trustLedgerFixtureDirectory, name));
    await writeFile(join(entryDirectory, name), source);
    reviews[name] = {
      reviewed_by: 'fixture-reviewer',
      sha256: createHash('sha256').update(source).digest('hex'),
    };
  }
  await writeFile(
    join(root, 'config/trust-ledger-privacy-reviews.json'),
    JSON.stringify(reviews),
  );
  if (updatedHowWeCount !== undefined) {
    const howWeCount = join(root, 'src/content/trust-ledger-how-we-count.md');
    const source = await readFile(howWeCount, 'utf8');
    await writeFile(
      howWeCount,
      source.replace(
        /^(##+ Launch status\n\n)[^\n]+/mu,
        (_paragraph, heading) => heading + updatedHowWeCount,
      ),
    );
  }
  // The rendered social cards are reused from the repository's cache when it
  // has one, so the copy renders only what changed.
  const cards = join(projectRoot, '.cache/social-cards');
  if (await exists(cards))
    await cp(cards, join(root, '.cache/social-cards'), { recursive: true });
  await symlink(join(projectRoot, 'node_modules'), join(root, 'node_modules'));
  const installedLanguages = new Map([
    ['german', 'de'],
    ['french', 'fr'],
    ['polish', 'pl'],
    ['swedish', 'sv'],
    ['italian', 'it'],
    ['spanish', 'es'],
  ]);
  // Exactly the fixture entries in every language too: a translated entry the
  // repository commits never reaches the copy.
  for (const code of await readdir(join(root, 'src/content/languages')))
    await rm(join(root, 'src/content/languages', code, 'trust-ledger'), {
      recursive: true,
      force: true,
    });
  // The build needs every entry in every published language. The app has no
  // committed Ledger entries, so the test-only founder entries stand in for
  // each translation, exercising the translated page shell and its locale
  // formatting.
  const writeFixtureTranslations = async (languages) => {
    for (const code of languages)
      await cp(
        entryDirectory,
        join(root, `src/content/languages/${code}/trust-ledger`),
        { recursive: true },
      );
  };
  const language = installedLanguages.get(languageFixture);
  if (language !== undefined) {
    await writeInstalledLanguageFixture(root, language);
    await writeFixtureTranslations([language]);
  } else if (languageFixture) await writeLanguageFixture(root);
  else await writeFixtureTranslations(await fixturePublishedLanguages(root));
  try {
    await executeFile('npm', ['run', 'build'], {
      cwd: root,
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    const failed = /** @type {{ stdout?: string; stderr?: string }} */ (error);
    throw new Error(
      `The Trust Ledger fixture site did not build:\n${failed.stdout ?? ''}\n${failed.stderr ?? ''}`,
      { cause: error },
    );
  }
  await writeFile(marker, 'built\n');
  return { root };
}
