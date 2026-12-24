import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import type { QueryResultRow } from 'pg';

import { createSignupService } from '../src/server/subscriber/signup.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import {
  createPool,
  type DatabaseClient,
  type DatabasePool,
  type SqlStatement,
} from '../src/server/db/pool.ts';
import { normaliseEmail } from '../src/server/subscriber/normalise-email.ts';
import {
  seedSteamMember,
  signedInMember,
} from './helpers/steam-member-fixture.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

// --- Unit: the normalisation table ------------------------------------------

test('the three Gmail variants normalise to one uniqueness key', () => {
  const variants = [
    'user+tag@gmail.com',
    'u.s.e.r@gmail.com',
    'user@gmail.com',
    'U.S.E.R+promo@Gmail.com',
  ];

  const keys = variants.map((raw) => normaliseEmail(raw)?.normalised);

  assert.deepEqual(new Set(keys), new Set(['user@gmail.com']));
});

test('dot-stripping is Gmail-family behaviour, not general', () => {
  // The counterexample that fails if dot-stripping is applied to every domain.
  assert.equal(
    normaliseEmail('u.s.e.r@example.com')?.normalised,
    'u.s.e.r@example.com',
  );
  assert.equal(
    normaliseEmail('first.last@fastmail.com')?.normalised,
    'first.last@fastmail.com',
  );
  // googlemail.com is the same mailbox family as gmail.com.
  assert.equal(
    normaliseEmail('u.s.e.r@googlemail.com')?.normalised,
    'user@googlemail.com',
  );
});

test('+tag stripping is general and the raw address is preserved unchanged', () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ['User+newsletter@example.com', 'user@example.com'],
    ['person+anything+more@fastmail.com', 'person@fastmail.com'],
    ['a.b+tag@gmail.com', 'ab@gmail.com'],
  ];

  for (const [raw, normalised] of cases) {
    const result = normaliseEmail(raw);
    assert.equal(result?.normalised, normalised);
    assert.equal(
      result?.raw,
      raw,
      'the raw address must be preserved verbatim',
    );
  }
});

test('the denormalised domain is the lowercased domain part', () => {
  assert.equal(normaliseEmail('Person@Example.COM')?.domain, 'example.com');
  assert.equal(normaliseEmail('u.s.e.r+x@Gmail.com')?.domain, 'gmail.com');
});

test('malformed addresses return null rather than throwing', () => {
  const malformed = [
    'not an email',
    ' spaced@example.test ',
    'no-at-sign.example.com',
    'no-domain-dot@example',
    'two@@example.com',
    'spa ce@example.com',
    '@example.com',
    'user@',
    '',
    '+tag@gmail.com', // empties the local part
    '.@gmail.com', // empties the local part after dot removal
  ];

  for (const raw of malformed) {
    assert.equal(normaliseEmail(raw), null, `expected null for ${raw}`);
  }
});

test('Unicode and internationalised domains are handled without throwing', () => {
  const internationalised = [
    'tëst@example.com',
    'test@münchen.de',
    'test@xn--mnchen-3ya.de',
    'ユーザー@example.jp',
    'user@例え.jp',
  ];

  for (const raw of internationalised) {
    assert.doesNotThrow(() => normaliseEmail(raw));
    // Non-Gmail domains keep their local part intact apart from lowercasing.
    assert.equal(
      normaliseEmail(raw)?.domain,
      raw.slice(raw.lastIndexOf('@') + 1).toLowerCase(),
    );
  }
});

// --- Call site: normalisation precedes the uniqueness check -----------------

