import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { checkLanguageCompleteness } from '../scripts/ci/language-check.ts';
import {
  fixtureLanguage,
  writeLanguageFixture,
} from './helpers/language-fixture.mjs';

test('the build rejects an omitted published email template and accepts it restored', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'valstara-email-language-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'config'));
  await writeFile(join(root, 'package.json'), '{"type":"module"}');
  await cp('config/markets.json', join(root, 'config/markets.json'));
  await Promise.all(
    ['copy', 'content'].map((directory) =>
      cp(join('src', directory), join(root, 'src', directory), {
        recursive: true,
      }),
    ),
  );
  await writeLanguageFixture(root);
  const file = join(root, 'src/copy/languages', `${fixtureLanguage}.ts`);
  const original = await readFile(file, 'utf8');
  const missing = original.replace(
    /"email": (m\d+)/u,
    'email: { emailCopy: (({ winner, ...rest }) => rest)($1.emailCopy) }',
  );
  assert.notEqual(missing, original, 'the fixture contains the email module');
  await writeFile(file, missing);
  await assert.rejects(
    checkLanguageCompleteness(root),
    /de\.email\.giveaway_winner/u,
  );
  await writeFile(file, original);
  await checkLanguageCompleteness(root);
});
