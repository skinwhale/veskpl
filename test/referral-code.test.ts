import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import fc from 'fast-check';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createReferralCodeRepository } from '../src/server/db/referral-code.ts';
import { createReferralRepository } from '../src/server/db/referral.ts';
import {
  referralCodeAlphabet,
  referralCodeLength,
} from '../src/server/referral/config.ts';
import {
  createReferralCode,
  createReferralService,
} from '../src/server/referral/service.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const generatedSampleSize = 20_000;
const codePattern = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$/u;
const contractPattern = /^[A-HJ-NP-Z2-9]{6,16}$/u;
const formatMigration = '0084-referral-code-format.sql';

interface DatabaseFixture {
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

interface RegisteredCode {
  readonly active: boolean;
  readonly code: string;
  readonly created_at: Date;
  readonly owner_id: string | null;
  readonly owner_kind: string;
}

async function createDatabaseFixture(
  beforeFormat?: (database: DatabasePool) => Promise<void>,
  queryTimeouts?: Parameters<typeof createPool>[1],
  afterFormat?: (database: DatabasePool) => Promise<void>,
): Promise<DatabaseFixture> {
  const databaseName = `velskins_e401_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = createPool(adminUrl.toString());

  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString(), queryTimeouts);
  const fixture: DatabaseFixture = {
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
  try {
    if (beforeFormat !== undefined) {
      const directory = await mkdtemp(join(tmpdir(), 'velskins-e404-'));
      try {
        await cp(
          fileURLToPath(
            new URL('../src/server/db/migrations/', import.meta.url),
          ),
          directory,
          {
            filter: (source) =>
              !source.endsWith('.sql') || basename(source) < formatMigration,
            recursive: true,
          },
        );
        await runMigrations(database, {
          applicationRolePassword,
          directory,
          release: 'before-e4-04-test',
        });
        await beforeFormat(database);
      } finally {
        await rm(directory, { force: true, recursive: true });
      }
    }
    if (afterFormat !== undefined) {
      // E4-02 2026-12-24 item 116: stop after the format migration, before
      // E4-02's one-time recount, so the case can read the row in between.
      const directory = await mkdtemp(join(tmpdir(), 'velskins-e404-'));
      try {
        await cp(
          fileURLToPath(
            new URL('../src/server/db/migrations/', import.meta.url),
          ),
          directory,
          {
            filter: (source) =>
              !source.endsWith('.sql') || basename(source) <= formatMigration,
            recursive: true,
          },
        );
        await runMigrations(database, {
          applicationRolePassword,
          directory,
          release: 'e4-04-format-test',
        });
        await afterFormat(database);
      } finally {
        await rm(directory, { force: true, recursive: true });
      }
    }
    await runMigrations(database, {
      applicationRolePassword,
      release: 'e4-01-test',
    });
    return fixture;
  } catch (error) {
    await fixture.dispose();
    throw error;
  }
}

async function insertSubscriber(
  database: DatabasePool,
  status: 'pending' | 'verified',
): Promise<string> {
  const id = randomUUID();
  await database.execute({
    text: `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, verified_at
      )
      VALUES ($1, $2, $3, 'example.test', $4, $5)
    `,
    values: [
      id,
      `${id}@example.test`,
      `${id}@example.test`,
      status,
      status === 'verified' ? new Date('2026-09-11T12:00:00.000Z') : null,
    ],
  });
  return id;
}

function shannonEntropy(counts: ReadonlyMap<string, number>, total: number) {
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / total;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

function assertProductionUsesCryptographicRandomBytes(): void {
  const originalRandomBytes = crypto.randomBytes;
  let calls = 0;
  crypto.randomBytes = ((size: number) => {
    calls += 1;
    return Buffer.alloc(size);
  }) as typeof crypto.randomBytes;
  syncBuiltinESMExports();

  try {
    assert.equal(
      createReferralCode(),
      referralCodeAlphabet.charAt(0).repeat(referralCodeLength),
    );
    assert.equal(
      calls,
      1,
      'production generation must call crypto.randomBytes',
    );
  } finally {
    crypto.randomBytes = originalRandomBytes;
    syncBuiltinESMExports();
  }
}

test('codes have a large keyspace and a uniform, non-sequential large-sample distribution', () => {
  assertProductionUsesCryptographicRandomBytes();
  assert.equal(referralCodeAlphabet.length, 31);
  assert.equal(referralCodeLength, 12);
  assert.ok(
    Math.log2(referralCodeAlphabet.length) * referralCodeLength > 59,
    'the configured code space must exceed 59 bits',
  );

  const codes = new Set<string>();
  const symbolCounts = new Map(
    [...referralCodeAlphabet].map((symbol) => [symbol, 0]),
  );
  let equalAdjacentPositions = 0;
  let adjacentPositionComparisons = 0;
  let previous: string | null = null;

  for (let index = 0; index < generatedSampleSize; index += 1) {
    const code = createReferralCode();
    assert.match(code, codePattern);
    codes.add(code);

    for (const symbol of code) {
      symbolCounts.set(symbol, (symbolCounts.get(symbol) ?? 0) + 1);
    }
    if (previous !== null) {
      for (let position = 0; position < referralCodeLength; position += 1) {
        equalAdjacentPositions += Number(code[position] === previous[position]);
        adjacentPositionComparisons += 1;
      }
    }
    previous = code;
  }

  assert.equal(codes.size, generatedSampleSize);
  const symbolTotal = generatedSampleSize * referralCodeLength;
  const expectedPerSymbol = symbolTotal / referralCodeAlphabet.length;
  const chiSquared = [...symbolCounts.values()].reduce(
    (sum, count) => sum + (count - expectedPerSymbol) ** 2 / expectedPerSymbol,
    0,
  );

  const maximumSymbolEntropy = Math.log2(referralCodeAlphabet.length);
  assert.ok(
    shannonEntropy(symbolCounts, symbolTotal) > maximumSymbolEntropy - 0.01,
    'the empirical per-symbol entropy must remain close to its maximum',
  );
  assert.ok(
    chiSquared < 100,
    `the symbol distribution is unexpectedly biased (chi-squared ${chiSquared})`,
  );
  assert.ok(
    equalAdjacentPositions / adjacentPositionComparisons < 0.05,
    'successive codes must not exhibit the shared-prefix pattern of a sequence',
  );
});

test('a database collision regenerates and lookup is case-insensitive', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const firstId = await insertSubscriber(fixture.database, 'verified');
    const secondId = await insertSubscriber(fixture.database, 'verified');
    const existingCode = 'ABCDEFGHJKMN';
    const replacementCode = 'QRSTUVWXYZ23';

    assert.equal(
      await createReferralService(fixture.database, {
        createCode: () => existingCode,
      }).generateCode(firstId),
      existingCode,
    );

    let calls = 0;
    const service = createReferralService(fixture.database, {
      createCode: () => {
        calls += 1;
        return calls === 1 ? existingCode : replacementCode;
      },
    });
    assert.equal(await service.generateCode(secondId), replacementCode);
    assert.equal(calls, 2);
    assert.equal(
      await service.lookupCode(replacementCode.toLowerCase()),
      secondId,
    );
  } finally {
    await fixture.dispose();
  }
});

test('allocation is verified-only and concurrent calls return one persisted code', async () => {
  const fixture = await createDatabaseFixture();
  try {
    await assert.rejects(
      createReferralService(fixture.database).generateCode(randomUUID()),
      /requires an existing subscriber/u,
    );

    const pendingId = await insertSubscriber(fixture.database, 'pending');
    let pendingGeneratorCalls = 0;
    await assert.rejects(
      createReferralService(fixture.database, {
        createCode: () => {
          pendingGeneratorCalls += 1;
          return 'BCDEFGHJKLMN';
        },
      }).generateCode(pendingId),
      /requires a verified subscriber/u,
    );
    assert.equal(pendingGeneratorCalls, 0);
    assert.equal(
      await createReferralService(fixture.database).getReferralCode(pendingId),
      null,
    );

    const verifiedId = await insertSubscriber(fixture.database, 'verified');
    const [first, second] = await Promise.all([
      createReferralService(fixture.database, {
        createCode: () => 'CDEFGHJKLMNP',
      }).generateCode(verifiedId),
      createReferralService(fixture.database, {
        createCode: () => 'DEFGHJKLMNPQ',
      }).generateCode(verifiedId),
    ]);

    assert.equal(first, second);
    assert.equal(
      await createReferralService(fixture.database).getReferralCode(verifiedId),
      first,
    );
  } finally {
    await fixture.dispose();
  }
});

test('generated codes match the main platform contract for 10,000 seeded byte streams', () => {
  const originalRandomBytes = crypto.randomBytes;
  let nextByte: () => number;
  crypto.randomBytes = ((size: number) =>
    Buffer.from(
      Array.from({ length: size }, () => nextByte()),
    )) as typeof crypto.randomBytes;
  syncBuiltinESMExports();
  try {
    fc.assert(
      fc.property(fc.gen(), (generate) => {
        nextByte = () => generate(fc.integer, { min: 0, max: 255 });
        const code = createReferralCode();
        assert.match(code, contractPattern);
        assert.match(code, codePattern);
      }),
      { numRuns: 10_000, seed: 404 },
    );
  } finally {
    crypto.randomBytes = originalRandomBytes;
    syncBuiltinESMExports();
  }
});

test('the registry enforces the format and member generation works with referrals off', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const { database } = fixture;
    await database.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
             VALUES ('referral.enabled', false, 'e4-04-test')`,
    });
    const memberId = await insertSubscriber(database, 'verified');
    const service = createReferralService(database);
    const generated = await service.generateCode(memberId);
    assert.match(generated, contractPattern);
    assert.match(generated, codePattern);
    assert.equal(await service.getReferralCode(memberId), generated);

    for (const ownerKind of ['member', 'partner']) {
      for (const code of [
        'ABCDE',
        'ABCDI2',
        'ABCDO2',
        'ABCD02',
        'ABCD12',
        'ABCDEFGHJKLMNPQRS',
      ]) {
        await assert.rejects(
          database.execute({
            text: `INSERT INTO referral_code (code, owner_kind, owner_id)
                   VALUES ($1, $2, $3)`,
            values: [code, ownerKind, randomUUID()],
          }),
          { code: '23514', constraint: 'referral_code_format' },
          `expected the format constraint to reject ${ownerKind} code ${code}`,
        );
      }
    }
    assert.deepEqual(
      await database.readOne({
        text: `SELECT convalidated FROM pg_constraint
               WHERE conname = 'referral_code_format' AND conrelid = 'referral_code'::regclass`,
      }),
      { convalidated: true },
    );
  } finally {
    await fixture.dispose();
  }
});

