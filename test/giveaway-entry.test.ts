import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSignupRoute } from '../src/pages/api/signup.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import { createFlagService as createBaseFlagService } from '../src/server/flags/service.ts';
import { createGiveawayAccrualService } from '../src/server/giveaway/accrue.ts';
import { createGiveawayEntryReconciliationJob } from '../src/server/giveaway/reconcile.ts';
import { currentRulesFromFiles } from '../src/server/giveaway/current-rules-file.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import {
  seedSteamMember,
  seedSteamSession,
  submitMemberEmail,
} from './helpers/steam-member-fixture.ts';

const paidQuota = {
  resend: { tier: 'paid' as const, cap: 101 },
  brevo: { tier: 'paid' as const, cap: 301 },
};
const createFlagService = (
  database: Parameters<typeof createBaseFlagService>[0],
  giveaway: Parameters<typeof createBaseFlagService>[1] = {},
) => createBaseFlagService(database, { ...giveaway, emailQuota: paidQuota });

const baseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const firstRules = {
  rulesVersion: 'VAL-GW-LAUNCH-20260925-r1',
  sha256: 'ab'.repeat(32),
};
const secondRules = {
  rulesVersion: 'VAL-GW-LAUNCH-20261015-r1',
  sha256: 'cd'.repeat(32),
};
const fixedTime = new Date('2026-10-01T12:00:00.000Z');
// E11.8-05: the current revision closes entries at 23:59:59 UTC on
// 31 August 2027, so this is the first instant that earns nothing.
const entriesClosed = new Date('2027-09-01T00:00:00.000Z');

test('maintenance reads the published revision and hash used by Astro', async () => {
  assert.deepEqual(await currentRulesFromFiles(), {
    rulesVersion: 'VAL-GW-LAUNCH-20261126-r1',
    sha256: '47f6a7662f6884d92498e296adf53aa69a7de4265acec0f47179bad8fbf7f722',
  });
});

async function fixture(): Promise<{
  owner: DatabasePool;
  app: DatabasePool;
  dispose(): Promise<void>;
}> {
  const name = `velskins_e703_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(baseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword: appPassword,
    release: 'e7-03-test',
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

async function subscriber(
  f: Awaited<ReturnType<typeof fixture>>,
  status: string,
  verifiedAt = fixedTime,
): Promise<string> {
  if (status === 'verified') {
    const member = await submitMemberEmail(f.app, verifiedAt);
    const verify = createVerificationCompletionService(f.app, {
      clock: () => verifiedAt,
    });
    assert.equal((await verify(member.token)).outcome, 'verified');
    return member.id;
  }

  const id = randomUUID();
  const email = `${id}@example.test`;
  await f.owner.execute({
    text: `INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
           VALUES ($1, $2, $2, 'example.test', $3)`,
    values: [id, email, status],
  });
  return id;
}

async function entries(database: DatabasePool, subscriberId: string) {
  return database.list<{
    entries: number;
    method: string;
    rules_version: string;
    rules_sha256: Buffer;
    source_edge_id: string | null;
  }>(
    {
      text: `SELECT entries, method, rules_version, rules_sha256, source_edge_id::text
           FROM giveaway_entry WHERE subscriber_id = $1 ORDER BY method, rules_version`,
      values: [subscriberId],
    },
    20,
  );
}

test('flag-off and every ineligible status accrue nothing', async () => {
  const f = await fixture();
  try {
    const flags = createFlagService(f.app);
    for (const status of [
      'pending',
      'expired',
      'unsubscribed',
      'bounced',
      'disqualified',
      'verified',
    ]) {
      const id = await subscriber(f, status);
      await createGiveawayAccrualService(f.app, flags, () => firstRules).accrue(
        id,
        'base',
      );
      assert.equal((await entries(f.owner, id)).length, 0, status);
    }
    assert.deepEqual(
      await createGiveawayEntryReconciliationJob(
        f.app,
        flags,
        async () => firstRules,
      ).run(10),
      { checked: 0, accrued: 0 },
    );
    await flags.set('giveaway.open', true, 'e7-03-test');
    for (const status of [
      'pending',
      'expired',
      'unsubscribed',
      'bounced',
      'disqualified',
    ]) {
      const id = await subscriber(f, status);
      await createGiveawayAccrualService(f.app, flags, () => firstRules).accrue(
        id,
        'base',
      );
      assert.equal((await entries(f.owner, id)).length, 0, status);
    }
  } finally {
    await f.dispose();
  }
});

test('I1: neither Steam alone nor an e-mail-only verified row earns a giveaway entry', async () => {
  const f = await fixture();
  try {
    const flags = createFlagService(f.app);
    const steamOnly = await seedSteamMember(f.app, fixedTime);
    const emailOnly = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO subscriber (id, email, email_normalised, email_domain, status, verified_at)
             VALUES ($1, 'mailbox@example.test', 'mailbox@example.test', 'example.test', 'verified', $2)`,
      values: [emailOnly, fixedTime],
    });
    await flags.set('giveaway.open', true, 'e4-02-test');
    const accrue = createGiveawayAccrualService(f.app, flags, () => firstRules);
    for (const id of [steamOnly.id, emailOnly]) {
      assert.equal(await accrue.accrue(id, 'base'), false);
      assert.deepEqual(await entries(f.owner, id), []);
    }
  } finally {
    await f.dispose();
  }
});

