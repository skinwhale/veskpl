import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import type { ChainInfo, RandomnessBeacon } from 'drand-client';
import fc from 'fast-check';

import { memberStatusCopy } from '../src/copy/member-status.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createSteamRecheckRoute } from '../src/pages/api/me/steam-recheck.ts';
import {
  createGiveawayEntryRepository,
  type GiveawayEntryLimits,
} from '../src/server/db/giveaway-entry.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createTopTwentyReviewRepository } from '../src/server/db/top-twenty-review.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import { createTransactionalEmailProducers } from '../src/server/email/producers.ts';
import { createFlagService as createBaseFlagService } from '../src/server/flags/service.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import { createTopTwentyReviewGate as createTopTwentyReviewGateBase } from '../src/server/fraud/top-twenty-review.ts';
import {
  accrueForRecheck as accrueForRecheckBase,
  createGiveawayAccrualService as createGiveawayAccrualServiceBase,
} from '../src/server/giveaway/accrue.ts';
import { createActivityCheckService } from '../src/server/giveaway/activity-check.ts';
import { createDrawService as createDrawServiceBase } from '../src/server/giveaway/draw.ts';
import {
  giveawayPrizeValue,
  memberEntryCount,
  presentMemberEntries,
} from '../src/server/giveaway/member-entry.ts';
import { createGiveawayEntryReconciliationJob as createGiveawayEntryReconciliationJobBase } from '../src/server/giveaway/reconcile.ts';
import { currentRulesFromFiles } from '../src/server/giveaway/current-rules-file.ts';
import { createSocialEntryService as createSocialEntryServiceBase } from '../src/server/giveaway/social-entry.ts';
import { createReferralVoidService } from '../src/server/referral/void.ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { createSteamRecheck } from '../src/server/steam/profile.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import {
  seedSteamMember,
  seedSteamSession,
  submitMemberEmail,
} from './helpers/steam-member-fixture.ts';
import { freshSteamId } from './helpers/steam-profile-fixture.ts';
import {
  enterWithSampleCountry,
  sampleOpenCountries,
} from './helpers/giveaway-entry-country.ts';

// E4-14 (D-273 item 5): a lifted limit reads a sample open-country list.
const accrueForRecheck = (
  options: Parameters<typeof accrueForRecheckBase>[0],
) => accrueForRecheckBase({ openCountries: sampleOpenCountries, ...options });

// E4-14 (D-273 item 5): accrual reads a sample open-country list.
const createGiveawayAccrualService = (
  ...[
    database,
    flags,
    currentRules,
    periodStart,
    clock,
    receiptEmail,
    onEntry,
    entries,
    periodEnd,
    openCountries = sampleOpenCountries,
  ]: Parameters<typeof createGiveawayAccrualServiceBase>
) =>
  createGiveawayAccrualServiceBase(
    database,
    flags,
    currentRules,
    periodStart,
    clock,
    receiptEmail,
    onEntry,
    entries,
    periodEnd,
    openCountries,
  );

// E4-14 (D-273 item 5): the reconciliation reads a sample open-country
// list.
const createGiveawayEntryReconciliationJob = (
  ...[
    database,
    flags,
    currentRules,
    periodStart,
    clock,
    onEntry,
    periodEnd,
    openCountries = sampleOpenCountries,
  ]: Parameters<typeof createGiveawayEntryReconciliationJobBase>
) =>
  createGiveawayEntryReconciliationJobBase(
    database,
    flags,
    currentRules,
    periodStart,
    clock,
    onEntry,
    periodEnd,
    openCountries,
  );

// E4-14 (D-273 item 5): the X entry reads a sample open-country list.
const createSocialEntryService = (
  ...[database, dependencies]: Parameters<typeof createSocialEntryServiceBase>
) =>
  createSocialEntryServiceBase(database, {
    openCountries: sampleOpenCountries,
    ...dependencies,
  });

// E4-14 (D-273 item 5): the ranking reads a sample open-country list.
const createTopTwentyReviewGate = (
  database: Parameters<typeof createTopTwentyReviewGateBase>[0],
  openCountries: readonly string[] = sampleOpenCountries,
) => createTopTwentyReviewGateBase(database, openCountries);

// E4-14 (D-273 item 5): the draw reads a sample open-country list.
const createDrawService = (
  ...[database, flags, alerts, dependencies]: Parameters<
    typeof createDrawServiceBase
  >
) =>
  createDrawServiceBase(database, flags, alerts, {
    openCountries: sampleOpenCountries,
    ...dependencies,
  });

const paidQuota = {
  resend: { tier: 'paid' as const, cap: 101 },
  brevo: { tier: 'paid' as const, cap: 301 },
};
const baseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
// E4-09 item 22 rule (a) and item 26 rule (e): sample published rules
// versions in item 15's pattern, with `placeholder: false` and `entriesFrom`
// set, so the entry-period start of item 16 is the start below.
const entriesFrom = '2026-10-01T00:00:00.000Z';
const firstRules = {
  rulesVersion: 'VS-GW1-20260925-r1',
  sha256: 'ab'.repeat(32),
  placeholder: false,
  entriesFrom,
};
const secondRules = {
  rulesVersion: 'VS-GW1-20261015-r1',
  sha256: 'cd'.repeat(32),
  placeholder: false,
  entriesFrom,
};
const periodStart = new Date(entriesFrom);
const fixedTime = new Date('2026-10-01T12:00:00.000Z');
// E4-09 item 11: a sample freeze (24 hours before a sample `launch.at`), the
// first instant that earns nothing.
const entriesClosed = new Date('2027-07-14T12:00:00.000Z');
const createFlagService = (
  database: Parameters<typeof createBaseFlagService>[0],
  giveaway: Parameters<typeof createBaseFlagService>[1] = {},
) =>
  createBaseFlagService(database, {
    currentRules: async () => firstRules,
    periodStart,
    openCountries: sampleOpenCountries,
    ...giveaway,
    emailQuota: paidQuota,
  });

