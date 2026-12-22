import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { POST as signupPost } from '../src/pages/api/signup.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { lockVerifiedAddress } from '../src/server/db/verified-address.ts';
import {
  createFraudService,
  duplicateIdentityEvidenceLimit,
  duplicateIdentityRuleVersion,
} from '../src/server/fraud/service.ts';
import {
  createSignupService,
  verificationSendWindowMs,
} from '../src/server/subscriber/signup.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';

test('concurrent verification of a shared address leaves one Steam owner and one pending member', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const now = new Date('2026-12-02T12:00:00Z');
    let submittedAt = new Date(now.getTime() - verificationSendWindowMs - 1);
    const address = 'shared@gmail.com';
    const tokens: string[] = [];
    const signup = createSignupService(fixture.applicationDatabase, {
      clock: () => submittedAt,
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      sendVerificationMail: async ({ verificationUrl }) => {
        const token = new URL(verificationUrl).searchParams.get('token');
        assert.ok(token);
        tokens.push(token);
      },
    });
    const members = [];
    for (const email of ['Shared@gmail.com', address]) {
      const member = await seedSteamMember(
        fixture.applicationDatabase,
        submittedAt,
      );
      assert.equal(
        (
          await signup({
            steamId64: member.steam_id64,
            email,
            verificationUrl: (token) =>
              `https://velskins.test/verify?token=${token}`,
          })
        ).kind,
        'created',
      );
      members.push(member);
      submittedAt = now;
    }
    assert.equal(tokens.length, 2);

    const complete = createVerificationCompletionService(
      fixture.applicationDatabase,
      {
        addressPepper: 'verification-race-fixture-pepper',
        clock: () => now,
      },
    );
    let outcomes: ReturnType<typeof complete>[] = [];
    let waiting = 0;
    await withTransaction(fixture.database, async (connection) => {
      await lockVerifiedAddress(connection, address);
      outcomes = tokens.map((token) => complete(token));
      // Observe both application transactions blocked on the same address lock
      // before releasing it, so a sequential runner cannot satisfy the test.
      for (let attempt = 0; attempt < 100 && waiting !== 2; attempt++) {
        const result = await fixture.database.readOne<{ waiting: number }>({
          text: `SELECT count(*)::int AS waiting FROM pg_locks
            WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
              AND locktype = 'advisory' AND NOT granted`,
        });
        waiting = result?.waiting ?? 0;
        if (waiting !== 2) await delay(10);
      }
    });
    const results = await Promise.all(outcomes);
    assert.equal(waiting, 2);
    assert.deepEqual(results.map(({ outcome }) => outcome).sort(), [
      'invalid',
      'verified',
    ]);
    const winner =
      members[results.findIndex(({ outcome }) => outcome === 'verified')]!;
    const loser =
      members[results.findIndex(({ outcome }) => outcome === 'invalid')]!;

    assert.deepEqual(
      await fixture.database.list(
        {
          text: `SELECT id, steam_id64, status, verified_at FROM subscriber
            WHERE email_normalised = $1 ORDER BY status DESC`,
          values: [address],
        },
        3,
      ),
      [
        {
          id: winner.id,
          steam_id64: winner.steam_id64,
          status: 'verified',
          verified_at: now,
        },
        {
          id: loser.id,
          steam_id64: loser.steam_id64,
          status: 'pending',
          verified_at: null,
        },
      ],
    );
    assert.equal(
      (await complete(tokens[members.indexOf(winner)]!)).outcome,
      'already',
    );
    assert.equal(
      (await complete(tokens[members.indexOf(loser)]!)).outcome,
      'invalid',
    );
    assert.deepEqual(
      await fixture.database.list(
        {
          text: `SELECT subscriber_id, kind, detail->>'reason' AS reason
          FROM fraud_flag WHERE kind = 'verified_address_conflict'`,
        },
        3,
      ),
      [
        {
          subscriber_id: loser.id,
          kind: 'verified_address_conflict',
          reason: 'verified_address_conflict',
        },
      ],
    );
    await assert.rejects(
      fixture.applicationDatabase.execute({
        text: "UPDATE subscriber SET status = 'verified', verified_at = $2 WHERE id = $1",
        values: [loser.id, now],
      }),
      { code: '23505', constraint: 'uq_subscriber_steam_verified_address' },
    );
  } finally {
    await fixture.dispose();
  }
});

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

