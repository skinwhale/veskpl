import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import type { AppConfig } from '../src/server/config.ts';
import { createAdminHealthService } from '../src/server/admin/health.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import {
  canBroadcast,
  createBrevoProvider,
} from '../src/server/email/providers/brevo.ts';
import { createResendDispatcher } from '../src/server/email/resend-dispatch.ts';
import {
  emailSendingPlan,
  reportUnconfiguredTransactionalDomain,
  startTransactionalDomainCheck,
  transactionalDomainMissingEvent,
  transactionalSeedTest,
} from '../src/server/email/sending-domains.ts';
import { senderAddress } from '../src/server/email/template-layout.ts';
import type { Alert } from '../src/server/verification-rate/p1-webhook.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import {
  broadcastDomain,
  senderName,
  transactionalDomain,
} from './helpers/sending-domains.ts';

const at = new Date('2026-12-25T09:00:00.000Z');
const clock = (): Date => at;
const tokenSecret = 'sending-domains-test-secret-32-characters';
const baseUrl = 'https://velskins.test';

function brevo(domain: string | null, calls: string[] = []) {
  return createBrevoProvider('test-brevo-key', domain, 42, {
    fetch: async (url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url)}`);
      return new Response(null, { status: 204 });
    },
  });
}

test('E7-01 the From line is the email.fromName setting at hello@ on the domain', () => {
  assert.equal(
    senderAddress(transactionalDomain),
    `${senderName} <hello@${transactionalDomain}>`,
  );
  assert.equal(senderName, 'Velskins');
});

test('E7-01 the sending plan: an empty transactional domain stops Resend, an empty broadcast domain stops only broadcasting', () => {
  const configured = emailSendingPlan({
    transactionalDomain,
    brevo: brevo(broadcastDomain),
  });
  assert.equal(configured.transactionalDomain, transactionalDomain);
  assert.equal(configured.broadcastProvider?.sendingDomain, broadcastDomain);
  assert.ok(configured.contactProvider);

  const noTransactional = emailSendingPlan({
    transactionalDomain: null,
    brevo: brevo(broadcastDomain),
  });
  assert.equal(noTransactional.transactionalDomain, null);
  assert.ok(noTransactional.broadcastProvider);

  const contacts = brevo(null);
  const noBroadcast = emailSendingPlan({
    transactionalDomain,
    brevo: contacts,
  });
  assert.equal(noBroadcast.transactionalDomain, transactionalDomain);
  assert.equal(noBroadcast.broadcastProvider, null);
  assert.equal(noBroadcast.contactProvider, contacts);
  assert.equal(canBroadcast(contacts), false);

  const noBrevo = emailSendingPlan({ transactionalDomain, brevo: null });
  assert.equal(noBrevo.broadcastProvider, null);
  assert.equal(noBrevo.contactProvider, null);
});

test('E7-01 with no broadcast domain, Brevo contact sync and deletion keep working and nothing is sent', async () => {
  const calls: string[] = [];
  const provider = brevo(null, calls);
  await provider.upsertContact('person@example.test', 'Person@example.test');
  await provider.removeContact('person@example.test');
  await provider.deleteContact('person@example.test');
  assert.equal(calls.length, 3);
  await assert.rejects(
    provider.send({
      message: {
        from: `${senderName} <hello@${broadcastDomain}>`,
        to: 'person@example.test',
        subject: 'Broadcast',
        text: 'Body',
        html: '<p>Body</p>',
      },
      idempotencyKey: 'broadcast:1',
      headers: {},
    }),
    /brevo_sender_domain_invalid/u,
  );
  assert.equal(calls.length, 3);
});

test('E7-01 an empty transactional domain raises one P1 at maintenance start in production only', async () => {
  const sent: Alert[] = [];
  const alerts = { send: async (alert: Alert) => void sent.push(alert) };
  await reportUnconfiguredTransactionalDomain({
    transactionalDomain: null,
    nodeEnvironment: 'production',
    alerts,
    clock,
  });
  assert.deepEqual(sent, [
    {
      event: transactionalDomainMissingEvent,
      detail: { setting: 'email.transactionalDomain' },
      occurredAt: at,
      severity: 'P1',
    },
  ]);
  for (const [domain, environment] of [
    [transactionalDomain, 'production'],
    [null, 'test'],
    [null, 'development'],
  ] as const) {
    await reportUnconfiguredTransactionalDomain({
      transactionalDomain: domain,
      nodeEnvironment: environment,
      alerts,
      clock,
    });
  }
  assert.equal(sent.length, 1);

  const logs: string[] = [];
  await reportUnconfiguredTransactionalDomain({
    transactionalDomain: null,
    nodeEnvironment: 'production',
    alerts: {
      send: async () => {
        throw new Error('private alert endpoint detail');
      },
    },
    clock,
    writeLog: (line) => logs.push(line),
  });
  assert.equal(logs.length, 1);
  assert.match(logs[0], /alert_unavailable/u);
  assert.doesNotMatch(logs[0], /private alert endpoint detail/u);
});

test('E7-01 maintenance start: an empty transactional domain skips the seed test and the domain check and raises one P1', async () => {
  const sent: Alert[] = [];
  const checked: string[] = [];
  const created: string[] = [];
  const start = (domain: string | null) => ({
    seedTest: transactionalSeedTest(domain, (sendingDomain) => {
      created.push(sendingDomain);
      return { sendingDomain };
    }),
    check: startTransactionalDomainCheck({
      transactionalDomain: domain,
      nodeEnvironment: 'production',
      alerts: { send: async (alert: Alert) => void sent.push(alert) },
      clock,
      checkDomainAuthentication: async (sendingDomain) =>
        void checked.push(sendingDomain),
    }),
  });

  const empty = start(null);
  await empty.check;
  assert.equal(empty.seedTest, undefined);
  assert.deepEqual(created, []);
  assert.deepEqual(checked, []);
  assert.deepEqual(
    sent.map(({ event, severity }) => [event, severity]),
    [[transactionalDomainMissingEvent, 'P1']],
  );

  const configured = start(transactionalDomain);
  await configured.check;
  assert.deepEqual(configured.seedTest, { sendingDomain: transactionalDomain });
  assert.deepEqual(created, [transactionalDomain]);
  assert.deepEqual(checked, [transactionalDomain]);
  assert.equal(sent.length, 1);
});

async function withDatabase(
  run: (app: DatabasePool, owner: DatabasePool) => Promise<void>,
): Promise<void> {
  const databaseName = `velskins_e701_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${databaseName}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password =
    process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const owner = createPool(ownerUrl.toString());
  const app = createPool(appUrl.toString());
  try {
    await runMigrations(owner, {
      applicationRolePassword: appUrl.password,
      release: 'e7-01-test',
    });
    await run(app, owner);
  } finally {
    await app.close();
    await owner.close();
    await admin.execute({
      text: `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
    });
    await admin.close();
  }
}

async function subscriber(app: DatabasePool): Promise<string> {
  const id = randomUUID();
  await app.execute({
    text: `INSERT INTO subscriber
      (id, email, email_normalised, email_domain, status)
      VALUES ($1, $2, $2, 'example.test', 'pending')`,
    values: [id, `${id}@example.test`],
  });
  return id;
}

async function state(owner: DatabasePool, businessKey: string) {
  return (
    await owner.readOne<{ state: string; attempts: number }>({
      text: 'SELECT state, attempts FROM email_send WHERE business_key = $1',
      values: [businessKey],
    })
  )?.state;
}

test('E7-01 rows stay queued while their sending domain is empty, and the broadcast flag still gates a configured one', async () => {
  await withDatabase(async (app, owner) => {
    const requests: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url) => {
      requests.push(String(url));
      return Response.json({ id: 'unexpected' });
    }) as typeof globalThis.fetch;
    try {
      const id = await subscriber(app);
      const token = await createVerificationService(app, {
        clock,
        tokenSecret,
      }).issue(id, 'verify');
      const config = {
        emailTokenSecret: tokenSecret,
        emailBaseUrl: baseUrl,
        resendApiKey: 'secret-fixture-key',
        resendSendingDomain: null,
      } as AppConfig;
      const brevoCalls: string[] = [];
      let broadcastEnabled = true;
      const dispatcher = createResendDispatcher(
        app,
        config,
        { send: async () => assert.fail('no alert expected') },
        clock,
        undefined,
        {
          provider: brevo(null, brevoCalls),
          isEnabled: async () => broadcastEnabled,
        },
      );
      const verifyKey = `verify:${id}:${token.id}`;
      await dispatcher.queue({
        template: 'verification_test',
        subscriberId: id,
        provider: 'resend',
        businessKey: verifyKey,
        payload: { token_id: token.id },
      });
      const weeklyKey = `weekly:${id}`;
      await dispatcher.queue({
        template: 'weekly_campaign_update',
        subscriberId: id,
        provider: 'brevo',
        businessKey: weeklyKey,
        payload: { snapshot_id: randomUUID(), status_token_id: token.id },
      });

      // (a) and (b): both domains empty, nothing is dispatched.
      const empty = await dispatcher.dispatch(10);
      assert.equal(empty.sent, 0);
      assert.equal(empty.unregistered, 2);
      assert.equal(await state(owner, verifyKey), 'queued');
      assert.equal(await state(owner, weeklyKey), 'queued');
      assert.deepEqual(requests, []);
      assert.deepEqual(brevoCalls, []);
      assert.equal((await dispatcher.health()).unregisteredQueued, 2);

      // The broadcast domain is set but the flag is off: the row is paused.
      broadcastEnabled = false;
      const flagOff = createResendDispatcher(
        app,
        config,
        { send: async () => assert.fail('no alert expected') },
        clock,
        undefined,
        {
          provider: brevo(broadcastDomain, brevoCalls),
          isEnabled: async () => broadcastEnabled,
        },
      );
      const paused = await flagOff.dispatch(10);
      assert.equal(paused.sent, 0);
      assert.equal(paused.broadcastPaused, 1);
      assert.equal(paused.unregistered, 1);
      assert.equal(await state(owner, weeklyKey), 'queued');
      assert.deepEqual(brevoCalls, []);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test('E7-01 a configured transactional domain dispatches through Resend from the setting', async () => {
  await withDatabase(async (app, owner) => {
    const sends: { from: string }[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url, init) => {
      assert.equal(String(url), 'https://api.resend.com/emails');
      sends.push(JSON.parse(String(init?.body)));
      return Response.json({ id: 'resend-fixture-id' });
    }) as typeof globalThis.fetch;
    try {
      const id = await subscriber(app);
      const token = await createVerificationService(app, {
        clock,
        tokenSecret,
      }).issue(id, 'verify');
      const dispatcher = createResendDispatcher(
        app,
        {
          emailTokenSecret: tokenSecret,
          emailBaseUrl: baseUrl,
          resendApiKey: 'secret-fixture-key',
          resendSendingDomain: transactionalDomain,
        } as AppConfig,
        { send: async () => undefined },
        clock,
      );
      const key = `verify:${id}:${token.id}`;
      await dispatcher.queue({
        template: 'verification_test',
        subscriberId: id,
        provider: 'resend',
        businessKey: key,
        payload: { token_id: token.id },
      });
      const result = await dispatcher.dispatch(1);
      assert.equal(result.sent, 1);
      assert.equal(await state(owner, key), 'sent');
      assert.equal(sends[0]?.from, senderAddress(transactionalDomain));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test('E7-01 admin health reports an empty transactional domain as not configured without a DNS lookup', async () => {
  await withDatabase(async (app) => {
    const configuration = {
      verificationRate: {
        baselineDays: 7,
        cohortHours: 24,
        collapsePercent: 50,
        minimumSignups: 50,
      },
      referralAttribution: {
        baselineDays: 7,
        cohortHours: 24,
        dropPercent: 50,
        minimumSignups: 50,
      },
      resendDomainAuthentication: {
        dkimExpectedValue: 'p=test',
        rsendCnameExpectedTarget: 'rsend.example.test',
        sendCnameExpectedTarget: 'send.example.test',
      },
      resendSendingDomain: null,
      emailQuota: {
        resend: { tier: 'free', cap: 100 },
        brevo: { tier: 'free', cap: 300 },
      },
    } as AppConfig;
    const health = await createAdminHealthService(
      app,
      configuration,
      clock,
    ).health();
    assert.deepEqual(health.domainAuthentication, [
      {
        domain: null,
        state: 'not_configured',
        checkedAt: at,
        spf: { passed: false, reason: 'not_configured' },
        dkim: { passed: false, reason: 'not_configured' },
        dmarc: { passed: false, reason: 'not_configured', policy: null },
      },
    ]);
  });
});