test('maintenance reads the published revision and hash used by Astro', async () => {
  // The shipped current version is the placeholder (P-012, P-048); the
  // stamp is what its content file holds.
  const source = await readFile(
    'src/content/giveaway-rules/VS-GW1-20261228-r1.md',
    'utf8',
  );
  const field = (name: string) =>
    source.match(new RegExp(`^${name}: '?([^'\\n]*)'?$`, 'mu'))?.[1];
  assert.deepEqual(await currentRulesFromFiles(), {
    rulesVersion: field('rulesVersion'),
    sha256: field('sha256'),
    placeholder: field('placeholder') === 'true',
    entriesFrom: field('entriesFrom') === 'null' ? null : field('entriesFrom'),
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
    await enterWithSampleCountry(f.owner, member.id);
    return member.id;
  }

  const id = randomUUID();
  const email = `${id}@example.test`;
  await f.owner.execute({
    text: `INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
           VALUES ($1, $2, $2, 'example.test', $3)`,
    values: [id, email, status],
  });
  await enterWithSampleCountry(f.owner, id);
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
      await createGiveawayAccrualService(
        f.app,
        flags,
        () => firstRules,
        periodStart,
      ).accrue(id, 'base');
      assert.equal((await entries(f.owner, id)).length, 0, status);
    }
    assert.deepEqual(
      await createGiveawayEntryReconciliationJob(
        f.app,
        flags,
        async () => firstRules,
        periodStart,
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
      await createGiveawayAccrualService(
        f.app,
        flags,
        () => firstRules,
        periodStart,
      ).accrue(id, 'base');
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
    const accrue = createGiveawayAccrualService(
      f.app,
      flags,
      () => firstRules,
      periodStart,
    );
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
        periodStart,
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
      periodStart,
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
    await enterWithSampleCountry(f.owner, subscriberId);
    assert.ok(verificationUrl);
    const token = new URL(verificationUrl).searchParams.get('token');
    assert.ok(token);

    const flags = createFlagService(f.app);
    await flags.set('giveaway.open', true, 'e7-04-test');
    const complete = createVerificationCompletionService(f.app, {
      clock: () => fixedTime,
      giveaway: {
        flags,
        currentRules: () => firstRules,
        periodStart,
        openCountries: sampleOpenCountries,
      },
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
      periodStart,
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
      createGiveawayAccrualService(
        f.app,
        flags,
        () => ({
          ...firstRules,
          sha256: 'invalid',
        }),
        periodStart,
      ).accrue(referrer, 'base'),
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
    await enterWithSampleCountry(f.owner, referred);
    const edgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state)
             VALUES ($1, $2, $3, 'attributed')`,
      values: [edgeId, referrer, referred],
    });
    const complete = createVerificationCompletionService(f.app, {
      clock: () => fixedTime,
      giveaway: {
        flags,
        currentRules: () => firstRules,
        periodStart,
        openCountries: sampleOpenCountries,
      },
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
    await enterWithSampleCountry(f.owner, later);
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
      periodStart,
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
      periodStart,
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
      periodStart,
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
      periodStart,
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
    // E4-09 item 11: the close is the sample freeze, injected.
    const closedAccrual = () =>
      createGiveawayAccrualService(
        f.app,
        flags,
        () => firstRules,
        periodStart,
        undefined,
        undefined,
        undefined,
        undefined,
        entriesClosed,
      );
    const job = createGiveawayEntryReconciliationJob(
      f.app,
      flags,
      async () => firstRules,
      periodStart,
      undefined,
      undefined,
      entriesClosed,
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
      await closedAccrual().accrue(entitled, 'referral', lateEdgeId),
      false,
    );
    await assert.rejects(job.run(1_001), RangeError);
    const afterClose = createGiveawayEntryReconciliationJob(
      f.app,
      flags,
      async () => firstRules,
      periodStart,
      undefined,
      undefined,
      entriesClosed,
    );
    assert.deepEqual(await afterClose.run(1), { checked: 0, accrued: 0 });
    assert.equal(await closedAccrual().accrue(late, 'base'), false);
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
        new Date(entriesClosed.getTime() - 12 * 60 * 60 * 1_000),
      );
      await enterWithSampleCountry(f.owner, id);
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
        // E4-09 item 11: the close is the sample freeze, injected.
        giveaway: {
          flags,
          currentRules: () => firstRules,
          periodStart,
          periodEnd: entriesClosed,
          openCountries: sampleOpenCountries,
        },
      });

    // The last instant before the close.
    const inside = await referredPerson();
    assert.equal(
      (await verifyAt(new Date(entriesClosed.getTime() - 1))(inside.token))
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

    // At the closing instant: verification and the referral both complete,
    // and neither earns an entry.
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
        periodStart,
        undefined,
        undefined,
        entriesClosed,
      ).run(10),
      { checked: 0, accrued: 0 },
    );
    assert.equal((await entries(f.owner, after.id)).length, 0);
    assert.equal((await entries(f.owner, referrer)).length, 2);
  } finally {
    await f.dispose();
  }
});

// ---------------------------------------------------------------------------
// E4-07: joining, referred friends and the cap.

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Method = 'base' | 'referral';

const shipped: GiveawayEntryLimits =
  getCampaignSettings().campaign.giveaway1.entries;
const noReceipt = async () => false;

function stubFlags(on: readonly FlagKey[] = ['giveaway.open']) {
  return { isEnabled: async (key: FlagKey) => on.includes(key) };
}

/** A verified Steam member with the given joining result (E4-03). */
async function member(
  f: Fixture,
  limited: boolean | null = null,
  status = 'verified',
): Promise<string> {
  const id = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
             email_domain, verified_at, steam_limited, steam_limited_ack_at,
             steam_checked_at)
           VALUES ($1, $2, $3, $4, $4, 'example.test',
             CASE WHEN $3 = 'verified' THEN $5::timestamptz END, $6::boolean,
             CASE WHEN $6::boolean THEN $5::timestamptz END, $5::timestamptz)`,
    values: [
      id,
      freshSteamId(),
      status,
      `${id}@example.test`,
      fixedTime,
      limited,
    ],
  });
  await enterWithSampleCountry(f.owner, id);
  return id;
}

/** A friend who became a verified member through the referrer's link. */
async function friendOf(
  f: Fixture,
  referrerId: string,
  confirmedAt = fixedTime,
): Promise<{ friendId: string; edgeId: string }> {
  const friendId = await member(f);
  const edgeId = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
           VALUES ($1, $2, $3, 'confirmed', $4)`,
    values: [edgeId, referrerId, friendId, confirmedAt],
  });
  return { friendId, edgeId };
}

async function counts(f: Fixture, subscriberId: string) {
  const row = await f.owner.readOne<{
    base: number;
    referral: number;
    live: number;
  }>({
    text: `SELECT count(*) FILTER (WHERE method = 'base')::int AS base,
                  count(*) FILTER (WHERE method = 'referral')::int AS referral,
                  count(*) FILTER (WHERE voided_at IS NULL)::int AS live
           FROM giveaway_entry WHERE subscriber_id = $1`,
    values: [subscriberId],
  });
  return { base: row!.base, referral: row!.referral, live: row!.live };
}

function accrual(
  f: Fixture,
  entries: GiveawayEntryLimits = shipped,
  onEntry?: (method: Method) => void,
  rules = firstRules,
) {
  return createGiveawayAccrualService(
    f.app,
    stubFlags(),
    () => rules,
    periodStart,
    () => fixedTime,
    noReceipt,
    onEntry,
    entries,
    entriesClosed,
  );
}

const missing = (f: Fixture, entries: GiveawayEntryLimits = shipped) =>
  createGiveawayEntryRepository(f.app).missingEntitlements(
    periodStart,
    entriesClosed,
    1_000,
    entries,
    sampleOpenCountries,
  );

test('E4-07 table: entries per kind and the cap, for the shipped settings and each setting changed', async () => {
  const f = await fixture();
  try {
    // BP §8.4 through the registry: join 1, 1 per friend, at most 3, cap 10.
    assert.deepEqual(
      { ...shipped, xShare: undefined },
      {
        join: 1,
        referralPerFriend: 1,
        referralMax: 3,
        cap: 10,
        xShare: undefined,
      },
    );
    const table: readonly {
      name: string;
      entries: GiveawayEntryLimits;
      friends: number;
      status?: string;
      expected: { base: number; referral: number };
    }[] = [
      {
        name: 'shipped: 1 for joining and 1 per friend, at most 3',
        entries: shipped,
        friends: 5,
        expected: { base: 1, referral: 3 },
      },
      {
        name: 'join 0: no joining entry',
        entries: { ...shipped, join: 0 },
        friends: 2,
        expected: { base: 0, referral: 2 },
      },
      {
        name: 'referralPerFriend 0: no referral entry',
        entries: { ...shipped, referralPerFriend: 0 },
        friends: 2,
        expected: { base: 1, referral: 0 },
      },
      {
        name: 'referralMax 1: one friend counts',
        entries: { ...shipped, referralMax: 1 },
        friends: 3,
        expected: { base: 1, referral: 1 },
      },
      {
        name: 'cap 2: two entry rows in all',
        entries: { ...shipped, cap: 2 },
        friends: 3,
        expected: { base: 1, referral: 1 },
      },
      {
        name: 'cap 1: the joining entry only',
        entries: { ...shipped, cap: 1 },
        friends: 2,
        expected: { base: 1, referral: 0 },
      },
      {
        name: 'unverified member: nothing',
        entries: shipped,
        friends: 2,
        status: 'pending',
        expected: { base: 0, referral: 0 },
      },
    ];
    for (const row of table) {
      const events: Method[] = [];
      const referrer = await member(f, null, row.status);
      const edges: string[] = [];
      for (let index = 0; index < row.friends; index += 1) {
        edges.push(
          (
            await friendOf(
              f,
              referrer,
              new Date(fixedTime.getTime() + index * 1_000),
            )
          ).edgeId,
        );
      }
      const service = accrual(f, row.entries, (method) => events.push(method));
      const credited = [await service.accrue(referrer, 'base')];
      for (const edgeId of edges)
        credited.push(await service.accrue(referrer, 'referral', edgeId));
      // Repeating every accrual credits nothing more.
      for (const edgeId of edges)
        assert.equal(
          await service.accrue(referrer, 'referral', edgeId),
          false,
          row.name,
        );
      assert.equal(await service.accrue(referrer, 'base'), false, row.name);
      const { base, referral } = await counts(f, referrer);
      assert.deepEqual({ base, referral }, row.expected, row.name);
      assert.equal(
        credited.filter(Boolean).length,
        row.expected.base + row.expected.referral,
        row.name,
      );
      assert.deepEqual(
        events.sort(),
        [
          ...Array<Method>(row.expected.base).fill('base'),
          ...Array<Method>(row.expected.referral).fill('referral'),
        ],
        row.name,
      );
      // The referral entries are the first friends', in order.
      const sources = await f.owner.list<{ source_edge_id: string }>(
        {
          text: `SELECT source_edge_id::text FROM giveaway_entry
                 WHERE subscriber_id = $1 AND method = 'referral'`,
          values: [referrer],
        },
        10,
      );
      assert.deepEqual(
        sources.map((entry) => entry.source_edge_id).sort(),
        edges.slice(0, row.expected.referral).sort(),
        row.name,
      );
      // Reconciliation has nothing left that accrual would credit.
      assert.deepEqual(
        (await missing(f, row.entries)).filter(
          (candidate) => candidate.subscriberId === referrer,
        ),
        [],
        row.name,
      );
    }
  } finally {
    await f.dispose();
  }
});

test('E4-07: steam_limited true earns no entry; false and null earn the joining entry, at verification and as a referrer', async () => {
  const f = await fixture();
  try {
    const service = accrual(f);
    for (const [limited, expected] of [
      [true, { base: 0, referral: 0 }],
      [false, { base: 1, referral: 1 }],
      [null, { base: 1, referral: 1 }],
    ] as const) {
      const label = `steam_limited = ${String(limited)}`;
      const referrer = await member(f, limited);
      const { friendId } = await friendOf(f, referrer);
      // The friend's verification credits the friend and the referrer.
      assert.deepEqual(
        await service.accrueForVerification(friendId),
        limited === true ? ['base'] : ['base', 'referral'],
        label,
      );
      assert.equal(
        await service.accrue(referrer, 'base'),
        expected.base === 1,
        label,
      );
      const { base, referral } = await counts(f, referrer);
      assert.deepEqual({ base, referral }, expected, label);
      assert.deepEqual(
        (await missing(f)).filter(
          (candidate) => candidate.subscriberId === referrer,
        ),
        [],
        label,
      );
    }
    // A limited friend still becomes a verified member: their referrer is
    // credited, and the friend is not.
    const referrer = await member(f);
    const friend = await member(f, true);
    const edgeId = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
             VALUES ($1, $2, $3, 'confirmed', $4)`,
      values: [edgeId, referrer, friend, fixedTime],
    });
    assert.deepEqual(await service.accrueForVerification(friend), ['referral']);
    assert.deepEqual(await counts(f, friend), {
      base: 0,
      referral: 0,
      live: 0,
    });
  } finally {
    await f.dispose();
  }
});

