import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import {
  createBrevoContactSyncJob,
  runBrevoContactSync,
} from '../src/server/email/brevo-sync.ts';
import { createEmailService } from '../src/server/email/service.ts';
import { createBrevoProvider } from '../src/server/email/providers/brevo.ts';
import { createResendProvider } from '../src/server/email/providers/resend.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import {
  broadcastDomain,
  transactionalDomain,
} from './helpers/sending-domains.ts';

const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const now = new Date('2026-09-29T12:00:00.000Z');
let nextSteamId = 76561198000405000n;

async function fixture(
  beforeSteamMembership?: (owner: DatabasePool) => Promise<void>,
): Promise<{
  owner: DatabasePool;
  app: DatabasePool;
  close(): Promise<void>;
}> {
  const name = `velskins_e805_${randomUUID().replaceAll('-', '')}`;
  const root = createPool(adminUrl);
  await root.execute({ text: `CREATE DATABASE "${name}"` });
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const owner = createPool(ownerUrl.toString());
  if (beforeSteamMembership !== undefined) {
    const directory = await mkdtemp(join(tmpdir(), 'brevo-migration-'));
    try {
      const migrations = fileURLToPath(
        new URL('../src/server/db/migrations/', import.meta.url),
      );
      await cp(migrations, directory, {
        recursive: true,
        filter: (path) => path === migrations || basename(path) < '0086-',
      });
      await runMigrations(owner, {
        directory,
        applicationRolePassword: appPassword,
        release: 'before-steam-membership',
      });
      await beforeSteamMembership(owner);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  await runMigrations(owner, {
    applicationRolePassword: appPassword,
    release: 'e8-05-test',
  });
  const app = createPool(appUrl.toString());
  return {
    owner,
    app,
    async close() {
      await app.close();
      await owner.close();
      await root.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [name],
        },
        10,
      );
      await root.execute({ text: `DROP DATABASE "${name}"` });
      await root.close();
    },
  };
}

async function addSubscriber(
  db: DatabasePool,
  key: string,
  options: {
    status?: string;
    consent?: boolean;
    suppressed?: boolean;
    raw?: string;
  } = {},
) {
  const id = randomUUID();
  const status = options.status ?? 'verified';
  await db.execute({
    text: `INSERT INTO subscriber (id, email, email_normalised, email_domain, status,
      marketing_consent_at, marketing_consent_version, marketing_consent_source,
      email_submitted_at, verified_at, steam_id64)
      VALUES ($1, $2, $3, 'example.test', $4, $5, $6, $7, $8, $9, $10)`,
    values: [
      id,
      options.raw ?? key,
      key,
      status,
      options.consent === false ? null : now,
      options.consent === false ? null : 'v1',
      options.consent === false ? null : 'signup',
      now,
      status === 'verified' ? now : null,
      String(nextSteamId++),
    ],
  });
  if (options.suppressed)
    await db.execute({
      text: `INSERT INTO suppression (email_normalised, reason, source)
      VALUES ($1, 'manual', 'test')`,
      values: [key],
    });
  return id;
}

test('Brevo sync records only the verified member when a pending member shares the address', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const email = 'shared@example.test';
  const owner = await addSubscriber(f.owner, email);
  await addSubscriber(f.owner, email, { status: 'pending', consent: false });
  const upserts: string[] = [];
  const job = createBrevoContactSyncJob(
    f.app,
    { isEnabled: async () => true },
    {
      upsertContact: async (address) => {
        upserts.push(address);
      },
      removeContact: async () => assert.fail('no contact should be removed'),
    },
    () => now,
  );
  assert.deepEqual(await job.run(10), { paused: false, synced: 1 });
  assert.deepEqual(upserts, [email]);
  assert.deepEqual(
    await f.owner.list(
      {
        text: 'SELECT subscriber_id, email_normalised, listed FROM brevo_contact_sync',
      },
      10,
    ),
    [{ subscriber_id: owner, email_normalised: email, listed: true }],
  );
});

