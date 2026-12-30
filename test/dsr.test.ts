import {
  createPartnerFixture,
  insertConfirmedPartner,
  linkVerifiedPartner,
  testEmailApplication,
} from './helpers/partner-review-fixture.ts';
import { partnerShortLink } from '../src/server/partner/short-link.ts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import test, { type TestContext } from 'node:test';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createEmailWebhookRepository } from '../src/server/db/email-webhook.ts';
import { createDsrRepository, dsrBatchSize } from '../src/server/db/dsr.ts';
import { createGiveawayEntryRepository } from '../src/server/db/giveaway-entry.ts';
import { createGiveawayDrawRepository } from '../src/server/db/giveaway-draw.ts';
import { createRankingRepository } from '../src/server/db/ranking.ts';
import {
  createErasureService,
  erasureBackoff,
  runErasureJob,
} from '../src/server/dsr/service.ts';
import { createDsrHandler } from '../src/server/dsr/http.ts';
import { dsrCopy } from '../src/copy/dsr.ts';
import {
  completeErasureCommand,
  exportErasureLedgerCommand,
  requestErasureCommand,
  reapplyErasureCommand,
  commandOptions,
} from '../src/server/dsr/commands.ts';
import { createEmailQueue } from '../src/server/email/queue.ts';
import { createEmailService } from '../src/server/email/service.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { createBrevoContactSyncJob } from '../src/server/email/brevo-sync.ts';
import { createBrevoProvider } from '../src/server/email/providers/brevo.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import {
  deriveEmailToken,
  emailTokenSecret,
} from '../src/server/verification/token-derivation.ts';
import {
  seedSteamSession,
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { dsrRenderers } from '../src/server/dsr/templates.ts';
import { exportSubject } from '../src/server/dsr/export.ts';
import { subjectExportTables } from '../src/server/db/dsr-export.ts';
import type { Alert } from '../src/server/verification-rate/p1-webhook.ts';
import { recordPartnerIntake } from '../src/server/partner/intake.ts';
import {
  broadcastDomain,
  transactionalDomain,
} from './helpers/sending-domains.ts';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import {
  enterWithSampleCountry,
  sampleOpenCountries,
} from './helpers/giveaway-entry-country.ts';

let nextSteamId = 76561198000409000n;

async function fixture() {
  const url = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const admin = createPool(url.toString());
  const name = `dsr_${randomUUID().replaceAll('-', '')}`;
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  url.pathname = `/${name}`;
  const owner = createPool(url.toString());
  const password =
    process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
  await runMigrations(owner, {
    applicationRolePassword: password,
    release: 'E9-05-test',
  });
  url.username = 'velskins_app';
  url.password = password;
  const app = createPool(url.toString());
  return {
    owner,
    app,
    appUrl: url.toString(),
    async close() {
      await app.close();
      await owner.close();
      await admin.execute({ text: `DROP DATABASE "${name}" WITH (FORCE)` });
      await admin.close();
    },
  };
}
async function person(db: DatabasePool, label: string = randomUUID()) {
  const id = randomUUID(),
    email = `${label}@example.test`;
  const steamId64 = String(nextSteamId++);
  await db.execute({
    text: `INSERT INTO subscriber(id,email,email_normalised,email_domain,status,verified_at,marketing_consent_at,marketing_consent_source,marketing_consent_version,steam_id64) VALUES($1,$2,$2,'example.test','verified',$3,$3,'signup','v1',$4)`,
    values: [id, email, new Date('2026-10-01'), steamId64],
  });
  return { id, email, steamId64 };
}
function environment(db: DatabasePool) {
  const time = { now: new Date('2026-10-02T12:00:00Z') };
  const alerts: Alert[] = [];
  const calls: string[] = [];
  const dependencies = {
    clock: () => time.now,
    alerts: {
      send: async (a: Alert) => {
        alerts.push(a);
      },
    },
    deleteContact: async (email: string) => {
      calls.push(email);
    },
  };
  return {
    time,
    alerts,
    calls,
    dependencies,
    service: createErasureService(db, dependencies),
  };
}
async function request(
  db: DatabasePool,
  service: ReturnType<typeof createErasureService>,
  id: string,
) {
  await withTransaction(db, (c) => service.request(c, id));
}

test('named operator records a verified post-cutover erasure request before completion', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  await assert.rejects(
    requestErasureCommand(e.service, [
      '--subscriber-id',
      p.id,
      '--actor',
      'operator',
      '--evidence-ref',
      'email@example.test',
    ]),
    /opaque identity-verification reference/u,
  );
  await requestErasureCommand(e.service, [
    '--subscriber-id',
    p.id,
    '--actor',
    'operator',
    '--evidence-ref',
    'rights-case-42',
  ]);
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.status,
    'erasure_pending',
  );
  const audit = await f.owner.readOne<{
    actor: string;
    detail: { evidence_ref: string };
  }>({
    text: "SELECT actor,detail FROM audit_log WHERE action='dsr.requested' AND subject_id=$1",
    values: [p.id],
  });
  assert.equal(audit?.actor, 'operator');
  assert.equal(audit?.detail.evidence_ref, 'rights-case-42');
  await completeErasureCommand(e.service, [
    '--subscriber-id',
    p.id,
    '--actor',
    'operator',
  ]);
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.status,
    'erased',
  );
});

test('pending erasure excludes queue, dispatch, sync, status links, ranking and the draw; no retry email copy', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  const tokens = createVerificationService(f.app, {
    clock: e.dependencies.clock,
  });
  const status = await tokens.issue(p.id, 'status');
  await createEmailQueue(f.app, e.dependencies.clock).queue({
    subscriberId: p.id,
    template: 'fixture',
    provider: 'resend',
    businessKey: 'before',
    payload: { token_id: status.id },
  });
  await f.owner.execute({
    text: `INSERT INTO giveaway_entry(id,subscriber_id,method,entries,rules_version,rules_sha256) VALUES($1,$2,'base',1,'VS-GW1-20260925-r1',decode($3,'hex'))`,
    values: [randomUUID(), p.id, 'ab'.repeat(32)],
  });
  await f.owner.execute({
    text: 'INSERT INTO rate_limit_bucket(key,window_start,count) VALUES($1,$2,1)',
    values: [`legacy:address:${p.email}`, e.time.now],
  });
  await request(f.app, e.service, p.id);
  assert.equal(
    await f.owner.readOne({
      text: 'SELECT 1 FROM rate_limit_bucket WHERE position($1 in key)>0',
      values: [p.email],
    }),
    null,
  );
  await assert.rejects(
    f.app.execute({
      text: `INSERT INTO giveaway_entry(id,subscriber_id,method,entries,rules_version,rules_sha256)
      VALUES($1,$2,'base',1,'VS-GW1-20260925-r1',decode($3,'hex'))`,
      values: [randomUUID(), p.id, 'ab'.repeat(32)],
    }),
    /cannot accrue entries/,
  );
  assert.equal(
    await createEmailQueue(f.app, e.dependencies.clock).queue({
      subscriberId: p.id,
      template: 'fixture',
      provider: 'resend',
      businessKey: 'after',
      payload: { token_id: status.id },
    }),
    false,
  );
  let sends = 0;
  const mail = createEmailService(f.app, {
    clock: e.dependencies.clock,
    baseUrl: 'http://localhost:4321',
    tokenSecret: process.env.EMAIL_TOKEN_SECRET!,
    providers: new Map([
      [
        'resend',
        {
          id: 'resend',
          sendingDomain: transactionalDomain,
          capabilities: {
            broadcast: false,
            contactSync: false,
            dailyFreeCap: 100,
          },
          send: async () => {
            sends++;
            return { providerMessageId: 'test' };
          },
        },
      ],
    ]),
    renderers: new Map([
      [
        'fixture',
        {
          kind: 'transactional',
          render: async (input) => ({
            from: `hello@${transactionalDomain}`,
            to: input.email,
            subject: 'fixture',
            text: 'fixture',
          }),
        },
      ],
    ]),
    isBroadcastEnabled: async () => true,
    operatorTask: async () => {
      throw new Error('unexpected task');
    },
  });
  assert.equal((await mail.dispatch(10)).suppressed, 1);
  assert.equal(sends, 0);
  const sync = createBrevoContactSyncJob(
    f.app,
    { isEnabled: async () => true },
    {
      upsertContact: async () => {
        throw new Error('upsert');
      },
      removeContact: async () => {
        throw new Error('unlink');
      },
    },
    e.dependencies.clock,
  );
  assert.equal((await sync.run(10)).synced, 0);
  assert.deepEqual(
    await createRankingRepository(f.app).listLeaderboardCandidates(10),
    [],
  );
  assert.equal(
    await createGiveawayDrawRepository(f.app).eligiblePersonCount(
      sampleOpenCountries,
    ),
    0,
  );
  assert.deepEqual(
    await createGiveawayDrawRepository(f.app).ledgerPage(
      null,
      sampleOpenCountries,
    ),
    [],
  );
  const pending = await createDsrRepository(f.app).pending(p.id);
  assert.equal(JSON.stringify(pending).includes(p.email), false);
  assert.equal(
    (
      await f.owner.readOne<{ n: string }>({
        text: 'SELECT count(*)::text n FROM dsr_erasure',
      })
    )?.n,
    '1',
  );
});

