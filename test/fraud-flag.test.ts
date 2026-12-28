import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { createFraudFlagRepository } from '../src/server/db/fraud-flag.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import {
  createFraudService,
  flagLinkedIpRange,
} from '../src/server/fraud/service.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

async function withDatabase(
  operation: (
    database: DatabasePool,
    applicationDatabase: DatabasePool,
  ) => Promise<void>,
): Promise<void> {
  const databaseName = `velskins_e303flag_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'velskins_app';
  applicationUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  let applicationDatabase: DatabasePool | undefined;

  try {
    await runMigrations(database, {
      applicationRolePassword,
      release: 'e3-03-flag-test',
    });
    applicationDatabase = createPool(applicationUrl.toString());
    await operation(database, applicationDatabase);
  } finally {
    await applicationDatabase?.close();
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
  }
}

async function insertPendingSubscriber(
  database: DatabasePool,
): Promise<string> {
  const id = randomUUID();
  await database.execute({
    text: `
      INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
      VALUES ($1, $2, $2, 'example.test', 'pending')
    `,
    values: [id, `${id}@example.test`],
  });
  return id;
}

interface FlagRow {
  readonly kind: string;
  readonly state: string;
  readonly detail: Record<string, unknown>;
}

async function openFlags(
  database: DatabasePool,
  subscriberId: string,
): Promise<readonly FlagRow[]> {
  return database.list<FlagRow>(
    {
      text: 'SELECT kind, state, detail FROM fraud_flag WHERE subscriber_id = $1',
      values: [subscriberId],
    },
    10,
  );
}

test('migration 0005 lets a challenge_timeout flag be written, and the detail carries no personal data', async () => {
  await withDatabase(async (database, applicationDatabase) => {
    const subscriberId = await insertPendingSubscriber(database);
    const written = await createFraudFlagRepository(
      applicationDatabase,
    ).insertChallengeTimeoutFlag({ id: randomUUID(), subscriberId });

    assert.equal(written, 1);
    const flags = await openFlags(database, subscriberId);
    assert.equal(flags.length, 1);
    assert.equal(flags[0]?.kind, 'challenge_timeout');
    assert.equal(flags[0]?.state, 'open');
    assert.deepEqual(flags[0]?.detail, {
      reason: 'turnstile_unavailable',
    });
  });
});

test('a second timeout for the same subscriber does not open a second flag', async () => {
  await withDatabase(async (database, applicationDatabase) => {
    const repository = createFraudFlagRepository(applicationDatabase);
    const subscriberId = await insertPendingSubscriber(database);

    const first = await repository.insertChallengeTimeoutFlag({
      id: randomUUID(),
      subscriberId,
    });
    const second = await repository.insertChallengeTimeoutFlag({
      id: randomUUID(),
      subscriberId,
    });

    assert.equal(first, 1);
    assert.equal(second, 0);
    assert.equal((await openFlags(database, subscriberId)).length, 1);
  });
});

test('the kind CHECK still constrains — an unknown kind is rejected at the database level', async () => {
  await withDatabase(async (database, applicationDatabase) => {
    const subscriberId = await insertPendingSubscriber(database);
    await assert.rejects(
      applicationDatabase.execute({
        text: `
          INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
          VALUES ($1, $2, 'not_a_real_kind', '{}'::jsonb, 'open')
        `,
        values: [randomUUID(), subscriberId],
      }),
      /fraud_flag_kind_check|violates check constraint/,
    );
  });
});

// E8-02: the linked-IP-range flag on a referred member (D-245 item 1).

const sharedHash = Buffer.alloc(32, 0x5a);

async function insertLinkedPair(
  database: DatabasePool,
  hashes: {
    readonly referrer?: Buffer | null;
    readonly referred?: Buffer | null;
  } = {},
): Promise<{ readonly referrerId: string; readonly referredId: string }> {
  const referrerId = await insertPendingSubscriber(database);
  const referredId = await insertPendingSubscriber(database);
  for (const [id, hash] of [
    [referrerId, hashes.referrer === undefined ? sharedHash : hashes.referrer],
    [referredId, hashes.referred === undefined ? sharedHash : hashes.referred],
  ] as const) {
    await database.execute({
      text: 'UPDATE subscriber SET signup_ip_prefix_hash = $2 WHERE id = $1',
      values: [id, hash],
    });
  }
  await database.execute({
    text: `
      INSERT INTO referral_edge (id, referrer_id, referred_id, state)
      VALUES ($1, $2, $3, 'attributed')
    `,
    values: [randomUUID(), referrerId, referredId],
  });
  return { referredId, referrerId };
}

async function linkedFlags(
  database: DatabasePool,
  subscriberId: string,
): Promise<readonly FlagRow[]> {
  return (await openFlags(database, subscriberId)).filter(
    (flag) => flag.kind === 'linked_ip_range',
  );
}

test('migration 0093 admits linked_ip_range with a UUID-only detail and keeps one flag per referred member', async () => {
  await withDatabase(async (database, applicationDatabase) => {
    const repository = createFraudFlagRepository(applicationDatabase);
    const referrerId = await insertPendingSubscriber(database);
    const subscriberId = await insertPendingSubscriber(database);

    const insert = () =>
      repository.insertLinkedIpRangeFlag({
        id: randomUUID(),
        referrerSubscriberId: referrerId,
        ruleVersion: 1,
        subscriberId,
      });
    assert.equal(await insert(), 1);
    assert.equal(await insert(), 0);

    const flags = await openFlags(database, subscriberId);
    assert.equal(flags.length, 1);
    assert.equal(flags[0]?.kind, 'linked_ip_range');
    assert.equal(flags[0]?.state, 'open');
    // Exactly the rule, its version and the referrer's UUID: no hash, IP,
    // SteamID64 or device key.
    assert.deepEqual(flags[0]?.detail, {
      referrer_subscriber_id: referrerId,
      rule: 'linked_ip_range',
      rule_version: 1,
    });

    // One per referred member whatever its review state: a reviewed flag
    // still holds the unique index.
    await database.execute({
      text: `UPDATE fraud_flag SET state = 'dismissed', reviewed_by = 'admin:test',
               reviewed_at = CURRENT_TIMESTAMP WHERE subscriber_id = $1`,
      values: [subscriberId],
    });
    assert.equal(await insert(), 0);
    assert.equal((await openFlags(database, subscriberId)).length, 1);

    const index = await database.readOne<{ readonly definition: string }>({
      text: `SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index
             WHERE indexrelid = 'uq_fraud_flag_linked_ip_range'::regclass`,
    });
    assert.match(
      index?.definition ?? '',
      /^CREATE UNIQUE INDEX uq_fraud_flag_linked_ip_range ON public\.fraud_flag USING btree \(subscriber_id\) WHERE \(kind = 'linked_ip_range'::text\)$/u,
    );
  });
});

test('a referrer and a referred member with the same IP-prefix hash raise exactly one flag on the referred member', async () => {
  await withDatabase(async (database, applicationDatabase) => {
    const { referredId, referrerId } = await insertLinkedPair(database);

    assert.equal(
      await withTransaction(applicationDatabase, (connection) =>
        flagLinkedIpRange(referredId, connection),
      ),
      true,
    );
    assert.equal(
      await withTransaction(applicationDatabase, (connection) =>
        flagLinkedIpRange(referredId, connection),
      ),
      false,
    );
    assert.deepEqual(await linkedFlags(database, referredId), [
      {
        detail: {
          referrer_subscriber_id: referrerId,
          rule: 'linked_ip_range',
          rule_version: 1,
        },
        kind: 'linked_ip_range',
        state: 'open',
      },
    ]);
    assert.deepEqual(await openFlags(database, referrerId), []);

    // The fraud service exposes the same check.
    const service = createFraudService(applicationDatabase);
    assert.equal(
      await withTransaction(applicationDatabase, (connection) =>
        service.flagLinkedIpRange(referredId, connection),
      ),
      false,
    );
  });
});

test('two checks for one pair at the same time raise exactly one flag under real concurrency', async () => {
  await withDatabase(async (database, applicationDatabase) => {
    const { referredId } = await insertLinkedPair(database);

    // Deterministic interleaving: the first transaction writes and holds its
    // row uncommitted while the second checks; the second waits on the unique
    // index and writes nothing once the first commits.
    const first = await applicationDatabase.connect();
    const second = await applicationDatabase.connect();
    try {
      await first.execute({ text: 'BEGIN' });
      await second.execute({ text: 'BEGIN' });
      assert.equal(await flagLinkedIpRange(referredId, first), true);
      const pending = flagLinkedIpRange(referredId, second);
      const raced = await Promise.race([
        pending.then(() => 'finished' as const),
        new Promise<'waiting'>((resolve) =>
          setTimeout(() => resolve('waiting'), 200),
        ),
      ]);
      assert.equal(raced, 'waiting', 'the second check must wait on the first');
      await first.execute({ text: 'COMMIT' });
      assert.equal(await pending, false);
      await second.execute({ text: 'COMMIT' });
    } finally {
      first.release();
      second.release();
    }
    assert.equal((await linkedFlags(database, referredId)).length, 1);

    // A burst of parallel transactions on a fresh pair.
    const burst = await insertLinkedPair(database);
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        withTransaction(applicationDatabase, (connection) =>
          flagLinkedIpRange(burst.referredId, connection),
        ),
      ),
    );
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal((await linkedFlags(database, burst.referredId)).length, 1);
  });
});

test('different or missing IP-prefix hashes, or no referral edge, raise no linked-IP-range flag', async () => {
  await withDatabase(async (database, applicationDatabase) => {
    const cases = [
      { referred: Buffer.alloc(32, 0x01), referrer: Buffer.alloc(32, 0x02) },
      { referred: null, referrer: sharedHash },
      { referred: sharedHash, referrer: null },
      { referred: null, referrer: null },
    ];
    for (const hashes of cases) {
      const { referredId, referrerId } = await insertLinkedPair(
        database,
        hashes,
      );
      assert.equal(
        await withTransaction(applicationDatabase, (connection) =>
          flagLinkedIpRange(referredId, connection),
        ),
        false,
      );
      assert.deepEqual(await openFlags(database, referredId), []);
      assert.deepEqual(await openFlags(database, referrerId), []);
    }

    // Same hash, but no edge between them: nothing to compare.
    const lone = await insertPendingSubscriber(database);
    await database.execute({
      text: 'UPDATE subscriber SET signup_ip_prefix_hash = $2 WHERE id = $1',
      values: [lone, sharedHash],
    });
    assert.equal(
      await withTransaction(applicationDatabase, (connection) =>
        flagLinkedIpRange(lone, connection),
      ),
      false,
    );
    assert.deepEqual(await openFlags(database, lone), []);
  });
});

test('the fraud signals read, store and set no device identifier and no cookie', () => {
  const directory = new URL('../src/server/fraud/', import.meta.url);
  const sources = readdirSync(directory)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => ({
      name,
      contents: readFileSync(new URL(name, directory), 'utf8'),
    }));
  assert.ok(sources.some(({ name }) => name === 'service.ts'));
  for (const { contents, name } of sources) {
    assert.doesNotMatch(
      contents,
      /\b(?:cookies?|set-cookie|user-?agent|fingerprint\w*|device_?(?:id|key)|deviceId|localStorage|sessionStorage)\b/iu,
      `${name} must not read or set a device identifier or cookie`,
    );
  }
  const migration = readFileSync(
    new URL(
      '../src/server/db/migrations/0093-fraud-flag-linked-ip-range.sql',
      import.meta.url,
    ),
    'utf8',
  );
  assert.doesNotMatch(migration, /ADD COLUMN|CREATE TABLE/iu);
});
