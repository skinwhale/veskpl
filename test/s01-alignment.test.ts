import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';

import { createMarketingRoute } from '../src/pages/api/me/marketing.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { signupCopy } from '../src/copy/join.ts';
import { securityCopy } from '../src/copy/security.ts';
import { fixtureSteamId } from './helpers/member-session-fixture.ts';
import {
  seedSteamMember,
  seedSteamSession,
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import { newSessionToken } from '../src/server/session/token.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import {
  createMarketingService,
  hasMarketingMember,
  marketingIpLimit,
} from '../src/server/subscriber/marketing.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';

const baseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const migrationDirectory = fileURLToPath(
  new URL('../src/server/db/migrations/', import.meta.url),
);
const signupTime = new Date('2026-09-25T10:00:00.000Z');
const verificationTime = new Date('2026-09-25T10:05:00.000Z');
const tokenIds = new Map<string, string>();

function tokenValue(label: string): string {
  const digest = createHash('sha256').update(label).digest('hex');
  const id = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`;
  const token = deriveEmailToken(id, process.env.EMAIL_TOKEN_SECRET!);
  tokenIds.set(token, id);
  return token;
}

async function fixture(migrate = true) {
  const name = `velskins_s01_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(baseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  if (migrate)
    await runMigrations(owner, {
      applicationRolePassword: appPassword,
      release: 's01-test',
    });
  const app = createPool(appUrl.toString());
  return {
    owner,
    app,
    async dispose() {
      await app.close();
      await owner.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [name],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${name}"` });
      await admin.close();
    },
  };
}

async function subscriberRow(database: DatabasePool, id: string) {
  return database.readOne<{
    marketing_consent_at: Date | null;
    marketing_consent_source: string | null;
    marketing_consent_version: string | null;
    marketing_opt_in_pending: boolean;
    marketing_opt_in_pending_version: string | null;
    referral_code: string | null;
    status: string;
  }>({
    text: `SELECT marketing_consent_at, marketing_consent_source,
      marketing_consent_version, marketing_opt_in_pending,
      marketing_opt_in_pending_version, referral_code, status
      FROM subscriber WHERE id = $1`,
    values: [id],
  });
}

async function seedVerified(database: DatabasePool, label: string) {
  const id = randomUUID();
  const email = `${label}@example.test`;
  await database.execute({
    text: `INSERT INTO subscriber (id, email, email_normalised, email_domain,
      status, verified_at, referral_code)
      VALUES ($1, $2, $2, 'example.test', 'verified', $3, $4)`,
    values: [
      id,
      email,
      signupTime,
      `CXDE${id.slice(0, 8).toUpperCase().replaceAll('0', 'G').replaceAll('1', 'H')}`,
    ],
  });
  return id;
}

async function verifiedSteamMember(database: DatabasePool, label: string) {
  const member = await submitMemberEmail(database, signupTime, {
    email: `${label}@example.test`,
  });
  await verifyFixtureMember(database, verificationTime, member.token);
  return member;
}

function routeContext(
  cookie: { name: string; value: string } | undefined,
  marketing: string,
  csrf = '',
) {
  const request = new Request('https://velskins.example/api/me/marketing', {
    method: 'POST',
    body: new URLSearchParams({ csrf, marketing }),
  });
  return {
    request,
    cookies: { get: () => cookie },
    clientAddress: '203.0.113.50',
  } as never;
}

function marketingRoute(
  database: DatabasePool,
  service: ReturnType<typeof createMarketingService>,
  ipPrefixPepper: string,
) {
  return createMarketingRoute({
    resolveSession: (cookies, touch) =>
      resolvePageSession(cookies, touch, database),
    hasMember: (steamId64) => hasMarketingMember(database, steamId64),
    change: service.change,
    ipPrefixPepper,
  });
}

test('S-01 migration removes location and AMOE and enforces both consent checks', async () => {
  const f = await fixture();
  try {
    const columns = await f.owner.list<{
      table_name: string;
      column_name: string;
    }>(
      {
        text: `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_name IN ('subscriber', 'giveaway_entry') ORDER BY table_name, column_name`,
      },
      100,
    );
    const names = new Set(
      columns.map((row) => `${row.table_name}.${row.column_name}`),
    );
    for (const name of [
      'subscriber.country',
      'subscriber.country_detected',
      'subscriber.region',
      'subscriber.giveaway_eligible',
      'giveaway_entry.jurisdiction',
    ]) {
      assert.equal(names.has(name), false, name);
    }
    for (const name of [
      'marketing_consent_at',
      'marketing_consent_version',
      'marketing_consent_source',
      'marketing_opt_in_pending',
      'marketing_opt_in_pending_version',
    ]) {
      assert.equal(names.has(`subscriber.${name}`), true, name);
    }
    const id = await seedVerified(f.owner, 'migration');
    await assert.rejects(
      f.owner.execute({
        text: `UPDATE subscriber SET marketing_opt_in_pending = true WHERE id = $1`,
        values: [id],
      }),
      { code: '23514' },
    );
    await assert.rejects(
      f.owner.execute({
        text: `UPDATE subscriber SET marketing_opt_in_pending_version = 'v1' WHERE id = $1`,
        values: [id],
      }),
      { code: '23514' },
    );
    await assert.rejects(
      f.owner.execute({
        text: `UPDATE subscriber SET marketing_consent_at = $2 WHERE id = $1`,
        values: [id, signupTime],
      }),
      { code: '23514' },
    );
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO giveaway_entry (id, subscriber_id, method, entries, rules_version, rules_sha256)
        VALUES ($1, $2, 'amoe', 1, 'v1', decode(repeat('ab', 32), 'hex'))`,
        values: [randomUUID(), id],
      }),
      { code: '23514' },
    );
    assert.equal(
      (
        await f.owner.readOne<{ count: string }>({
          text: `SELECT count(*)::text AS count FROM migration_ledger WHERE filename LIKE '0023-%'`,
        })
      )?.count,
      '1',
    );
  } finally {
    await f.dispose();
  }
});

test('S-01 migration refuses a nonempty entry ledger without changing its schema or ledger', async () => {
  const f = await fixture(false);
  const directory = await mkdtemp(join(tmpdir(), 'velskins-s01-migrations-'));
  try {
    for (const filename of await readdir(migrationDirectory)) {
      if (/^\d{4}-.*\.sql$/u.test(filename) && filename < '0023-') {
        await cp(join(migrationDirectory, filename), join(directory, filename));
      }
    }
    await runMigrations(f.owner, {
      applicationRolePassword: appPassword,
      directory,
      release: 'before-s01',
    });
    const subscriberId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
        VALUES ($1, 'before@example.test', 'before@example.test', 'example.test', 'verified')`,
      values: [subscriberId],
    });
    await f.owner.execute({
      text: `INSERT INTO giveaway_entry (id, subscriber_id, method, entries, jurisdiction, rules_version)
        VALUES ($1, $2, 'base', 1, 'GB', 'old')`,
      values: [randomUUID(), subscriberId],
    });
    await assert.rejects(
      runMigrations(f.owner, {
        applicationRolePassword: appPassword,
        release: 's01',
      }),
      /S-01 requires an empty giveaway_entry ledger/u,
    );
    const stillPresent = await f.owner.readOne<{ column_name: string }>({
      text: `SELECT column_name FROM information_schema.columns
        WHERE table_name = 'subscriber' AND column_name = 'country'`,
    });
    assert.equal(stillPresent?.column_name, 'country');
    const ledger = await f.owner.readOne<{ count: string }>({
      text: `SELECT count(*)::text AS count FROM migration_ledger WHERE filename LIKE '0023-%'`,
    });
    assert.equal(ledger?.count, '0');
  } finally {
    await rm(directory, { recursive: true, force: true });
    await f.dispose();
  }
});

