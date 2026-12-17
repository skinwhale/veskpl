import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { format } from 'prettier';
import ts from 'typescript';

import {
  checkLanguageCompleteness,
  englishContentFiles,
} from '../scripts/ci/language-check.ts';
import german from '../src/copy/languages/de.ts';
import spanish from '../src/copy/languages/es.ts';
import french from '../src/copy/languages/fr.ts';
import italian from '../src/copy/languages/it.ts';
import polish from '../src/copy/languages/pl.ts';
import swedish from '../src/copy/languages/sv.ts';
import { priceFixtureSite } from './helpers/price-fixture-site.mjs';
import { projectRoot, startPriceAuditServer } from './helpers/price-audit.mjs';

function tableRows(markdown) {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) =>
      line
        .split(/(?<!\\)\|/u)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

function decodeCell(cell) {
  return cell
    .replace(/\\(.)/gu, '$1')
    .replaceAll('&nbsp;', '\u00a0')
    .replaceAll('&#8288;', '\u2060')
    .replaceAll('&#32;', ' ')
    .replaceAll('<br>', '\n');
}

function sourceFile(source) {
  return ts.createSourceFile('copy.ts', source, ts.ScriptTarget.Latest, true);
}

function copyNodes(file) {
  const nodes = new Map();
  const collect = (key, node) => {
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
      collect(key, node.expression);
    else if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        const name = property.name.text;
        collect(
          `${key}.${name}`,
          ts.isPropertyAssignment(property) ? property.initializer : property,
        );
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach((entry, index) =>
        collect(`${key}[${index}]`, entry),
      );
    } else nodes.set(key, node);
  };
  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const entry of statement.declarationList.declarations) {
        if (entry.initializer) collect(entry.name.getText(), entry.initializer);
      }
    } else if (ts.isFunctionDeclaration(statement) && statement.name) {
      nodes.set(statement.name.text, statement);
    }
  }
  return nodes;
}

function helperDeclarations(file) {
  const declarations = new Map();
  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const entry of statement.declarationList.declarations)
        declarations.set(entry.name.getText(), entry);
    } else if (
      ts.isFunctionDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement)
    ) {
      declarations.set(statement.name.text, statement);
    }
  }
  return declarations;
}

/**
 * GATE-10: the figures a document states, as a sorted list of digit runs.
 * Hashes are not figures, and a grouped thousand ("1,500", "1 500", "1.500")
 * counts as one number, so only the locale's notation may differ.
 */
function documentFigures(text) {
  return Array.from(
    text
      .replace(/sha256:\S*/gu, '')
      .replace(/\b[a-f0-9]{12,}\b/giu, '')
      .replace(/(\d)[,.\u00a0\u202f ](?=\d{3}(?!\d))/gu, '$1')
      .matchAll(/\d+/gu),
    ([figure]) => figure,
  ).sort();
}

// A translation keeps its headings, paragraphs and table cells in place, so
// each section's prose and each table cell must state the figures of the
// matching English section or cell. This catches figures swapped between
// sections or table rows, which a whole-document comparison cannot see.
function sectionFigures(markdown, figures = documentFigures) {
  return markdown.split(/^#{2,3} /mu).map((section) => {
    const lines = section.split('\n');
    return {
      prose: figures(lines.filter((line) => !line.startsWith('|')).join('\n')),
      table: lines
        .filter((line) => line.startsWith('|'))
        .map((line) =>
          line
            .split(/(?<!\\)\|/u)
            .slice(1, -1)
            .map(figures),
        ),
    };
  });
}

// Swap the first figure of the first table row that states one with the first
// differing figure of a later row. The whole-document figures stay the same.
function swapFiguresAcrossRows(markdown) {
  const lines = markdown.split('\n');
  const rows = lines.flatMap((line, index) => {
    const match = line.startsWith('|') ? /\d+/u.exec(line) : null;
    return match ? [{ index, match }] : [];
  });
  const [first] = rows;
  const second = rows.find((row) => row.match[0] !== first?.match[0]);
  assert.ok(first && second, 'two table rows state different figures');
  const replace = (row, figure) =>
    `${lines[row.index].slice(0, row.match.index)}${figure}${lines[row.index].slice(row.match.index + row.match[0].length)}`;
  lines[first.index] = replace(first, second.match[0]);
  lines[second.index] = replace(second, first.match[0]);
  return lines.join('\n');
}

