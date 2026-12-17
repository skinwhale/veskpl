import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  englishContentFiles,
  englishCopyModules,
} from '../../scripts/ci/language-check.ts';
import { readPublishedLanguages } from '../../src/server/languages/config.ts';

export const fixtureLanguage = 'de';

/** The languages a disposable copy of the site publishes. */
export async function fixturePublishedLanguages(root) {
  return readPublishedLanguages(
    JSON.parse(await readFile(join(root, 'config/languages.json'), 'utf8')),
  );
}

/**
 * Give each fixture market the repository's configured name in every one of
 * `languages`, as the build's language check requires of a published
 * language. A fixture market the repository does not name is an error.
 */
export async function writeConfiguredMarketNames(root, languages) {
  const configured = JSON.parse(
    await readFile(
      new URL('../../config/markets.json', import.meta.url),
      'utf8',
    ),
  );
  const markets = join(root, 'config/markets.json');
  const fixture = JSON.parse(await readFile(markets, 'utf8'));
  for (const market of fixture.markets) {
    const names = configured.markets.find(
      ({ code }) => code === market.code,
    )?.names;
    for (const language of languages) {
      const translated = names?.[language];
      if (translated === undefined)
        throw new Error(
          `Missing ${language} fixture market name for ${market.code}`,
        );
      market.names = { ...market.names, [language]: translated };
    }
  }
  await writeFile(markets, JSON.stringify(fixture));
}

/** Enable installed copy only in a disposable test build. */
export async function writeInstalledLanguageFixture(root, language) {
  await writeConfiguredMarketNames(root, [language]);
  await writeFile(
    join(root, 'config/languages.json'),
    JSON.stringify([language]),
  );
}

/** @param {import('../../packages/price-index/src/schema/markets.ts').MarketsFile} file */
export function marketsWithFixtureNames(file) {
  const names = new Map([
    ['FR', { name: 'Zeta' }],
    ['GB', { name: 'Beta', name_in_sentence: 'the Beta Land' }],
    ['SE', { name: 'Alpha' }],
    ['US', { name: 'Gamma', name_in_sentence: 'the Gamma Land' }],
  ]);
  return {
    markets: file.markets.map((market) => ({
      ...market,
      names: {
        ...market.names,
        [fixtureLanguage]: names.get(market.code) ?? {
          name: `Test ${market.code}`,
        },
      },
    })),
  };
}

/** Build-time only. The actual publication list never includes fixture copy. */
export async function writeLanguageFixture(root) {
  const markets = join(root, 'config/markets.json');
  await writeFile(
    markets,
    JSON.stringify(
      marketsWithFixtureNames(JSON.parse(await readFile(markets, 'utf8'))),
    ),
  );
  const modules = Object.keys(await englishCopyModules(root));
  const copyPath = join(root, 'src/copy/languages', `${fixtureLanguage}.ts`);
  await mkdir(dirname(copyPath), { recursive: true });
  const imports = modules.map(
    (name, index) => `import * as m${index} from '../${name}.ts';`,
  );
  const exportEntries = modules.map((name, index) => {
    const namespace = `m${index}`;
    if (name === 'layout')
      return `layout: {
        ...${namespace},
        layoutCopy: { ...${namespace}.layoutCopy, languageMenuLabel: 'Sprache' }
      }`;
    if (name === 'landing')
      return `landing: {
        ...${namespace},
        landingCopy: {
          ...${namespace}.landingCopy,
          meta: { ...${namespace}.landingCopy.meta, title: 'Velskins Warteliste' }
        }
      }`;
    if (name === 'legal')
      return `legal: {
        ...${namespace},
        legalPageCopy: {
          ...${namespace}.legalPageCopy,
          englishBinding: { line: 'Die englische Fassung ist verbindlich.', link: 'Englische Fassung' }
        }
      }`;
    if (name === 'signup')
      return `signup: {
        ...${namespace},
        signupCopy: { ...${namespace}.signupCopy, invalidInput: 'Prüfen Sie die Eingabe.' }
      }`;
    if (name === 'resend-verification')
      return `"resend-verification": {
        ...${namespace},
        resendVerificationCopy: { ...${namespace}.resendVerificationCopy, accepted: 'Die Antwort folgt per E-Mail.' }
      }`;
    return `${JSON.stringify(name)}: ${namespace}`;
  });
  await writeFile(
    copyPath,
    [...imports, `export default { ${exportEntries.join(',\n')} };`].join('\n'),
  );
  for (const relative of await englishContentFiles(root)) {
    let content = await readFile(join(root, 'src/content', relative), 'utf8');
    if (relative.endsWith('.md')) {
      content = content.replace(/^(# .+)$/mu, '$1 (DE)');
      if (relative === 'legit.md') {
        content = content.replace(
          'We do not show a Trustpilot star rating on this site yet.',
          'Auf dieser Website zeigen wir noch keine Sternebewertung von Trustpilot.',
        );
      }
      if (relative === 'about.md')
        content = content
          .replace('12 September 2027', '12. September 2027')
          .replace('12 December 2027', '12. Dezember 2027');
      if (relative === 'guarantee.md')
        content = content.replaceAll('24 hours', '24 Stunden');
      if (relative.startsWith('giveaway-rules/')) {
        content = content.replace(/^sha256:.*\n/mu, '');
        content = content
          .replace('1 October 2026', '1. Oktober 2026')
          .replace('31 August 2027', '31. August 2027')
          .replace('1 September 2027', '1. September 2027');
      }
    }
    const target = join(
      root,
      'src/content/languages',
      fixtureLanguage,
      relative,
    );
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  await writeFile(
    join(root, 'config/languages.json'),
    JSON.stringify([fixtureLanguage]),
  );
}
