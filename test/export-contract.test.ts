import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { marketingOptInWordingByVersion } from '../src/copy/marketing.ts';
import {
  PrelaunchAttributionLine,
  PrelaunchPartnerLine,
  SteamId64Schema,
} from '../src/server/export/contract.ts';
import {
  formatExportReport,
  validateExportDirectory,
} from '../src/server/export/validate.ts';
import { PrelaunchMemberLine } from '../src/server/export/site-lines.ts';

// E6-01: the main platform's two line schemas, copied character for character
// (ADR-012), and the validator every export is checked against. The schema
// comparison runs in two parts (E6-01 founder decision 1, D-155): against the
// tracked copy in docs/data/export-contract.md everywhere, and against the
// local-only main-platform snapshot wherever it exists. The snapshot's path is
// read from contract.ts's header comment, never written here.

const root = fileURLToPath(new URL('../', import.meta.url));
const contractPath = resolve(root, 'src/server/export/contract.ts');
const trackedCopyPath = resolve(root, 'docs/data/export-contract.md');
const fixtures = resolve(root, 'test/fixtures/export');
const declarations = ['PrelaunchPartnerLine', 'PrelaunchAttributionLine'];
const run = promisify(execFile);

// From `<name> = z.object({` through the first following `}).strict();`. A
// leading `export const` and the text between declarations are not compared.
function cutDeclaration(text: string, name: string): string {
  const opening = `${name} = z.object({`;
  const start = text.indexOf(opening);
  assert.notEqual(start, -1, `${name} is declared`);
  assert.equal(
    text.indexOf(opening, start + 1),
    -1,
    `${name} is declared once`,
  );
  const closing = '}).strict();';
  const end = text.indexOf(closing, start);
  assert.notEqual(end, -1, `${name} ends with ${closing}`);
  return text.slice(start, end + closing.length);
}

// The first ```ts block after the given heading line.
function tsBlockUnder(markdown: string, heading: string): string {
  const headingAt = markdown.split('\n').findIndex((line) => line === heading);
  assert.notEqual(headingAt, -1, `heading "${heading}" exists`);
  const after = markdown
    .split('\n')
    .slice(headingAt + 1)
    .join('\n');
  const open = after.indexOf('```ts\n');
  assert.notEqual(open, -1, `a ts block follows "${heading}"`);
  const body = after.slice(open + '```ts\n'.length);
  const close = body.indexOf('\n```');
  assert.notEqual(close, -1, `the ts block under "${heading}" is closed`);
  return body.slice(0, close + 1);
}

function headerValue(contract: string, label: string): string {
  const match = new RegExp(`^// ${label}: (.+)$`, 'mu').exec(contract);
  assert.ok(match?.[1], `contract.ts's header names its ${label}`);
  return match[1];
}

async function readContract() {
  const contract = await readFile(contractPath, 'utf8');
  const sha256 = headerValue(contract, 'Source SHA-256');
  assert.match(sha256, /^[0-9a-f]{64}$/u);
  const snapshot = /^(\S+) §2\.1$/u.exec(
    headerValue(contract, 'Source snapshot'),
  );
  assert.ok(snapshot?.[1], 'the header names the snapshot path and §2.1');
  return { contract, sha256, snapshotPath: snapshot[1] };
}

test('part (a): the schemas equal the tracked copy in docs/data/export-contract.md', async () => {
  const { contract, sha256 } = await readContract();
  const trackedCopy = await readFile(trackedCopyPath, 'utf8');
  const block = tsBlockUnder(
    trackedCopy,
    '## Schemas (exactly as the main spec)',
  );
  for (const name of declarations) {
    assert.equal(cutDeclaration(contract, name), cutDeclaration(block, name));
  }
  const recorded = /Snapshot SHA-256: `([0-9a-f]{64})`/u.exec(trackedCopy);
  assert.ok(recorded?.[1], 'docs/data/export-contract.md records the SHA-256');
  assert.equal(sha256, recorded[1]);
});