test('pending wording version survives a copy change and becomes audited consent only at verification', async () => {
  const f = await fixture();
  const sent: string[] = [];
  try {
    const signup = createSignupService(f.app, {
      clock: () => signupTime,
      screenEmailDomain: async () => ({ flags: [] }),
      raiseFraudFlag: async () => undefined,
      sendVerificationMail: async (mail) => {
        sent.push(mail.verificationUrl);
      },
    });
    const tickedMember = await seedSteamMember(f.app, signupTime);
    const untickedMember = await seedSteamMember(f.app, signupTime);
    const input = (
      steamId64: string,
      email: string,
      marketingOptInVersion: string | null,
    ) => ({
      steamId64,
      email,
      marketingOptInVersion,
      verificationUrl: (token: string) =>
        `https://velskins.test/verify?token=${token}`,
    });
    const ticked = await signup(
      input(tickedMember.steam_id64, 'ticked@example.test', 'v1'),
    );
    const unticked = await signup(
      input(untickedMember.steam_id64, 'unticked@example.test', null),
    );
    assert.equal(ticked.kind, 'created');
    assert.equal(unticked.kind, 'created');
    if (ticked.kind !== 'created' || unticked.kind !== 'created')
      throw new Error('Fixture failed');
    assert.deepEqual(await subscriberRow(f.owner, ticked.subscriber.id), {
      marketing_consent_at: null,
      marketing_consent_source: null,
      marketing_consent_version: null,
      marketing_opt_in_pending: true,
      marketing_opt_in_pending_version: 'v1',
      referral_code: null,
      status: 'pending',
    });
    assert.equal(
      (
        await f.owner.readOne<{ count: string }>({
          text: `SELECT count(*)::text AS count FROM audit_log WHERE action = 'consent.marketing_granted'`,
        })
      )?.count,
      '0',
    );
    const session = await seedSteamSession(
      f.app,
      tickedMember.steam_id64,
      () => signupTime,
    );
    const subscribers = createSubscriberRepository(f.app);
    const route = createSignupRoute({
      isSignupEnabled: async () => true,
      verifyTurnstile: async () => 'verified',
      resolveSession: async () => session,
      consumeIpRateLimit: async () => 'ok',
      findMember: (steamId64) => subscribers.findSteamMember(steamId64),
      signup,
      flagChallengeTimeout: async () => undefined,
      ipPrefixPepper: 's01-test-prefix-pepper',
      clock: () => signupTime,
      sleep: async () => undefined,
    });
    const repeat = await route({
      clientAddress: '203.0.113.10',
      cookies: session.cookies,
      request: new Request('https://velskins.test/api/signup', {
        method: 'POST',
        headers: { Cookie: session.cookie },
        body: new URLSearchParams({
          csrf: session.csrf,
          email: 'ticked@example.test',
          marketing_opt_in: 'v4',
          turnstile_token: 'valid-token',
        }),
      }),
    } as never);
    assert.equal(repeat.status, 200);
    assert.deepEqual(await repeat.json(), {
      status: 'pending',
      message: signupCopy.pending,
      maskedEmail: 't***@example.test',
    });
    assert.equal(
      (await subscriberRow(f.owner, ticked.subscriber.id))
        ?.marketing_opt_in_pending_version,
      'v1',
    );

    const complete = createVerificationCompletionService(f.app, {
      clock: () => verificationTime,
    });
    const tickedToken = new URL(sent[0]!).searchParams.get('token')!;
    const untickedToken = new URL(sent[1]!).searchParams.get('token')!;
    assert.equal((await complete(tickedToken)).outcome, 'verified');
    assert.equal((await complete(untickedToken)).outcome, 'verified');
    const tickedRow = await subscriberRow(f.owner, ticked.subscriber.id);
    const untickedRow = await subscriberRow(f.owner, unticked.subscriber.id);
    assert.equal(
      tickedRow?.marketing_consent_at?.toISOString(),
      verificationTime.toISOString(),
    );
    assert.equal(tickedRow?.marketing_consent_version, 'v1');
    assert.equal(tickedRow?.marketing_consent_source, 'signup');
    assert.equal(tickedRow?.marketing_opt_in_pending, false);
    assert.equal(tickedRow?.marketing_opt_in_pending_version, null);
    assert.equal(untickedRow?.marketing_consent_at, null);
    assert.equal(untickedRow?.marketing_consent_version, null);
    assert.equal(untickedRow?.marketing_opt_in_pending, false);
    assert.equal(tickedRow?.status, untickedRow?.status);
    assert.notEqual(tickedRow?.referral_code, null);
    assert.notEqual(untickedRow?.referral_code, null);
    assert.equal(
      (
        await f.owner.readOne<{ count: string }>({
          text: 'SELECT count(*)::text AS count FROM giveaway_entry WHERE subscriber_id IN ($1, $2)',
          values: [ticked.subscriber.id, unticked.subscriber.id],
        })
      )?.count,
      '0',
    );
    const audit = await f.owner.list<{
      action: string;
      detail: { version: string };
      subject_id: string;
    }>(
      {
        text: `SELECT action, detail, subject_id FROM audit_log WHERE action = 'consent.marketing_granted'`,
      },
      2,
    );
    assert.deepEqual(audit, [
      {
        action: 'consent.marketing_granted',
        detail: { source: 'signup', version: 'v1' },
        subject_id: ticked.subscriber.id,
      },
    ]);
    assert.equal((await complete(tickedToken)).outcome, 'already');
    assert.equal(
      (
        await signup(
          input(tickedMember.steam_id64, 'ticked@example.test', 'v3'),
        )
      ).kind,
      'already_verified',
    );
    assert.deepEqual(
      await subscriberRow(f.owner, ticked.subscriber.id),
      tickedRow,
    );
    assert.equal(
      (
        await f.owner.readOne<{ count: string }>({
          text: `SELECT count(*)::text AS count FROM audit_log WHERE action = 'consent.marketing_granted'`,
        })
      )?.count,
      '1',
    );
  } finally {
    await f.dispose();
  }
});

