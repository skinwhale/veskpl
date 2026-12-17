import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

test('shipping source has no reference to the design snapshot', async () => {
  const source = new URL('../src/', import.meta.url);
  const files = await readdir(source, { recursive: true, withFileTypes: true });
  for (const file of files.filter((entry) => entry.isFile())) {
    const contents = await readFile(`${file.parentPath}/${file.name}`, 'utf8');
    assert.doesNotMatch(contents, /redesign-2026-11/u, file.name);
  }
});