test('Brevo DELETE uses ext_id, accepts 204 and 404, sanitizes failures; retries resume from pending row', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  let attempt = 0;
  const provider = createBrevoProvider('test-key', broadcastDomain, 1, {
    fetch: async (input, init) => {
      assert.equal(init?.method, 'DELETE');
      assert.ok(
        String(input).endsWith(
          `${encodeURIComponent(p.email)}?identifierType=ext_id`,
        ),
      );
      attempt++;
      return new Response(null, { status: attempt === 1 ? 503 : 404 });
    },
  });
  const dependencies = {
    ...e.dependencies,
    deleteContact: provider.deleteContact,
  };
  const job = createErasureService(f.app, dependencies);
  await request(f.app, job, p.id);
  assert.equal(await job.run(), 0);
  assert.equal((await createDsrRepository(f.app).pending(p.id))?.attempts, 1);
  e.time.now = new Date(e.time.now.getTime() + 60_000);
  assert.equal(await createErasureService(f.app, dependencies).run(), 1);
  assert.equal(attempt, 2);
  const success = createBrevoProvider('test-key', broadcastDomain, 1, {
    fetch: async () => new Response(null, { status: 204 }),
  });
  await success.deleteContact(p.email);
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.email_normalised,
    null,
  );
  assert.equal(erasureBackoff(1), 60_000);
  assert.equal(erasureBackoff(100), 3_600_000);
});