function recheckFor(
  f: Fixture,
  options: {
    flags?: readonly FlagKey[];
    rules?: () => { rulesVersion: string; sha256: string };
    events?: Method[];
    now?: () => Date;
  } = {},
) {
  const flags = stubFlags(options.flags ?? ['steam.profile', 'giveaway.open']);
  return createSteamRecheck({
    database: f.app,
    flags,
    provider: { limited: async () => false },
    cooldownMinutes: 10,
    clock: options.now ?? (() => fixedTime),
    onLifted: accrueForRecheck({
      flags,
      currentRules: options.rules ?? (() => firstRules),
      periodStart,
      periodEnd: entriesClosed,
      receipt: createTransactionalEmailProducers(f.app, () => fixedTime)
        .receipt,
      onEntry: (method) => options.events?.push(method),
    }),
  });
}

async function limitedReferrer(f: Fixture, friends: number) {
  const referrer = await member(f, true);
  const steamId64 = (await f.owner.readOne<{ steam_id64: string }>({
    text: 'SELECT steam_id64 FROM subscriber WHERE id = $1',
    values: [referrer],
  }))!.steam_id64;
  const edges: string[] = [];
  const service = accrual(f);
  for (let index = 0; index < friends; index += 1) {
    const { friendId, edgeId } = await friendOf(
      f,
      referrer,
      new Date(fixedTime.getTime() + index * 1_000),
    );
    // While the referrer is limited, a friend's verification credits the
    // friend only (PL-OQ-12).
    assert.deepEqual(await service.accrueForVerification(friendId), ['base']);
    edges.push(edgeId);
  }
  assert.deepEqual(await counts(f, referrer), {
    base: 0,
    referral: 0,
    live: 0,
  });
  return { referrer, steamId64, edges };
}