test('part (b): the schemas equal the main-platform snapshot §2.1', async (t) => {
  const { contract, sha256, snapshotPath } = await readContract();
  const segments = snapshotPath.split('/');
  assert.ok(segments.length > 2, 'the snapshot path lies in a folder');
  // The local-only folder is the first two segments of the header's path.
  const localOnlyFolder = resolve(root, ...segments.slice(0, 2));
  if (!existsSync(localOnlyFolder)) {
    t.skip(
      'the main-platform snapshot is local-only (docs/sources is git-ignored); compared on the development machine',
    );
    return;
  }
  // The folder exists: a missing snapshot file fails here.
  const snapshot = await readFile(resolve(root, snapshotPath));
  assert.equal(createHash('sha256').update(snapshot).digest('hex'), sha256);
  const block = tsBlockUnder(
    snapshot.toString('utf8'),
    '### 2.1 Pre-launch import (M6-01)',
  );
  for (const name of declarations) {
    assert.equal(cutDeclaration(contract, name), cutDeclaration(block, name));
  }
});

test('part (c): SteamId64Schema is the documented plain 17-digit string', async () => {
  const contract = await readFile(contractPath, 'utf8');
  const trackedCopy = await readFile(trackedCopyPath, 'utf8');
  const documented = /defines `SteamId64Schema` as `(\^[^`]+\$)`/u.exec(
    trackedCopy,
  );
  assert.ok(documented?.[1], 'docs/data/export-contract.md defines it');
  assert.equal(documented[1], '^[0-9]{17}$');
  assert.ok(
    contract.includes(
      `export const SteamId64Schema = z.string().regex(/${documented[1]}/);`,
    ),
  );
  assert.equal(SteamId64Schema.safeParse('76561190000000001').success, true);
  for (const value of [
    '7656119000000001',
    '765611900000000011',
    '7656119000000000a',
    ' 76561190000000001',
    Number('76561190000000001'),
  ]) {
    assert.equal(
      SteamId64Schema.safeParse(value).success,
      false,
      String(value),
    );
  }
});

test('the schemas accept the contract shapes and reject what it forbids', () => {
  const partner = {
    externalPartnerId: 'partner-1',
    kind: 'user',
    displayName: 'Example Member',
    referralCode: 'abc234',
    approvedAt: '2026-12-01T10:00:00Z',
  };
  assert.equal(PrelaunchPartnerLine.safeParse(partner).success, true);
  for (const change of [
    { extra: 1 },
    { referralCode: 'ABC23' },
    { referralCode: 'ABCDEFGHJKMNPQRS2' },
    { referralCode: 'ABCDE1' },
    { externalPartnerId: 'x'.repeat(65) },
    { displayName: 'x'.repeat(65) },
    { approvedAt: '2026-12-01' },
    { steamId64: Number('76561190000000001') },
  ]) {
    assert.equal(
      PrelaunchPartnerLine.safeParse({ ...partner, ...change }).success,
      false,
      JSON.stringify(change),
    );
  }
  const attribution = {
    referredSteamId64: '76561190000000003',
    externalPartnerId: 'partner-1',
    attributedAt: '2026-12-05T12:00:00.000Z',
  };
  assert.equal(PrelaunchAttributionLine.safeParse(attribution).success, true);
  assert.equal(
    PrelaunchAttributionLine.safeParse({ ...attribution, voided: true })
      .success,
    false,
  );
});

test('valid fixtures pass', async () => {
  for (const directory of ['valid', 'valid-empty']) {
    const report = await validateExportDirectory(join(fixtures, directory));
    assert.deepEqual(
      report.files.flatMap((file) => file.errors),
      [],
      directory,
    );
    assert.equal(report.valid, true);
    assert.equal(report.code, null);
  }
  const report = await validateExportDirectory(join(fixtures, 'valid'));
  assert.deepEqual(
    report.files.map(({ file, lines }) => [file, lines]),
    [
      ['partners.jsonl', 4],
      ['attributions.jsonl', 3],
    ],
  );
});

// Every invalid fixture, and exactly the [file, line] it must fail on.
const invalidFixtures: Record<string, [string, number | null][]> = {
  'partner-unknown-key': [['partners.jsonl', 2]],
  'partner-referral-code-alphabet': [['partners.jsonl', 3]],
  'partner-kind': [['partners.jsonl', 4]],
  'partner-steamid-number': [['partners.jsonl', 2]],
  'partner-steamid-16-digits': [['partners.jsonl', 1]],
  'partner-approved-at-offset': [['partners.jsonl', 3]],
  'partner-display-name-empty': [['partners.jsonl', 1]],
  'partner-byte-order-mark': [['partners.jsonl', 1]],
  'attribution-missing-field': [['attributions.jsonl', 2]],
  'attribution-not-json': [['attributions.jsonl', 3]],
  'attribution-blank-line': [['attributions.jsonl', 2]],
  'attribution-trailing-blank-line': [['attributions.jsonl', 4]],
  'attribution-crlf': [['attributions.jsonl', 2]],
  'attribution-no-final-newline': [['attributions.jsonl', 3]],
  'attribution-invalid-utf8': [['attributions.jsonl', 3]],
  'attributions-missing': [['attributions.jsonl', null]],
  'several-lines': [
    ['partners.jsonl', 1],
    ['partners.jsonl', 4],
    ['attributions.jsonl', 3],
  ],
};

test('each invalid fixture fails with the right line number', async () => {
  for (const [directory, expected] of Object.entries(invalidFixtures)) {
    const report = await validateExportDirectory(
      join(fixtures, 'invalid', directory),
    );
    assert.equal(report.valid, false, directory);
    assert.equal(report.code, 'invalid_input', directory);
    assert.deepEqual(
      report.files.flatMap((file) =>
        file.errors.map((error) => [error.file, error.line]),
      ),
      expected,
      directory,
    );
  }
});

test('a line without a line end is reported, and the line is still checked', async () => {
  const report = await validateExportDirectory(
    join(fixtures, 'invalid', 'attribution-no-final-newline'),
  );
  assert.deepEqual(
    report.files.flatMap((file) => file.errors.map((error) => error.message)),
    ['does not end with \\n'],
  );
});

test('reports name the field and the rule, never the value', async () => {
  const output = [];
  for (const directory of [
    'partner-unknown-key',
    'partner-steamid-16-digits',
    'attribution-not-json',
  ]) {
    output.push(
      ...formatExportReport(
        await validateExportDirectory(join(fixtures, 'invalid', directory)),
      ),
    );
  }
  assert.equal(output.length, 3);
  assert.match(output[0] ?? '', /^invalid_input partners\.jsonl:2: .*email/u);
  assert.match(
    output[1] ?? '',
    /^invalid_input partners\.jsonl:1: steamId64: /u,
  );
  assert.equal(output[2], 'invalid_input attributions.jsonl:3: not valid JSON');
  const joined = output.join('\n');
  for (const value of [
    'member@example.test',
    '7656119000000001',
    '765611900',
  ]) {
    assert.equal(joined.includes(value), false, value);
  }
});

test('line numbers stay right across read chunks in a large file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'export-contract-'));
  try {
    const lines = Array.from({ length: 5000 }, (_, index) =>
      JSON.stringify({
        referredSteamId64: `7656119${String(index).padStart(10, '0')}`,
        externalPartnerId: 'partner-1',
        attributedAt: '2026-12-05T12:00:00.000Z',
      }),
    );
    lines[3999] = lines[3999]?.replace('"partner-1"', '""') ?? '';
    await writeFile(join(directory, 'partners.jsonl'), '');
    await writeFile(
      join(directory, 'attributions.jsonl'),
      `${lines.join('\n')}\n`,
    );
    const report = await validateExportDirectory(directory);
    assert.deepEqual(
      report.files.map(({ lines: count, errors }) => [
        count,
        errors.map((error) => error.line),
      ]),
      [
        [0, []],
        [5000, [4000]],
      ],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

async function cli(...args: string[]) {
  try {
    const { stdout, stderr } = await run(
      process.execPath,
      ['--import', 'tsx', resolve(root, 'scripts/validate-export.ts'), ...args],
      { cwd: root },
    );
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

test('npm run export:validate exits 0 on a valid export and 1 with line numbers on an invalid one', async () => {
  const valid = await cli(join(fixtures, 'valid'));
  assert.equal(valid.code, 0);
  assert.equal(valid.stderr, '');
  assert.match(valid.stdout, /Export valid\./u);

  const invalid = await cli(join(fixtures, 'invalid', 'several-lines'));
  assert.equal(invalid.code, 1);
  assert.deepEqual(
    invalid.stderr
      .trim()
      .split('\n')
      .map((line) => line.split(': ')[0]),
    [
      'invalid_input partners.jsonl:1',
      'invalid_input partners.jsonl:4',
      'invalid_input attributions.jsonl:3',
    ],
  );
  assert.match(invalid.stdout, /Export invalid\./u);

  const usage = await cli();
  assert.equal(usage.code, 2);
  assert.match(usage.stderr, /Usage: npm run export:validate -- <dir>/u);
});

test('package.json runs the validator as export:validate', async () => {
  const manifest = JSON.parse(
    await readFile(resolve(root, 'package.json'), 'utf8'),
  ) as { scripts: Record<string, string> };
  assert.equal(
    manifest.scripts['export:validate'],
    'tsx scripts/validate-export.ts',
  );
});

// E6-04: the marketplace reads the consent wordings from the contract
// document, so its table must be the copy layer's wordings, version for
// version, and the member line accepts exactly those versions.
test("the documented consent wordings by version are the copy layer's, and the member line accepts only them", async () => {
  const markdown = await readFile(trackedCopyPath, 'utf8');
  const heading = markdown.indexOf('**Consent wordings by version.**');
  assert.notEqual(heading, -1, 'the contract lists the consent wordings');
  const after = markdown.slice(heading).split('\n');
  const start = after.findIndex((line) => line.startsWith('| Version |'));
  assert.notEqual(start, -1, 'the wordings are a table');
  const end = after.findIndex(
    (line, index) => index > start && !line.startsWith('|'),
  );
  // The header and its rule, then one row per version.
  const rows = after.slice(start + 2, end);
  assert.ok(rows.length > 0, 'at least one wording');
  const documented = Object.fromEntries(
    rows
      .map((line) => /^\| `([^`]+)` \| (.+) \|$/u.exec(line))
      .map((match) => {
        assert.ok(match, 'each row is a version and its wording');
        return [match[1], match[2]];
      }),
  );
  assert.deepEqual(documented, { ...marketingOptInWordingByVersion });
  const line = {
    memberId: '00000000-0000-4000-8000-000000000001',
    steamId64: '10000000000000001',
    status: 'verified',
    firstSignInAt: '2026-11-01T10:00:00.000000Z',
    email: 'member@example.test',
    emailVerifiedAt: '2026-11-01T11:00:00.000000Z',
  };
  for (const version of Object.keys(marketingOptInWordingByVersion)) {
    assert.equal(
      PrelaunchMemberLine.safeParse({
        ...line,
        marketingConsent: { givenAt: '2026-11-02T09:00:00.000000Z', version },
      }).success,
      true,
      version,
    );
  }
  for (const version of ['v1', 'v2', 'v3', 'v5', '']) {
    assert.equal(
      PrelaunchMemberLine.safeParse({
        ...line,
        marketingConsent: { givenAt: '2026-11-02T09:00:00.000000Z', version },
      }).success,
      false,
      version,
    );
  }
});