// The reviewed documents spell out some counts and inflect their units.
// Match article forms only where they state a count, such as "un mois".
const durationVocabulary = {
  en: {
    one: 'one',
    six: 'six',
    seven: 'seven',
    hours: 'hours?',
    days: 'days?',
    months: 'months?',
    years: 'years?',
  },
  de: {
    one: 'ein(?:e|em|en|es)?',
    six: 'sechs',
    seven: 'sieben',
    hours: 'stunden?',
    days: 'tag(?:e|en|es)?',
    months: 'monat(?:e|en|s)?',
    years: 'jahr(?:e|en|es)?',
  },
  fr: {
    one: 'un(?=\\s+(?:an|mois)\\b)',
    six: 'six',
    seven: 'sept',
    hours: 'heures?',
    days: 'jours?',
    months: 'mois',
    years: 'ans?|années?',
  },
  pl: {
    one: 'jeden|jednego',
    six: 'sześć|sześciu',
    seven: 'siedem|siedmiu',
    hours: 'godzin(?:a|ę|y)?',
    days: 'dzień|dni(?:a|ach)?',
    months: 'miesiąc(?:a|e)?|miesięcy',
    years: 'rok|roku|lata|lat',
  },
  sv: {
    one: 'ett|en',
    six: 'sex',
    seven: 'sju',
    hours: 'timmar|timme',
    days: 'dag(?:ar)?',
    months: 'månad(?:er)?',
    years: 'år',
  },
  it: {
    one: 'un(?=\\s+(?:anno|mese)\\b)',
    six: 'sei',
    seven: 'sette',
    hours: 'or[ae]',
    days: 'giorn[oi]',
    months: 'mes[ei]',
    years: 'ann[oi]',
  },
  es: {
    one: 'un(?=\\s+(?:año|mes)\\b)',
    six: 'seis',
    seven: 'siete',
    hours: 'horas?',
    days: 'días?',
    months: 'mes(?:es)?',
    years: 'años?',
  },
};

