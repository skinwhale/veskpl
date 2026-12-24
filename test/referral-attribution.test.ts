import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { seedSteamMember } from './helpers/steam-member-fixture.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const repositorySourceExtensions = new Set(['.astro', '.sql', '.ts']);
const referralChainTraversal = /WITH\s+RECURSIVE\b|referral[_ -]chain/iu;

interface SourceFile {
  readonly contents: string;
  readonly path: string;
}

function repositorySourceFiles(repositoryRoot: string): readonly SourceFile[] {
  const sourceDirectory = join(repositoryRoot, 'src');
  const files: SourceFile[] = [];

  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (
        entry.isFile() &&
        repositorySourceExtensions.has(extname(path))
      ) {
        files.push({
          contents: readFileSync(path, 'utf8'),
          path: relative(repositoryRoot, path),
        });
      }
    }
  }

  visit(sourceDirectory);
  return files;
}

function assertNoReferralChainTraversal(sources: readonly SourceFile[]): void {
  for (const source of sources) {
    assert.doesNotMatch(
      source.contents,
      referralChainTraversal,
      `${source.path} must not walk a referral chain`,
    );
  }
}

interface DatabaseFixture {
  readonly database: DatabasePool;
  readonly applicationDatabase: DatabasePool;
  dispose(): Promise<void>;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e403_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'velskins_app';
  applicationUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword,
    release: 'e4-03-test',
  });

  return {
    applicationDatabase: createPool(applicationUrl.toString()),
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

async function insertSubscriber(
  database: DatabasePool,
  values: {
    readonly code?: string;
    readonly status?: 'pending' | 'verified';
  } = {},
): Promise<string> {
  const id = randomUUID();
  const status = values.status ?? 'pending';
  await database.execute({
    text: `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, referral_code, verified_at, steam_id64
      )
      VALUES ($1, $2, $3, 'example.test', $4, $5, $6, $7)
    `,
    values: [
      id,
      `${id}@example.test`,
      `${id}@example.test`,
      status,
      values.code ?? null,
      status === 'verified' ? new Date('2026-09-12T12:00:00.000Z') : null,
      String(nextFixtureSteamId++),
    ],
  });
  return id;
}

let nextFixtureSteamId = 76561198000407000n;

async function edgeCount(
  database: DatabasePool,
  referredId: string,
): Promise<number> {
  const row = await database.readOne<{ count: string }>({
    text: 'SELECT COUNT(*)::text AS count FROM referral_edge WHERE referred_id = $1',
    values: [referredId],
  });
  return Number(row?.count ?? '0');
}

test('concurrent attribution writes exactly one database-backed edge and stamps its referrer once', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, {
      code: 'ABCDEFGHJKMN',
      status: 'verified',
    });
    const referredId = await insertSubscriber(fixture.database);
    const service = createReferralService(fixture.applicationDatabase);

    const results = await Promise.all([
      service.attribute(referredId, 'abcdefghjkmn'),
      service.attribute(referredId, 'ABCDEFGHJKMN'),
    ]);

    assert.equal(
      results.filter((result) => result.kind === 'attributed').length,
      1,
    );
    assert.equal(await edgeCount(fixture.database, referredId), 1);
    assert.deepEqual(
      await fixture.database.readOne<{ referred_by_id: string | null }>({
        text: 'SELECT referred_by_id FROM subscriber WHERE id = $1',
        values: [referredId],
      }),
      { referred_by_id: referrerId },
    );

    const directReferredId = await insertSubscriber(fixture.database);
    const writes = await Promise.allSettled([
      fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state) VALUES ($1, $2, $3, 'attributed')
        `,
        values: [randomUUID(), referrerId, directReferredId],
      }),
      fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state) VALUES ($1, $2, $3, 'attributed')
        `,
        values: [randomUUID(), referrerId, directReferredId],
      }),
    ]);
    assert.equal(
      writes.filter((write) => write.status === 'fulfilled').length,
      1,
    );
    assert.equal(
      writes.some(
        (write) =>
          write.status === 'rejected' &&
          typeof write.reason === 'object' &&
          write.reason !== null &&
          'code' in write.reason &&
          write.reason.code === '23505',
      ),
      true,
    );
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('self-referral is flagged while the repeat signup remains accepted and has no edge', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(fixture.database, {
      code: 'ABCDEFGHJKMN',
      status: 'verified',
    });
    const member = await fixture.database.readOne<{ steam_id64: string }>({
      text: 'SELECT steam_id64 FROM subscriber WHERE id=$1',
      values: [subscriberId],
    });
    assert.ok(member);
    await createReferralService(fixture.applicationDatabase).attribute(
      subscriberId,
      'ABCDEFGHJKMN',
    );
    const signup = createSignupService(fixture.applicationDatabase, {
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      async sendVerificationMail() {
        return undefined;
      },
    });

    const result = await signup({
      steamId64: member.steam_id64,
      email: `${subscriberId}@example.test`,
      verificationUrl: (token) => `https://velskins.test/verify?token=${token}`,
    });

    assert.equal(result.kind, 'already_verified');
    assert.equal(await edgeCount(fixture.database, subscriberId), 0);
    assert.deepEqual(
      await fixture.database.readOne<{
        kind: string;
        detail: unknown;
        state: string;
        status: string;
      }>({
        text: `
          SELECT f.kind, f.detail, f.state, s.status
          FROM fraud_flag f
          JOIN subscriber s ON s.id = f.subscriber_id
          WHERE f.subscriber_id = $1 AND f.kind = 'self_referral'
        `,
        values: [subscriberId],
      }),
      {
        kind: 'self_referral',
        detail: { reason: 'self_referral' },
        state: 'open',
        status: 'verified',
      },
    );
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('unknown codes and disabled attribution leave a signup unattributed', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const member = await seedSteamMember(
      fixture.applicationDatabase,
      new Date('2026-09-12T12:00:00Z'),
      { ref: 'UNKNWN234567', utm: null },
    );
    const referrals = createReferralService(fixture.applicationDatabase);
    assert.deepEqual(
      await referrals.attribute(member.id, 'UNKNWN234567', false),
      { kind: 'unattributed' },
    );
    const signup = createSignupService(fixture.applicationDatabase, {
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      async sendVerificationMail() {
        return undefined;
      },
    });
    const result = await signup({
      steamId64: member.steam_id64,
      email: 'flag-off@example.test',
      verificationUrl: (token) => `https://velskins.test/verify?token=${token}`,
    });
    assert.equal(result.kind, 'created');
    assert.equal(await edgeCount(fixture.database, member.id), 0);
    const capture = await fixture.database.readOne<{
      id: string;
      signup_had_ref: boolean;
      referred_by_id: string | null;
    }>({
      text: `SELECT id, signup_had_ref, referred_by_id
             FROM subscriber WHERE email_normalised = 'flag-off@example.test'`,
    });
    assert.equal(capture?.signup_had_ref, true);
    assert.equal(capture?.referred_by_id, null);
    await assert.rejects(
      fixture.database.execute({
        text: 'UPDATE subscriber SET signup_had_ref = false WHERE id = $1',
        values: [capture?.id],
      }),
      /write-once/u,
    );

    const referredId = await insertSubscriber(fixture.database);
    const unknown = await createReferralService(
      fixture.applicationDatabase,
    ).attribute(referredId, 'UNKNOWNCODE1');
    assert.deepEqual(unknown, { kind: 'unattributed' });
    assert.equal(await edgeCount(fixture.database, referredId), 0);
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('the edge remains single-level and referred_by_id is database write-once', async () => {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const sources = repositorySourceFiles(repositoryRoot);
  assert.equal(
    sources.some((source) => source.path === 'src/server/db/referral.ts'),
    true,
  );
  assertNoReferralChainTraversal(sources);
  assert.throws(
    () =>
      assertNoReferralChainTraversal([
        {
          contents: 'WITH RECURSIVE referral_chain AS (SELECT 1)',
          path: 'src/server/db/referral.ts',
        },
      ]),
    /src\/server\/db\/referral\.ts must not walk a referral chain/u,
  );

  const fixture = await createDatabaseFixture();
  try {
    const firstReferrer = await insertSubscriber(fixture.database, {
      code: 'ABCDEFGHJKMN',
      status: 'verified',
    });
    const secondReferrer = await insertSubscriber(fixture.database, {
      code: 'PQRSTUVWXY234',
      status: 'verified',
    });
    const referredId = await insertSubscriber(fixture.database);
    const service = createReferralService(fixture.applicationDatabase);
    await service.attribute(referredId, 'ABCDEFGHJKMN');
    await assert.rejects(
      fixture.database.execute({
        text: 'UPDATE subscriber SET referred_by_id = $2 WHERE id = $1',
        values: [referredId, secondReferrer],
      }),
      /referred_by_id is write-once/u,
    );
    assert.notEqual(firstReferrer, secondReferrer);
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});
