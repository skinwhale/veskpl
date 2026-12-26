import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { testPool } from './helpers/pg-pool.ts';

// G3-3-B1 / G3-3-T1. A raw pg Pool with no 'error' listener crashes its test
// file when a teardown terminates a backend the pool is still closing
// (test/helpers/pg-pool.ts). Every raw Pool in test/ is opened through
// testPool, which attaches the listener. G3-3-I1: so is every Pool in
// scripts/, where createPool (src/server/db/pool.ts), which attaches the same
// listener, is the other way. A script may still drive a pg.Client of its own
// (the load and chaos runs), so there the scan looks for Pool itself.

const testRoot = fileURLToPath(new URL('.', import.meta.url));
const scriptsRoot = fileURLToPath(new URL('../scripts/', import.meta.url));
const helper = join('helpers', 'pg-pool.ts');
const self = 'test-pool.test.mjs';
const sourceExtensions = /\.(?:[cm]?js|[cm]?ts)$/u;
const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(path)));
    else if (sourceExtensions.test(entry.name)) files.push(path);
  }
  return files;
}

// A value import of pg (anything but `import type`, or braces that hold
// only `type` specifiers), a require or a dynamic import of pg, and any
// `new Pool(` or `new pg.Pool(` construct a raw Pool or reach one.
function rawPoolSites(source) {
  const sites = [];
  const lineOf = (index) => source.slice(0, index).split('\n').length;
  for (const match of source.matchAll(
    /\bimport\s+(type\s+)?([^;]*?)\s+from\s+['"]pg['"]/gu,
  )) {
    if (match[1] !== undefined) continue;
    const braces = /^\{([^}]*)\}$/u.exec(match[2].trim());
    const typeOnly =
      braces !== null &&
      braces[1]
        .split(',')
        .map((specifier) => specifier.trim())
        .filter(Boolean)
        .every((specifier) => specifier.startsWith('type '));
    if (!typeOnly) sites.push(`${lineOf(match.index)}: imports pg`);
  }
  for (const match of source.matchAll(
    /\b(?:require|import)\s*\(\s*['"]pg['"]\s*\)/gu,
  ))
    sites.push(`${lineOf(match.index)}: loads pg`);
  for (const match of source.matchAll(/\bnew\s+(?:pg\.)?Pool\s*\(/gu))
    sites.push(`${lineOf(match.index)}: constructs a Pool`);
  return sites;
}

// In a script that imports or loads pg by value, every mention of Pool
// outside a type-only specifier, and anywhere a `new Pool(` or `new
// pg.Pool(`: a named import, a destructuring, a member read or a construction
// of pg's Pool. A pg.Client is not a Pool.
function scriptPoolSites(source) {
  const lines = new Set();
  const lineOf = (index) => source.slice(0, index).split('\n').length;
  const loadsPg = rawPoolSites(source).some(
    (site) => site.endsWith(': imports pg') || site.endsWith(': loads pg'),
  );
  if (loadsPg)
    for (const match of source.matchAll(/\bPool\b/gu))
      if (!/\btype\s+$/u.test(source.slice(0, match.index)))
        lines.add(lineOf(match.index));
  for (const match of source.matchAll(/\bnew\s+(?:pg\.)?Pool\s*\(/gu))
    lines.add(lineOf(match.index));
  return [...lines]
    .sort((left, right) => left - right)
    .map((line) => `${line}: reaches pg's Pool`);
}

test('the raw-Pool scan finds value imports and constructions of pg, and passes type-only imports', () => {
  assert.deepEqual(
    rawPoolSites(
      [
        "import type { QueryResultRow } from 'pg';",
        "import { type PoolClient } from 'pg';",
        "import { Pool } from 'pg';",
        "import pg from 'pg';",
        "const lazy = await import('pg');",
        'const a = new Pool({});',
        'const b = new pg.Pool({});',
      ].join('\n'),
    ),
    [
      '3: imports pg',
      '4: imports pg',
      '5: loads pg',
      '6: constructs a Pool',
      '7: constructs a Pool',
    ],
  );
});

test('every raw pg Pool in test/ is opened through testPool, which listens for errors', async () => {
  const unguarded = [];
  for (const path of await sourceFiles(testRoot)) {
    const name = relative(testRoot, path);
    // This file's own scan cases are strings, not imports.
    if (name === helper || name === self) continue;
    for (const site of rawPoolSites(await readFile(path, 'utf8')))
      unguarded.push(`test/${name}:${site}`);
  }
  assert.deepEqual(unguarded, []);
});

test("the scripts scan finds every way to pg's Pool, and passes a pg.Client and type-only imports", () => {
  assert.deepEqual(
    scriptPoolSites(
      ["import pg from 'pg';", 'const client = new pg.Client({});'].join('\n'),
    ),
    [],
  );
  assert.deepEqual(
    scriptPoolSites("import type { Pool } from 'pg';\nlet pool: Pool;"),
    [],
  );
  assert.deepEqual(
    scriptPoolSites(
      [
        "import { Pool } from 'pg';",
        "import pg from 'pg';",
        'const { Pool: Other } = pg;',
        'const a = new Pool({});',
        'const b = new pg.Pool({});',
        'const c = pg.Pool;',
      ].join('\n'),
    ),
    [
      "1: reaches pg's Pool",
      "3: reaches pg's Pool",
      "4: reaches pg's Pool",
      "5: reaches pg's Pool",
      "6: reaches pg's Pool",
    ],
  );
});

test('every pg Pool in scripts/ is opened through testPool or createPool, which listen for errors', async () => {
  const unguarded = [];
  for (const path of await sourceFiles(scriptsRoot))
    for (const site of scriptPoolSites(await readFile(path, 'utf8')))
      unguarded.push(`scripts/${relative(scriptsRoot, path)}:${site}`);
  assert.deepEqual(unguarded, []);
});

test('a testPool survives the termination of its idle backend and still answers', async () => {
  const connectionString = process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl;
  const pool = testPool({ connectionString, max: 1 });
  const admin = testPool({ connectionString, max: 1 });
  try {
    const {
      rows: [{ pid }],
    } = await pool.query('SELECT pg_backend_pid() AS pid');
    // The idle client receives FATAL 57P01, as a client the pool is still
    // closing does when a teardown terminates its database. pg-pool re-emits
    // it on the pool; without a listener that is an uncaught exception that
    // fails this test. (events.once would itself listen for 'error'.)
    const removed = new Promise((resolve) => pool.once('remove', resolve));
    const {
      rows: [{ terminated }],
    } = await admin.query('SELECT pg_terminate_backend($1) AS terminated', [
      pid,
    ]);
    assert.equal(terminated, true);
    await removed;
    const {
      rows: [{ answer }],
    } = await pool.query('SELECT 1 AS answer');
    assert.equal(answer, 1);
  } finally {
    await pool.end();
    await admin.end();
  }
});