test('fulfilment removes personal fields and suppression, preserves confirmed referral count, appends protected ledger', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner, 'private-person');
  const ref = await person(f.owner);
  const e = environment(f.app);
  await assert.rejects(
    f.app.execute({
      text: 'INSERT INTO dsr_erasure(subscriber_id,requested_at,next_attempt_at) VALUES($1,$2,$2)',
      values: [p.id, e.time.now],
    }),
    /erasure request and subscriber state disagree/,
  );
  await assert.rejects(
    f.app.execute({
      text: 'INSERT INTO erasure_ledger(subscriber_id,erased_at) VALUES($1,$2)',
      values: [p.id, e.time.now],
    }),
    /erasure ledger requires an erased subscriber/,
  );
  await f.owner.execute({
    text: `UPDATE subscriber SET source='private-source',
      utm='{"campaign":"private-campaign"}', referral_code='prevatecxde', giveaway_rules_version='private-rules', referred_by_id=$2,
      signup_ip_prefix_hash=decode(repeat('ab',32),'hex') WHERE id=$1`,
    values: [p.id, ref.id],
  });

  await f.owner.execute({
    text: `INSERT INTO referral_edge(id,referrer_id,referred_id,state,confirmed_at) VALUES($1,$2,$3,'confirmed',$4)`,
    values: [randomUUID(), ref.id, p.id, e.time.now],
  });
  await f.owner.execute({
    text: `UPDATE subscriber SET confirmed_referrals=1 WHERE id=$1`,
    values: [ref.id],
  });
  await f.owner.execute({
    text: `INSERT INTO suppression(email_normalised,reason,source) VALUES($1,'manual','test')`,
    values: [p.email],
  });
  await request(f.app, e.service, p.id);
  assert.equal(await e.service.run(), 1);
  assert.deepEqual(e.calls, [p.email]);
  await withTransaction(f.app, (connection) =>
    createEmailWebhookRepository(connection).suppressAddress(
      p.email,
      'complaint',
      'brevo',
      e.time.now,
    ),
  );
  assert.equal(
    await f.owner.readOne({
      text: 'SELECT 1 FROM suppression WHERE email_normalised=$1',
      values: [p.email],
    }),
    null,
  );

  assert.equal(
    (
      await f.owner.readOne<{ n: string }>({
        text: `SELECT count(*)::text n FROM referral_edge WHERE referrer_id=$1 AND state='confirmed' AND referred_id IS NULL`,
        values: [ref.id],
      })
    )?.n,
    '1',
  );
  assert.equal(
    (
      await f.owner.readOne<{ confirmed_referrals: number }>({
        text: 'SELECT confirmed_referrals FROM subscriber WHERE id=$1',
        values: [ref.id],
      })
    )?.confirmed_referrals,
    1,
  );
  const tables = await f.owner.list<{ table_name: string }>(
    {
      text: "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name",
    },
    100,
  );
  for (const { table_name: table } of tables) {
    const rows = await f.owner.list(
      { text: `SELECT to_jsonb(t) AS data FROM "${table}" t` },
      100,
    );
    assert.equal(JSON.stringify(rows).includes(p.email), false, table);
  }
  for (const table of ['erasure_ledger', 'giveaway_draw_void']) {
    await assert.rejects(f.app.execute({ text: `DELETE FROM ${table}` }));
    await assert.rejects(
      f.app.execute({
        text: `UPDATE ${table} SET subscriber_id=$1`,
        values: [randomUUID()],
      }),
    );
  }
  await assert.rejects(
    f.owner.execute({ text: 'DELETE FROM erasure_ledger' }),
    /append-only/,
  );
  const erased = await f.owner.readOne<Record<string, unknown>>({
    text: 'SELECT * FROM subscriber WHERE id=$1',
    values: [p.id],
  });
  const retained = {
    id: p.id,
    status: 'erased',
    confirmed_referrals: 0,
    marketing_opt_in_pending: false,
  };
  for (const [key, value] of Object.entries(erased!))
    assert.deepEqual(
      value,
      retained[key as keyof typeof retained] ?? null,
      key,
    );
  await assert.rejects(
    f.app.readOne({
      text: 'SELECT erase_subscriber_identity($1)',
      values: [ref.id],
    }),
    /pending request/,
  );
  assert.equal(await e.service.run(), 0);
  const referred = await person(f.owner);
  const sourceEdge = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO referral_edge(id,referrer_id,referred_id,state,confirmed_at) VALUES($1,$2,$3,'confirmed',$4)`,
    values: [sourceEdge, ref.id, referred.id, e.time.now],
  });
  await request(f.app, e.service, ref.id);
  await e.service.run();
  const severed = await f.owner.readOne<{
    referrer_id: string | null;
    referred_id: string | null;
  }>({
    text: 'SELECT referrer_id,referred_id FROM referral_edge WHERE id=$1',
    values: [sourceEdge],
  });
  assert.deepEqual(severed, { referrer_id: null, referred_id: null });
  const fresh = await person(f.owner, 'private-person');
  assert.notEqual(fresh.id, p.id);
});

test('provider success followed by local rollback resumes on 404 after restart', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  await request(f.app, e.service, p.id);
  await f.owner.execute({
    text: "ALTER TABLE audit_log ADD CONSTRAINT fail_fulfilment CHECK(action <> 'dsr.fulfilled')",
  });
  await assert.rejects(e.service.run());
  assert.equal(e.calls.length, 1);
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.email_normalised,
    p.email,
  );
  await f.owner.execute({
    text: 'ALTER TABLE audit_log DROP CONSTRAINT fail_fulfilment',
  });
  const provider = createBrevoProvider('test', broadcastDomain, 1, {
    fetch: async () => new Response(null, { status: 404 }),
  });
  assert.equal(
    await createErasureService(f.app, {
      ...e.dependencies,
      deleteContact: provider.deleteContact,
    }).run(),
    1,
  );
});

test('seven-day expiry and pre-deadline P1 carry only opaque ID; manual CLI completes and audits actor', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  await request(f.app, e.service, p.id);
  e.time.now = new Date(e.time.now.getTime() + 7 * 86400000);
  await e.service.run();
  assert.equal(e.calls.length, 0);
  assert.equal(e.alerts[0]?.severity, 'P1');
  assert.deepEqual(e.alerts[0]?.detail, { subscriber_id: p.id });
  e.time.now = new Date(e.time.now.getTime() + 21 * 86400000);
  await e.service.run();
  assert.equal(e.alerts[1]?.event, 'dsr_deadline_operator_task');
  await completeErasureCommand(e.service, [
    '--subscriber-id',
    p.id,
    '--actor',
    'operator:test',
  ]);
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.status,
    'erased',
  );
  assert.equal(
    (
      await f.app.readOne({
        text: "SELECT actor FROM audit_log WHERE action='dsr.fulfilled' AND subject_id=$1",
        values: [p.id],
      })
    )?.actor,
    'operator:test',
  );
  await completeErasureCommand(e.service, [
    '--subscriber-id',
    p.id,
    '--actor',
    'operator:test',
  ]);
  assert.throws(() => commandOptions(['--unexpected', 'x'], ['--actor']));
  await assert.rejects(
    completeErasureCommand(e.service, [
      '--subscriber-id',
      'invalid',
      '--actor',
      'operator',
    ]),
  );
});

test('newest ledger re-application erases restored live data and is idempotent', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  const directory = await mkdtemp(join(tmpdir(), 'dsr-ledger-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'ledger.jsonl');
  await writeFile(
    file,
    JSON.stringify({
      subscriber_id: p.id,
      erased_at: e.time.now.toISOString(),
    }) + '\n',
  );
  const args = ['--ledger-file', file, '--actor', 'operator:restore'];
  await reapplyErasureCommand(f.app, e.service, args);
  await reapplyErasureCommand(f.app, e.service, args);
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.email_normalised,
    null,
  );
  assert.deepEqual(e.calls, []);
  assert.equal(
    (
      await f.owner.readOne({
        text: "SELECT count(*)::int n FROM audit_log WHERE action='dsr.fulfilled' AND subject_id=$1",
        values: [p.id],
      })
    )?.n,
    1,
  );
});

// E12-04: the off-host ledger copy is this export. It must hold every row,
// past several keyset batches and under backpressure, in exactly the form the
// restore gate's re-apply command reads.
test('the erasure ledger export writes every row in batches, and a restored database re-applies it', async (t) => {
  const source = await fixture();
  t.after(() => source.close());
  const restored = await fixture();
  t.after(() => restored.close());
  const live = await person(restored.owner);
  const ids = [live.id];
  for (let i = 0; i < dsrBatchSize * 2; i += 1) ids.push(randomUUID());
  const erasedAt = new Date('2026-12-01T08:30:00.123Z');
  await source.owner.execute({
    text: 'INSERT INTO erasure_ledger(subscriber_id,erased_at) SELECT unnest($1::uuid[]),$2',
    values: [ids, erasedAt],
  });

  const chunks: string[] = [];
  let drains = 0;
  const output = new Writable({
    highWaterMark: 1,
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      setImmediate(callback);
    },
  });
  output.on('drain', () => {
    drains += 1;
  });
  await exportErasureLedgerCommand(source.app, [], output);
  const text = chunks.join('');
  const lines = text.trimEnd().split('\n');
  assert.ok(text.endsWith('\n'));
  assert.ok(drains > 0, 'the export ignored backpressure');
  assert.equal(lines.length, ids.length);
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    [...ids].sort().map((subscriber_id) => ({
      subscriber_id,
      erased_at: erasedAt.toISOString(),
    })),
  );
  await assert.rejects(
    exportErasureLedgerCommand(source.app, ['--extra', 'x'], output),
    /Invalid command arguments/,
  );

  const directory = await mkdtemp(join(tmpdir(), 'dsr-ledger-export-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'ledger.jsonl');
  await writeFile(file, text);
  const e = environment(restored.app);
  await reapplyErasureCommand(restored.app, e.service, [
    '--ledger-file',
    file,
    '--actor',
    'operator:restore',
  ]);
  const subject = await createDsrRepository(restored.app).subject(live.id);
  assert.equal(subject?.status, 'erased');
  assert.equal(subject?.email_normalised, null);
  assert.deepEqual(e.calls, []);
  assert.equal(
    (
      await restored.owner.readOne({
        text: 'SELECT count(*)::int n FROM erasure_ledger',
      })
    )?.n,
    ids.length,
  );
});

test('the shipped ledger export keeps stdout to ledger rows only', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const id = randomUUID();
  await f.owner.execute({
    text: 'INSERT INTO erasure_ledger(subscriber_id,erased_at) VALUES($1,$2)',
    values: [id, new Date('2026-12-02T00:00:00Z')],
  });
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: f.appUrl };
  delete env.P1_ALERT_WEBHOOK_URL;
  delete env.P1_ALERT_WEBHOOK_TOKEN;
  delete env.BREVO_API_KEY;
  const run = (args: string[]) =>
    promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', 'scripts/export-erasure-ledger.ts', ...args],
      { env },
    );
  const result = await run([]);
  assert.equal(
    result.stdout,
    JSON.stringify({
      subscriber_id: id,
      erased_at: '2026-12-02T00:00:00.000Z',
    }) + '\n',
  );
  assert.match(result.stderr, /Erasure command completed/);
  await assert.rejects(
    run(['--extra', 'x']),
    (error: { code?: number; stdout?: string }) => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout, '');
      return true;
    },
  );
});

test('signed-link request response equivalence, purpose isolation, bounded complete export and replay', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  const handler = createDsrHandler(f.app, {
    clock: e.dependencies.clock,
    challenge: async () => 'verified',
    erasure: e.service,
    alerts: e.dependencies.alerts,
  });
  const formRequest = (body: Record<string, string>) =>
    new Request('http://localhost:4321/api/dsr/export', {
      method: 'POST',
      body: new URLSearchParams(body),
    });
  const known = await handler(
    'export',
    formRequest({ email: p.email, turnstile_token: 'test' }),
    'known',
  );
  const unknown = await handler(
    'export',
    formRequest({ email: 'unknown@example.test', turnstile_token: 'test' }),
    'unknown',
  );
  assert.equal(known.status, unknown.status);
  assert.equal(await known.text(), await unknown.text());
  assert.equal(
    await f.owner.readOne({
      text: 'SELECT 1 FROM rate_limit_bucket WHERE position($1 in key)>0',
      values: [p.email],
    }),
    null,
  );

  const issued = await createVerificationService(f.app, {
    clock: e.dependencies.clock,
  }).issue(p.id, 'dsr_export');
  assert.equal(
    (await handler('delete', formRequest({ token: issued.token }), 'delete'))
      .status,
    200,
  );
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.status,
    'verified',
  );
  const exported = await handler(
    'export',
    formRequest({ token: issued.token }),
    'export',
  );
  assert.equal(exported.headers.get('content-type'), 'application/x-ndjson');
  const rows = (await exported.text())
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s));
  const subject = rows.find((row) => row.table === 'subscriber').data;
  assert.equal(subject.email, p.email);
  const columns = await f.owner.list<{ column_name: string }>(
    {
      text: "SELECT column_name FROM information_schema.columns WHERE table_name='subscriber' ORDER BY column_name",
    },
    100,
  );
  assert.deepEqual(
    Object.keys(subject).sort(),
    columns.map((c) => c.column_name),
  );
  assert.ok(rows.some((row) => row.table === 'verification_token'));
  assert.equal(
    (
      await handler('export', formRequest({ token: issued.token }), 'export')
    ).headers.get('content-type'),
    'application/json; charset=utf-8',
  );
  const expired = await createVerificationService(f.app, {
    clock: e.dependencies.clock,
  }).issue(p.id, 'dsr_export');
  e.time.now = new Date(e.time.now.getTime() + 24 * 60 * 60_000 + 1);
  const wrongPurpose = await createVerificationService(f.app, {
    clock: e.dependencies.clock,
  }).issue(p.id, 'dsr_delete');
  for (const [ip, token, firstStatus] of [
    ['invalid-link', 'invalid', 400],
    ['wrong-purpose', wrongPurpose.token, 400],
    ['expired-link', expired.token, 400],
    ['replayed-link', issued.token, 200],
  ] as const) {
    for (let attempt = 1; attempt <= 6; attempt++) {
      const result = await handler('export', formRequest({ token }), ip);
      assert.equal(result.status, attempt === 6 ? 429 : firstStatus, ip);
    }
    assert.equal(
      (
        await f.owner.readOne<{ count: number }>({
          text: 'SELECT count FROM rate_limit_bucket WHERE key=$1',
          values: [`dsr:confirm:ip:${ip}`],
        })
      )?.count,
      6,
      ip,
    );
  }
  const deleteToken = await createVerificationService(f.app, {
    clock: e.dependencies.clock,
  }).issue(p.id, 'dsr_delete');
  assert.equal(
    (
      await handler(
        'delete',
        formRequest({ token: deleteToken.token }),
        'delete',
      )
    ).status,
    200,
  );
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.status,
    'erasure_pending',
  );
});

test('fulfilling the primary erasure purges both link purposes and a fresh link exports only the surviving mailbox subject', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const primary = await person(f.owner, 'shared-mailbox');
  const survivor = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO subscriber
      (id,email,email_normalised,email_domain,status,verified_at)
      VALUES ($1,$2,$2,'example.test','verified',$3)`,
    values: [survivor, primary.email, new Date('2026-10-01')],
  });
  const e = environment(f.app);
  const handler = createDsrHandler(f.app, {
    ...e.dependencies,
    challenge: async () => 'verified',
    erasure: e.service,
  });
  const post = (
    operation: 'export' | 'delete',
    fields: Record<string, string>,
    prefix: string,
  ) =>
    handler(
      operation,
      new Request(`https://velskins.test/api/dsr/${operation}`, {
        method: 'POST',
        body: new URLSearchParams(fields),
      }),
      prefix,
    );
  const latestLink = (purpose: 'dsr_export' | 'dsr_delete', subject: string) =>
    f.owner.readOne<{ id: string; dsr_co_subject_id: string | null }>({
      text: 'SELECT id, dsr_co_subject_id FROM verification_token WHERE subscriber_id=$1 AND purpose=$2',
      values: [subject, purpose],
    });
  const issue = async (operation: 'export' | 'delete') => {
    const response = await post(
      operation,
      { email: primary.email, turnstile_token: 'verified' },
      'shared-mailbox-issue',
    );
    assert.equal(response.status, 200);
  };
  const token = (id: string) =>
    deriveEmailToken(id, process.env.EMAIL_TOKEN_SECRET!);

  await issue('export');
  await issue('delete');
  const exported = await latestLink('dsr_export', primary.id);
  const deleted = await latestLink('dsr_delete', primary.id);
  assert.equal(exported?.dsr_co_subject_id, survivor);
  assert.equal(deleted?.dsr_co_subject_id, survivor);
  assert.ok(exported && deleted);

  const session = await seedSteamSession(
    f.app,
    primary.steamId64,
    e.dependencies.clock,
  );
  await request(f.app, e.service, primary.id);
  assert.equal(
    await f.owner.readOne({
      text: 'SELECT id FROM member_session WHERE id=$1',
      values: [session.id],
    }),
    null,
  );
  assert.equal(await e.service.run(), 1);
  assert.equal(await latestLink('dsr_export', primary.id), null);
  assert.equal(await latestLink('dsr_delete', primary.id), null);

  const oldExport = await post(
    'export',
    { token: token(exported.id) },
    'purged-export',
  );
  assert.equal(oldExport.status, 400);
  assert.deepEqual(await oldExport.json(), {
    error: { code: 'invalid_input', message: dsrCopy.invalid },
  });
  const oldDelete = await post(
    'delete',
    { token: token(deleted.id) },
    'purged-delete',
  );
  assert.equal(oldDelete.status, 200);
  assert.deepEqual(await oldDelete.json(), { message: dsrCopy.pending });
  assert.deepEqual(
    await f.owner.readOne({
      text: `SELECT (SELECT status FROM subscriber WHERE id=$1) AS primary_status,
               (SELECT status FROM subscriber WHERE id=$2) AS survivor_status,
               (SELECT count(*)::int FROM dsr_erasure WHERE subscriber_id=$2) AS survivor_erasures`,
      values: [primary.id, survivor],
    }),
    {
      primary_status: 'erased',
      survivor_status: 'verified',
      survivor_erasures: 0,
    },
  );

  await issue('export');
  const fresh = await latestLink('dsr_export', survivor);
  assert.ok(fresh);
  assert.equal(fresh.dsr_co_subject_id, null);
  const response = await post(
    'export',
    { token: token(fresh.id) },
    'survivor-export',
  );
  assert.equal(response.status, 200);
  assert.deepEqual(
    (await response.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((row) => row.table === 'subscriber')
      .map((row) => row.data.id),
    [survivor],
  );
});