interface DatabaseFixture {
  readonly applicationDatabase: DatabasePool;
  readonly applicationDatabaseUrl: string;
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e502_${randomUUID().replaceAll('-', '')}`;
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
    release: 'e5-02-test',
  });
  const applicationDatabase = createPool(applicationUrl.toString());

  return {
    applicationDatabase,
    applicationDatabaseUrl: applicationUrl.toString(),
    database,
    async dispose() {
      await applicationDatabase.close();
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

function signupRequest(email: string, csrf: string): Request {
  return new Request('http://velskins.test/api/signup', {
    body: new URLSearchParams({
      email,
      csrf,
      turnstile_token: 'duplicate-identity-route-token',
    }),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    method: 'POST',
  });
}

function signupRouteContext(
  request: Request,
  cookies: Awaited<ReturnType<typeof seedSteamSession>>['cookies'],
) {
  return { clientAddress: '203.0.113.82', request, cookies } as never;
}

async function insertSubscriber(
  database: DatabasePool,
  email: string,
): Promise<string> {
  const id = randomUUID();
  const domain = email.slice(email.lastIndexOf('@') + 1);
  await database.execute({
    text: `
      INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
      VALUES ($1, $2, $2, $3, 'pending')
    `,
    values: [id, email, domain],
  });
  return id;
}

test('a cross-domain normalised local-part match flags the new subscriber without rejecting or changing status', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const firstMatch = await insertSubscriber(
      fixture.database,
      'shared@first.example',
    );
    const secondMatch = await insertSubscriber(
      fixture.database,
      'shared@second.example',
    );
    await insertSubscriber(fixture.database, 'different@third.example');

    const fraud = createFraudService(fixture.applicationDatabase, {
      mxResolver: async () => [{}],
    });
    let duplicateIdentityChecks = 0;
    const signup = createSignupService(fixture.applicationDatabase, {
      flagDuplicateIdentity: (subscriberId) => {
        duplicateIdentityChecks += 1;
        return fraud.flagDuplicateIdentity(subscriberId);
      },
      raiseFraudFlag: (subscriberId, kind, detail) =>
        fraud.raise(subscriberId, kind, detail),
      screenEmailDomain: (domain) => fraud.screen({ domain }),
      sendVerificationMail: async () => undefined,
    });

    const member = await seedSteamMember(
      fixture.applicationDatabase,
      new Date('2026-12-01'),
    );
    const outcome = await signup({
      steamId64: member.steam_id64,
      email: 'SHARED+campaign@new.example',
      verificationUrl: (token) => `https://velskins.test/verify?token=${token}`,
    });

    assert.equal(outcome.kind, 'created');
    if (outcome.kind !== 'created') {
      assert.fail('The duplicate-identity signal must not reject signup.');
    }
    const row = await fixture.database.readOne<{
      readonly detail: {
        readonly local_part: string;
        readonly match_count: number;
        readonly matched_subscriber_ids: readonly string[];
        readonly rule: string;
        readonly rule_version: number;
      };
      readonly kind: string;
      readonly state: string;
      readonly status: string;
    }>({
      text: `
        SELECT f.kind, f.state, f.detail, s.status
        FROM fraud_flag f
        JOIN subscriber s ON s.id = f.subscriber_id
        WHERE f.subscriber_id = $1
          AND f.kind = 'duplicate_identity'
      `,
      values: [outcome.subscriber.id],
    });

    assert.equal(row?.kind, 'duplicate_identity');
    assert.equal(row?.state, 'open');
    assert.equal(row?.status, 'pending');
    assert.equal(row?.detail.rule, 'shared_local_part_across_domains');
    assert.equal(row?.detail.rule_version, duplicateIdentityRuleVersion);
    assert.equal(row?.detail.match_count, 2);
    assert.equal(row?.detail.local_part, 'shared');
    assert.deepEqual(
      [...(row?.detail.matched_subscriber_ids ?? [])].sort(),
      [firstMatch, secondMatch].sort(),
    );

    const repeat = await signup({
      steamId64: member.steam_id64,
      email: 'shared@new.example',
      verificationUrl: (token) => `https://velskins.test/verify?token=${token}`,
    });
    assert.equal(repeat.kind, 'existing');
    assert.equal(duplicateIdentityChecks, 1);
  } finally {
    await fixture.dispose();
  }
});