test('concurrent retries write one base and one confirmed-edge entry with first rules stamp', async () => {
  const f = await fixture();
  try {
    const eventMethods: string[] = [];
    const flags = createFlagService(f.app);
    await flags.set('giveaway.open', true, 'e7-03-test');
    const referrer = await subscriber(f, 'verified');
    const referred = await subscriber(f, 'verified');
    const edgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
             VALUES ($1, $2, $3, 'confirmed', $4)`,
      values: [edgeId, referrer, referred, fixedTime],
    });
    const run = async () => {
      const service = createGiveawayAccrualService(
        f.app,
        flags,
        () => firstRules,
        undefined,
        () => fixedTime,
        undefined,
        (method) => eventMethods.push(method),
      );
      await service.accrue(referred, 'base');
      await service.accrue(referrer, 'referral', edgeId);
    };
    await Promise.all(Array.from({ length: 8 }, run));
    const referredEntries = await entries(f.owner, referred);
    const referrerEntries = await entries(f.owner, referrer);
    assert.equal(referredEntries.length, 1);
    assert.equal(referrerEntries.length, 1);
    assert.equal(referredEntries[0].method, 'base');
    assert.equal(referrerEntries[0].method, 'referral');
    assert.equal(referredEntries[0].entries, 1);
    assert.equal(referrerEntries[0].entries, 1);
    assert.equal(referrerEntries[0].source_edge_id, edgeId);
    assert.deepEqual(eventMethods.sort(), ['base', 'referral']);
    for (const entry of [...referredEntries, ...referrerEntries]) {
      assert.equal(entry.rules_version, firstRules.rulesVersion);
      assert.equal(entry.rules_sha256.toString('hex'), firstRules.sha256);
    }
    const stamps = await f.owner.list<{
      id: string;
      giveaway_rules_version: string;
    }>(
      {
        text: `SELECT id::text, giveaway_rules_version FROM subscriber WHERE id IN ($1, $2)`,
        values: [referrer, referred],
      },
      2,
    );
    assert.equal(stamps.length, 2);
    assert.ok(
      stamps.every(
        (row) => row.giveaway_rules_version === firstRules.rulesVersion,
      ),
    );
    await assert.rejects(
      f.owner.execute({
        text: `UPDATE subscriber SET giveaway_rules_version = $2 WHERE id = $1`,
        values: [referrer, secondRules.rulesVersion],
      }),
      /giveaway_rules_version is write-once/u,
    );

    // A new confirmed edge accrues under the new revision, but older rows and
    // the first-entry stamp stay unchanged.
    const secondReferred = await subscriber(f, 'verified');
    const secondEdgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
             VALUES ($1, $2, $3, 'confirmed', $4)`,
      values: [secondEdgeId, referrer, secondReferred, fixedTime],
    });
    const revisedService = createGiveawayAccrualService(
      f.app,
      flags,
      () => secondRules,
    );
    await revisedService.accrue(referrer, 'referral', secondEdgeId);
    await revisedService.accrue(referrer, 'referral', edgeId);
    const revised = await entries(f.owner, referrer);
    assert.deepEqual(
      revised.map((row) => row.rules_version),
      [firstRules.rulesVersion, secondRules.rulesVersion],
    );
    assert.deepEqual(
      revised.map((row) => row.rules_sha256.toString('hex')),
      [firstRules.sha256, secondRules.sha256],
    );
    const stamp = await f.owner.readOne<{ giveaway_rules_version: string }>({
      text: 'SELECT giveaway_rules_version FROM subscriber WHERE id = $1',
      values: [referrer],
    });
    assert.equal(stamp?.giveaway_rules_version, firstRules.rulesVersion);
  } finally {
    await f.dispose();
  }
});