test('the signup call site normalises before its uniqueness check', () => {
  const rawSource = readFileSync(
    fileURLToPath(
      new URL('../src/server/subscriber/signup.ts', import.meta.url),
    ),
    'utf8',
  );
  // Scan code only — comments legitimately mention the uniqueness check.
  const signupSource = rawSource
    .replaceAll(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll(/\/\/[^\n]*/g, '');

  assert.match(
    signupSource,
    /from '\.\/normalise-email\.ts'/,
    'signup must use the shared normaliseEmail, not a local normaliser',
  );

  const flowStart = signupSource.indexOf('return async (input)');
  assert.notEqual(flowStart, -1, 'could not locate the signup flow closure');
  const flow = signupSource.slice(flowStart);

  const normaliseCall = flow.indexOf('normaliseEmail(');
  const uniquenessCall = flow.indexOf('lockVerifiedAddress(');
  assert.notEqual(normaliseCall, -1, 'the flow must call normaliseEmail');
  assert.notEqual(
    uniquenessCall,
    -1,
    'the flow must acquire the verified-address lock',
  );
  assert.ok(
    normaliseCall < uniquenessCall,
    'normalisation must run before the uniqueness check',
  );

  assert.doesNotMatch(
    flow.slice(0, normaliseCall),
    /ON CONFLICT|email_normalised|findByNormalised/,
    'no uniqueness check may precede normalisation',
  );
});

// A recording pool captures the exact statements the signup flow issues, in
// order, so the call-site ordering can be asserted behaviourally rather than by
// scanning source text alone. The member starts signed in without an address.
interface RecordedStatement {
  readonly text: string;
  readonly values: readonly unknown[];
}

function createRecordingPool(recorded: RecordedStatement[]): DatabasePool {
  const record = (statement: SqlStatement): void => {
    recorded.push({ text: statement.text, values: statement.values ?? [] });
  };

  const execute = async (statement: SqlStatement): Promise<number> => {
    record(statement);
    return /^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(statement.text) ? 0 : 1;
  };

  const readOne = async <Row extends QueryResultRow>(
    statement: SqlStatement,
  ): Promise<Row | null> => {
    record(statement);
    if (/FROM subscriber WHERE steam_id64 =/i.test(statement.text)) {
      return signedInMember as unknown as Row;
    }
    if (/FROM rate_limit_bucket/i.test(statement.text)) {
      return { count: 1 } as unknown as Row;
    }
    return null;
  };

  const list = async <Row extends QueryResultRow>(
    statement: SqlStatement,
  ): Promise<readonly Row[]> => {
    record(statement);
    return [];
  };

  const connection: DatabaseClient = {
    execute,
    readOne,
    list,
    release: () => undefined,
  };

  return {
    execute,
    readOne,
    list,
    connect: async () => connection,
    close: async () => undefined,
  };
}

test('the signup call site binds the normalised key before it touches the uniqueness structure', async () => {
  const recorded: RecordedStatement[] = [];
  const signup = createSignupService(createRecordingPool(recorded), {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-06T12:00:00.000Z'),
    async sendVerificationMail() {
      return undefined;
    },
  });

  // A dotted, +tagged Gmail address: the raw and normalised forms differ, so
  // the value bound to the uniqueness key reveals whether normalisation ran
  // first. Raw local part 'u.s.e.r+promo' normalises to 'user'.
  const result = await signup({
    steamId64: signedInMember.steam_id64,
    email: 'u.s.e.r+promo@gmail.com',
    verificationUrl: (token) => `http://velskins.test/verify?token=${token}`,
  });
  assert.equal(result.kind, 'created');

  const firstAddressOperation = recorded.findIndex(
    ({ text, values }) =>
      /\bemail_normalised\b/i.test(text) ||
      (/\bpg_advisory_xact_lock\b/i.test(text) &&
        values.some(
          (value) =>
            typeof value === 'string' &&
            value.startsWith('velskins:verified-address:'),
        )),
  );
  assert.notEqual(
    firstAddressOperation,
    -1,
    'the flow must reach the address uniqueness check',
  );
  assert.ok(
    recorded[firstAddressOperation]!.values.some(
      (value) =>
        value === 'user@gmail.com' ||
        value === 'velskins:verified-address:user@gmail.com',
    ),
    'the first address operation must use the normalised key',
  );
  assert.equal(
    recorded
      .slice(0, firstAddressOperation + 1)
      .some(({ values }) =>
        values.some(
          (value) =>
            typeof value === 'string' &&
            value.includes('u.s.e.r+promo@gmail.com'),
        ),
      ),
    false,
    'no statement may bind the raw address before or at the uniqueness check',
  );
});

// --- Integration: the variants collide on one database row ------------------

interface DatabaseFixture {
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e301_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = createPool(adminUrl.toString());

  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword,
    release: 'e3-01-test',
  });

  return {
    database,
    async dispose() {
      await database.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [databaseName],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${databaseName}"` });
      await admin.close();
    },
  };
}

test('the three Gmail variants collide on one subscriber row', async () => {
  const fixture = await createDatabaseFixture();
  const signup = createSignupService(fixture.database, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-06T12:00:00.000Z'),
    async sendVerificationMail() {
      return undefined;
    },
  });

  try {
    const member = await seedSteamMember(
      fixture.database,
      new Date('2026-09-06T12:00:00.000Z'),
    );
    const results = [];
    for (const raw of [
      'user+tag@gmail.com',
      'u.s.e.r@gmail.com',
      'user@gmail.com',
    ]) {
      results.push(
        await signup({
          steamId64: member.steam_id64,
          email: raw,
          verificationUrl: (token) =>
            `http://velskins.test/verify?token=${token}`,
        }),
      );
    }

    assert.equal(results[0]?.kind, 'created');
    assert.equal(results[1]?.kind, 'existing');
    assert.equal(results[2]?.kind, 'existing');

    const rows = await fixture.database.list<{
      email: string;
      email_normalised: string;
      email_domain: string;
    }>(
      {
        text: 'SELECT email, email_normalised, email_domain FROM subscriber',
      },
      10,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.email_normalised, 'user@gmail.com');
    assert.equal(rows[0]?.email, 'user+tag@gmail.com'); // raw of the first write
    assert.equal(rows[0]?.email_domain, 'gmail.com');
  } finally {
    await fixture.dispose();
  }
});

test('a non-Gmail dotted address is stored as a distinct row', async () => {
  const fixture = await createDatabaseFixture();
  const signup = createSignupService(fixture.database, {
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    clock: () => new Date('2026-09-06T12:00:00.000Z'),
    async sendVerificationMail() {
      return undefined;
    },
  });

  try {
    const now = new Date('2026-09-06T12:00:00.000Z');
    const dottedMember = await seedSteamMember(fixture.database, now);
    const undottedMember = await seedSteamMember(fixture.database, now);
    const dotted = await signup({
      steamId64: dottedMember.steam_id64,
      email: 'u.s.e.r@example.com',
      verificationUrl: (token) => `http://velskins.test/verify?token=${token}`,
    });
    const undotted = await signup({
      steamId64: undottedMember.steam_id64,
      email: 'user@example.com',
      verificationUrl: (token) => `http://velskins.test/verify?token=${token}`,
    });

    assert.equal(dotted.kind, 'created');
    assert.equal(undotted.kind, 'created'); // dots are significant off Gmail

    const count = await fixture.database.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM subscriber',
    });
    assert.equal(count?.count, '2');
  } finally {
    await fixture.dispose();
  }
});