test('duplicate-identity evidence is bounded and reports the complete match count', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const newSubscriberId = await insertSubscriber(
      fixture.database,
      'bounded@new.example',
    );
    for (
      let index = 0;
      index < duplicateIdentityEvidenceLimit + 3;
      index += 1
    ) {
      await insertSubscriber(
        fixture.database,
        `bounded@domain-${index}.example`,
      );
    }

    const raised = await createFraudService(
      fixture.applicationDatabase,
    ).flagDuplicateIdentity(newSubscriberId);
    assert.equal(raised, true);

    const detail = await fixture.database.readOne<{
      readonly match_count: string;
      readonly matched_count: string;
    }>({
      text: `
        SELECT
          detail->>'match_count' AS match_count,
          jsonb_array_length(detail->'matched_subscriber_ids')::text AS matched_count
        FROM fraud_flag
        WHERE subscriber_id = $1 AND kind = 'duplicate_identity'
      `,
      values: [newSubscriberId],
    });
    assert.deepEqual(detail, {
      match_count: String(duplicateIdentityEvidenceLimit + 3),
      matched_count: String(duplicateIdentityEvidenceLimit),
    });
  } finally {
    await fixture.dispose();
  }
});

test('a unique local part does not raise duplicate_identity, and the functional lookup index exists', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(
      fixture.database,
      'different@same.example',
    );
    await insertSubscriber(fixture.database, 'shared@same.example');

    assert.equal(
      await createFraudService(
        fixture.applicationDatabase,
      ).flagDuplicateIdentity(subscriberId),
      false,
    );
    assert.equal(
      await fixture.database.readOne({
        text: `
          SELECT id FROM fraud_flag
          WHERE subscriber_id = $1 AND kind = 'duplicate_identity'
        `,
        values: [subscriberId],
      }),
      null,
    );

    const index = await fixture.database.readOne<{ readonly indexdef: string }>(
      {
        text: `
        SELECT indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'subscriber'
          AND indexname = 'idx_subscriber_email_normalised_local_part'
      `,
      },
    );
    assert.match(index?.indexdef ?? '', /split_part\(email_normalised, '@'/u);
  } finally {
    await fixture.dispose();
  }
});

test('a duplicate-identity signal failure cannot reject the signup', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const signup = createSignupService(fixture.applicationDatabase, {
      async flagDuplicateIdentity() {
        throw new Error('review metadata unavailable');
      },
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      sendVerificationMail: async () => undefined,
    });
    const member = await seedSteamMember(
      fixture.applicationDatabase,
      new Date('2026-12-01'),
    );
    const outcome = await signup({
      steamId64: member.steam_id64,
      email: 'accepted@failure.example',
      verificationUrl: () => 'https://velskins.test/verify',
    });

    assert.equal(outcome.kind, 'created');
    assert.deepEqual(
      await fixture.database.readOne<{ readonly status: string }>({
        text: 'SELECT status FROM subscriber WHERE id = $1',
        values: [outcome.kind === 'created' ? outcome.subscriber.id : ''],
      }),
      { status: 'pending' },
    );
  } finally {
    await fixture.dispose();
  }
});