test('a direct signup without referral, purchase or marketing consent earns one base entry after verification', async () => {
  const f = await fixture();
  try {
    const member = await seedSteamMember(f.app, fixedTime);
    const session = await seedSteamSession(
      f.app,
      member.steam_id64,
      () => fixedTime,
    );
    let verificationUrl: string | null = null;
    const signup = createSignupService(f.app, {
      clock: () => fixedTime,
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      async sendVerificationMail(mail) {
        verificationUrl = mail.verificationUrl;
      },
    });
    const route = createSignupRoute({
      isSignupEnabled: async () => true,
      verifyTurnstile: async () => 'verified',
      consumeIpRateLimit: async () => 'ok',
      signup,
      resolveSession: async () => session,
      findMember: async () => member,
      flagChallengeTimeout: async () => undefined,
      ipPrefixPepper: 'e7-04-test-pepper',
      monotonicClock: () => 0,
      sleep: async () => undefined,
    });
    const request = new Request('https://velskins.test/api/signup', {
      method: 'POST',
      body: new URLSearchParams({
        email: 'free-entry@example.test',
        turnstile_token: 'e7-04-test-challenge',
        csrf: session.csrf,
      }),
    });
    const response = await route({
      clientAddress: '203.0.113.10',
      request,
    } as never);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'pending');
    const pending = await f.owner.readOne<{ id: string; status: string }>({
      text: `SELECT id::text, status FROM subscriber
             WHERE email_normalised = 'free-entry@example.test'`,
    });
    assert.equal(pending?.status, 'pending');
    assert.ok(pending);
    const subscriberId = pending.id;
    assert.deepEqual(await entries(f.owner, subscriberId), []);
    assert.ok(verificationUrl);
    const token = new URL(verificationUrl).searchParams.get('token');
    assert.ok(token);

    const flags = createFlagService(f.app);
    await flags.set('giveaway.open', true, 'e7-04-test');
    const complete = createVerificationCompletionService(f.app, {
      clock: () => fixedTime,
      giveaway: { flags, currentRules: () => firstRules },
    });
    assert.equal((await complete(token)).outcome, 'verified');
    const record = await f.owner.readOne<{
      marketing_consent_at: Date | null;
      referred_by_id: string | null;
      status: string;
    }>({
      text: `SELECT marketing_consent_at, referred_by_id::text, status
             FROM subscriber WHERE id = $1`,
      values: [subscriberId],
    });
    assert.equal(record?.status, 'verified');
    assert.equal(record?.marketing_consent_at, null);
    assert.equal(record?.referred_by_id, null);
    const ledger = await entries(f.owner, subscriberId);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0]?.method, 'base');
    assert.equal(ledger[0]?.entries, 1);
    assert.equal(ledger[0]?.source_edge_id, null);
    assert.equal((await complete(token)).outcome, 'already');
    assert.equal((await entries(f.owner, subscriberId)).length, 1);
  } finally {
    await f.dispose();
  }
});