async function limitRow(f: Fixture, id: string) {
  return f.owner.readOne<{
    steam_limited: boolean | null;
    steam_rechecked_at: Date | null;
  }>({
    text: 'SELECT steam_limited, steam_rechecked_at FROM subscriber WHERE id = $1',
    values: [id],
  });
}

test('E4-07 item 2: a lifted limit and the entries it credits commit together, the joining entry and each earlier friend up to referralMax', async () => {
  const f = await fixture();
  try {
    const events: Method[] = [];
    const { referrer, steamId64, edges } = await limitedReferrer(f, 4);
    assert.deepEqual(await recheckFor(f, { events }).recheck(steamId64), {
      kind: 'lifted',
    });
    assert.deepEqual(await limitRow(f, referrer), {
      steam_limited: false,
      steam_rechecked_at: fixedTime,
    });
    assert.deepEqual(await counts(f, referrer), {
      base: 1,
      referral: 3,
      live: 4,
    });
    const rows = await f.owner.list<{
      method: string;
      source_edge_id: string | null;
      rules_version: string;
      rules_sha256: Buffer;
    }>(
      {
        text: `SELECT method, source_edge_id::text, rules_version, rules_sha256
               FROM giveaway_entry WHERE subscriber_id = $1`,
        values: [referrer],
      },
      10,
    );
    // The three oldest friends count; the fourth is beyond referralMax.
    assert.deepEqual(
      rows
        .filter((row) => row.method === 'referral')
        .map((row) => row.source_edge_id)
        .sort(),
      edges.slice(0, 3).sort(),
    );
    for (const row of rows) {
      assert.equal(row.rules_version, firstRules.rulesVersion);
      assert.equal(row.rules_sha256.toString('hex'), firstRules.sha256);
    }
    assert.deepEqual(events.sort(), [
      'base',
      'referral',
      'referral',
      'referral',
    ]);
    const receipts = await f.owner.readOne<{ count: number }>({
      text: `SELECT count(*)::int AS count FROM email_send
             WHERE subscriber_id = $1 AND template = 'giveaway_entry_receipt'`,
      values: [referrer],
    });
    assert.equal(receipts?.count, 1);
    assert.deepEqual(
      (await missing(f)).filter((row) => row.subscriberId === referrer),
      [],
    );
    // A second re-check is not offered: nothing more is credited.
    assert.deepEqual(await recheckFor(f, { events }).recheck(steamId64), {
      kind: 'not_limited',
    });
    assert.equal(events.length, 4);
    assert.equal((await counts(f, referrer)).live, 4);
  } finally {
    await f.dispose();
  }
});

