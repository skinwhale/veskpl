import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSignupRoute, hashIpPrefix } from '../src/pages/api/signup.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createIpPrefixRetentionJob } from '../src/server/fraud/retention.ts';
import {
  createMaintenanceFailureReporter,
  createVerificationMaintenanceScheduler,
} from '../src/server/subscriber/maintenance.ts';
import type {
  SignupInput,
  SignupOutcome,
} from '../src/server/subscriber/signup.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';
import {
  signedInMember,
  signupFixtureSession,
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

function request(): Request {
  return new Request('http://velskins.test/api/signup', {
    body: new URLSearchParams({
      email: 'person@example.test',
      turnstile_token: 'valid-token',
      csrf: signupFixtureSession.csrf,
    }),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    method: 'POST',
  });
}

test('E5-03 truncates an IP prefix before hashing it', () => {
  const pepper = 'ip-velocity-test-pepper';
  const hash = hashIpPrefix('198.51.100.42', pepper);

  assert.deepEqual(
    hash,
    createHmac('sha256', pepper).update('198.51.100.0/24').digest(),
  );
  assert.notDeepEqual(
    hash,
    createHmac('sha256', pepper).update('198.51.100.42').digest(),
  );
  assert.equal(
    hashIpPrefix('2001:db8:1234:5678:aaaa:bbbb:cccc:dddd', pepper)?.toString(
      'hex',
    ),
    hashIpPrefix('2001:db8:1234:5678:1111:2222:3333:4444', pepper)?.toString(
      'hex',
    ),
  );
});

test('E5-03 keeps a full address out of downstream outputs and logs', async () => {
  const fullAddress = '198.51.100.42';
  const rateLimitKeys: string[] = [];
  const signupInputs: SignupInput[] = [];
  const logLines: string[] = [];
  const consoleMethods = ['debug', 'error', 'info', 'log', 'warn'] as const;
  const originalConsole = consoleMethods.map((method) => console[method]);

  for (const method of consoleMethods) {
    console[method] = (...values: unknown[]) => {
      logLines.push(values.map(String).join(' '));
    };
  }

  try {
    const route = createSignupRoute({
      consumeIpRateLimit: async (prefixHash) => {
        rateLimitKeys.push(prefixHash);
        return 'ok';
      },
      flagChallengeTimeout: async () => undefined,
      ipPrefixPepper: 'ip-velocity-test-pepper',
      isSignupEnabled: async () => true,
      monotonicClock: () => 500,
      resolveSession: async () => signupFixtureSession,
      findMember: async () => signedInMember,
      signup: async (input): Promise<SignupOutcome> => {
        signupInputs.push(input);
        return {
          kind: 'created',
          subscriber: {
            ...signedInMember,
            status: 'pending',
            email: 'person@example.test',
          },
        };
      },
      sleep: async () => undefined,
      verifyTurnstile: async () => 'verified',
    });
    const response = await route({
      clientAddress: fullAddress,
      request: request(),
    } as never);
    const outputs = JSON.stringify({
      body: await response.json(),
      rateLimitKeys,
      signupInputs: signupInputs.map((input) => ({
        signupIpPrefixHash: input.signupIpPrefixHash?.toString('hex'),
      })),
    });

    assert.equal(response.status, 200);
    assert.doesNotMatch(
      outputs,
      new RegExp(fullAddress.replaceAll('.', '\\.'), 'u'),
    );
    assert.ok(logLines.every((line) => !line.includes(fullAddress)));
    assert.equal(
      rateLimitKeys[0],
      hashIpPrefix(fullAddress, 'ip-velocity-test-pepper')?.toString('hex'),
    );
  } finally {
    for (const [index, method] of consoleMethods.entries()) {
      console[method] = originalConsole[index] as typeof console.log;
    }
  }

  const routeSource = readFileSync(
    new URL('../src/pages/api/signup.ts', import.meta.url),
    'utf8',
  );
  const fraudServiceSource = readFileSync(
    new URL('../src/server/fraud/service.ts', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(routeSource, /getFraudService\(\)\.hashIpPrefix/u);
  assert.doesNotMatch(fraudServiceSource, /\b(?:clientAddress|ipAddress)\b/u);
});

test('E5-03 purges only hashes past 90 days and honours the batch limit', async () => {
  const databaseName = `velskins_ip_velocity_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(ownerUrl);
  applicationUrl.username = 'velskins_app';
  applicationUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());

  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const owner = createPool(ownerUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword,
    release: 'qa-ip-velocity-retention-test',
  });
  const application = createPool(applicationUrl.toString());
  const now = new Date('2026-09-15T12:00:00.000Z');

  try {
    const expiredAt = new Date(now.getTime() - (90 * 24 + 1) * 60 * 60 * 1_000);
    const retainedAt = new Date(
      now.getTime() - (90 * 24 - 1) * 60 * 60 * 1_000,
    );
    await owner.execute({
      text: `
        INSERT INTO subscriber (
          id, email, email_normalised, email_domain, status,
          signup_ip_prefix_hash, created_at
        )
        VALUES
          ($1, 'expired-a@example.test', 'expired-a@example.test', 'example.test', 'pending', decode('aa', 'hex'), $4),
          ($2, 'expired-b@example.test', 'expired-b@example.test', 'example.test', 'pending', decode('bb', 'hex'), $4),
          ($3, 'retained@example.test', 'retained@example.test', 'example.test', 'pending', decode('cc', 'hex'), $5)
      `,
      values: [randomUUID(), randomUUID(), randomUUID(), expiredAt, retainedAt],
    });

    const job = createIpPrefixRetentionJob(application, { clock: () => now });
    assert.equal(await job.run(1), 1);
    assert.equal(await job.run(1), 1);
    assert.equal(await job.run(1), 0);
    await assert.rejects(job.run(0), /must be positive/u);

    const rows = await owner.list<{
      readonly email: string;
      readonly prefix_hash: string | null;
    }>(
      {
        text: `
          SELECT email, encode(signup_ip_prefix_hash, 'hex') AS prefix_hash
          FROM subscriber
          ORDER BY email
        `,
      },
      10,
    );
    assert.deepEqual(rows, [
      { email: 'expired-a@example.test', prefix_hash: null },
      { email: 'expired-b@example.test', prefix_hash: null },
      { email: 'retained@example.test', prefix_hash: 'cc' },
    ]);
  } finally {
    await application.close();
    await owner.close();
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
});

test('E5-03 raises a P1 compliance alert when the IP-prefix purge fails', async () => {
  const occurredAt = new Date('2026-09-15T12:00:00.000Z');
  const alerts: unknown[] = [];
  const reportFailure = createMaintenanceFailureReporter(
    {
      async send(alert) {
        alerts.push(alert);
      },
    },
    { clock: () => occurredAt },
  );
  const scheduler = createVerificationMaintenanceScheduler(
    {
      expiry: { async run() {} },
      ipPrefixRetention: {
        async run() {
          throw new Error('database unavailable');
        },
      },
      rateLimitRetention: { async run() {} },
      referralCounterRepair: { async run() {} },
      reminder: { async run() {} },
      strandedReferral: { async run() {} },
      verificationRate: { async run() {} },
      verificationTokenRetention: { async run() {} },
    },
    { clock: () => occurredAt, reportFailure },
  );

  await scheduler.runCycle();

  assert.deepEqual(alerts, [
    {
      detail: { job: 'ip_prefix_retention' },
      event: 'verification_maintenance_failed',
      occurredAt,
      severity: 'P1',
    },
  ]);
});

test('E8-02 a fresh verification compares the stored prefix hashes in its own transaction and raises one linked-IP-range flag', async (t) => {
  const db = await migratedDatabase('e8-02-linked-ip-range');
  t.after(() => db.dispose());
  const now = new Date('2026-12-28T12:00:00.000Z');
  const shared = createHmac('sha256', 'e8-02-pepper')
    .update('198.51.100.0/24')
    .digest();
  const other = createHmac('sha256', 'e8-02-pepper')
    .update('203.0.113.0/24')
    .digest();
  const setHash = (id: string, hash: Buffer | null) =>
    db.owner.execute({
      text: 'UPDATE subscriber SET signup_ip_prefix_hash = $2 WHERE id = $1',
      values: [id, hash],
    });
  const referrer = await submitMemberEmail(db.app, now);
  await verifyFixtureMember(db.app, now, referrer.token);
  await setHash(referrer.id, shared);
  const referred = async (hash: Buffer | null) => {
    const member = await submitMemberEmail(db.app, now);
    await setHash(member.id, hash);
    await db.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state)
             VALUES ($1, $2, $3, 'attributed')`,
      values: [randomUUID(), referrer.id, member.id],
    });
    return member;
  };
  const flags = (subscriberId: string) =>
    db.owner.list<{
      readonly kind: string;
      readonly detail: Record<string, unknown>;
    }>(
      {
        text: 'SELECT kind, detail FROM fraud_flag WHERE subscriber_id = $1',
        values: [subscriberId],
      },
      10,
    );
  const quietProducers = {
    welcome: async () => false,
    receipt: async () => false,
  };
  const complete = createVerificationCompletionService(db.app, {
    clock: () => now,
    emailProducers: quietProducers,
  });

  // A matching pair: one flag on the referred member, none on the referrer,
  // and a replay raises nothing new.
  const matching = await referred(shared);
  assert.equal((await complete(matching.token)).outcome, 'verified');
  assert.deepEqual(await flags(matching.id), [
    {
      detail: {
        referrer_subscriber_id: referrer.id,
        rule: 'linked_ip_range',
        rule_version: 1,
      },
      kind: 'linked_ip_range',
    },
  ]);
  assert.equal((await complete(matching.token)).outcome, 'already');
  assert.equal((await flags(matching.id)).length, 1);
  assert.deepEqual(await flags(referrer.id), []);

  // Differing and missing hashes raise none; the check runs on a fresh
  // completion only, so a replay after the hashes come to match stays quiet.
  const differing = await referred(other);
  const missing = await referred(null);
  for (const member of [differing, missing]) {
    assert.equal((await complete(member.token)).outcome, 'verified');
    assert.deepEqual(await flags(member.id), []);
  }
  await setHash(differing.id, shared);
  assert.equal((await complete(differing.token)).outcome, 'already');
  assert.deepEqual(await flags(differing.id), []);

  // A failure later in the same completion rolls the flag back with it.
  const rolledBack = await referred(shared);
  const failing = createVerificationCompletionService(db.app, {
    clock: () => now,
    emailProducers: {
      ...quietProducers,
      welcome: async () => {
        throw new Error('welcome queue unavailable');
      },
    },
  });
  await assert.rejects(failing(rolledBack.token), /welcome queue unavailable/u);
  assert.deepEqual(await flags(rolledBack.id), []);
  assert.deepEqual(
    await db.owner.readOne({
      text: 'SELECT status FROM subscriber WHERE id = $1',
      values: [rolledBack.id],
    }),
    { status: 'pending' },
  );
  assert.equal((await complete(rolledBack.token)).outcome, 'verified');
  assert.equal((await flags(rolledBack.id)).length, 1);
});