test('the default POST wiring flags a cross-domain duplicate identity on the new subscriber', async () => {
  const fixture = await createDatabaseFixture();
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  const localPart = `default-route-${randomUUID().replaceAll('-', '')}`;
  const email = `${localPart}@gmail.com`;

  process.env.ADMIN_CREDENTIAL = 'duplicate-identity-admin-credential-32';
  process.env.ADMIN_TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  process.env.DATABASE_URL = fixture.applicationDatabaseUrl;
  process.env.IP_PREFIX_PEPPER = 'duplicate-identity-route-pepper';
  process.env.REFERRAL_SIGNING_SECRET =
    'duplicate-identity-route-referral-secret';
  process.env.TURNSTILE_SECRET_KEY = 'duplicate-identity-route-secret';
  process.env.RESEND_API_KEY = 'duplicate-identity-route-resend-key';
  process.env.RESEND_DKIM_EXPECTED_VALUE = 'p=test-public-key';
  process.env.RESEND_KEY_MODE = 'test';
  process.env.RESEND_RSEND_CNAME_EXPECTED_TARGET = 'rsend-euw1.forge.rmta.net';
  process.env.RESEND_SEND_CNAME_EXPECTED_TARGET = 'send.forge.rmta.net';
  process.env.RESEND_SENDING_DOMAIN = 'send.valstara.com';

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.includes('challenges.cloudflare.com')) {
      return Response.json({ success: true });
    }
    if (url === 'https://api.resend.com/emails') {
      return new Response(null, { status: 200 });
    }
    throw new Error(`Unexpected provider request: ${url}`);
  }) as typeof globalThis.fetch;

  try {
    await insertSubscriber(fixture.database, `${localPart}@existing.example`);
    await fixture.database.execute({
      text: "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('signup.enabled', true, 'test')",
    });
    const member = await seedSteamMember(
      fixture.applicationDatabase,
      new Date('2026-12-01'),
    );
    const session = await seedSteamSession(
      fixture.applicationDatabase,
      member.steam_id64,
    );
    const response = await signupPost(
      signupRouteContext(signupRequest(email, session.csrf), session.cookies),
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'pending');

    const subscriber = await fixture.database.readOne<{
      readonly id: string;
      readonly status: string;
    }>({
      text: `
        SELECT id, status
        FROM subscriber
        WHERE email_normalised = $1
      `,
      values: [email],
    });
    assert.ok(subscriber, 'the default route must create the new subscriber');

    const flag = await fixture.database.readOne<{
      readonly kind: string;
      readonly state: string;
    }>({
      text: `
        SELECT kind, state
        FROM fraud_flag
        WHERE subscriber_id = $1
          AND kind = 'duplicate_identity'
      `,
      values: [subscriber.id],
    });
    assert.deepEqual(flag, { kind: 'duplicate_identity', state: 'open' });
    assert.equal(subscriber.status, 'pending');
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of [
      'ADMIN_CREDENTIAL',
      'ADMIN_TOTP_SECRET',
      'DATABASE_URL',
      'IP_PREFIX_PEPPER',
      'REFERRAL_SIGNING_SECRET',
      'TURNSTILE_SECRET_KEY',
      'RESEND_API_KEY',
      'RESEND_DKIM_EXPECTED_VALUE',
      'RESEND_KEY_MODE',
      'RESEND_RSEND_CNAME_EXPECTED_TARGET',
      'RESEND_SEND_CNAME_EXPECTED_TARGET',
      'RESEND_SENDING_DOMAIN',
    ]) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
    await fixture.dispose();
  }
});

function assertFlagPathsDoNotWriteSubscriberStatus(
  sources: readonly { readonly contents: string; readonly path: string }[],
): void {
  const statusWrite = /UPDATE\s+subscriber\s+SET[\s\S]{0,300}\bstatus\s*=/iu;
  for (const source of sources) {
    if (
      /createFraudFlagRepository|flagDuplicateIdentity/u.test(source.contents)
    ) {
      assert.doesNotMatch(
        source.contents,
        statusWrite,
        `${source.path} must not change subscriber.status from a flag path`,
      );
    }
  }
}

test('no fraud-signal write path changes subscriber.status', () => {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const sourceRoot = join(repositoryRoot, 'src');
  const sources: { contents: string; path: string }[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile() && ['.sql', '.ts'].includes(extname(path))) {
        sources.push({
          contents: readFileSync(path, 'utf8'),
          path: relative(repositoryRoot, path),
        });
      }
    }
  };
  visit(sourceRoot);
  assertFlagPathsDoNotWriteSubscriberStatus(sources);

  assert.throws(
    () =>
      assertFlagPathsDoNotWriteSubscriberStatus([
        {
          contents:
            "createFraudFlagRepository(database); UPDATE subscriber SET status = 'disqualified';",
          path: 'src/server/fraud/mutant.ts',
        },
      ]),
    /must not change subscriber\.status/u,
  );
});