test('E4-07 item 2: a failed accrual rolls the lift back; the member stays limited and the route answers its failure outcome', async () => {
  const f = await fixture();
  try {
    const events: Method[] = [];
    const { referrer, steamId64 } = await limitedReferrer(f, 2);
    const service = recheckFor(f, {
      events,
      rules: () => ({ ...firstRules, sha256: 'invalid' }),
    });
    const session = await seedSteamSession(f.app, steamId64);
    const route = createSteamRecheckRoute({
      resolveSession: (cookies, touch) =>
        resolvePageSession(cookies, touch, f.app),
      recheck: (id) => service.recheck(id),
    });
    const response = await route({
      request: new Request('https://velskins.example/api/me/steam-recheck', {
        method: 'POST',
        body: new URLSearchParams({ csrf: session.csrf }),
      }),
      cookies: session.cookies,
    } as never);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: { code: 'unavailable', message: memberStatusCopy.steam.failed },
    });
    assert.deepEqual(await limitRow(f, referrer), {
      steam_limited: true,
      steam_rechecked_at: null,
    });
    assert.deepEqual(await counts(f, referrer), {
      base: 0,
      referral: 0,
      live: 0,
    });
    assert.deepEqual(events, []);
    // The service itself rejects rather than answering `lifted`.
    await assert.rejects(
      recheckFor(f, {
        events,
        rules: () => ({ ...firstRules, sha256: 'invalid' }),
        now: () => new Date(fixedTime.getTime() + 11 * 60_000),
      }).recheck(steamId64),
      /rules hash is invalid/u,
    );
    assert.equal((await limitRow(f, referrer))?.steam_limited, true);
  } finally {
    await f.dispose();
  }
});

test('E4-07 item 2: two concurrent re-checks credit once, and so do concurrent lift steps', async () => {
  const f = await fixture();
  try {
    const events: Method[] = [];
    const { referrer, steamId64 } = await limitedReferrer(f, 2);
    const outcomes = await Promise.all([
      recheckFor(f, { events }).recheck(steamId64),
      recheckFor(f, { events }).recheck(steamId64),
    ]);
    assert.deepEqual(
      outcomes.filter((outcome) => outcome.kind === 'lifted').length,
      1,
    );
    assert.deepEqual(await counts(f, referrer), {
      base: 1,
      referral: 2,
      live: 3,
    });
    assert.deepEqual(events.sort(), ['base', 'referral', 'referral']);

    // The step on its own, eight times at once for one member: the row lock
    // and the unique key credit each entry once.
    const stepEvents: Method[] = [];
    const other = await member(f);
    for (let index = 0; index < 5; index += 1) await friendOf(f, other);
    const step = accrueForRecheck({
      flags: stubFlags(),
      currentRules: () => firstRules,
      periodStart,
      onEntry: (method) => stepEvents.push(method),
    });
    const afterCommits = await Promise.all(
      Array.from({ length: 8 }, () =>
        withTransaction(f.app, (connection) => step(connection, other)),
      ),
    );
    for (const afterCommit of afterCommits) afterCommit();
    assert.deepEqual(await counts(f, other), {
      base: 1,
      referral: 3,
      live: 4,
    });
    assert.deepEqual(stepEvents.sort(), [
      'base',
      'referral',
      'referral',
      'referral',
    ]);
  } finally {
    await f.dispose();
  }
});

test('E4-07 item 2: with giveaway.open off a lift credits nothing; reconciliation finds the entries once it is on', async () => {
  const f = await fixture();
  try {
    const events: Method[] = [];
    const { referrer, steamId64, edges } = await limitedReferrer(f, 4);
    assert.deepEqual(
      await recheckFor(f, { events, flags: ['steam.profile'] }).recheck(
        steamId64,
      ),
      { kind: 'lifted' },
    );
    assert.equal((await limitRow(f, referrer))?.steam_limited, false);
    assert.deepEqual(await counts(f, referrer), {
      base: 0,
      referral: 0,
      live: 0,
    });
    assert.deepEqual(events, []);
    // Now eligible: the joining entry and the three oldest friends.
    assert.deepEqual(
      (await missing(f))
        .filter((row) => row.subscriberId === referrer)
        .map((row) => row.sourceEdgeId),
      [null, ...edges.slice(0, 3)],
    );
  } finally {
    await f.dispose();
  }
});

test('E4-07: concurrent referral accruals for one member never pass referralMax or the cap', async () => {
  const f = await fixture();
  try {
    for (const entries of [shipped, { ...shipped, cap: 3 }]) {
      const events: Method[] = [];
      const referrer = await member(f);
      const edges: string[] = [];
      for (let index = 0; index < 6; index += 1)
        edges.push((await friendOf(f, referrer)).edgeId);
      await Promise.all([
        accrual(f, entries, (method) => events.push(method)).accrue(
          referrer,
          'base',
        ),
        ...edges.map((edgeId) =>
          accrual(f, entries, (method) => events.push(method)).accrue(
            referrer,
            'referral',
            edgeId,
          ),
        ),
      ]);
      const { base, referral } = await counts(f, referrer);
      assert.ok(referral <= entries.referralMax);
      assert.ok(base + referral <= entries.cap);
      assert.equal(base + referral, Math.min(entries.cap, 1 + 3));
      assert.equal(events.length, base + referral);
    }
  } finally {
    await f.dispose();
  }
});

const drawChain: ChainInfo = {
  public_key:
    '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  period: 3,
  genesis_time: 1692803367,
  hash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  groupHash: 'f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e',
  schemeID: 'bls-unchained-g1-rfc9380',
  metadata: { beaconID: 'quicknet' },
};
const drawBeacon: RandomnessBeacon = {
  round: 101,
  randomness:
    '966d0eee13f38469fa8a5f8d06f1d9c4cc65c96d18730510109b681f4c0296f0',
  signature:
    '8e4812d08192220e1f7822bae97d7a2f196c73c421927c28d39257b3792b986674e4395323c78dc2a93041e3fc1eaa22',
};

