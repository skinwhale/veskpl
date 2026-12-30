import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import {
  blockedPartnerCodeCategory,
  createPartnerCodeRules,
  normalisePartnerCode,
  parsePartnerCodeBlocklist,
  partnerCodeBlocklist,
  type PartnerCodeCheck,
  type PartnerCodeRules,
} from '../src/server/referral/partner-code.ts';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(
  ({ replacement }: { replacement: string }) => replacement === 'Velskins',
).term;

// E11.7-01: the partner code rules — format, blocklist, availability against
// the shared registry, and alternatives.

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

let admin: DatabasePool;
let owner: DatabasePool;
let app: DatabasePool;
let databaseName: string;

before(async () => {
  databaseName = `velskins_e11701p_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  owner = createPool(databaseUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword,
    release: 'e11-7-01-partner-code-test',
  });
  const appUrl = new URL(databaseUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = applicationRolePassword;
  app = createPool(appUrl.toString());
});

after(async () => {
  await app?.close();
  await owner?.close();
  if (admin !== undefined) {
    await admin.execute({
      text: `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
    });
    await admin.close();
  }
});

async function registerPartnerCode(code: string): Promise<void> {
  await owner.execute({
    text: `INSERT INTO referral_code (code, owner_kind, owner_id) VALUES ($1, 'partner', $2)`,
    values: [code, randomUUID()],
  });
}

async function registerMemberCode(code: string): Promise<void> {
  const id = randomUUID();
  await owner.execute({
    text: `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, verified_at, referral_code
      )
      VALUES ($1, $2, $2, 'example.test', 'verified', '2026-11-01T09:00:00Z', $3)
    `,
    values: [id, `${id}@example.test`, code],
  });
}

function refusal(result: PartnerCodeCheck) {
  assert.equal(result.outcome, 'refused');
  if (result.outcome !== 'refused') {
    throw new Error('unreachable');
  }
  return result;
}

/** Each alternative must itself be accepted by every rule, as submitted. */
async function assertAlternativesValid(
  rules: PartnerCodeRules,
  result: PartnerCodeCheck,
  label: string,
): Promise<void> {
  const refused = refusal(result);
  assert.ok(refused.alternatives.length <= 3, label);
  assert.equal(
    new Set(refused.alternatives).size,
    refused.alternatives.length,
    `${label}: alternatives repeat`,
  );
  for (const alternative of refused.alternatives) {
    assert.match(alternative, /^[A-HJ-NP-Z2-9]{6,16}$/u, label);
    assert.deepEqual(
      await rules.check(alternative),
      { code: alternative, outcome: 'available' },
      `${label}: ${alternative}`,
    );
    assert.deepEqual(
      await rules.check(alternative.toLowerCase()),
      { code: alternative, outcome: 'available' },
      `${label}: ${alternative} lower case`,
    );
  }
}

test('the format is 6-16 of A-H, J-N, P-Z and 2-9, case-insensitive, stored upper case', () => {
  const accepted: readonly [string, string][] = [
    ['MAYASK', 'MAYASK'],
    ['mayask', 'MAYASK'],
    ['MaYa2326', 'MAYA2326'],
    ['234567', '234567'],
    ['ABCDEFGHJKLMNPQR', 'ABCDEFGHJKLMNPQR'],
    ['abcdefghjklmnpqr', 'ABCDEFGHJKLMNPQR'],
    ['  mayask  ', 'MAYASK'],
  ];
  for (const [input, stored] of accepted) {
    assert.equal(normalisePartnerCode(input), stored, input);
  }

  const refused = [
    '',
    'MAY',
    'ab1',
    'MAYA',
    'MAYAS',
    'O0I1L',
    'ABO0I1L',
    'ABCDEFGHJKLMNPQRS',
    'MAYA-1',
    'MAYA_1',
    'MAYA 1',
    'MAYA.',
    'MAYÄ',
    'ＭＡＹＡ',
    'straße',
    'MAYA\n1',
    '🙂MAYA',
  ];
  for (const input of refused) {
    assert.equal(normalisePartnerCode(input), null, JSON.stringify(input));
  }
});