async function sharedMailbox(
  f: Awaited<ReturnType<typeof fixture>>,
  confirmed: boolean,
) {
  const primary = await person(f.owner, 'bound-mailbox');
  const coSubject = randomUUID();
  const e = environment(f.app);
  await f.owner.execute({
    text: `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at)
      VALUES ($1,$2,$2,'example.test',$3,$4)`,
    values: [
      coSubject,
      primary.email,
      confirmed ? 'verified' : 'pending',
      confirmed ? e.time.now : null,
    ],
  });
  const handler = createDsrHandler(f.app, {
    ...e.dependencies,
    challenge: async () => 'verified',
    erasure: e.service,
  });
  const post = (
    operation: 'export' | 'delete',
    fields: Record<string, string>,
  ) =>
    handler(
      operation,
      new Request(`https://velskins.test/api/dsr/${operation}`, {
        method: 'POST',
        body: new URLSearchParams(fields),
      }),
      'bound-mailbox',
    );
  const issue = async (
    operation: 'export' | 'delete',
    expectedCoSubject: string | null,
  ) => {
    const response = await post(operation, {
      email: primary.email,
      turnstile_token: 'ok',
    });
    assert.equal(response.status, 200);
    const binding = await f.owner.readOne<{
      id: string;
      dsr_co_subject_id: string | null;
    }>({
      text: 'SELECT id, dsr_co_subject_id FROM verification_token WHERE subscriber_id=$1 AND purpose=$2',
      values: [primary.id, `dsr_${operation}`],
    });
    assert.ok(binding);
    assert.equal(binding.dsr_co_subject_id, expectedCoSubject);
    return deriveEmailToken(binding.id, process.env.EMAIL_TOKEN_SECRET!);
  };
  const exportedIds = async (token: string) => {
    const response = await post('export', { token });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/x-ndjson');
    return (await response.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((row) => row.table === 'subscriber')
      .map((row) => row.data.id as string)
      .sort();
  };
  const erase = async (token: string) => {
    const response = await post('delete', { token });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { message: dsrCopy.pending });
  };
  const erasures = () =>
    f.owner.list<{ subscriber_id: string }>(
      {
        text: 'SELECT subscriber_id FROM dsr_erasure ORDER BY subscriber_id',
      },
      3,
    );
  return { primary, coSubject, e, issue, exportedIds, erase, erasures };
}