test('E4-07 item 8: a limited member, a member at the cap and a referrer at referralMax leave missingEntitlements empty, the enable loop ends and the draw gate does not refuse', async () => {
  const f = await fixture();
  try {
    // A thousand limited members: one full page of the enable loop, which
    // would never end if they were returned and refused.
    await f.owner.execute({
      text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
               email_domain, verified_at, steam_limited, steam_limited_ack_at,
               steam_checked_at)
             SELECT gen_random_uuid(), (76561199100000000 + g)::text, 'verified',
                    'limited-' || g || '@example.test', 'limited-' || g || '@example.test',
                    'example.test', $1, true, $1, $1
             FROM generate_series(1, 1000) AS g`,
      values: [fixedTime],
    });
    const limited = await member(f, true);
    // At the cap: ten entry rows, and no joining entry yet.
    const atCap = await member(f);
    await seedGiveawayEntryRows(f.owner, atCap, shipped.cap, {
      includeBase: false,
    });
    // At referralMax: the joining entry and three friends, and a further
    // verified friend whose own entry is already recorded.
    const atMax = await member(f);
    await seedGiveawayEntryRows(f.owner, atMax, 1 + shipped.referralMax);
    const { friendId } = await friendOf(f, atMax);
    await seedGiveawayEntryRows(f.owner, friendId, 1);
    // One member is still owed the joining entry.
    const entitled = await member(f);
    assert.deepEqual(await missing(f), [
      { subscriberId: entitled, method: 'base', sourceEdgeId: null },
    ]);

    const flags = createFlagService(f.app, {
      currentRules: async () => firstRules,
      periodStart,
    });
    const timeout = new AbortController();
    await Promise.race([
      flags.set('giveaway.open', true, 'e4-07-test'),
      new Promise((_resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('the enable loop did not end')),
          60_000,
        );
        timeout.signal.addEventListener('abort', () => clearTimeout(timer));
      }),
    ]);
    timeout.abort();
    assert.deepEqual(await missing(f), []);
    assert.deepEqual(await counts(f, entitled), {
      base: 1,
      referral: 0,
      live: 1,
    });
    for (const id of [limited, atCap, atMax])
      assert.equal(
        (await counts(f, id)).base + (await counts(f, id)).referral,
        id === limited
          ? 0
          : id === atCap
            ? shipped.cap
            : 1 + shipped.referralMax,
      );

    const reviewIds = (
      await createTopTwentyReviewRepository(f.app).listCurrentMembers(
        20,
        sampleOpenCountries,
      )
    ).map((row) => row.subscriber_id);
    await createTopTwentyReviewGate(f.app).reviewCurrentTopTwenty(
      reviewIds.map((subscriberId) => ({ subscriberId, outcome: 'cleared' })),
      'operator',
    );
    // E4-09 item 27 rule (f): the activity check is recorded by a person,
    // and the draw is given the close and the winner response days.
    assert.equal(
      await createActivityCheckService(f.app, {
        flags: { isEnabled: async () => true },
      }).complete('founder:test'),
      'recorded',
    );
    const commitAt = entriesClosed;
    const draws = createDrawService(
      f.app,
      { isEnabled: async () => true },
      { send: async () => undefined },
      {
        clock: () => commitAt,
        config: {
          chainHash: drawChain.hash,
          publicKey: drawChain.public_key,
          relays: ['https://relay-one.test', 'https://relay-two.test'],
        },
        currentRules: async () => ({
          prizeCount: 1,
          rulesVersion: 'fixture-v1',
          rulesSha256: 'ab'.repeat(32),
        }),
        fetch: async (input) => {
          const url = String(input);
          if (url.endsWith('/info')) return Response.json(drawChain);
          if (url.endsWith('/public/latest'))
            return Response.json({ ...drawBeacon, round: 100 });
          return Response.json(drawBeacon);
        },
        periodStart,
        drawOpensAt: commitAt,
        winnerResponseDays: 7,
        reconcile: async () => undefined,
      },
    );
    // The gate's refusal would be "Unreconciled giveaway entries remain."
    const commitment = await draws.executeDraw('operator');
    assert.ok(commitment.id);
  } finally {
    await f.dispose();
  }
});

test('E4-07 item 9 (P-034): a voided referral entry still fills its place, and an un-void never lifts a member above referralMax or the cap', async () => {
  const f = await fixture();
  try {
    const voids = createReferralVoidService(f.app, () => fixedTime);
    for (const entries of [shipped, { ...shipped, cap: 3 }]) {
      const label = `cap ${entries.cap}`;
      const places = Math.min(entries.referralMax, entries.cap - 1);
      const referrer = await member(f);
      const service = accrual(f, entries);
      assert.equal(await service.accrue(referrer, 'base'), true);
      const friends: string[] = [];
      for (let index = 0; index < places; index += 1) {
        const { friendId, edgeId } = await friendOf(f, referrer);
        assert.equal(
          await service.accrue(referrer, 'referral', edgeId),
          true,
          label,
        );
        friends.push(friendId);
      }
      assert.equal(
        (await voids.voidReferral(friends[0]!, 'Bulk signups', 'admin.op'))
          .giveawayEntry,
        'voided',
        label,
      );
      // The voided entry still counts: a further friend earns nothing.
      const further = await friendOf(f, referrer);
      assert.equal(
        await service.accrue(referrer, 'referral', further.edgeId),
        false,
        label,
      );
      assert.deepEqual(
        (await missing(f, entries)).filter(
          (row) => row.subscriberId === referrer,
        ),
        [],
        label,
      );
      const steamId64 = (await f.owner.readOne<{ steam_id64: string }>({
        text: 'SELECT steam_id64 FROM subscriber WHERE id = $1',
        values: [referrer],
      }))!.steam_id64;
      // The JoinBlock count and the draw count only live rows.
      assert.equal(await memberEntryCount(f.app, steamId64), places, label);
      assert.equal(
        (await voids.unvoidReferral(friends[0]!, 'Reviewed', 'admin.op'))
          .giveawayEntry,
        'restored',
        label,
      );
      const after = await counts(f, referrer);
      assert.equal(after.referral, places, label);
      assert.ok(after.referral <= entries.referralMax, label);
      assert.ok(after.base + after.referral <= entries.cap, label);
      assert.equal(after.live, 1 + places, label);
      assert.equal(await memberEntryCount(f.app, steamId64), 1 + places);
    }
  } finally {
    await f.dispose();
  }
});

test('E4-07 seeded property: for any referral graph and settings, no member holds more than the cap or referralMax, a limited member holds none, and reconciliation leaves nothing it would refuse', async () => {
  const f = await fixture();
  try {
    const graph = fc.record({
      settings: fc.record({
        join: fc.integer({ min: 0, max: 1 }),
        referralPerFriend: fc.integer({ min: 0, max: 1 }),
        referralMax: fc.integer({ min: 0, max: 4 }),
        cap: fc.integer({ min: 1, max: 5 }),
      }),
      members: fc.array(fc.constantFrom<boolean | null>(true, false, null), {
        minLength: 1,
        maxLength: 6,
      }),
      // Each later member may have been referred by an earlier one.
      referrers: fc.array(fc.option(fc.nat(), { nil: undefined }), {
        maxLength: 5,
      }),
      order: fc.array(fc.nat(), { maxLength: 16 }),
    });
    await fc.assert(
      fc.asyncProperty(
        graph,
        async ({ settings, members, referrers, order }) => {
          const entries = { ...shipped, ...settings };
          const ids: string[] = members.map(() => randomUUID());
          await f.owner.execute({
            text: `INSERT INTO subscriber (id, steam_id64, status, email,
                     email_normalised, email_domain, verified_at, steam_limited,
                     steam_limited_ack_at, steam_checked_at)
                   SELECT m.id, m.steam_id64, 'verified', m.id::text || '@example.test',
                          m.id::text || '@example.test', 'example.test', $4,
                          m.limited, CASE WHEN m.limited THEN $4::timestamptz END, $4
                   FROM unnest($1::uuid[], $2::text[], $3::boolean[])
                     AS m(id, steam_id64, limited)`,
            values: [ids, ids.map(() => freshSteamId()), members, fixedTime],
          });
          const attempts: [string, Method, string | undefined][] = ids.map(
            (id) => [id, 'base', undefined],
          );
          const edges: [string, string, string][] = [];
          for (let index = 1; index < ids.length; index += 1) {
            const choice = referrers[index - 1];
            if (choice === undefined) continue;
            const referrer = ids[choice % index]!;
            const edgeId = randomUUID();
            edges.push([edgeId, referrer, ids[index]!]);
            attempts.push([referrer, 'referral', edgeId]);
          }
          if (edges.length > 0)
            await f.owner.execute({
              text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
                     SELECT e.id, e.referrer_id, e.referred_id, 'confirmed', $4
                     FROM unnest($1::uuid[], $2::uuid[], $3::uuid[])
                       AS e(id, referrer_id, referred_id)`,
              values: [
                edges.map((edge) => edge[0]),
                edges.map((edge) => edge[1]),
                edges.map((edge) => edge[2]),
                fixedTime,
              ],
            });
          // Accrual in an arbitrary order, some attempts repeated, at once.
          const sequence = [
            ...attempts,
            ...order.map((pick) => attempts[pick % attempts.length]!),
          ];
          const service = accrual(f, entries);
          await Promise.all(
            sequence.map(([id, method, edgeId]) =>
              service.accrue(id, method, edgeId),
            ),
          );
          // Reconciliation's candidates are exactly what accrual credits.
          const owed = (await missing(f, entries)).filter((row) =>
            ids.includes(row.subscriberId),
          );
          for (const row of owed)
            assert.equal(
              await service.accrue(
                row.subscriberId,
                row.method,
                row.sourceEdgeId ?? undefined,
              ),
              true,
            );
          assert.deepEqual(
            (await missing(f, entries)).filter((row) =>
              ids.includes(row.subscriberId),
            ),
            [],
          );
          const held = await f.owner.list<{ base: number; referral: number }>(
            {
              text: `SELECT
                       count(ge.id) FILTER (WHERE ge.method = 'base')::int AS base,
                       count(ge.id) FILTER (WHERE ge.method = 'referral')::int AS referral
                     FROM unnest($1::uuid[]) WITH ORDINALITY AS s(id, position)
                     LEFT JOIN giveaway_entry ge ON ge.subscriber_id = s.id
                     GROUP BY s.id, s.position ORDER BY s.position`,
              values: [ids],
            },
            10,
          );
          assert.equal(held.length, ids.length);
          for (const [index, { base, referral }] of held.entries()) {
            assert.ok(base + referral <= entries.cap);
            assert.ok(referral <= entries.referralMax);
            if (members[index] === true) assert.equal(base + referral, 0);
            if (entries.join === 0) assert.equal(base, 0);
            if (entries.referralPerFriend === 0) assert.equal(referral, 0);
          }
        },
      ),
      { seed: 20261227, numRuns: 1_000 },
    );
  } finally {
    await f.dispose();
  }
});