test('Brevo sync reconciles migrated e-mail-only listings and keeps an eligible shared Steam contact', async (t) => {
  const legacyOnly = 'legacy-only@example.test';
  const shared = 'legacy-shared@example.test';
  const legacyOnlyId = randomUUID();
  const sharedLegacyId = randomUUID();
  const f = await fixture(async (owner) => {
    for (const [id, email] of [
      [legacyOnlyId, legacyOnly],
      [sharedLegacyId, shared],
    ]) {
      await owner.execute({
        text: `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,
          marketing_consent_at,marketing_consent_version,marketing_consent_source)
          VALUES ($1,$2,$2,'example.test','verified',$3,$3,'v1','signup')`,
        values: [id, email, now],
      });
      await owner.execute({
        text: `INSERT INTO brevo_contact_sync (email_normalised,email,listed,synced_at)
          VALUES ($1,$1,true,$2)`,
        values: [email, now],
      });
    }
  });
  t.after(() => f.close());
  const cache = () =>
    f.owner.list(
      {
        text: 'SELECT subscriber_id,email_normalised,listed FROM brevo_contact_sync ORDER BY email_normalised',
      },
      5,
    );
  assert.deepEqual(await cache(), [
    { subscriber_id: legacyOnlyId, email_normalised: legacyOnly, listed: true },
    { subscriber_id: sharedLegacyId, email_normalised: shared, listed: true },
  ]);
  const steamId = await addSubscriber(f.owner, shared);
  const contacts = new Set([legacyOnly, shared]);
  const removed: string[] = [];
  const added: string[] = [];
  const job = createBrevoContactSyncJob(
    f.app,
    { isEnabled: async () => true },
    {
      upsertContact: async (address) => {
        added.push(address);
        contacts.add(address);
      },
      removeContact: async (address) => {
        removed.push(address);
        contacts.delete(address);
      },
    },
    () => now,
  );
  assert.deepEqual(await job.run(1), { synced: 1, paused: false });
  assert.deepEqual(removed, [legacyOnly]);
  assert.deepEqual(await job.run(10), { synced: 2, paused: false });
  assert.deepEqual(removed, [legacyOnly]);
  assert.deepEqual(added, [shared]);
  assert.deepEqual([...contacts], [shared]);
  assert.deepEqual(await cache(), [
    { subscriber_id: steamId, email_normalised: shared, listed: true },
  ]);
  assert.deepEqual(await job.run(10), { synced: 0, paused: false });
});

test('Brevo sync is capped, idempotent, resumable and removes withdrawn contacts', async () => {
  const f = await fixture();
  try {
    await addSubscriber(f.owner, 'a@example.test');
    await addSubscriber(f.owner, 'b@example.test');
    await addSubscriber(f.owner, 'c@example.test');
    await addSubscriber(f.owner, 'pending@example.test', { status: 'pending' });
    await addSubscriber(f.owner, 'unticked@example.test', { consent: false });
    await addSubscriber(f.owner, 'suppressed@example.test', {
      suppressed: true,
    });
    const calls: string[] = [];
    let failOnB = true;
    let enabled = true;
    const job = createBrevoContactSyncJob(
      f.app,
      { isEnabled: async () => enabled },
      {
        async upsertContact(key) {
          calls.push(`add:${key}`);
          if (key === 'b@example.test' && failOnB) {
            failOnB = false;
            throw new Error('provider down');
          }
        },
        async removeContact(key) {
          calls.push(`remove:${key}`);
        },
      },
      () => now,
    );
    assert.deepEqual(await job.run(1), { synced: 1, paused: false });
    assert.deepEqual(calls, ['add:a@example.test']);
    await assert.rejects(job.run(2), /provider down/u);
    assert.deepEqual(calls, ['add:a@example.test', 'add:b@example.test']);
    assert.deepEqual(await job.run(2), { synced: 2, paused: false });
    assert.deepEqual(calls, [
      'add:a@example.test',
      'add:b@example.test',
      'add:b@example.test',
      'add:c@example.test',
    ]);
    assert.deepEqual(await job.run(100), { synced: 0, paused: false });

    await f.owner.execute({
      text: `UPDATE subscriber SET marketing_consent_at = NULL,
      marketing_consent_version = NULL, marketing_consent_source = NULL
      WHERE email_normalised = 'a@example.test'`,
    });
    await f.owner.execute({
      text: `INSERT INTO suppression (email_normalised, reason, source)
      VALUES ('b@example.test', 'manual', 'test')`,
    });
    await f.owner.execute({
      text: `UPDATE subscriber SET status = 'unsubscribed'
      WHERE email_normalised = 'c@example.test'`,
    });
    assert.deepEqual(await job.run(100), { synced: 3, paused: false });
    assert.deepEqual(calls.slice(-3), [
      'remove:a@example.test',
      'remove:b@example.test',
      'remove:c@example.test',
    ]);
    assert.deepEqual(await job.run(100), { synced: 0, paused: false });
    const listed = await f.app.list<{
      email_normalised: string;
      listed: boolean;
    }>(
      {
        text: 'SELECT email_normalised, listed FROM brevo_contact_sync ORDER BY email_normalised',
      },
      10,
    );
    assert.deepEqual(
      listed.map((row) => [row.email_normalised, row.listed]),
      [
        ['a@example.test', false],
        ['b@example.test', false],
        ['c@example.test', false],
      ],
    );

    enabled = false;
    await f.owner.execute({
      text: `UPDATE subscriber SET marketing_consent_at = $1,
      marketing_consent_version = 'v1', marketing_consent_source = 'member_status'
      WHERE email_normalised = 'a@example.test'`,
      values: [now],
    });
    assert.deepEqual(await job.run(100), { synced: 0, paused: true });
    assert.equal(calls.length, 7);
  } finally {
    await f.close();
  }
});