test('a live mailbox binding exports both verified subjects and starts erasure for each', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const mailbox = await sharedMailbox(f, true);
  const [first, second] = [mailbox.primary.id, mailbox.coSubject].sort();
  const exportToken = await mailbox.issue('export', mailbox.coSubject);
  const deleteToken = await mailbox.issue('delete', mailbox.coSubject);
  assert.deepEqual(await mailbox.exportedIds(exportToken), [first, second]);
  await mailbox.erase(deleteToken);
  assert.deepEqual(await mailbox.erasures(), [
    { subscriber_id: first },
    { subscriber_id: second },
  ]);
  for (const id of [first, second])
    assert.equal(
      (await createDsrRepository(f.app).subject(id))?.status,
      'erasure_pending',
    );
});

test('a mailbox link does not gain a subject who confirms after issuance', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const mailbox = await sharedMailbox(f, false);
  const exportToken = await mailbox.issue('export', null);
  const deleteToken = await mailbox.issue('delete', null);
  const confirmation = await createVerificationService(f.app, {
    clock: mailbox.e.dependencies.clock,
  }).issue(mailbox.coSubject, 'verify');
  assert.equal(
    (
      await createVerificationCompletionService(f.app, {
        clock: mailbox.e.dependencies.clock,
      })(confirmation.token)
    ).outcome,
    'verified',
  );

  assert.deepEqual(await mailbox.exportedIds(exportToken), [
    mailbox.primary.id,
  ]);
  await mailbox.erase(deleteToken);
  assert.deepEqual(await mailbox.erasures(), [
    { subscriber_id: mailbox.primary.id },
  ]);
  assert.equal(
    (await createDsrRepository(f.app).subject(mailbox.coSubject))?.status,
    'verified',
  );
});

test('a mailbox link skips an ineligible primary and acts on the eligible co-subject', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const mailbox = await sharedMailbox(f, true);
  const exportToken = await mailbox.issue('export', mailbox.coSubject);
  const deleteToken = await mailbox.issue('delete', mailbox.coSubject);
  await request(f.app, mailbox.e.service, mailbox.primary.id);
  const before = await f.owner.readOne({
    text: 'SELECT * FROM dsr_erasure WHERE subscriber_id=$1',
    values: [mailbox.primary.id],
  });
  mailbox.e.time.now = new Date(mailbox.e.time.now.getTime() + 1_000);

  assert.deepEqual(await mailbox.exportedIds(exportToken), [mailbox.coSubject]);
  await mailbox.erase(deleteToken);
  assert.equal(
    (await createDsrRepository(f.app).subject(mailbox.coSubject))?.status,
    'erasure_pending',
  );
  assert.deepEqual(
    await f.owner.readOne({
      text: 'SELECT * FROM dsr_erasure WHERE subscriber_id=$1',
      values: [mailbox.primary.id],
    }),
    before,
  );
});

test('the app can bind a DSR co-subject only at issuance and the database rejects invalid bindings', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const { primary, coSubject, e } = await sharedMailbox(f, true);
  const tokens = createVerificationService(f.app, {
    clock: e.dependencies.clock,
  });
  const issued = await tokens.issue(primary.id, 'dsr_export', coSubject);
  await assert.rejects(
    f.app.execute({
      text: 'UPDATE verification_token SET dsr_co_subject_id=NULL WHERE id=$1',
      values: [issued.id],
    }),
    /permission denied .*verification_token/u,
  );
  assert.deepEqual(
    await f.owner.readOne({
      text: 'SELECT dsr_co_subject_id FROM verification_token WHERE id=$1',
      values: [issued.id],
    }),
    { dsr_co_subject_id: coSubject },
  );
  for (const [purpose, boundId] of [
    ['verify', coSubject],
    ['dsr_delete', primary.id],
  ]) {
    await assert.rejects(
      f.app.execute({
        text: `INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at,dsr_co_subject_id)
          VALUES ($1,$2,$3,$4,$5,$6)`,
        values: [
          randomUUID(),
          primary.id,
          createHash('sha256').update(randomUUID()).digest(),
          purpose,
          new Date(e.time.now.getTime() + 60_000),
          boundId,
        ],
      }),
      /verification_token_dsr_co_subject/u,
    );
  }
});

