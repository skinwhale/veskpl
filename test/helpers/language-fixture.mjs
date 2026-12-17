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

/** Enable installed copy only in a disposable test build. */
export async function writeInstalledLanguageFixture(root, language) {
  await writeFile(
    join(root, 'config/languages.json'),
    JSON.stringify([language]),
  );
}

/** Build-time only. The actual publication list never includes fixture copy. */
export async function writeLanguageFixture(root) {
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