test('email.broadcast pauses Brevo sends while Resend transactional sends continue', async () => {
  const f = await fixture();
  try {
    const id = await addSubscriber(f.owner, `${randomUUID()}@example.test`);
    const sent: string[] = [];
    const resend = createResendProvider(
      'test-resend-key',
      transactionalDomain,
      {
        fetch: async () => {
          sent.push('resend');
          return Response.json({ id: 'resend-id' });
        },
      },
    );
    const brevo = createBrevoProvider('test-brevo-key', broadcastDomain, 42, {
      fetch: async () => {
        sent.push('brevo');
        return Response.json({ messageId: 'brevo-id' });
      },
    });
    let enabled = false;
    const secret = 'e8-05-fixture-token-secret-32-characters';
    const service = createEmailService(f.app, {
      clock: () => now,
      tokenSecret: secret,
      baseUrl: 'https://velskins.test',
      providers: new Map([
        ['resend', resend],
        ['brevo', brevo],
      ]),
      renderers: new Map([
        [
          'transactional',
          {
            kind: 'transactional' as const,
            async render({ email: recipient }: { email: string }) {
              return {
                from: `hello@${transactionalDomain}`,
                to: recipient,
                subject: 'Transactional',
                text: 'Transactional body',
                html: '<p>Transactional body</p>',
              };
            },
          },
        ],
        [
          'broadcast',
          {
            kind: 'broadcast' as const,
            async render({ email: recipient }: { email: string }) {
              return {
                from: `hello@${broadcastDomain}`,
                to: recipient,
                subject: 'Broadcast',
                text: 'Broadcast body',
                html: '<p>Broadcast body</p>',
              };
            },
          },
        ],
      ]),
      isBroadcastEnabled: async () => enabled,
      operatorTask: async () => assert.fail('no task expected'),
    });
    const token = await createVerificationService(f.app, {
      clock: () => now,
      tokenSecret: secret,
    }).issue(id, 'status');
    for (const [template, provider] of [
      ['transactional', 'resend'],
      ['broadcast', 'brevo'],
    ] as const) {
      await service.queue({
        template,
        subscriberId: id,
        provider,
        businessKey: `e805:${template}:${id}`,
        payload: { token_id: token.id },
      });
    }
    const off = await service.dispatch(2);
    assert.equal(off.sent, 1);
    assert.equal(off.broadcastPaused, 1);
    assert.deepEqual(sent, ['resend']);
    enabled = true;
    const on = await service.dispatch(2);
    assert.equal(on.sent, 1);
    assert.deepEqual(sent, ['resend', 'brevo']);
  } finally {
    await f.close();
  }
});

test('a Brevo sync outage raises a sanitized P2 and does not stop the loop', async () => {
  const alerts: unknown[] = [];
  const controller = new AbortController();
  await runBrevoContactSync(
    {
      async run() {
        throw new Error('private provider body');
      },
    },
    {
      send: async (alert) => {
        alerts.push(alert);
      },
    },
    () => now,
    controller.signal,
    async (delay) => {
      assert.equal(delay, 60_000);
      controller.abort();
    },
  );
  assert.deepEqual(alerts, [
    {
      event: 'brevo_contact_sync_failed',
      detail: { code: 'contact_sync_unavailable' },
      occurredAt: now,
      severity: 'P2',
    },
  ]);
  assert.doesNotMatch(JSON.stringify(alerts), /private provider body/u);
});