test('the validated database constraint rejects non-unit rows, including pre-existing rows', async () => {
  const f = await fixture();
  try {
    const id = await subscriber(f, 'verified');
    const insert = (value: number) =>
      f.owner.execute({
        text: `INSERT INTO giveaway_entry
                 (id, subscriber_id, method, entries, rules_version, rules_sha256)
               VALUES ($1, $2, 'base', $3, $4, $5)`,
        values: [
          randomUUID(),
          id,
          value,
          firstRules.rulesVersion,
          Buffer.from(firstRules.sha256, 'hex'),
        ],
      });
    await assert.rejects(insert(2), {
      code: '23514',
      constraint: 'giveaway_entry_one_unit',
    });
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO giveaway_entry
                 (id, subscriber_id, method, entries, rules_version, rules_sha256)
               VALUES ($1, $2, 'amoe', 1, $3, $4)`,
        values: [
          randomUUID(),
          id,
          firstRules.rulesVersion,
          Buffer.from(firstRules.sha256, 'hex'),
        ],
      }),
      { code: '23514', constraint: 'giveaway_entry_method_check' },
    );
    await f.owner.execute({
      text: 'ALTER TABLE giveaway_entry DROP CONSTRAINT giveaway_entry_one_unit',
    });
    await insert(2);
    const migration = await readFile(
      new URL(
        '../src/server/db/migrations/0026-giveaway-entry-one-unit.sql',
        import.meta.url,
      ),
      'utf8',
    );
    await assert.rejects(f.owner.execute({ text: migration }), {
      code: '23514',
      constraint: 'giveaway_entry_one_unit',
    });
    await f.owner.execute({
      text: 'UPDATE giveaway_entry SET entries = 1 WHERE subscriber_id = $1',
      values: [id],
    });
    await f.owner.execute({ text: migration });
    const constraint = await f.owner.readOne<{ convalidated: boolean }>({
      text: `SELECT convalidated FROM pg_constraint
             WHERE conname = 'giveaway_entry_one_unit'`,
    });
    assert.equal(constraint?.convalidated, true);
  } finally {
    await f.dispose();
  }
});

test('an unconfirmed or foreign edge cannot earn a referral entry; malformed rules fail closed', async () => {
  const f = await fixture();
  try {
    const flags = createFlagService(f.app);
    await flags.set('giveaway.open', true, 'e7-03-test');
    const referrer = await subscriber(f, 'verified');
    const other = await subscriber(f, 'verified');
    const referred = await subscriber(f, 'verified');
    const edgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state)
             VALUES ($1, $2, $3, 'attributed')`,
      values: [edgeId, other, referred],
    });
    const service = createGiveawayAccrualService(
      f.app,
      flags,
      () => firstRules,
    );
    await service.accrue(referrer, 'referral', edgeId);
    assert.equal((await entries(f.owner, referrer)).length, 0);
    await f.owner.execute({
      text: `UPDATE referral_edge SET state = 'confirmed'
             WHERE id = $1`,
      values: [edgeId],
    });
    await service.accrue(referrer, 'referral', edgeId);
    assert.equal((await entries(f.owner, referrer)).length, 0);
    await assert.rejects(
      createGiveawayAccrualService(f.app, flags, () => ({
        ...firstRules,
        sha256: 'invalid',
      })).accrue(referrer, 'base'),
      /rules hash is invalid/u,
    );
    assert.equal((await entries(f.owner, referrer)).length, 0);
    await assert.rejects(service.accrue(referrer, 'referral'), TypeError);
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO giveaway_entry
                 (id, subscriber_id, method, entries, rules_version, rules_sha256)
               VALUES ($1, $2, 'base', 1, $3, decode('ab', 'hex'))`,
        values: [randomUUID(), referrer, firstRules.rulesVersion],
      }),
      { code: '23514' },
    );
  } finally {
    await f.dispose();
  }
});

test('verification transaction credits the verified person and their referrer once', async () => {
  const f = await fixture();
  try {
    const eventMethods: string[] = [];
    const flags = createFlagService(f.app);
    await flags.set('giveaway.open', true, 'e7-03-test');
    const referrer = await subscriber(f, 'verified');
    const { id: referred, token } = await submitMemberEmail(f.app, fixedTime);
    const edgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state)
             VALUES ($1, $2, $3, 'attributed')`,
      values: [edgeId, referrer, referred],
    });
    const complete = createVerificationCompletionService(f.app, {
      clock: () => fixedTime,
      giveaway: { flags, currentRules: () => firstRules },
      onCommitted: ({ giveawayMethods }) =>
        eventMethods.push(...giveawayMethods),
    });
    assert.equal((await complete(token)).outcome, 'verified');
    assert.equal((await complete(token)).outcome, 'already');
    assert.equal((await entries(f.owner, referred)).length, 1);
    assert.equal((await entries(f.owner, referrer)).length, 1);
    assert.deepEqual(eventMethods.sort(), ['base', 'referral']);
    const edge = await f.owner.readOne<{ state: string }>({
      text: 'SELECT state FROM referral_edge WHERE id = $1',
      values: [edgeId],
    });
    assert.equal(edge?.state, 'confirmed');

    await flags.set('giveaway.open', false, 'e7-03-test');
    const { id: later, token: laterToken } = await submitMemberEmail(
      f.app,
      fixedTime,
    );
    assert.equal((await complete(laterToken)).outcome, 'verified');
    assert.equal((await entries(f.owner, later)).length, 0);
    await flags.set('giveaway.open', true, 'e7-03-test');
    assert.equal((await entries(f.owner, later)).length, 1);
  } finally {
    await f.dispose();
  }
});

