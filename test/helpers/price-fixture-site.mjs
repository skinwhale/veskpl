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
  fixturePublishedLanguages,
  writeConfiguredMarketNames,
  writeInstalledLanguageFixture,
  writeLanguageFixture,
} from './language-fixture.mjs';

// E11.6-10: the site built over the price-page fixture dataset
// (test/fixtures/price-index/pages/). The rendered price-page tests assert
// pages of a known dataset, so they build a copy of the site's build inputs
// with the fixture catalogue, markets, latest.json, ledger, change log,
// monthly reports and Velskins prices in place of the real ones, and serve
// that. The copy takes nothing from the repository's data/price-index/: from
// the founder's first monthly run on (E11.6-15) it holds real data, and a
// real file the fixtures do not replace (a monthly report, say) would leak
// into the fixture site. The real data files are never touched.
//
// The build is keyed by the repository's build inputs and the fixture files,
// so the test files that need it share one build in a run. Exports only:
// node --test runs every file under test/, helpers included.

const executeFile = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../..', import.meta.url));
export const priceFixtureDirectory = join(
  projectRoot,
  'test/fixtures/price-index/pages',
);

// Everything `npm run build` reads (scripts/ci/app-build.mjs inputPaths),
// except the price data, which priceFixtureFiles supplies in full.
const buildInputs = [
  'src',
  'public',
  'astro.config.mjs',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'scripts/ci/seo-build-check.ts',
  'scripts/ci/language-check.ts',
  'scripts/ci/provider-showcase-check.ts',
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
  'packages/price-index/src/publish',
  'packages/price-index/src/schema',
];

/** The fixture files, and where each goes in the copy. */
export const priceFixtureFiles = {
  'catalogue.json': 'config/catalogue.json',
  'markets.json': 'config/markets.json',
  'latest.json': 'data/price-index/latest.json',
  'published-urls.json': 'data/price-index/published-urls.json',
  // E11.6-11: the price history and the Velskins prices.
  'changes.json': 'data/price-index/changes.json',
  'valstara-prices.json': 'config/valstara-prices.json',
  // E11.6-13: two monthly reports; 2026-11 has none, so it has no page.
  'monthly/2026-09.json': 'data/price-index/monthly/2026-09.json',
  'monthly/2026-10.json': 'data/price-index/monthly/2026-10.json',
  // E11.9-04: the landing hero's defaults and logo map, for the fixture
  // catalogue. The real defaults name plans the fixture data does not
  // publish, which would fail the build's hero check.
  'landing-hero.json': 'src/content/landing-hero.json',
};

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** The fixture dataset's files, parsed, as `createPriceSite` takes them. */
export async function priceFixtureInputs() {
  const read = async (name) =>
    JSON.parse(await readFile(join(priceFixtureDirectory, name), 'utf8'));
  return {
    latest: await read('latest.json'),
    catalogue: await read('catalogue.json'),
    markets: await read('markets.json'),
    ledger: await read('published-urls.json'),
    changes: await read('changes.json'),
    valstaraPrices: await read('valstara-prices.json'),
    monthly: {
      '2026-09.json': await read('monthly/2026-09.json'),
      '2026-10.json': await read('monthly/2026-10.json'),
    },
  };
}

/**
 * The root of a built copy of the site over the fixture dataset. Built once
 * per distinct set of inputs; a later call with the same inputs reuses it.
 */
export async function priceFixtureSite(
  overrides = {},
  { languageFixture = false } = {},
) {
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
  const contents = new Map();
  for (const name of Object.keys(priceFixtureFiles).sort()) {
    const content = Object.hasOwn(overrides, name)
      ? JSON.stringify(overrides[name])
      : await readFile(join(priceFixtureDirectory, name));
    contents.set(name, content);
    hash.update(`${name}\0`).update(content);
  }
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
  for (const [name, target] of Object.entries(priceFixtureFiles)) {
    await mkdir(dirname(join(root, target)), { recursive: true });
    await writeFile(join(root, target), contents.get(name));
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
  // This fixture uses different catalogue amounts and plans. The hero
  // document contains those data fields only, the same in every language, so
  // each published language takes the fixture's.
  const writeFixtureHero = async (languages) => {
    for (const code of languages)
      await copyFile(
        join(root, 'src/content/landing-hero.json'),
        join(root, `src/content/languages/${code}/landing-hero.json`),
      );
  };
  const language = installedLanguages.get(languageFixture);
  if (Array.isArray(languageFixture)) {
    await writeConfiguredMarketNames(root, languageFixture);
    await writeFile(
      join(root, 'config/languages.json'),
      JSON.stringify(languageFixture),
    );
    await writeFixtureHero(languageFixture);
  } else if (language !== undefined) {
    await writeInstalledLanguageFixture(root, language);
    await writeFixtureHero([language]);
  } else if (languageFixture) await writeLanguageFixture(root);
  else {
    // The copy publishes what the repository publishes
    // (config/languages.json): the fixture markets take the configured
    // names of every published language, and each takes the fixture hero.
    const published = await fixturePublishedLanguages(root);
    await writeConfiguredMarketNames(root, published);
    await writeFixtureHero(published);
  }
  try {
    await executeFile('npm', ['run', 'build'], {
      cwd: root,
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    const failed = /** @type {{ stdout?: string; stderr?: string }} */ (error);
    throw new Error(
      `The price fixture site did not build:\n${failed.stdout ?? ''}\n${failed.stderr ?? ''}`,
      { cause: error },
    );
  }
  await writeFile(marker, 'built\n');
  return { root };
}