test('the forward migration gives legacy codes new values and preserves mirrors, owners and edges', async () => {
  const partnerId = randomUUID();
  const edgeId = randomUUID();
  const readRegistry = (database: DatabasePool) =>
    database.list<RegisteredCode>(
      {
        text: `SELECT code, owner_kind, owner_id, active, created_at
               FROM referral_code ORDER BY owner_kind, active DESC, owner_id`,
      },
      10,
    );
  const readEdge = (database: DatabasePool) =>
    database.readOne({
      text: 'SELECT * FROM referral_edge WHERE id = $1',
      values: [edgeId],
    });
  const before: {
    memberId?: string;
    registry?: readonly RegisteredCode[];
    edge?: Awaited<ReturnType<typeof readEdge>>;
  } = {};
  const fixture = await createDatabaseFixture(async (database) => {
    const memberId = await insertSubscriber(database, 'verified');
    const friendId = await insertSubscriber(database, 'pending');
    await database.execute({
      text: "UPDATE subscriber SET referral_code = 'old01' WHERE id = $1",
      values: [memberId],
    });
    await database.execute({
      text: `INSERT INTO referral_code (code, owner_kind, owner_id, active)
             VALUES ('RETIRED01', 'member', NULL, false),
                    ('PARTNER01', 'partner', $1, false),
                    ('REMANENT23', 'partner', $2, false)`,
      values: [partnerId, randomUUID()],
    });
    await database.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state)
             VALUES ($1, $2, $3, 'attributed')`,
      values: [edgeId, memberId, friendId],
    });
    before.memberId = memberId;
    before.registry = await readRegistry(database);
    before.edge = await readEdge(database);
  });
  try {
    const { database } = fixture;
    assert.ok(before.registry);
    assert.ok(before.edge);
    assert.ok(before.memberId);
    const updated = await readRegistry(database);
    assert.equal(updated.length, before.registry.length);
    assert.equal(new Set(updated.map((row) => row.code)).size, updated.length);
    for (const [i, row] of updated.entries()) {
      const previousRow: RegisteredCode = before.registry[i]!;
      const { code: previous, ...identity } = previousRow;
      const { code, ...actualIdentity } = row;
      assert.deepEqual(actualIdentity, identity);
      if (previous === 'REMANENT23') {
        assert.equal(code, previous);
      } else {
        assert.notEqual(code, previous);
        assert.match(code, codePattern);
      }
    }
    const service = createReferralService(database);
    const member = updated.find((row) => row.owner_id === before.memberId);
    assert.ok(member);
    assert.equal(await service.getReferralCode(before.memberId), member.code);
    assert.equal(await service.lookupCode('old01'), null);
    assert.deepEqual(await readEdge(database), before.edge);
    await assert.rejects(
      database.execute({
        text: "UPDATE referral_code SET code = 'CHANGED23' WHERE code = $1",
        values: [member.code],
      }),
      /immutable/u,
    );
  } finally {
    await fixture.dispose();
  }
});

for (const firstTable of ['referral_code', 'subscriber'] as const) {
  test(
    `the migration fails without waiting for an attribution write that starts with ${firstTable}`,
    { timeout: 30_000 },
    async (t) => {
      const edgeId = randomUUID();
      const fixture = await createDatabaseFixture(
        async (database) => {
          const referrerId = await insertSubscriber(database, 'verified');
          const referredId = await insertSubscriber(database, 'pending');
          const code = 'ABCDEFGHJKMN';
          const writer = await database.connect();
          const referrals = createReferralRepository(writer);
          try {
            await writer.execute({ text: 'BEGIN' });
            if (firstTable === 'referral_code') {
              assert.equal(
                await createReferralCodeRepository(writer).claimMemberCode(
                  code,
                  referrerId,
                ),
                true,
              );
            } else {
              assert.equal(
                await referrals.assignReferrer(referredId, referrerId),
                1,
              );
            }

            // Keep the first write open while the runner uses another connection.
            await assert.rejects(
              runMigrations(database, {
                applicationRolePassword,
                release: 'e4-04-concurrent-test',
              }),
              { code: '55P03' },
            );

            if (firstTable === 'referral_code') {
              assert.equal(
                await referrals.assignReferrer(referredId, referrerId),
                1,
              );
            }
            // For subscriber-first, this update writes the registry through the trigger.
            assert.equal(
              await referrals.assignReferralCode(referrerId, code),
              1,
            );
            assert.equal(
              await referrals.insertAttributedEdge(
                edgeId,
                referrerId,
                referredId,
                0,
                null,
              ),
              1,
            );
            await writer.execute({ text: 'COMMIT' });
            assert.equal(
              await writer.readOne({
                text: 'SELECT filename FROM migration_ledger WHERE filename = $1',
                values: [formatMigration],
              }),
              null,
            );
          } catch (error) {
            await writer.execute({ text: 'ROLLBACK' });
            throw error;
          } finally {
            writer.release();
          }
        },
        // A waiting migration must fail the test with 57014, even if it never deadlocks.
        { statement_timeout: 5_000, query_timeout: 10_000 },
      );
      t.after(() => fixture.dispose());

      // The fixture reruns the migration after the competing transaction commits.
      assert.deepEqual(
        await fixture.database.readOne({
          text: `SELECT ledger.filename, c.convalidated
                 FROM migration_ledger ledger
                 CROSS JOIN pg_constraint c
                 WHERE ledger.filename = $1
                   AND c.conname = 'referral_code_format'
                   AND c.conrelid = 'referral_code'::regclass`,
          values: [formatMigration],
        }),
        { filename: formatMigration, convalidated: true },
      );
      assert.deepEqual(
        await fixture.database.readOne({
          text: 'SELECT state FROM referral_edge WHERE id = $1',
          values: [edgeId],
        }),
        { state: 'attributed' },
      );
    },
  );
}

test(
  'the migration fails without waiting for referral confirmation holding a subscriber row lock',
  { timeout: 30_000 },
  async (t) => {
    const legacyCode = 'old01';
    let memberId: string | undefined;
    let formattedCode: string | undefined;
    const fixture = await createDatabaseFixture(
      async (database) => {
        memberId = await insertSubscriber(database, 'verified');
        await database.execute({
          text: 'UPDATE subscriber SET referral_code = $2 WHERE id = $1',
          values: [memberId, legacyCode],
        });

        const writer = await database.connect();
        const referrals = createReferralRepository(writer);
        const stopDeadline = new AbortController();
        let migration: ReturnType<typeof runMigrations> | undefined;
        try {
          await writer.execute({ text: 'BEGIN' });
          const locked = await referrals.lockSubscriber(memberId);
          assert.equal(locked?.referral_code, legacyCode);

          migration = runMigrations(database, {
            applicationRolePassword,
            release: 'e4-04-subscriber-row-lock-test',
          });
          // Let the writer proceed on timeout so a migration waiting on the row cannot stall the test.
          const finishedWithRowLocked = await Promise.race([
            migration.then(
              () => true,
              () => true,
            ),
            delay(1_000, false, { signal: stopDeadline.signal }),
          ]);
          if (finishedWithRowLocked) {
            await assert.rejects(migration, { code: '55P03' });
          }

          assert.equal(
            await writer.execute({
              text: 'UPDATE subscriber SET confirmed_referrals = 1 WHERE id = $1',
              values: [memberId],
            }),
            1,
          );
          await writer.execute({ text: 'COMMIT' });
          assert.ok(
            finishedWithRowLocked,
            'the migration waited on the locked subscriber row',
          );
          assert.equal(
            await writer.readOne({
              text: 'SELECT filename FROM migration_ledger WHERE filename = $1',
              values: [formatMigration],
            }),
            null,
          );
        } catch (error) {
          await writer.execute({ text: 'ROLLBACK' });
          throw error;
        } finally {
          stopDeadline.abort();
          writer.release();
          await migration?.catch(() => undefined);
        }
      },
      { statement_timeout: 5_000, query_timeout: 10_000 },
      async (database) => {
        // Right after the format migration, the concurrent write survived.
        assert.ok(memberId);
        const member = await database.readOne<{
          referral_code: string;
          confirmed_referrals: number;
        }>({
          text: 'SELECT referral_code, confirmed_referrals FROM subscriber WHERE id = $1',
          values: [memberId],
        });
        assert.ok(member);
        assert.equal(member.confirmed_referrals, 1);
        assert.match(member.referral_code, codePattern);
        formattedCode = member.referral_code;
        assert.deepEqual(
          await database.readOne({
            text: `SELECT ledger.filename, c.convalidated
                   FROM migration_ledger ledger
                   CROSS JOIN pg_constraint c
                   WHERE ledger.filename = $1
                     AND c.conname = 'referral_code_format'
                     AND c.conrelid = 'referral_code'::regclass`,
            values: [formatMigration],
          }),
          { filename: formatMigration, convalidated: true },
        );
      },
    );
    t.after(() => fixture.dispose());

    // After every migration, E4-02's one-time recount (items 41, 42 and 50)
    // finds no edge behind the hand-set count.
    assert.ok(memberId);
    assert.deepEqual(
      await fixture.database.readOne({
        text: 'SELECT referral_code, confirmed_referrals FROM subscriber WHERE id = $1',
        values: [memberId],
      }),
      { referral_code: formattedCode, confirmed_referrals: 0 },
    );
  },
);