test('flag-on reconciliation restores missed entries, audits counts, and reruns without duplicates', async () => {
  const f = await fixture();
  try {
    const eventMethods: string[] = [];
    const referrer = await subscriber(f, 'verified');
    const referred = await subscriber(f, 'verified');
    const edgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge
               (id, referrer_id, referred_id, state, confirmed_at)
             VALUES ($1, $2, $3, 'confirmed', $4)`,
      values: [edgeId, referrer, referred, fixedTime],
    });
    const flags = createFlagService(f.app, {
      currentRules: async () => firstRules,
      onGiveawayEntry: (method) => eventMethods.push(method),
    });
    const service = createGiveawayAccrualService(
      f.app,
      flags,
      () => firstRules,
    );
    await service.accrue(referrer, 'base');
    assert.equal((await entries(f.owner, referrer)).length, 0);

    await flags.set('giveaway.open', true, 'e7-03-test');
    assert.equal((await entries(f.owner, referrer)).length, 2);
    assert.equal((await entries(f.owner, referred)).length, 1);
    assert.deepEqual(eventMethods.sort(), ['base', 'base', 'referral']);
    const job = createGiveawayEntryReconciliationJob(
      f.app,
      flags,
      async () => secondRules,
      undefined,
      () => fixedTime,
      (method) => eventMethods.push(method),
    );
    assert.deepEqual(await job.run(10), { checked: 0, accrued: 0 });
    assert.equal((await entries(f.owner, referrer)).length, 2);
    const laterMissed = await subscriber(f, 'verified');
    assert.deepEqual(await job.run(10), { checked: 1, accrued: 1 });
    assert.deepEqual(eventMethods.sort(), ['base', 'base', 'base', 'referral']);
    const laterRows = await entries(f.owner, laterMissed);
    assert.equal(laterRows[0]?.rules_version, secondRules.rulesVersion);
    assert.equal(
      laterRows[0]?.rules_sha256.toString('hex'),
      secondRules.sha256,
    );
    const firstStamp = await f.owner.readOne<{
      giveaway_rules_version: string;
    }>({
      text: 'SELECT giveaway_rules_version FROM subscriber WHERE id = $1',
      values: [laterMissed],
    });
    assert.equal(firstStamp?.giveaway_rules_version, secondRules.rulesVersion);
    const audits = await f.owner.list<{
      detail: { checked: number; accrued: number };
    }>(
      {
        text: `SELECT detail FROM audit_log
             WHERE action = 'giveaway.entries_backfilled' ORDER BY at, id`,
      },
      10,
    );
    assert.equal(audits.length, 3);
    assert.deepEqual(
      audits.map((row) => row.detail.accrued),
      [3, 0, 1],
    );
    assert.equal(audits[0].detail.checked, 3);
  } finally {
    await f.dispose();
  }
});

test('reconciliation keeps an existing referral entry and cannot mint one from a detached edge', async () => {
  const f = await fixture();
  try {
    const referrer = await subscriber(f, 'verified');
    const friendWithEntry = await subscriber(f, 'verified');
    const friendWithoutEntry = await subscriber(f, 'verified');
    const flags = createFlagService(f.app);
    await flags.set('giveaway.open', true, 'e4-02-test');
    const earned = randomUUID();
    const missed = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
             VALUES ($1, $3, $4, 'confirmed', $6), ($2, $3, $5, 'confirmed', $6)`,
      values: [
        earned,
        missed,
        referrer,
        friendWithEntry,
        friendWithoutEntry,
        fixedTime,
      ],
    });
    const accrual = createGiveawayAccrualService(
      f.app,
      flags,
      () => firstRules,
    );
    assert.equal(await accrual.accrue(referrer, 'referral', earned), true);
    const before = await entries(f.owner, referrer);
    assert.ok(before.some((entry) => entry.source_edge_id === earned));

    const erasure = createErasureService(f.app, {
      clock: () => fixedTime,
      deleteContact: async () => undefined,
      alerts: { send: async () => undefined },
    });
    for (const id of [friendWithEntry, friendWithoutEntry]) {
      await withTransaction(f.app, (connection) =>
        erasure.request(connection, id),
      );
    }
    assert.equal(await erasure.run(), 2);
    assert.deepEqual(
      await f.owner.readOne({
        text: `SELECT count(*)::int AS kept FROM referral_edge
               WHERE referrer_id=$1 AND referred_id IS NULL AND referred_verified_on_detachment`,
        values: [referrer],
      }),
      { kept: 2 },
    );
    const reconcile = createGiveawayEntryReconciliationJob(
      f.app,
      flags,
      async () => secondRules,
      undefined,
      () => fixedTime,
    );
    assert.deepEqual(await reconcile.run(10), { checked: 0, accrued: 0 });
    assert.deepEqual(await entries(f.owner, referrer), before);
  } finally {
    await f.dispose();
  }
});