// The partner programme first specifies a year and then refers to that year.
// The Polish term also implies one year in its first mention.
const implicitPartnerYears = {
  pl: [/do roku po oficjalnym starcie/gu, 'jeden rok po oficjalnym starcie'],
  sv: [/\bdet året\b/gu, 'ett år'],
  it: [/\bquell'anno\b/gu, 'un anno'],
  es: [/\bese año\b/gu, 'un año'],
};

function sectionDurations(source, code, path) {
  const { one, six, seven, hours, days, months, years } =
    durationVocabulary[code];
  const counts = String.raw`(?<digits>\d+)|(?<one>${one})|(?<six>${six})|(?<seven>${seven})`;
  const units = `(?<hours>${hours})|(?<days>${days})|(?<months>${months})|(?<years>${years})`;
  const pattern = new RegExp(
    String.raw`(?<![\p{L}\d])(?:${counts})\s+(?:${units})(?!\p{L})`,
    'giu',
  );
  const implicitYear = implicitPartnerYears[code];
  if (path === 'partner-programme.json' && implicitYear)
    source = source.replaceAll(...implicitYear);
  // English states the rules' age threshold without a unit.
  if (code === 'en') source = source.replace(/(\d+) or older\b/gu, '$1 years');
  // The privacy notice abbreviates the age threshold in English and German.
  if (path === 'privacy.md' && code === 'en')
    source = source.replace(/\b(\d+)\+/gu, '$1 years');
  if (path === 'privacy.md' && code === 'de')
    source = source.replace(/\b(\d+)\+/gu, '$1 Jahre');

  // Array order ties each count and unit to its place in the section or cell.
  return sectionFigures(source, (text) =>
    Array.from(text.matchAll(pattern), ({ groups }) => {
      const count =
        groups.digits ?? (groups.one ? '1' : groups.six ? '6' : '7');
      const unit = ['hours', 'days', 'months', 'years'].find(
        (name) => groups[name],
      );
      return `${count} ${unit}`;
    }),
  );
}

function copyFigures(node) {
  const figures = [];
  const visit = (child) => {
    if (ts.isStringLiteralLike(child) || ts.isTemplateLiteralToken(child)) {
      const textFigures = documentFigures(child.text);
      const parent = child.parent;
      // Some languages print the singular directly where English interpolates
      // the count (or vice versa). Both print 1 when the input is 1.
      if (
        ts.isConditionalExpression(parent) &&
        parent.whenTrue === child &&
        ts.isBinaryExpression(parent.condition) &&
        parent.condition.operatorToken.kind ===
          ts.SyntaxKind.EqualsEqualsEqualsToken &&
        ts.isIdentifier(parent.condition.left) &&
        ts.isNumericLiteral(parent.condition.right) &&
        parent.condition.right.text === '1'
      ) {
        const singular = textFigures.indexOf('1');
        if (singular !== -1) textFigures.splice(singular, 1);
      }
      figures.push(...textFigures);
    }
    ts.forEachChild(child, visit);
  };
  if (node) visit(node);
  return figures.sort();
}

test('Polish signup copy uses the documented plural forms for wait times', () => {
  const { rateLimitedWait } = polish.signup.signupCopy;
  for (const [minutes, unit] of [
    [0, 'minut'],
    [1, 'minutę'],
    [2, 'minuty'],
    [5, 'minut'],
    [12, 'minut'],
    [13, 'minut'],
    [14, 'minut'],
    [22, 'minuty'],
    [24, 'minuty'],
    [112, 'minut'],
  ]) {
    assert.equal(
      rateLimitedWait(minutes),
      `Zbyt wiele prób. Spróbuj ponownie za ${minutes} ${unit}.`,
    );
  }
});

for (const { code, language, copy, fixture } of [
  {
    code: 'de',
    language: 'German',
    copy: german,
    fixture: 'german',
  },
  {
    code: 'fr',
    language: 'French',
    copy: french,
    fixture: 'french',
  },
  {
    code: 'pl',
    language: 'Polish',
    copy: polish,
    fixture: 'polish',
  },
  {
    code: 'sv',
    language: 'Swedish',
    copy: swedish,
    fixture: 'swedish',
  },
  {
    code: 'it',
    language: 'Italian',
    copy: italian,
    fixture: 'italian',
  },
  {
    code: 'es',
    language: 'Spanish',
    copy: spanish,
    fixture: 'spanish',
  },
]) {
  const translations = join(
    projectRoot,
    'test/fixtures/legacy/reviewed-translations',
    code,
  );

  test(`installed ${language} copy keys state the same figures as English`, async () => {
    for (const module of Object.keys(copy)) {
      const [english, installed] = await Promise.all([
        readFile(join(projectRoot, 'src/copy', `${module}.ts`), 'utf8'),
        readFile(
          join(projectRoot, 'src/copy/languages', code, `${module}.ts`),
          'utf8',
        ),
      ]);
      const translated = copyNodes(sourceFile(installed));
      for (const [key, node] of copyNodes(sourceFile(english))) {
        assert.deepEqual(
          copyFigures(translated.get(key)),
          copyFigures(node),
          `${code} ${module}.${key} figures`,
        );
      }
    }
  });

  test(`every installed ${language} copy key matches the reviewed translation`, async () => {
    // An escaped no-break space renders the same as the literal in Markdown.
    const normaliseCode = (code) =>
      format(code.replaceAll('\u00a0', '\\u00a0'), {
        parser: 'typescript',
        singleQuote: true,
      });
    const printer = ts.createPrinter({ removeComments: true });
    const helperCode = (node, file) => {
      const code = printer.printNode(ts.EmitHint.Unspecified, node, file);
      return ts.isVariableDeclaration(node) ? `const ${code};` : code;
    };
    for (const [module, values] of Object.entries(copy)) {
      const [markdown, source] = await Promise.all([
        readFile(join(translations, 'copy', `${module}.txt`), 'utf8'),
        readFile(
          join(projectRoot, 'src/copy/languages', code, `${module}.ts`),
          'utf8',
        ),
      ]);
      const file = sourceFile(source);
      const nodes = copyNodes(file);
      for (const [keyCell, , translatedCell] of tableRows(markdown)) {
        const key = /^`([^`]+)`/u.exec(keyCell)?.[1];
        assert.ok(key, keyCell);
        if (translatedCell.startsWith('`` ')) {
          const expected = translatedCell.slice(3, -3).replaceAll('\\|', '|');
          const node = nodes.get(key);
          assert.ok(node, key);
          const code = (text) =>
            ts.isFunctionDeclaration(node)
              ? text
              : ts.isMethodDeclaration(node)
                ? `const copy = { ${text} };`
                : `const copy = ${text};`;
          assert.equal(
            await normaliseCode(code(node.getText())),
            await normaliseCode(code(expected)),
            key,
          );
        } else {
          const actual = key
            .replace(/\[(\d+)\]/gu, '.$1')
            .split('.')
            .reduce((object, part) => object?.[part], values);
          assert.equal(
            actual,
            translatedCell === '*(empty)*' ? '' : decodeCell(translatedCell),
            key,
          );
        }
      }
      const helpers = markdown.split(
        new RegExp(`^## Helpers the ${language} templates use$`, 'mu'),
      )[1];
      if (helpers === undefined) continue;
      const block = /^```ts\n([\s\S]*?)^```$/mu.exec(helpers);
      assert.ok(block, `${module}: documented helper declarations`);
      const reviewed = sourceFile(block[1]);
      const installedHelpers = helperDeclarations(file);
      for (const [name, declaration] of helperDeclarations(reviewed)) {
        const installed = installedHelpers.get(name);
        assert.ok(installed, `${module}: ${name}`);
        assert.equal(
          await normaliseCode(helperCode(installed, file)),
          await normaliseCode(helperCode(declaration, reviewed)),
          `${module}: ${name}`,
        );
      }
    }
  });

  test(`installed ${language} documents preserve the complete reviewed copy`, async () => {
    for (const path of await englishContentFiles(projectRoot)) {
      const [original, installed] = await Promise.all([
        readFile(
          join(
            translations,
            'content',
            path.replace(/\.(?:md|json)$/u, '.txt'),
          ),
          'utf8',
        ),
        readFile(
          join(projectRoot, 'src/content/languages', code, path),
          'utf8',
        ),
      ]);
      const body = /^`{4}(markdown|json)\n([\s\S]*?)^`{4}$/mu.exec(original);
      assert.ok(body, path);
      const parser = path.endsWith('.json') ? 'json' : 'markdown';
      assert.equal(
        installed,
        await format(body[2], { parser, singleQuote: true }),
        path,
      );
    }
  });

  // GATE-10: the claims audit compares the rules, /guarantee, /legit and
  // /about by section. This covers every other document too, the privacy
  // notice, the terms and the partner and landing documents included: each
  // installed document states exactly the figures its English source states.
  test(`installed ${language} documents state exactly the figures of their English source`, async () => {
    const paths = await englishContentFiles(projectRoot);
    assert.ok(paths.includes('privacy.md') && paths.includes('terms.md'));
    for (const path of paths) {
      const [english, installed] = await Promise.all([
        readFile(join(projectRoot, 'src/content', path), 'utf8'),
        readFile(
          join(projectRoot, 'src/content/languages', code, path),
          'utf8',
        ),
      ]);
      assert.deepEqual(
        documentFigures(installed),
        documentFigures(english),
        `${code} ${path} figures`,
      );
      assert.deepEqual(
        sectionFigures(installed),
        sectionFigures(english),
        `${code} ${path} figures by section and table cell`,
      );
      const expectedDurations = sectionDurations(english, 'en', path);
      assert.deepEqual(
        sectionDurations(installed, code, path),
        expectedDurations,
        `${code} ${path} durations by section and table cell`,
      );
      if (path === 'trust-ledger-how-we-count.md') {
        const withNarrowSpaces = installed.replace(
          /(?<!\d)(30|3)\s+(?=\p{L})/gu,
          '$1\u202f',
        );
        assert.deepEqual(
          sectionDurations(withNarrowSpaces, code, path),
          expectedDurations,
          `${code} narrow no-break spaces preserve the ordered durations`,
        );
        const daysPattern = /(?<!\d)30\s+\p{L}+/u;
        const monthsPattern = /(?<!\d)3\s+\p{L}+/u;
        for (const ledger of [installed, withNarrowSpaces]) {
          const paragraph = ledger
            .split('\n')
            .find((line) => daysPattern.test(line) && monthsPattern.test(line));
          const days = paragraph?.match(daysPattern)?.[0];
          const months = paragraph?.match(monthsPattern)?.[0];
          assert.ok(
            days && months,
            `${code} states both durations in one paragraph`,
          );
          const swappedParagraph = paragraph.replace(
            /(?<!\d)(?:30|3)\s+\p{L}+/gu,
            (duration) => (duration === days ? months : days),
          );
          const swapped = ledger.replace(paragraph, swappedParagraph);
          assert.deepEqual(
            sectionFigures(swapped),
            sectionFigures(installed),
            `${code} a swap within a paragraph keeps the section's figures`,
          );
          assert.notDeepEqual(
            sectionDurations(swapped, code, path),
            expectedDurations,
            `${code} a swap within a paragraph changes the ordered durations`,
          );
        }
      }
      if (code === 'de' && path === 'privacy.md') {
        const swapped = installed
          .replace('30 Tage nach Ablauf', '90 Tage nach Ablauf')
          .replace('bis zu 90 Tage', 'bis zu 30 Tage');
        assert.notDeepEqual(
          sectionDurations(swapped, code, path),
          expectedDurations,
          'swapping the token and age-policy retention durations is detected',
        );
      }
    }
    const privacy = await readFile(
      join(projectRoot, 'src/content/languages', code, 'privacy.md'),
      'utf8',
    );
    const figure = /\d+/u.exec(privacy);
    assert.ok(figure, 'the privacy notice states a figure');
    const changed = `${privacy.slice(0, figure.index)}${Number(figure[0]) + 1}${privacy.slice(figure.index + figure[0].length)}`;
    assert.notDeepEqual(
      documentFigures(changed),
      documentFigures(privacy),
      'one changed figure is detected',
    );
    const swapped = swapFiguresAcrossRows(privacy);
    assert.deepEqual(
      documentFigures(swapped),
      documentFigures(privacy),
      'a swap between table rows keeps the whole-document figures',
    );
    assert.notDeepEqual(
      sectionFigures(swapped),
      sectionFigures(privacy),
      'figures swapped between table rows are detected',
    );
  });

  test(`every reviewed ${language} email translation agrees with its copy-module entry`, async () => {
    const keys = new Map();
    const copyDirectory = join(translations, 'copy');
    for (const file of await readdir(copyDirectory)) {
      const markdown = await readFile(join(copyDirectory, file), 'utf8');
      for (const [key, , value] of tableRows(markdown))
        keys.set(/^`[^`]+`/u.exec(key)?.[0], value);
    }
    const emailDirectory = join(translations, 'email');
    for (const file of await readdir(emailDirectory)) {
      const markdown = await readFile(join(emailDirectory, file), 'utf8');
      const rows = markdown
        .split('\n')
        .filter((line) => /^\| (?:Subject|Preheader|Body) \|/u.test(line));
      assert.ok(rows.length > 0, file);
      for (const row of rows) {
        const [, key, , translatedCell] = row
          .split(/(?<!\\)\|/u)
          .slice(1, -1)
          .map((cell) => cell.trim());
        assert.equal(keys.get(key), translatedCell, `${file}: ${key}`);
      }
    }
  });

  test(`${language} forbidden strings come from the reviewed lists`, async () => {
    const [forbiddenDoc, scan] = await Promise.all([
      readFile(join(translations, 'forbidden.txt'), 'utf8'),
      readFile(join(projectRoot, 'scripts/forbidden-copy.json'), 'utf8'),
    ]);
    const entries = JSON.parse(scan).entries;
    for (const [, terms, replacement] of forbiddenDoc.matchAll(
      /^\| [^|]+ \| ([^|]+) \| ([^|]+) \|$/gmu,
    )) {
      if (terms === `${language} terms (never use)`) continue;
      for (const term of terms.trim().split(' · '))
        assert.equal(
          entries.filter(
            (entry) =>
              entry.term === term && entry.replacement === replacement.trim(),
          ).length,
          1,
          term,
        );
    }
  });

  test(
    `${language} fixture passes completeness and serves localized legal pages`,
    { timeout: 180_000 },
    async (t) => {
      const { root } = await priceFixtureSite({ languageFixture: fixture });
      await checkLanguageCompleteness(root);
      const { port, dispose } = await startPriceAuditServer({
        root,
        flags: { 'site.languages': true },
      });
      t.after(dispose);
      for (const path of [`/${code}/terms`, `/${code}/privacy`]) {
        const response = await globalThis.fetch(
          `http://127.0.0.1:${port}${path}`,
        );
        assert.equal(response.status, 200, path);
        const html = await response.text();
        assert.match(html, new RegExp(`<html[^>]*lang="${code}"`, 'u'), path);
      }

      const paused = await startPriceAuditServer({
        root,
        flags: { 'site.languages': false },
      });
      t.after(paused.dispose);
      const pausedOrigin = `http://127.0.0.1:${paused.port}`;
      const localizedPage = await globalThis.fetch(
        `${pausedOrigin}/${code}/terms`,
      );
      assert.equal(localizedPage.status, 404);
      await localizedPage.body?.cancel();
      const englishPage = await globalThis.fetch(`${pausedOrigin}/terms`);
      assert.equal(englishPage.status, 200);
      assert.match(await englishPage.text(), /<html[^>]*lang="en"/u);
    },
  );
}