test('blocklist entries match regardless of case, by contained or exact term', async () => {
  const rules = createPartnerCodeRules(app);
  const blocked: readonly [string, string][] = [
    ['CHATGPT', 'brand'],
    ['chatgpt', 'brand'],
    ['Chatgpt2', 'brand'],
    ['myChAtGpT', 'brand'],
    ['CAPCUT', 'brand'],
    ['capcutdeals', 'brand'],
    ['WarcraftFan', 'brand'],
    ['chatgpt4u', 'brand'],
    ['3n8n23', 'brand'],
    ['Appletv', 'brand'],
    // The founder's three terms of 2026-12-29 (E4-16).
    ['STEAM2', 'brand'],
    ['mysteamdeals', 'brand'],
    ['VALVE7', 'brand'],
    ['xxValvexx', 'brand'],
    ['VELSK2', 'brand'],
    ['velskfan', 'brand'],
    ['partner', 'reserved'],
    ['PARTNER', 'reserved'],
    ['Launch', 'reserved'],
    ['helpdesk', 'reserved'],
    ['fuck23', 'profanity'],
    ['xxFuCkxx', 'profanity'],
    ['SlutPage', 'profanity'],
    ['twat23', 'profanity'],
    ['Cunt23', 'profanity'],
  ];
  for (const [input, category] of blocked) {
    const stored = normalisePartnerCode(input);
    assert.ok(stored, input);
    assert.equal(blockedPartnerCodeCategory(stored), category, input);
    assert.equal(refusal(await rules.check(input)).reason, 'blocked', input);
  }

  // Exact terms refuse only the whole code, so ordinary names that contain
  // them stay available.
  for (const input of [
    'PARTNERNEWS',
    'LAUNCH22',
    'HELPDESKTEAM',
    'STATUSPAGE',
    'REFUNDRATE',
    'PAYMENTWAY',
    'SYSTEMART',
    'WEBMASTERSMTH',
  ]) {
    assert.equal(blockedPartnerCodeCategory(input), null, input);
    assert.deepEqual(await rules.check(input.toLowerCase()), {
      code: input,
      outcome: 'available',
    });
  }
});

test('the named brands are on the brand blocklist', async () => {
  const document = JSON.parse(
    await readFile('config/partner-code-blocklist.json', 'utf8'),
  ) as { brand: { contains: string[]; exact: string[] } };
  const brandTerms = new Set([
    ...document.brand.contains,
    ...document.brand.exact,
  ]);
  for (const brand of ['CHATGPT', 'KASPERSKY', 'WARCRAFT']) {
    assert.ok(brandTerms.has(brand), brand);
  }
  assert.equal(brandTerms.has(legacyName.toUpperCase()), false);
});

test('a malformed blocklist fails at load', () => {
  const valid = {
    about: 'test',
    brand: { contains: ['CHATGPT'], exact: [] },
    profanity: { contains: [], exact: [] },
    reserved: { contains: [], exact: ['PARTNER'] },
  };
  assert.doesNotThrow(() => parsePartnerCodeBlocklist(valid));
  for (const broken of [
    { ...valid, brand: { contains: ['chatgpt'], exact: [] } },
    { ...valid, reserved: { contains: [], exact: ['APP'] } },
    { ...valid, reserved: { contains: [], exact: ['PARTNER-2'] } },
    { ...valid, brand: { contains: ['V'], exact: [] } },
    { ...valid, brand: { contains: ['ABIO01'], exact: [] } },
    { ...valid, reserved: { contains: [], exact: ['ABCDE'] } },
    { ...valid, extra: true },
    { about: 'test', brand: valid.brand, reserved: valid.reserved },
  ]) {
    assert.throws(() => parsePartnerCodeBlocklist(broken));
  }
  assert.equal(partnerCodeBlocklist.categories.length, 3);
});

