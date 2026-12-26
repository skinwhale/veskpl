import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import { posix, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));

// These literals belong to a disposable Git fixture or to generated output.
const nonInputs = new Map([
  [
    'test/changed-tests.test.mjs',
    new Set(['docs/brand/tokens.md', 'docs/brand/page-design.md']),
  ],
  [
    'scripts/chaos/e11-02-run.mjs',
    new Set(['docs/testing/e11-02-results.json']),
  ],
]);

function docsPaths(source) {
  const paths = new Set();
  function addPath(value) {
    const match = /^(?:\.\.\/|\.\/)*(docs\/[\w./-]+)(?:#[\w-]+)?$/u.exec(value);
    if (match) paths.add(match[1]);
  }

  function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
      addPath(node.text);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'join'
    ) {
      const docsIndex = node.arguments.findIndex(
        (argument) =>
          ts.isStringLiteralLike(argument) &&
          /^(?:\.\.\/|\.\/)*docs(?:\/|$)/u.test(argument.text),
      );
      if (docsIndex !== -1) {
        const segments = node.arguments.slice(docsIndex);
        if (segments.every(ts.isStringLiteralLike)) {
          addPath(posix.join(...segments.map((segment) => segment.text)));
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return paths;
}

test('repository documentation inputs referenced by tests and scripts exist', async () => {
  const missing = [];
  for (const directory of ['test', 'scripts']) {
    const entries = await readdir(resolve(root, directory), {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (!entry.isFile() || !/\.[cm]?[jt]s$/u.test(entry.name)) continue;
      const file = resolve(entry.parentPath, entry.name);
      const name = relative(root, file);
      if (
        name === 'test/docs-references.test.mjs' ||
        name.startsWith('test/fixtures/')
      )
        continue;
      const source = ts.createSourceFile(
        name,
        await readFile(file, 'utf8'),
        ts.ScriptTarget.Latest,
      );
      for (const path of docsPaths(source)) {
        if (nonInputs.get(name)?.has(path)) continue;
        try {
          await stat(resolve(root, path));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          missing.push(`${name} reads ${path}`);
        }
      }
    }
  }
  assert.deepEqual(
    missing.sort(),
    [],
    'Missing repository documentation inputs',
  );
});

// The repository is public; these stay on the development machine (.gitignore).
const localOnly = ['docs/sources', 'docs/00-valstara-prelaunch-review.md'];

// G3-3-T2: a heading's anchor as GitHub renders it. The heading's text loses
// its Markdown (code ticks, emphasis, link targets, HTML tags), is lower-cased
// and keeps only letters, numbers, marks, underscores, hyphens and spaces;
// each space becomes a hyphen. A repeated heading gets -1, -2 and so on.
function headingSlug(text) {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/<[^>]+>/gu, '')
    .replace(/[`*]/gu, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /gu, '-');
}

const documentAnchorCache = new Map();

// Every anchor a Markdown document offers: its headings outside code fences,
// and any explicit <a id> or <a name>. Null when the document is missing.
async function documentAnchors(path) {
  if (!documentAnchorCache.has(path)) {
    let text = null;
    try {
      text = await readFile(resolve(root, path), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    let anchors = null;
    if (text !== null) {
      anchors = new Set();
      const seen = new Map();
      let fenced = false;
      for (const line of text.split('\n')) {
        if (/^\s*(?:```|~~~)/u.test(line)) fenced = !fenced;
        if (fenced) continue;
        const heading = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/u.exec(line);
        if (heading) {
          const slug = headingSlug(heading[1]);
          const count = seen.get(slug) ?? 0;
          seen.set(slug, count + 1);
          anchors.add(count === 0 ? slug : `${slug}-${count}`);
        }
        for (const explicit of line.matchAll(/<a\s+(?:id|name)="([^"]+)"/gu))
          anchors.add(explicit[1]);
      }
    }
    documentAnchorCache.set(path, anchors);
  }
  return documentAnchorCache.get(path);
}

test('documentation anchors cited by tests and scripts, in comments or literals, name a heading of their document', async () => {
  const dangling = [];
  for (const directory of ['test', 'scripts']) {
    const entries = await readdir(resolve(root, directory), {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (!entry.isFile() || !/\.[cm]?[jt]s$/u.test(entry.name)) continue;
      const file = resolve(entry.parentPath, entry.name);
      const name = relative(root, file);
      if (
        name === 'test/docs-references.test.mjs' ||
        name.startsWith('test/fixtures/')
      )
        continue;
      const text = await readFile(file, 'utf8');
      for (const citation of text.matchAll(
        /(?<![\w/.-])(?:\.{1,2}\/)*(docs\/[\w./-]+?\.md)#([\w-]+)/gu,
      )) {
        const [, path, anchor] = citation;
        // Local-only documents are not in the repository.
        if (localOnly.some((prefix) => path.startsWith(prefix))) continue;
        const line = text.slice(0, citation.index).split('\n').length;
        const anchors = await documentAnchors(path);
        if (anchors === null)
          dangling.push(`${name}:${line} cites ${path}, which does not exist`);
        else if (!anchors.has(anchor))
          dangling.push(`${name}:${line} cites ${path}#${anchor}`);
      }
    }
  }
  assert.deepEqual(
    dangling.sort(),
    [],
    'Documentation anchors with no matching heading',
  );
});

test('local-only documents are never tracked', () => {
  const tracked = execFileSync('git', ['ls-files', '--', ...localOnly], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(tracked, '');
  const ignored = execFileSync(
    'git',
    ['check-ignore', '--no-index', ...localOnly, 'docs/sources/x.md'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.deepEqual(ignored.trim().split('\n'), [
    ...localOnly,
    'docs/sources/x.md',
  ]);
});