test('erasing a pending Steam member leaves the verified owner and shared-address records intact', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const owner = await person(f.owner, 'pending-erasure-isolation');
  const pending = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,steam_id64)
      VALUES ($1,$2,$2,'example.test','pending',$3)`,
    values: [pending, owner.email, String(nextSteamId++)],
  });
  const e = environment(f.app);
  await recordPartnerIntake(
    f.app,
    {
      kind: 'application',
      application: testEmailApplication(owner.email),
      ipPrefixHash: Buffer.alloc(32, 1),
      screenNoMx: false,
      email: owner.email,
      challengeTimedOut: false,
    },
    e.time.now,
    process.env.EMAIL_TOKEN_SECRET!,
  );
  await f.owner.execute({
    text: `INSERT INTO suppression (email_normalised,reason,source) VALUES ($1,'manual','test')`,
    values: [owner.email],
  });
  await f.owner.execute({
    text: `INSERT INTO brevo_contact_sync(subscriber_id,email_normalised,email,listed,synced_at)
      VALUES ($1,$2,$2,true,$3)`,
    values: [owner.id, owner.email, e.time.now],
  });
  await f.owner.execute({
    text: `INSERT INTO email_send(id,subscriber_id,template,provider,business_key,state)
      VALUES ($1,$2,'verification','resend',$3,'sent')`,
    values: [randomUUID(), owner.id, `legacy-address:${owner.email}`],
  });
  await f.owner.execute({
    text: 'INSERT INTO rate_limit_bucket(key,window_start,count) VALUES ($1,$2,3)',
    values: [`resend-verification:address:${owner.email}`, e.time.now],
  });
  const snapshot = () =>
    f.owner.readOne<Record<string, object>>({
      text: `SELECT
      (SELECT to_jsonb(s) FROM subscriber s WHERE id=$1) AS owner,
      (SELECT to_jsonb(b) FROM brevo_contact_sync b WHERE subscriber_id=$1) AS brevo,
      (SELECT to_jsonb(s) FROM suppression s WHERE email_normalised=$2) AS suppression,
      (SELECT to_jsonb(p) FROM partner_form_intake p WHERE email_normalised=$2) AS intake,
      (SELECT to_jsonb(e) FROM email_send e WHERE business_key='legacy-address:'||$2) AS send,
      (SELECT to_jsonb(r) FROM rate_limit_bucket r WHERE key='resend-verification:address:'||$2) AS bucket`,
      values: [owner.id, owner.email],
    });
  const before = await snapshot();
  assert.ok(
    before?.owner &&
      before.brevo &&
      before.suppression &&
      before.intake &&
      before.send &&
      before.bucket,
  );

  await request(f.app, e.service, pending);
  assert.deepEqual(await snapshot(), before);
  assert.equal(await e.service.run(), 1);
  assert.equal(
    (await createDsrRepository(f.app).subject(pending))?.status,
    'erased',
  );
  assert.deepEqual(e.calls, []);
  assert.deepEqual(await snapshot(), before);
});

test('a session export includes only its own member-specific resend bucket at a shared address', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const owner = await person(f.owner, 'shared-resend-export');
  const pending = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,steam_id64)
      VALUES ($1,$2,$2,'example.test','pending',$3)`,
    values: [pending, owner.email, String(nextSteamId++)],
  });
  const e = environment(f.app);
  const ownKey = `resend-verification:member:${owner.id}:${owner.email}`;
  const otherKey = `resend-verification:member:${pending}:${owner.email}`;
  const sharedKey = `resend-verification:address:${owner.email}`;
  await f.owner.execute({
    text: 'INSERT INTO rate_limit_bucket(key,window_start,count) VALUES ($1,$4,1),($2,$4,3),($3,$4,4)',
    values: [ownKey, otherKey, sharedKey, e.time.now],
  });
  const session = await seedSteamSession(
    f.app,
    owner.steamId64,
    e.dependencies.clock,
  );
  const handler = createDsrHandler(f.app, {
    ...e.dependencies,
    challenge: async () => assert.fail('session export uses CSRF'),
    erasure: e.service,
  });
  const response = await handler(
    'export',
    new Request('https://velskins.test/api/dsr/export', {
      method: 'POST',
      body: new URLSearchParams({ csrf: session.csrf }),
    }),
    'shared-resend-export',
    session,
  );
  assert.equal(response.status, 200);
  const exportText = await response.text();
  const buckets = exportText
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((row) => row.table === 'rate_limit_bucket')
    .map(({ data }) => [data.key, data.count]);
  assert.ok(!exportText.includes(pending), 'no other member UUID is exported');
  assert.deepEqual(
    buckets.filter(([key]) => key.startsWith('resend-verification:')).sort(),
    [
      [ownKey, 1],
      [sharedKey, 4],
    ].sort(),
  );
});