test('E4-09 item 11: an entry of each method earns just before the close and not at it, and reconciliation after the close credits only the earlier ones', async () => {
  const f = await fixture();
  try {
    const justBefore = new Date(entriesClosed.getTime() - 1);
    const afterClose = new Date(entriesClosed.getTime() + 60 * 60 * 1_000);
    const steamIdOf = async (id: string) =>
      (await f.owner.readOne<{ steam_id64: string }>({
        text: 'SELECT steam_id64 FROM subscriber WHERE id = $1',
        values: [id],
      }))!.steam_id64;
    const verifiedAt = async (id: string, at: Date) =>
      f.owner.execute({
        text: 'UPDATE subscriber SET verified_at = $2 WHERE id = $1',
        values: [id, at],
      });
    /** A verified Steam member who confirmed their e-mail at `at`. */
    async function memberAt(at: Date): Promise<string> {
      const id = await member(f);
      await verifiedAt(id, at);
      return id;
    }
    /** A friend who became a verified member through the link at `at`. */
    async function friendAt(referrerId: string, at: Date) {
      const friend = await friendOf(f, referrerId, at);
      await verifiedAt(friend.friendId, at);
      return friend;
    }
    const service = accrual(f);
    const referrer = await member(f);

    // Joining: verified just before the close earns the joining entry;
    // verified at the close earns nothing.
    const joinedBefore = await memberAt(justBefore);
    const joinedAtClose = await memberAt(entriesClosed);
    assert.equal(await service.accrue(joinedBefore, 'base'), true);
    assert.equal(await service.accrue(joinedAtClose, 'base'), false);

    // A friend: confirmed just before the close earns the referral entry;
    // confirmed at the close earns nothing.
    const friendBefore = await friendAt(referrer, justBefore);
    const friendAtClose = await friendAt(referrer, entriesClosed);
    assert.equal(
      await service.accrue(referrer, 'referral', friendBefore.edgeId),
      true,
    );
    assert.equal(
      await service.accrue(referrer, 'referral', friendAtClose.edgeId),
      false,
    );

    // The X share: done just before the close earns the entry; done at the
    // close is refused.
    const social = (at: Date) =>
      createSocialEntryService(f.app, {
        flags: stubFlags(['giveaway.open', 'giveaway.social_entries']),
        currentRules: () => firstRules,
        entries: getCampaignSettings().campaign.giveaway1.entries,
        clock: () => at,
        periodStart,
        periodEnd: entriesClosed,
      });
    const socialBefore = await member(f);
    const socialAtClose = await member(f);
    assert.deepEqual(
      await social(justBefore).submit({
        steamId64: await steamIdOf(socialBefore),
        entry: 'x_share',
        value: 'https://x.com/someone/status/1876543210',
      }),
      { kind: 'granted', entry: 'x_share' },
    );
    assert.deepEqual(
      await social(entriesClosed).submit({
        steamId64: await steamIdOf(socialAtClose),
        entry: 'x_share',
        value: 'https://x.com/someone/status/1876543211',
      }),
      { kind: 'refused', reason: 'not_eligible' },
    );
    const kinds = async (id: string) =>
      (
        await f.owner.list<{ method: string }>(
          {
            text: `SELECT method FROM giveaway_entry
                   WHERE subscriber_id = $1 ORDER BY method`,
            values: [id],
          },
          20,
        )
      ).map((row) => row.method);
    assert.deepEqual(await kinds(socialBefore), ['x_share']);
    assert.deepEqual(await kinds(socialAtClose), []);

    // Missed while nothing accrued them: a member and a friend just before
    // the close, and a member and a friend at it.
    const missedBefore = await memberAt(justBefore);
    const missedAtClose = await memberAt(entriesClosed);
    const missedFriendBefore = await friendAt(referrer, justBefore);
    const missedFriendAtClose = await friendAt(referrer, entriesClosed);

    // The reconciliation after the close credits only what was earned before
    // it: the joining entries of everyone verified before the close, and the
    // referral entry of the friend confirmed before it.
    const reconcile = createGiveawayEntryReconciliationJob(
      f.app,
      stubFlags(),
      async () => firstRules,
      periodStart,
      () => afterClose,
      undefined,
      entriesClosed,
    );
    assert.deepEqual(await reconcile.run(100), { checked: 7, accrued: 7 });
    assert.deepEqual(await reconcile.run(100), { checked: 0, accrued: 0 });
    for (const id of [
      referrer,
      joinedBefore,
      friendBefore.friendId,
      socialBefore,
      socialAtClose,
      missedBefore,
      missedFriendBefore.friendId,
    ])
      assert.equal((await counts(f, id)).base, 1, id);
    for (const id of [
      joinedAtClose,
      friendAtClose.friendId,
      missedAtClose,
      missedFriendAtClose.friendId,
    ])
      assert.deepEqual(await kinds(id), [], id);
    const sources = await f.owner.list<{ source_edge_id: string }>(
      {
        text: `SELECT source_edge_id::text FROM giveaway_entry
               WHERE subscriber_id = $1 AND method = 'referral'`,
        values: [referrer],
      },
      10,
    );
    assert.deepEqual(
      sources.map((row) => row.source_edge_id).sort(),
      [friendBefore.edgeId, missedFriendBefore.edgeId].sort(),
    );
    assert.deepEqual(
      (await missing(f)).filter((row) =>
        [
          joinedAtClose,
          friendAtClose.friendId,
          missedAtClose,
          missedFriendAtClose.friendId,
          referrer,
        ].includes(row.subscriberId),
      ),
      [],
    );
  } finally {
    await f.dispose();
  }
});