test('format, blocklist and availability refuse with distinct reasons, in that order', async () => {
  const rules = createPartnerCodeRules(app);
  await registerPartnerCode('TAKENCXDE');
  await registerMemberCode('MEMBERCXDE23');

  assert.deepEqual(await rules.check('fresh2326'), {
    code: 'FRESH2326',
    outcome: 'available',
  });
  assert.equal(refusal(await rules.check('no')).reason, 'format');
  assert.equal(refusal(await rules.check('NETFLIX!')).reason, 'format');
  assert.equal(refusal(await rules.check('capcut')).reason, 'blocked');
  assert.equal(refusal(await rules.check('takencxde')).reason, 'taken');
  assert.equal(refusal(await rules.check('TakenCxde')).reason, 'taken');
  assert.equal(refusal(await rules.check('membercxde23')).reason, 'taken');

  // A blocklisted code that is also registered is refused as blocked.
  await registerPartnerCode('PARTNER');
  assert.equal(refusal(await rules.check('partner')).reason, 'blocked');
});

test('alternatives are always available codes that pass every rule', async () => {
  // Occupy the obvious suffixes so alternatives must look further.
  for (const code of ['MAYASK', 'MAYASK2', 'MAYASK3', 'MAYASK4', 'MAYASK6']) {
    await registerPartnerCode(code);
  }
  await registerMemberCode('MAYASK5');
  await registerPartnerCode('LANGCXDE2326ABCD');
  let randomCalls = 0;
  const rules = createPartnerCodeRules(app, {
    // Deterministic fallback; the first candidates are blocked or taken.
    randomCandidate: () => {
      randomCalls += 1;
      return [
        'FUCK2345',
        'MAYASK',
        'PARTNER',
        `RND${randomCalls
          .toString(8)
          .padStart(5, '0')
          .replace(/\d/gu, (digit) => String(Number(digit) + 2))}`,
      ][randomCalls % 4]!;
    },
  });

  const taken = refusal(await rules.check('mayask'));
  assert.equal(taken.reason, 'taken');
  assert.deepEqual(taken.alternatives, ['MAYASK7', 'MAYASK8', 'MAYASK9']);

  const cases = [
    'mayask',
    'Mayask2',
    'MAYASK-2326',
    'a',
    'ab',
    '',
    '!!!!',
    'x'.repeat(40),
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    'capcut',
    'CapcutMayask',
    'mayaskcapcut',
    'fuck23',
    'fuckfuckfuck',
    'FUFUCKCK',
    'partner',
    'launch',
    'slutpage',
    'CAPCUT2326',
    'mayask5',
    'langcxde2326abcd',
    'ÄÖÜÄÖÜ',
  ];
  for (const input of cases) {
    const result = await rules.check(input);
    await assertAlternativesValid(rules, result, JSON.stringify(input));
    assert.equal(
      refusal(result).alternatives.length,
      3,
      `${JSON.stringify(input)} offers three alternatives`,
    );
  }

  // Derived alternatives keep the person's own word where they can.
  assert.deepEqual(refusal(await rules.check('CapcutMayask')).alternatives, [
    'MAYASK7',
    'MAYASK8',
    'MAYASK9',
  ]);
  assert.deepEqual(refusal(await rules.check('partner')).alternatives, [
    'PARTNER2',
    'PARTNER3',
    'PARTNER4',
  ]);
  assert.deepEqual(refusal(await rules.check('MAYASK-2326')).alternatives, [
    'MAYASK2326',
    'MAYASK23262',
    'MAYASK23263',
  ]);
  // A 16-character stem is shortened to make room for its suffix.
  assert.deepEqual(
    refusal(await rules.check('langcxde2326abcd')).alternatives,
    ['LANGCXDE2326ABC2', 'LANGCXDE2326ABC3', 'LANGCXDE2326ABC4'],
  );
  // With nothing usable in the request, the alternatives are random codes.
  const random = refusal(await rules.check('!!!!')).alternatives;
  assert.equal(random.length, 3);
  for (const alternative of random) {
    assert.match(alternative, /^RND[2-9]{5}$/u);
  }
});