test('export covers each modelled subject table and never includes the other referral subject', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner),
    other = await person(f.owner);
  const unrelated = await person(f.owner);
  await f.owner.execute({
    text: "INSERT INTO referral_edge(id,referrer_id,referred_id,state) VALUES($1,$2,$3,'confirmed')",
    values: [randomUUID(), other.id, p.id],
  });
  const ownHandle = createHash('sha256')
    .update(p.id)
    .digest('base64url')
    .slice(0, 12);
  const otherHandle = createHash('sha256')
    .update(other.id)
    .digest('base64url')
    .slice(0, 12);
  const snapshotId = randomUUID();
  await f.owner.execute({
    text: 'INSERT INTO leaderboard_snapshot(id,as_of,entries) VALUES($1,$2,$3::jsonb)',
    values: [
      snapshotId,
      new Date('2026-10-02'),
      JSON.stringify([
        { rank: 1, display_handle: ownHandle, confirmed_referrals: 1 },
        { rank: 2, display_handle: otherHandle, confirmed_referrals: 1 },
      ]),
    ],
  });
  await f.owner.execute({
    text: 'INSERT INTO leaderboard_served_snapshot(singleton,snapshot_id) VALUES(true,$1)',
    values: [snapshotId],
  });
  await f.owner.execute({
    text: "INSERT INTO weekly_campaign_run(iso_week,state,recorded_at) VALUES('2026-W40','completed',$1)",
    values: [new Date('2026-10-02')],
  });
  await f.owner.execute({
    text: `INSERT INTO fraud_flag(id,subscriber_id,kind,detail,state)
      VALUES($1,$2,'manual',$3::jsonb,'open')`,
    values: [
      randomUUID(),
      p.id,
      JSON.stringify({ reason: `Review mentioned ${other.email}` }),
    ],
  });
  const relatedFlagId = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO fraud_flag(id,subscriber_id,kind,detail,state)
      VALUES($1,$2,'duplicate_identity',$3::jsonb,'open')`,
    values: [
      relatedFlagId,
      other.id,
      JSON.stringify({
        rule: 'same_local_part',
        version: 1,
        local_part: 'subject',
        match_count: 2,
        matched_subscriber_ids: [p.id, unrelated.id],
      }),
    ],
  });
  const parts: string[] = [];
  for await (const part of exportSubject(f.app, p.id)) parts.push(part);
  assert.equal(parts.join('').includes(other.id), false);
  assert.equal(parts.join('').includes(other.email), false);
  assert.equal(parts.join('').includes(otherHandle), false);
  const exportedRows = parts.map((part) => JSON.parse(part));
  const relatedFlag = exportedRows.find(
    (row) => row.table === 'fraud_flag' && row.data.id === relatedFlagId,
  );
  assert.ok(
    relatedFlag,
    'a match recorded on another subscriber belongs in the export',
  );
  assert.equal(relatedFlag.data.subscriber_id, null);
  assert.deepEqual(relatedFlag.data.detail.matched_subscriber_ids, [p.id]);
  const snapshot = exportedRows.find(
    (row) => row.table === 'leaderboard_snapshot',
  );
  assert.deepEqual(
    snapshot.data.entries.map(
      (entry: { display_handle: string }) => entry.display_handle,
    ),
    [ownHandle],
  );
  assert.ok(
    exportedRows.some((row) => row.table === 'leaderboard_served_snapshot'),
  );
  assert.ok(!exportedRows.some((row) => row.table === 'weekly_campaign_run'));
  for (const row of exportedRows) {
    const columns = await f.owner.list<{ column_name: string }>(
      {
        text: `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY column_name`,
        values: [row.table],
      },
      100,
    );
    assert.deepEqual(
      Object.keys(row.data).sort(),
      columns.map((c) => c.column_name),
      row.table,
    );
  }

  const model = await readFile(
    'test/fixtures/subject-export-inventory.txt',
    'utf8',
  );
  for (const table of Object.keys(subjectExportTables))
    assert.ok(model.includes(table), table);
  const tables = await f.owner.list<{ table_name: string }>(
    {
      text: "SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('subscriber_id','referred_id','referrer_id') ORDER BY table_name",
    },
    100,
  );
  assert.deepEqual(
    tables.map((t) => t.table_name).filter((t) => !(t in subjectExportTables)),
    [],
  );
  // The renderers produce both alternatives and an inert first-party link.
  const renderer = dsrRenderers(
    'http://localhost:4321',
    transactionalDomain,
  ).get('dsr_delete')!;
  const message = await renderer.render({
    email: p.email,
    payload: { token_id: randomUUID() },
    token: async () => 'signed-test-token',
    unsubscribePageUrl: 'http://localhost:4321/unsubscribe?t=test',
  });
  assert.ok(message.text.includes('/dsr?operation=delete'));
  assert.ok(message.html?.includes('/dsr?operation=delete'));
});

test('E8-04 the data copy carries an exclusion ground as it carries the decision', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner),
    excludedFriend = await person(f.owner),
    keptFriend = await person(f.owner);
  await seedGiveawayEntryRows(f.owner, p.id, 3, {
    referredIds: [excludedFriend.id, keptFriend.id],
    rulesVersion: 'VS-GW1-20270115-r1',
  });
  const entries = await f.owner.list<{ id: string; referred_id: string }>(
    {
      text: `SELECT entry.id::text, edge.referred_id::text
             FROM giveaway_entry entry
             JOIN referral_edge edge ON edge.id = entry.source_edge_id
             WHERE entry.subscriber_id = $1 AND entry.method = 'referral'`,
      values: [p.id],
    },
    10,
  );
  const excludedId = entries.find(
    (entry) => entry.referred_id === excludedFriend.id,
  )!.id;
  const keptId = entries.find(
    (entry) => entry.referred_id === keptFriend.id,
  )!.id;
  await f.owner.execute({
    text: `INSERT INTO giveaway_entry_review
             (entry_id, decision, ground, reviewed_by, reason, reviewed_at)
           VALUES ($1, 'excluded', 'self_referral', 'admin:reviewer',
                   'Seen by the reviewer.', $3),
                  ($2, 'kept', NULL, 'admin:reviewer', NULL, $3)`,
    values: [excludedId, keptId, new Date('2026-10-02')],
  });
  const rows: { table: string; data: Record<string, unknown> }[] = [];
  for await (const part of exportSubject(f.app, p.id))
    rows.push(JSON.parse(part));
  const copied = rows
    .filter((row) => row.table === 'giveaway_entry_review')
    .map((row) => ({
      entry_id: row.data.entry_id,
      decision: row.data.decision,
      ground: row.data.ground,
    }))
    .sort((a, b) => String(a.decision).localeCompare(String(b.decision)));
  assert.deepEqual(copied, [
    { entry_id: excludedId, decision: 'excluded', ground: 'self_referral' },
    { entry_id: keptId, decision: 'kept', ground: null },
  ]);
});

test('pending commit waits for an in-flight Brevo upsert and restart cannot upsert the subject', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const order: string[] = [];
  const sync = createBrevoContactSyncJob(
    f.app,
    { isEnabled: async () => true },
    {
      upsertContact: async () => {
        started.resolve();
        await release.promise;
        order.push('upsert');
      },
      removeContact: async () => {
        throw new Error('unexpected unlink');
      },
    },
    e.dependencies.clock,
  );
  const running = sync.run(10);
  await started.promise;
  const confirmation = request(f.app, e.service, p.id).then(() => {
    order.push('pending');
  });
  try {
    let blocked = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const waiting = await f.owner.readOne({
        text: `SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
          AND wait_event_type='Lock'
          AND query LIKE 'SELECT id, email_normalised, steam_id64, verified_at, status, signup_ip_prefix_hash FROM subscriber WHERE id=$1 FOR UPDATE%'`,
      });
      if (waiting) {
        blocked = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(
      blocked,
      true,
      'confirmation must wait on the provider-held subscriber lock',
    );
  } finally {
    release.resolve();
    await Promise.all([running, confirmation]);
  }
  assert.deepEqual(order, ['upsert', 'pending']);
  assert.equal((await sync.run(10)).synced, 0);
  assert.equal(
    await f.owner.readOne({
      text: 'SELECT 1 FROM brevo_contact_sync WHERE email_normalised=$1',
      values: [p.email],
    }),
    null,
  );
  assert.equal(await e.service.run(), 1);
});

test('concurrent pending confirmations and erasure workers fulfil exactly once', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  await Promise.all([
    request(f.app, e.service, p.id),
    request(f.app, e.service, p.id),
  ]);
  assert.equal(
    (await Promise.all([e.service.run(), e.service.run()])).reduce(
      (a, b) => a + b,
    ),
    1,
  );
  assert.deepEqual(e.calls, [p.email]);
  const audit = await f.owner.list<{ action: string }>(
    {
      text: "SELECT action FROM audit_log WHERE subject_id=$1 AND action IN ('dsr.requested','dsr.fulfilled') ORDER BY action",
      values: [p.id],
    },
    10,
  );
  assert.deepEqual(
    audit.map((r) => r.action),
    ['dsr.fulfilled', 'dsr.requested'],
  );
});

test('pending confirmation redacts stored and stale leaderboard snapshots and removes entry entitlement', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  // E4-14 (D-273 item 5): the member entered with a sample open country.
  await enterWithSampleCountry(f.owner, p.id);
  const e = environment(f.app);
  const entries = createGiveawayEntryRepository(f.app);
  const start = new Date('2026-09-01'),
    end = new Date('2026-11-01');
  assert.equal(
    (
      await entries.missingEntitlements(
        start,
        end,
        100,
        getCampaignSettings().campaign.giveaway1.entries,
        sampleOpenCountries,
      )
    ).length,
    1,
  );
  const handle = createHash('sha256')
    .update(p.id)
    .digest('base64url')
    .slice(0, 12);
  const payload = JSON.stringify([
    { rank: 1, display_handle: handle, confirmed_referrals: 0 },
  ]);
  const old = randomUUID(),
    stale = randomUUID();
  await f.app.execute({
    text: 'INSERT INTO leaderboard_snapshot(id,as_of,entries) VALUES($1,$2,$3::jsonb)',
    values: [old, e.time.now, payload],
  });
  await request(f.app, e.service, p.id);
  assert.deepEqual(
    await entries.missingEntitlements(
      start,
      end,
      100,
      getCampaignSettings().campaign.giveaway1.entries,
      sampleOpenCountries,
    ),
    [],
  );
  await f.app.execute({
    text: 'INSERT INTO leaderboard_snapshot(id,as_of,entries) VALUES($1,$2,$3::jsonb)',
    values: [stale, e.time.now, payload],
  });
  const rows = await f.app.list(
    { text: 'SELECT entries FROM leaderboard_snapshot ORDER BY id' },
    100,
  );
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => JSON.stringify(r.entries) === '[]'));
  await assert.rejects(
    f.app.execute({
      text: "UPDATE subscriber SET status='verified' WHERE id=$1",
      values: [p.id],
    }),
    /cannot be resumed/,
  );
});

test('erasure maintenance continues to shutdown when alert delivery fails', async () => {
  const abort = new AbortController();
  let attempts = 0;
  await runErasureJob(
    {
      run: async () => {
        attempts++;
        throw new Error('db unavailable');
      },
    },
    {
      send: async () => {
        abort.abort();
        throw new Error('alerts unavailable');
      },
    },
    () => new Date('2026-10-02'),
    abort.signal,
  );
  assert.equal(attempts, 1);
});

test('the shipped operator CLI completes an audited pending erasure without provider credentials', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  await request(f.app, e.service, p.id);
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: f.appUrl };
  delete env.P1_ALERT_WEBHOOK_URL;
  delete env.P1_ALERT_WEBHOOK_TOKEN;
  delete env.BREVO_API_KEY;
  const result = await promisify(execFile)(
    process.execPath,
    [
      '--import',
      'tsx',
      'scripts/complete-erasure.ts',
      '--subscriber-id',
      p.id,
      '--actor',
      'operator:cli-test',
    ],
    { env },
  );
  assert.match(result.stdout, /Erasure command completed/);
  assert.equal(
    (await createDsrRepository(f.app).subject(p.id))?.status,
    'erased',
  );
  assert.equal(
    (
      await f.app.readOne({
        text: "SELECT actor FROM audit_log WHERE action='dsr.fulfilled' AND subject_id=$1",
        values: [p.id],
      })
    )?.actor,
    'operator:cli-test',
  );
});

test('a failed rights-link request raises a sanitized P1 while preserving known-address acknowledgement', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const p = await person(f.owner);
  const e = environment(f.app);
  await f.owner.execute({
    text: "ALTER TABLE audit_log ADD CONSTRAINT reject_dsr_request CHECK(action <> 'dsr.requested')",
  });
  const alerted = Promise.withResolvers<void>();
  const handler = createDsrHandler(f.app, {
    clock: e.dependencies.clock,
    challenge: async () => 'verified',
    erasure: e.service,
    alerts: {
      send: async (alert) => {
        e.alerts.push(alert);
        alerted.resolve();
      },
    },
  });
  const result = await handler(
    'export',
    new Request('http://localhost:4321/api/dsr/export', {
      method: 'POST',
      body: new URLSearchParams({ email: p.email, turnstile_token: 'test' }),
    }),
    'request-failure',
  );
  await alerted.promise;
  assert.equal(result.status, 200);
  assert.equal(e.alerts[0]?.severity, 'P1');
  assert.deepEqual(e.alerts[0]?.detail, { operation: 'export' });
  assert.equal(JSON.stringify(e.alerts).includes(p.email), false);
  assert.equal(
    (
      await f.owner.readOne<{ n: number }>({
        text: "SELECT count(*)::int n FROM verification_token WHERE subscriber_id=$1 AND purpose='dsr_export'",
        values: [p.id],
      })
    )?.n,
    0,
  );
});

async function partnerDataRequests(t: TestContext) {
  const f = await createPartnerFixture('E4-06-partner-data-requests');
  t.after(f.dispose);
  const e = environment(f.app);
  const at = new Date('2026-10-01T12:00:00.000Z');
  const partner = await insertConfirmedPartner(
    f,
    'partner-contact@example.test',
    at,
  );
  const linked = await linkVerifiedPartner(f, partner.id, at);
  const session = await seedSteamSession(
    f.app,
    linked.steamId64,
    e.dependencies.clock,
  );
  const handler = createDsrHandler(f.app, {
    ...e.dependencies,
    challenge: async () => 'verified',
    erasure: e.service,
  });
  function post(
    operation: 'export' | 'delete',
    fields: Record<string, string>,
    ip: string,
    memberSession?: typeof session,
  ) {
    return handler(
      operation,
      new Request(`https://velskins.test/api/dsr/${operation}`, {
        method: 'POST',
        body: new URLSearchParams(fields),
      }),
      ip,
      memberSession,
    );
  }
  async function mailbox(
    operation: 'export' | 'delete',
    contact: { subscriberId: string; email: string },
  ) {
    assert.equal(
      (
        await post(
          operation,
          { email: contact.email, turnstile_token: 'ok' },
          contact.email,
        )
      ).status,
      200,
    );
    const issued = await f.owner.readOne<{ id: string }>({
      text: 'SELECT id FROM verification_token WHERE subscriber_id = $1 AND purpose = $2',
      values: [contact.subscriberId, `dsr_${operation}`],
    });
    assert.ok(issued);
    return post(
      operation,
      { token: deriveEmailToken(issued.id, emailTokenSecret()) },
      contact.email,
    );
  }
  function member(operation: 'export' | 'delete', who = session) {
    return post(operation, { csrf: who.csrf }, who.steamId64, who);
  }
  function data() {
    return f.owner.readOne({
      text: 'SELECT * FROM partner WHERE id = $1',
      values: [partner.id],
    });
  }
  return { f, e, at, partner, linked, session, member, mailbox, data };
}

