import assert from 'node:assert/strict';
import test from 'node:test';

import {
  publishedLanguages,
  readPublishedLanguages,
  supportedLanguages,
} from '../src/server/languages/config.ts';

test('the six supported languages can be published and English is excluded from the list', () => {
  const supported = ['de', 'fr', 'pl', 'sv', 'it', 'es'];
  assert.deepEqual(Object.keys(supportedLanguages), supported);
  assert.deepEqual(readPublishedLanguages(supported), supported);
  assert.throws(() => readPublishedLanguages(['en']), /unsupported code/u);
  assert.ok(
    publishedLanguages.every((language) => supported.includes(language)),
  );
});

test('the published language list rejects invalid shapes, unknown codes and duplicate entries', () => {
  assert.deepEqual(readPublishedLanguages([]), []);
  assert.throws(() => readPublishedLanguages('de'), /must be an array/u);
  assert.throws(() => readPublishedLanguages(['xx']), /unsupported code/u);
  assert.throws(
    () => readPublishedLanguages(['de', 'de']),
    /duplicate published language/iu,
  );
});
