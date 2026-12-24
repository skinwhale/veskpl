import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import type { ReferralAttributionConfiguration } from '../src/server/config.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import type { ReferralAttributionHealthRepository } from '../src/server/db/referral-attribution-health.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { createReferralAttributionMaintenanceScheduler } from '../src/server/subscriber/maintenance.ts';
import { createFlagService } from '../src/server/flags/service.ts';
import { createAlertWebhookTransport } from '../src/server/verification-rate/p1-webhook.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import {
  createReferralAttributionHealth,
  runReferralAttributionCheck,
} from '../src/server/referral/attribution-health.ts';

import {
  seedSteamMember,
  signupFixtureSession,
} from './helpers/steam-member-fixture.ts';
import {
  createSteamSignInFixture,
  freshSteamId64,
} from './helpers/steam-sign-in.ts';

const measuredAt = new Date('2026-10-06T12:00:00.000Z');
const configuration: ReferralAttributionConfiguration = {
  baselineDays: 7,
  cohortHours: 24,
  dropPercent: 50,
  minimumSignups: 50,
};

function fakeRepository(
  current: { signups: number; attributed: number },
  baseline: { signups: number; attributed: number },
): ReferralAttributionHealthRepository {
  return {
    async counts(from, currentFrom, until) {
      assert.equal(from.toISOString(), '2026-09-28T12:00:00.000Z');
      assert.equal(currentFrom.toISOString(), '2026-10-05T12:00:00.000Z');
      assert.equal(until.toISOString(), measuredAt.toISOString());
      return { current, baseline };
    },
  };
}

test('attribution share collapse alerts at the threshold and not just above it', async () => {
  for (const [attributed, expected] of [
    [25, 'collapsed'],
    [26, 'healthy'],
  ] as const) {
    const alerts: unknown[] = [];
    const health = createReferralAttributionHealth(
      fakeRepository(
        { signups: 50, attributed },
        { signups: 100, attributed: 100 },
      ),
      configuration,
      async () => true,
      () => measuredAt,
    );
    const result = await runReferralAttributionCheck(health, async (alert) => {
      alerts.push(alert);
    });
    assert.equal(result.state, expected);
    assert.equal(result.current?.share, attributed / 50);
    assert.equal(alerts.length, expected === 'collapsed' ? 1 : 0);
    if (expected === 'collapsed') {
      assert.deepEqual(alerts[0], {
        baselineShare: 1,
        currentShare: 0.5,
        measuredAt,
        relativeDrop: 0.5,
        severity: 'P1',
      });
    }
  }
});

test('small cohort and zero baseline do not alert', async () => {
  for (const [current, baseline] of [
    [
      { signups: 49, attributed: 0 },
      { signups: 100, attributed: 50 },
    ],
    [
      { signups: 50, attributed: 0 },
      { signups: 100, attributed: 0 },
    ],
  ] as const) {
    let alerts = 0;
    const health = createReferralAttributionHealth(
      fakeRepository(current, baseline),
      configuration,
      async () => true,
      () => measuredAt,
    );
    const result = await runReferralAttributionCheck(health, async () => {
      alerts += 1;
    });
    assert.equal(result.state, 'warming_up');
    assert.equal(alerts, 0);
  }
});

test('referral flag off skips the aggregate query and alerts and reports disabled', async () => {
  let queries = 0;
  let alerts = 0;
  const health = createReferralAttributionHealth(
    {
      async counts() {
        queries += 1;
        throw new Error('must not query');
      },
    },
    configuration,
    async () => false,
    () => measuredAt,
  );
  const result = await runReferralAttributionCheck(health, async () => {
    alerts += 1;
  });
  assert.equal(result.state, 'disabled');
  assert.equal(result.current, null);
  assert.equal(result.baseline, null);
  assert.equal(queries, 0);
  assert.equal(alerts, 0);
});