test('a later waitlist launch excludes earlier verification from direct and backfilled entries', async () => {
  const f = await fixture();
  try {
    const periodStart = new Date('2026-10-02T00:00:00.000Z');
    const beforeLaunch = await subscriber(f, 'verified');
    const afterLaunch = await subscriber(f, 'verified');
    await f.owner.execute({
      text: 'UPDATE subscriber SET verified_at = $2 WHERE id = $1',
      values: [afterLaunch, new Date('2026-10-02T12:00:00.000Z')],
    });
    const flags = createFlagService(f.app, {
      currentRules: async () => firstRules,
      periodStart,
    });
    await flags.set('giveaway.open', true, 'e7-03-test');
    const service = createGiveawayAccrualService(
      f.app,
      flags,
      () => firstRules,
      periodStart,
    );
    assert.equal(await service.accrue(beforeLaunch, 'base'), false);
    assert.equal((await entries(f.owner, beforeLaunch)).length, 0);
    assert.equal((await entries(f.owner, afterLaunch)).length, 1);
    assert.deepEqual(
      await createGiveawayEntryReconciliationJob(
        f.app,
        flags,
        async () => firstRules,
        periodStart,
      ).run(10),
      { checked: 0, accrued: 0 },
    );
  } finally {
    await f.dispose();
  }
});