test('E5-07 presents checklist ticks independently and caps the displayed friend count', () => {
  assert.deepEqual(
    presentMemberEntries({ base: 0, referral: 4, xShare: 1 }, 3),
    {
      join: false,
      referrals: 3,
      x: true,
      total: 5,
    },
  );
  assert.deepEqual(
    presentMemberEntries({ base: 1, referral: 0, xShare: 0 }, 3),
    {
      join: true,
      referrals: 0,
      x: false,
      total: 1,
    },
  );
});

test('E5-07 formats minor units only when the value and currency are both set', () => {
  for (const [minor, currency, value] of [
    [null, 'USD', null],
    [1234n, null, null],
    [123400n, 'USD', '$1,234'],
    [1234n, 'USD', '$12.34'],
    [1234n, 'JPY', '¥1,234'],
  ] as const) {
    assert.equal(
      giveawayPrizeValue({ prizeValueMinor: minor, currency }),
      value,
    );
  }
});

test('E5-07 counts only the session member’s live rows by method', async () => {
  const f = await fixture();
  try {
    const member = await subscriber(f, 'verified');
    const other = await subscriber(f, 'verified');
    await seedGiveawayEntryRows(f.owner, member, 2);
    await seedGiveawayEntryRows(f.owner, member, 1, {
      includeBase: false,
      voidedAt: fixedTime,
    });
    await seedGiveawayEntryRows(f.owner, other, 3);
    for (const [id, method] of [
      [member, 'x_share'],
      [other, 'x_share'],
    ]) {
      await f.owner.execute({
        text: `INSERT INTO giveaway_entry
          (id, subscriber_id, method, entries, rules_version, rules_sha256)
          VALUES (gen_random_uuid(), $1, $2, 1, $3, decode($4, 'hex'))`,
        values: [id, method, firstRules.rulesVersion, firstRules.sha256],
      });
    }

    assert.deepEqual(
      await createGiveawayEntryRepository(f.app).liveEntriesByMethod(member),
      {
        base: 1,
        referral: 1,
        xShare: 1,
      },
    );
  } finally {
    await f.dispose();
  }
});