test('real database attribution health counts edge rows, not signup ref hints', async () => {
  const adminUrl = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const name = `velskins_e1005_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${name}`;
  const appUrl = new URL(databaseUrl);
  appUrl.username = 'velskins_app';
  appUrl.password =
    process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const database = createPool(databaseUrl.toString());
  let app: DatabasePool | undefined;
  try {
    await runMigrations(database, {
      applicationRolePassword: appUrl.password,
      release: 'e10-05-attribution-test',
    });
    const applicationDatabase = createPool(appUrl.toString());
    app = applicationDatabase;
    const referrer = randomUUID();
    const baselineReferred = randomUUID();
    const currentReferred = randomUUID();
    const unlinked = randomUUID();
    for (const [id, createdAt, hadRef] of [
      [referrer, '2026-09-30T12:00:00.000Z', false],
      [baselineReferred, '2026-09-30T12:00:00.000Z', true],
      [currentReferred, '2026-10-06T11:00:00.000Z', true],
      [unlinked, '2026-10-06T11:00:00.000Z', true],
    ] as const) {
      await database.execute({
        text: `INSERT INTO subscriber (id, email, email_normalised, email_domain,
          status, created_at, signup_had_ref)
          VALUES ($1, $2, $2, 'example.test', 'pending', $3, $4)`,
        values: [id, `${id}@example.test`, createdAt, hadRef],
      });
    }
    for (const referred of [baselineReferred, currentReferred]) {
      await database.execute({
        text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state) VALUES ($1, $2, $3, 'attributed')`,
        values: [randomUUID(), referrer, referred],
      });
    }
    // Referral is off by default (E4-05); the monitor runs while it is on.
    const result = await createReferralService(applicationDatabase, {
      attributionConfiguration: { ...configuration, minimumSignups: 1 },
      isReferralEnabled: async () => true,
      clock: () => measuredAt,
    }).attributionHealth();
    assert.deepEqual(result.current, { signups: 2, attributed: 1, share: 0.5 });
    assert.deepEqual(result.baseline, {
      signups: 2,
      attributed: 1,
      share: 0.5,
    });
    assert.equal(result.state, 'healthy');
    assert.doesNotMatch(JSON.stringify(result), new RegExp(referrer, 'u'));

    // The e-mail step preserves the existing aggregate even when a caller
    // submits a valid signed capture with the form.
    await database.execute({
      text: `UPDATE subscriber SET status = 'verified', referral_code = $2,
        verified_at = $3 WHERE id = $1`,
      values: [referrer, 'ABCDEFGHJKMN', measuredAt],
    });
    const capture = createReferralCaptureService('e10-05-capture-secret', {
      clock: () => measuredAt,
    });
    const signed = capture.signRef(
      capture.capture(new URL('https://velskins.test/?ref=ABCDEFGHJKMN')),
    );
    assert.equal(capture.verifyRef(signed)?.ref, 'ABCDEFGHJKMN');
    const member = await seedSteamMember(applicationDatabase, measuredAt);
    const signup = createSignupService(applicationDatabase, {
      clock: () => measuredAt,
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      sendVerificationMail: async () => undefined,
    });
    const route = createSignupRoute({
      isSignupEnabled: async () => true,
      verifyTurnstile: async () => 'verified',
      consumeIpRateLimit: async () => 'ok',
      signup,
      resolveSession: async () => ({
        ...signupFixtureSession,
        steamId64: member.steam_id64,
      }),
      findMember: async () => member,
      flagChallengeTimeout: async () => undefined,
      ipPrefixPepper: 'e10-05-prefix-pepper',
      clock: () => measuredAt,
      monotonicClock: () => 0,
      sleep: async () => undefined,
    });
    const response = await route({
      clientAddress: '203.0.113.10',
      request: new Request('https://velskins.test/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'from-ref@example.test',
          turnstile_token: 'verified',
          csrf: signupFixtureSession.csrf,
          referral_capture: signed,
        }),
      }),
    } as never);
    assert.equal(response.status, 200);
    const edge = await database.readOne<{ count: string }>({
      text: `SELECT COUNT(*)::text AS count FROM referral_edge e
        JOIN subscriber s ON s.id = e.referred_id
        WHERE s.id = $1`,
      values: [member.id],
    });
    assert.equal(edge?.count, '0');
    assert.deepEqual(
      await createReferralService(applicationDatabase, {
        attributionConfiguration: { ...configuration, minimumSignups: 1 },
        isReferralEnabled: async () => true,
        clock: () => measuredAt,
      }).attributionHealth(),
      result,
    );

    // The same server-side capture used by ?ref=, carried through Steam
    // sign-in, must write an edge (E4-05). This catches a broken handoff
    // between signing and attribution.
    const friend = freshSteamId64();
    assert.equal(
      await createSteamSignInFixture({
        database: applicationDatabase,
        secret: 'e10-05-capture-secret',
        clock: () => measuredAt,
        isEnabled: async (key) => {
          assert.equal(key, 'referral.enabled');
          return true;
        },
      }).signIn(friend, { referral_capture: signed }),
      '/',
    );
    const steamEdge = await database.readOne<{ count: string }>({
      text: `SELECT COUNT(*)::text AS count FROM referral_edge e
        JOIN subscriber s ON s.id = e.referred_id
        WHERE s.steam_id64 = $1
          AND e.referrer_id = $2`,
      values: [friend, referrer],
    });
    assert.equal(steamEdge?.count, '1');

    await database.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', false, 'e10-05-test')`,
    });
    const disabled = await createReferralService(applicationDatabase, {
      clock: () => measuredAt,
    }).attributionHealth();
    assert.equal(disabled.state, 'disabled');
    assert.equal(disabled.current, null);
  } finally {
    await app?.close();
    await database.close();
    await admin.list(
      {
        text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
        values: [name],
      },
      10,
    );
    await admin.execute({ text: `DROP DATABASE "${name}"` });
    await admin.close();
  }
});