test('reconciliation caps each run and excludes post-close and disqualified people', async () => {
  const f = await fixture();
  try {
    const entitled = await subscriber(f, 'verified');
    const second = await subscriber(f, 'verified');
    const disqualified = await subscriber(f, 'disqualified');
    const late = await subscriber(f, 'verified', entriesClosed);
    const lateEdgeReferred = await subscriber(f, 'verified', entriesClosed);
    const lateEdgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge
               (id, referrer_id, referred_id, state, confirmed_at)
             VALUES ($1, $2, $3, 'confirmed', $4)`,
      values: [lateEdgeId, entitled, lateEdgeReferred, entriesClosed],
    });
    await f.owner.execute({
      text: `UPDATE subscriber SET verified_at = $2 WHERE id = $1`,
      values: [disqualified, fixedTime],
    });
    const flags = createFlagService(f.app, {
      currentRules: async () => firstRules,
    });
    // The initial enable drains the ledger; remove its test entries
    // with the owner role to exercise the job's per-run cap on a fresh gap.
    await flags.set('giveaway.open', true, 'e7-03-test');
    await f.owner.execute({ text: 'DELETE FROM giveaway_entry' });
    const job = createGiveawayEntryReconciliationJob(
      f.app,
      flags,
      async () => firstRules,
    );
    assert.deepEqual(await job.run(1), { checked: 1, accrued: 1 });
    assert.equal(
      (await entries(f.owner, entitled)).length +
        (await entries(f.owner, second)).length,
      1,
    );
    assert.deepEqual(await job.run(1), { checked: 1, accrued: 1 });
    assert.deepEqual(await job.run(1), { checked: 0, accrued: 0 });
    assert.equal((await entries(f.owner, disqualified)).length, 0);
    assert.equal((await entries(f.owner, late)).length, 0);
    assert.equal(
      (await entries(f.owner, entitled)).some(
        (entry) => entry.source_edge_id === lateEdgeId,
      ),
      false,
    );
    assert.equal(
      await createGiveawayAccrualService(f.app, flags, () => firstRules).accrue(
        entitled,
        'referral',
        lateEdgeId,
      ),
      false,
    );
    await assert.rejects(job.run(1_001), RangeError);
    const afterClose = createGiveawayEntryReconciliationJob(
      f.app,
      flags,
      async () => firstRules,
    );
    assert.deepEqual(await afterClose.run(1), { checked: 0, accrued: 0 });
    assert.equal(
      await createGiveawayAccrualService(f.app, flags, () => firstRules).accrue(
        late,
        'base',
      ),
      false,
    );
  } finally {
    await f.dispose();
  }
});

test('E11.8-05: verification earns entries up to the new close and nothing from it', async () => {
  const f = await fixture();
  try {
    // Opening the flag drains the ledger, so the referrer holds a base entry.
    const referrer = await subscriber(f, 'verified');
    const flags = createFlagService(f.app);
    await flags.set('giveaway.open', true, 'e11-8-05-test');
    async function referredPerson(): Promise<{
      id: string;
      edgeId: string;
      token: string;
    }> {
      const { id, token } = await submitMemberEmail(
        f.app,
        new Date('2027-08-31T12:00:00.000Z'),
      );
      const edgeId = randomUUID();
      await f.owner.execute({
        text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state)
               VALUES ($1, $2, $3, 'attributed')`,
        values: [edgeId, referrer, id],
      });
      return { id, edgeId, token };
    }
    const verifyAt = (at: Date) =>
      createVerificationCompletionService(f.app, {
        clock: () => at,
        giveaway: { flags, currentRules: () => firstRules },
      });

    // The last instant inside 23:59:59 UTC on 31 August 2027.
    const inside = await referredPerson();
    assert.equal(
      (await verifyAt(new Date('2027-08-31T23:59:59.999Z'))(inside.token))
        .outcome,
      'verified',
    );
    assert.deepEqual(
      (await entries(f.owner, inside.id)).map((entry) => entry.method),
      ['base'],
    );
    assert.deepEqual(
      (await entries(f.owner, referrer)).map((entry) => entry.source_edge_id),
      [null, inside.edgeId],
    );

    // 00:00 UTC on 1 September 2027: verification and the referral both
    // complete, and neither earns an entry.
    const after = await referredPerson();
    assert.equal(
      (await verifyAt(entriesClosed)(after.token)).outcome,
      'verified',
    );
    const edge = await f.owner.readOne<{ state: string }>({
      text: 'SELECT state FROM referral_edge WHERE id = $1',
      values: [after.edgeId],
    });
    assert.equal(edge?.state, 'confirmed');
    assert.equal((await entries(f.owner, after.id)).length, 0);
    assert.deepEqual(
      (await entries(f.owner, referrer)).map((entry) => entry.source_edge_id),
      [null, inside.edgeId],
    );

    // Reconciliation restores nothing for them either.
    assert.deepEqual(
      await createGiveawayEntryReconciliationJob(
        f.app,
        flags,
        async () => firstRules,
      ).run(10),
      { checked: 0, accrued: 0 },
    );
    assert.equal((await entries(f.owner, after.id)).length, 0);
    assert.equal((await entries(f.owner, referrer)).length, 2);
  } finally {
    await f.dispose();
  }
});