function partnerExport(text: string) {
  return text
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((row) => row.table === 'partner')
    .map(({ data }) => data);
}

test('a linked Steam session exports only its own partner record', async (t) => {
  const { f, at, partner, linked, member } = await partnerDataRequests(t);
  const other = await insertConfirmedPartner(
    f,
    'another-partner@example.test',
    at,
  );
  await linkVerifiedPartner(f, other.id, at);
  const response = await member('export');
  assert.equal(response.status, 200);
  const rows = partnerExport(await response.text());
  assert.deepEqual(
    rows.map((row) => [row.id, row.steam_id64]),
    [[partner.id, linked.steamId64]],
  );
});

test('a linked Steam session purges its partner fields and Steam link once and retires the code', async (t) => {
  const { f, partner, linked, member, data } = await partnerDataRequests(t);
  const before = await data();
  assert.equal(before?.steam_id64, linked.steamId64);
  assert.equal(before?.no_gambling, true);
  assert.equal(
    (await partnerShortLink(f.app, partner.code)).headers.get('location'),
    '/?ref=' + partner.code,
  );
  assert.equal((await member('delete')).status, 200);
  const after = await data();
  assert.ok(after);
  for (const field of [
    'subscriber_id',
    'contact_method',
    'social_handles',
    'no_gambling',
    'steam_id64',
  ]) {
    assert.equal(after[field], null, field);
  }
  assert.ok(after.personal_data_purged_at);
  assert.deepEqual(
    await f.owner.readOne({
      text: 'SELECT active, owner_id FROM referral_code WHERE code = $1',
      values: [partner.code],
    }),
    { active: false, owner_id: null },
  );
  assert.equal(
    (await partnerShortLink(f.app, partner.code)).headers.get('location'),
    '/',
  );
  assert.equal((await member('delete')).status, 400);
  assert.deepEqual(await data(), after);
});

test('mailbox requests reach their confirmed subject rows and do not follow the Steam link', async (t) => {
  const { f, e, partner, linked, mailbox, data } = await partnerDataRequests(t);
  const original = await data();
  const steamInbox = { email: linked.email, subscriberId: linked.id };
  assert.deepEqual(
    partnerExport(await (await mailbox('export', steamInbox)).text()),
    [],
  );
  assert.equal((await mailbox('delete', steamInbox)).status, 200);
  assert.deepEqual(await data(), original);
  const application = partnerExport(
    await (await mailbox('export', partner)).text(),
  );
  assert.deepEqual(
    application.map(({ id, steam_id64 }) => [id, steam_id64]),
    [[partner.id, null]],
  );
  assert.equal((await mailbox('delete', partner)).status, 200);
  assert.deepEqual(await data(), original);
  assert.equal(await e.service.run(), 2);
  const after = await data();
  assert.equal(after?.subscriber_id, null);
  assert.equal(after?.steam_id64, linked.steamId64);
  assert.ok(after?.personal_data_purged_at);
  assert.deepEqual(
    await f.owner.readOne({
      text: 'SELECT status FROM subscriber WHERE id = $1',
      values: [linked.id],
    }),
    { status: 'erased' },
  );
});

test('an unlinked Steam session reads or changes no partner record', async (t) => {
  const { f, e, at, member, data } = await partnerDataRequests(t);
  const other = await submitMemberEmail(f.app, at);
  await verifyFixtureMember(f.app, at, other.token);
  const session = await seedSteamSession(
    f.app,
    other.steamId64,
    e.dependencies.clock,
  );
  const before = await data();
  assert.deepEqual(
    partnerExport(await (await member('export', session)).text()),
    [],
  );
  assert.equal((await member('delete', session)).status, 200);
  assert.deepEqual(await data(), before);
});

test('mailbox export redacts the linked SteamID64 and the linked session still exports it', async (t) => {
  const { partner, linked, member, mailbox } = await partnerDataRequests(t);
  const application = await (await mailbox('export', partner)).text();
  assert.equal(application.includes(linked.steamId64), false);
  assert.deepEqual(
    partnerExport(application).map(({ id, steam_id64 }) => [id, steam_id64]),
    [[partner.id, null]],
  );
  assert.deepEqual(
    partnerExport(await (await member('export')).text()).map(
      ({ id, steam_id64 }) => [id, steam_id64],
    ),
    [[partner.id, linked.steamId64]],
  );
});