test('marketing route grants and withdraws consent without changing waitlist or entries', async () => {
  const f = await fixture();
  try {
    const { id, steamId64 } = await verifiedSteamMember(f.app, 'member');
    const { id: otherId } = await verifiedSteamMember(f.app, 'other');
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state)
        VALUES ($1, $2, $3, 'confirmed')`,
      values: [randomUUID(), id, otherId],
    });
    await seedGiveawayEntryRows(f.owner, id, 3, { rulesVersion: 'v1' });
    const session = await seedSteamSession(f.app, steamId64);
    const flags = {
      isEnabled: async (key: string) => key !== 'waitlist.age_13',
    };
    const withdrawalSources: string[] = [];
    const service = createMarketingService(f.app, {
      flags,
      clock: () => verificationTime,
      onWithdrawal: () => withdrawalSources.push('member_status'),
    });
    const route = marketingRoute(f.app, service, 's01-route-pepper');
    const before = await f.owner.readOne<{
      status: string;
      referral_code: string;
    }>({
      text: 'SELECT status, referral_code FROM subscriber WHERE id = $1',
      values: [id],
    });
    const referralEdgesBefore = await f.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM referral_edge WHERE referrer_id = $1',
      values: [id],
    });
    const responseOn = await route(
      routeContext(session.cookies.get(), 'on', session.csrf),
    );
    assert.equal(responseOn.status, 200);
    assert.equal(
      (await subscriberRow(f.owner, id))?.marketing_consent_source,
      'member_status',
    );
    assert.equal(
      (await subscriberRow(f.owner, id))?.marketing_consent_version,
      'v4',
    );
    const responseOff = await route(
      routeContext(session.cookies.get(), 'off', session.csrf),
    );
    assert.equal(responseOff.status, 200);
    assert.deepEqual(withdrawalSources, ['member_status']);
    const responseOffAgain = await route(
      routeContext(session.cookies.get(), 'off', session.csrf),
    );
    assert.equal(responseOffAgain.status, 200);
    assert.deepEqual(withdrawalSources, ['member_status']);
    assert.equal(
      (await subscriberRow(f.owner, id))?.marketing_consent_at,
      null,
    );
    const after = await f.owner.readOne<{
      status: string;
      referral_code: string;
    }>({
      text: 'SELECT status, referral_code FROM subscriber WHERE id = $1',
      values: [id],
    });
    assert.deepEqual(after, before);
    assert.equal(
      (
        await f.owner.readOne<{ count: string }>({
          text: 'SELECT count(*)::text AS count FROM referral_edge WHERE referrer_id = $1',
          values: [id],
        })
      )?.count,
      referralEdgesBefore?.count,
    );
    assert.equal(
      (
        await f.owner.readOne<{ entries: number }>({
          text: 'SELECT sum(entries)::integer AS entries FROM giveaway_entry WHERE subscriber_id = $1',
          values: [id],
        })
      )?.entries,
      3,
    );
    const actions = await f.owner.list<{ action: string }>(
      {
        text: `SELECT action FROM audit_log WHERE subject_id = $1 ORDER BY at, action`,
        values: [id],
      },
      10,
    );
    assert.deepEqual(
      actions.map((row) => row.action),
      ['consent.marketing_granted', 'consent.marketing_withdrawn'],
    );
  } finally {
    await f.dispose();
  }
});

test('marketing route treats tampered and expired session cookies identically, requires a session and CSRF, and honors flag off', async () => {
  const f = await fixture();
  try {
    const { id, steamId64 } = await verifiedSteamMember(f.app, 'session');
    const session = await seedSteamSession(f.app, steamId64);
    const expired = await seedSteamSession(
      f.app,
      steamId64,
      () => verificationTime,
    );
    const orphan = await seedSteamSession(f.app, fixtureSteamId);
    const tampered = {
      ...session.cookies.get(),
      value:
        (session.token.startsWith('A') ? 'B' : 'A') + session.token.slice(1),
    };
    const before = await subscriberRow(f.owner, id);
    let flagReads = 0;
    const service = createMarketingService(f.app, {
      flags: {
        isEnabled: async () => {
          flagReads += 1;
          return false;
        },
      },
      clock: () => verificationTime,
    });
    const route = marketingRoute(f.app, service, 's01-route-pepper');
    const signedOut = await route(routeContext(undefined, 'on'));
    assert.equal(signedOut.status, 401);
    const noSessionBody = await signedOut.text();
    assert.deepEqual(JSON.parse(noSessionBody), {
      error: {
        code: 'session_required',
        message: securityCopy.sessionRequired,
      },
    });
    for (const [cookie, csrf, action] of [
      [expired.cookies.get(), expired.csrf, 'on'],
      [tampered, session.csrf, 'on'],
      [orphan.cookies.get(), orphan.csrf, 'on'],
      [orphan.cookies.get(), orphan.csrf, 'invalid'],
    ] as const) {
      const response = await route(routeContext(cookie, action, csrf));
      assert.equal(response.status, 401);
      assert.equal(await response.text(), noSessionBody);
    }
    for (const csrf of ['', 'wrong']) {
      const rejected = await route(
        routeContext(session.cookies.get(), 'on', csrf),
      );
      assert.equal(rejected.status, 403);
      assert.equal((await rejected.json()).error.code, 'csrf_failed');
    }
    assert.equal(flagReads, 0);
    assert.deepEqual(
      await f.owner.readOne({
        text: "SELECT count(*)::int AS count FROM rate_limit_bucket WHERE key LIKE 'marketing:%'",
      }),
      { count: 0 },
    );
    assert.deepEqual(
      await f.owner.readOne({
        text: 'SELECT count(*)::int AS count FROM audit_log',
      }),
      { count: 0 },
    );
    assert.deepEqual(await subscriberRow(f.owner, id), before);
    assert.equal(
      (await subscriberRow(f.owner, id))?.marketing_consent_at,
      null,
    );

    const disabled = await route(
      routeContext(session.cookies.get(), 'on', session.csrf),
    );
    assert.equal(disabled.status, 503);
    assert.equal((await disabled.json()).error.code, 'unavailable');
    assert.equal(
      (await subscriberRow(f.owner, id))?.marketing_consent_at,
      null,
    );
  } finally {
    await f.dispose();
  }
});

test('marketing route applies database-backed limits after session and CSRF checks', async () => {
  const f = await fixture();
  try {
    const { id, steamId64 } = await verifiedSteamMember(f.app, 'limited');
    const session = await seedSteamSession(f.app, steamId64);
    const service = createMarketingService(f.app, {
      flags: { isEnabled: async (key: string) => key !== 'waitlist.age_13' },
      clock: () => verificationTime,
    });
    const route = marketingRoute(f.app, service, 's01-limited-pepper');
    const send = (marketing: 'on' | 'off') =>
      route(routeContext(session.cookies.get(), marketing, session.csrf));
    assert.equal((await route(routeContext(undefined, 'on'))).status, 401);
    assert.equal(
      (await route(routeContext(session.cookies.get(), 'on', 'wrong'))).status,
      403,
    );
    assert.deepEqual(
      await f.owner.readOne({
        text: "SELECT count(*)::int AS count FROM rate_limit_bucket WHERE key LIKE 'marketing:%'",
      }),
      { count: 0 },
    );

    // Fill the regular bucket to leave room for the original grant and withdrawal.
    for (let used = 0; used < marketingIpLimit - 2; used++) {
      assert.equal((await send('off')).status, 200);
    }
    assert.equal((await send('on')).status, 200);
    assert.equal((await send('off')).status, 200);
    assert.equal((await send('on')).status, 429);
    assert.equal(
      (await subscriberRow(f.owner, id))?.marketing_consent_at,
      null,
    );
  } finally {
    await f.dispose();
  }
});

test('a consent audit failure rolls back a member preference change', async () => {
  const f = await fixture();
  try {
    const { id, steamId64 } = await verifiedSteamMember(f.app, 'rollback');
    const session = await seedSteamSession(f.app, steamId64);
    await f.owner.execute({
      text: `ALTER TABLE audit_log ADD CONSTRAINT reject_consent_audit
        CHECK (action NOT LIKE 'consent.%')`,
    });
    const service = createMarketingService(f.app, {
      flags: { isEnabled: async (key: string) => key !== 'waitlist.age_13' },
      clock: () => verificationTime,
    });
    const route = marketingRoute(f.app, service, 's01-rollback-pepper');
    assert.equal(
      (await route(routeContext(session.cookies.get(), 'on', session.csrf)))
        .status,
      500,
    );
    assert.equal(
      (await subscriberRow(f.owner, id))?.marketing_consent_at,
      null,
    );
  } finally {
    await f.dispose();
  }
});

test('a consent audit failure rolls back verification and leaves the pending wording version intact', async () => {
  const f = await fixture();
  try {
    const id = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO subscriber (id, email, email_normalised, email_domain,
        status, marketing_opt_in_pending, marketing_opt_in_pending_version)
        VALUES ($1, 'verify-audit@example.test', 'verify-audit@example.test',
          'example.test', 'pending', true, 'v1')`,
      values: [id],
    });
    const token = tokenValue('audit-failure-verification-token');
    await f.owner.execute({
      text: `INSERT INTO verification_token (id, subscriber_id, token_hash, purpose, expires_at)
        VALUES ($1, $2, $3, 'verify', $4)`,
      values: [
        tokenIds.get(token)!,
        id,
        createHash('sha256').update(token).digest(),
        new Date('2026-10-01T00:00:00.000Z'),
      ],
    });
    await f.owner.execute({
      text: `ALTER TABLE audit_log ADD CONSTRAINT reject_consent_audit
        CHECK (action NOT LIKE 'consent.%')`,
    });
    await assert.rejects(
      createVerificationCompletionService(f.app, {
        clock: () => verificationTime,
      })(token),
      { code: '23514' },
    );
    const row = await subscriberRow(f.owner, id);
    assert.equal(row?.status, 'pending');
    assert.equal(row?.marketing_opt_in_pending, true);
    assert.equal(row?.marketing_opt_in_pending_version, 'v1');
    assert.equal(row?.marketing_consent_at, null);
    assert.equal(
      (
        await f.owner.readOne<{ consumed_at: Date | null }>({
          text: 'SELECT consumed_at FROM verification_token WHERE subscriber_id = $1',
          values: [id],
        })
      )?.consumed_at,
      null,
    );
  } finally {
    await f.dispose();
  }
});

// G2-1-B2 and G2-1-T3: docs/architecture/fallbacks.md, "Session store
// unavailable": writes are refused honestly. The real session lookup runs
// against a PostgreSQL that refuses the connection.
test('the marketing route answers 503 unavailable, not session_required, when the session store is unreachable', async (t) => {
  const unreachable = createPool(
    'postgresql://nobody:nothing@127.0.0.1:1/none',
  );
  t.after(() => unreachable.close());
  const route = createMarketingRoute({
    resolveSession: (cookies, touch) =>
      resolvePageSession(cookies, touch, unreachable),
    hasMember: async () => assert.fail('An outage must stop work.'),
    change: async () => assert.fail('An outage must stop work.'),
    ipPrefixPepper: 'outage-pepper',
  });
  const response = await route(
    routeContext(
      { name: '__Host-velskins_session', value: newSessionToken() },
      'on',
      'any-csrf',
    ),
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'unavailable',
      message: memberStatusCopy.marketing.unavailable,
    },
  });
});