test('configured attribution maintenance delivers P1 at the drop threshold', async () => {
  const adminUrl = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const name = `velskins_e1005_alert_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${name}`;
  const appUrl = new URL(databaseUrl);
  appUrl.username = 'velskins_app';
  appUrl.password =
    process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const database = createPool(databaseUrl.toString());
  let app: DatabasePool | undefined;
  try {
    await runMigrations(database, {
      applicationRolePassword: appUrl.password,
      release: 'e10-05-attribution-alert-test',
    });
    app = createPool(appUrl.toString());
    const referrer = randomUUID();
    const baselineReferred = randomUUID();
    for (const [id, createdAt] of [
      [referrer, '2026-09-20T12:00:00.000Z'],
      [baselineReferred, '2026-10-01T12:00:00.000Z'],
    ] as const) {
      await database.execute({
        text: `INSERT INTO subscriber (id, email, email_normalised, email_domain,
          status, created_at) VALUES ($1, $2, $2, 'example.test', 'pending', $3)`,
        values: [id, `${id}@example.test`, createdAt],
      });
    }
    await database.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state) VALUES ($1, $2, $3, 'attributed')`,
      values: [randomUUID(), referrer, baselineReferred],
    });
    for (let index = 0; index < 50; index += 1) {
      const referred = randomUUID();
      await database.execute({
        text: `INSERT INTO subscriber (id, email, email_normalised, email_domain,
          status, created_at) VALUES ($1, $2, $2, 'example.test', 'pending', $3)`,
        values: [
          referred,
          `${referred}@example.test`,
          '2026-10-06T11:00:00.000Z',
        ],
      });
      if (index < 25) {
        await database.execute({
          text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state) VALUES ($1, $2, $3, 'attributed')`,
          values: [randomUUID(), referrer, referred],
        });
      }
    }
    await database.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', true, 'e10-05-test')`,
    });

    const delivered: unknown[] = [];
    const alerts = createAlertWebhookTransport(
      { url: 'https://alerts.example.test/p1', token: 'test-alert-token' },
      {
        fetch: async (input, init) => {
          assert.equal(input, 'https://alerts.example.test/p1');
          assert.equal(init?.method, 'POST');
          assert.equal(
            new Headers(init?.headers).get('Authorization'),
            'Bearer test-alert-token',
          );
          delivered.push(JSON.parse(String(init?.body)));
          return new Response(null, { status: 204 });
        },
      },
    );
    const flags = createFlagService(app);
    assert.equal(await flags.isEnabled('referral.enabled'), true);
    assert.equal(
      (
        await createReferralService(app, {
          attributionConfiguration: configuration,
          isReferralEnabled: () => flags.isEnabled('referral.enabled'),
          clock: () => measuredAt,
        }).attributionHealth()
      ).state,
      'collapsed',
    );
    const noOp = { async run() {} };
    const scheduler = createReferralAttributionMaintenanceScheduler(
      {
        expiry: noOp,
        rateLimitRetention: noOp,
        referralCounterRepair: noOp,
        reminder: noOp,
        strandedReferral: noOp,
        verificationRate: noOp,
        verificationTokenRetention: noOp,
      },
      {
        database: app,
        flags,
        configuration,
        alerts,
        clock: () => measuredAt,
        reportFailure: (job) => {
          throw new Error(`unexpected maintenance failure: ${job}`);
        },
      },
    );
    await scheduler.runCycle();
    assert.deepEqual(delivered, [
      {
        detail: {
          baseline_share: 1,
          current_share: 0.5,
          relative_drop: 0.5,
        },
        event: 'referral_attribution_collapsed',
        occurred_at: measuredAt.toISOString(),
        severity: 'P1',
      },
    ]);
  } finally {
    await app?.close();
    await database.close();
    await admin.list(
      {
        text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
        values: [name],
      },
      10,
    );
    await admin.execute({ text: `DROP DATABASE "${name}"` });
    await admin.close();
  }
});
