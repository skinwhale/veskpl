import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import {
  createEmailService,
  EmailProviderRefusal,
  type EmailProvider,
  type Message,
  type TemplateRenderer,
  backoffMs,
  maxBackoffMs,
  prepareDispatchMessage,
} from '../src/server/email/service.ts';
import type { QueuedEmailRow } from '../src/server/db/email.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const adminDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const secret = 'email-service-test-secret-32-characters';
const rotated = 'a-different-email-service-secret-32-characters';
const baseUrl = 'https://example.test';
const now = new Date('2026-09-27T12:00:00.000Z');

test('E8-01 refuses a missing text body or bound unsubscribe token before provider send', async () => {
  const row: QueuedEmailRow = {
    id: randomUUID(),
    subscriber_id: randomUUID(),
    template: 'verification',
    provider: 'fixture',
    business_key: 'fixture-key',
    payload: {},
    unsubscribe_token_id: randomUUID(),
    attempts: 0,
  };
  const badRenderer: TemplateRenderer = {
    kind: 'transactional',
    async render() {
      return {
        from: 'sender@example.test',
        to: 'recipient@example.test',
        subject: 'Fixture',
      } as unknown as Message;
    },
  };
  await assert.rejects(
    prepareDispatchMessage({
      row,
      recipient: 'recipient@example.test',
      renderer: badRenderer,
      baseUrl,
      token: async () => 'fixture-token',
    }),
    /text_alternative_missing/u,
  );
  await assert.rejects(
    prepareDispatchMessage({
      row: { ...row, unsubscribe_token_id: null },
      recipient: 'recipient@example.test',
      renderer: badRenderer,
      baseUrl,
      token: async () => 'fixture-token',
    }),
    /unsubscribe_token_missing/u,
  );
});

interface Fixture {
  readonly owner: DatabasePool;
  readonly app: DatabasePool;
  close(): Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const name = `velskins_e801_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(adminDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${name}`;
  const appUrl = new URL(databaseUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(databaseUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword: appPassword,
    release: 'e8-01-test',
  });
  const app = createPool(appUrl.toString());
  return {
    owner,
    app,
    async close() {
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

// E4-02 item 11: dispatch re-checks that the recipient is a verified member
// (Steam sign-in and a confirmed e-mail), so each person joins through the
// e-mail step and, unless pending, verifies. The e-mail step queues its own
// verification_test mail and an unsubscribe token; both are removed so every
// case starts, as before, from an empty queue.
async function subscriber(
  db: DatabasePool,
  consent = false,
  status: 'pending' | 'verified' = 'verified',
): Promise<string> {
  const member = await submitMemberEmail(db, now);
  if (status === 'verified') await verifyFixtureMember(db, now, member.token);
  const queued = await db.list<{ unsubscribe_token_id: string }>(
    {
      text: `SELECT unsubscribe_token_id FROM email_send
        WHERE subscriber_id = $1 AND template = 'verification_test'`,
      values: [member.id],
    },
    10,
  );
  await db.execute({
    text: `DELETE FROM email_send
      WHERE subscriber_id = $1 AND template = 'verification_test'`,
    values: [member.id],
  });
  await db.execute({
    text: 'DELETE FROM verification_token WHERE id = ANY($1::uuid[])',
    values: [queued.map((row) => row.unsubscribe_token_id)],
  });
  if (consent)
    await db.execute({
      text: `UPDATE subscriber SET marketing_consent_at = $2,
        marketing_consent_version = 'fixture-v1',
        marketing_consent_source = 'signup'
      WHERE id = $1`,
      values: [member.id, now],
    });
  return member.id;
}

function harness(
  db: DatabasePool,
  options: {
    secret?: string;
    broadcastEnabled?: boolean;
    providerFails?: boolean;
    providerRefuses?: boolean;
    registered?: boolean;
    text?: string;
    clock?: () => Date;
    onRender?: () => Promise<void>;
    onSubmit?: () => Promise<void>;
  } = {},
) {
  const sent: {
    message: Message;
    headers: Readonly<Record<string, string>>;
    idempotencyKey: string;
  }[] = [];
  const attempted: typeof sent = [];
  const tasks: string[] = [];
  const provider: EmailProvider = {
    id: 'fixture',
    safeReplayMilliseconds: 14 * 60_000,
    sendingDomain: 'example.test',
    capabilities: { broadcast: false, contactSync: false, dailyFreeCap: 100 },
    async send(input) {
      attempted.push(input);
      await options.onSubmit?.();
      if (options.providerFails) throw new Error('secret vendor body');
      if (options.providerRefuses)
        throw new EmailProviderRefusal('fixture_rejected');
      sent.push(input);
      return { providerMessageId: `fixture-${input.idempotencyKey}` };
    },
  };
  const renderer = (kind: 'transactional' | 'broadcast'): TemplateRenderer => ({
    kind,
    async render({ email, payload, token, unsubscribePageUrl }) {
      await options.onRender?.();
      const id = payload.token_id;
      assert.ok(typeof id === 'string');
      const confirmation = new URL(unsubscribePageUrl);
      assert.equal(confirmation.pathname, '/unsubscribe');
      assert.ok(confirmation.searchParams.get('t'));
      const url = new URL('/verify', baseUrl);
      url.searchParams.set('token', await token(id));
      return {
        from: 'sender@example.test',
        to: email,
        subject: 'Fixture',
        text: options.text ?? url.toString(),
      };
    },
  });
  const service = createEmailService(db, {
    clock: options.clock ?? (() => now),
    tokenSecret: options.secret ?? secret,
    baseUrl,
    providers:
      options.registered === false
        ? new Map()
        : new Map([['fixture', provider]]),
    renderers:
      options.registered === false
        ? new Map()
        : new Map([
            ['verification', renderer('transactional')],
            ['broadcast', renderer('broadcast')],
          ]),
    isBroadcastEnabled: async () => options.broadcastEnabled ?? true,
    operatorTask: async ({ code }) => {
      tasks.push(code);
    },
  });
  return { service, sent, attempted, tasks };
}

async function queueWithToken(
  db: DatabasePool,
  service: ReturnType<typeof createEmailService>,
  subscriberId: string,
  key: string,
  template = 'verification',
) {
  const issued = await createVerificationService(db, {
    clock: () => now,
    tokenSecret: secret,
  }).issue(subscriberId, 'verify');
  const queued = await service.queue({
    template,
    provider: 'fixture',
    subscriberId,
    businessKey: key,
    payload: { token_id: issued.id },
  });
  return { issued, queued };
}

test('E8-01 duplicate business keys queue one row under genuine database concurrency', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner);
    const { service } = harness(f.app);
    const issued = await createVerificationService(f.app, {
      clock: () => now,
      tokenSecret: secret,
    }).issue(person, 'verify');
    const input = {
      template: 'verification',
      provider: 'fixture',
      subscriberId: person,
      businessKey: `verify:${person}`,
      payload: { token_id: issued.id },
    };
    const results = await Promise.all([
      service.queue(input),
      service.queue(input),
    ]);
    assert.deepEqual(results.sort(), [false, true]);
    const row = await f.owner.readOne<{ sends: string; tokens: string }>({
      text: `SELECT (SELECT COUNT(*)::text FROM email_send) AS sends,
        (SELECT COUNT(*)::text FROM verification_token WHERE purpose = 'unsubscribe') AS tokens`,
    });
    assert.equal(row?.sends, '1');
    assert.equal(row?.tokens, '1');
  } finally {
    await f.close();
  }
});

test('E8-01 dispatch rechecks suppression, verification and broadcast consent after queueing', async () => {
  const f = await fixture();
  try {
    const suppressed = await subscriber(f.owner, true);
    const withdrawn = await subscriber(f.owner, true);
    const pending = await subscriber(f.owner, true, 'pending');
    const h = harness(f.app);
    await queueWithToken(f.app, h.service, suppressed, 'suppressed');
    await queueWithToken(f.app, h.service, withdrawn, 'withdrawn', 'broadcast');
    await queueWithToken(f.app, h.service, withdrawn, 'transactional');
    await queueWithToken(
      f.app,
      h.service,
      pending,
      'pending-broadcast',
      'broadcast',
    );
    await f.owner.execute({
      text: `INSERT INTO suppression
      (email_normalised, reason, source) SELECT email_normalised, 'manual', 'test'
      FROM subscriber WHERE id = $1`,
      values: [suppressed],
    });
    await f.owner.execute({
      text: `UPDATE subscriber SET marketing_consent_at = NULL,
      marketing_consent_version = NULL, marketing_consent_source = NULL WHERE id = $1`,
      values: [withdrawn],
    });
    const summary = await h.service.dispatch(10);
    assert.equal(summary.sent, 1);
    assert.equal(summary.suppressed, 3);
    assert.deepEqual(
      h.sent.map((item) => item.idempotencyKey),
      ['transactional'],
    );
  } finally {
    await f.close();
  }
});

test('E8-01 a suppression or withdrawal committed during rendering prevents provider submission', async () => {
  const f = await fixture();
  try {
    for (const operation of ['suppression', 'withdrawal'] as const) {
      const person = await subscriber(f.owner, true);
      const rendering = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const h = harness(f.app, {
        onRender: async () => {
          rendering.resolve();
          await release.promise;
        },
      });
      await queueWithToken(f.app, h.service, person, operation, 'broadcast');
      const sending = h.service.dispatch(1);
      await rendering.promise;
      const writer = await f.owner.connect();
      try {
        await writer.execute({ text: 'BEGIN' });
        await writer.execute({ text: "SET LOCAL lock_timeout='1s'" });
        await writer.execute({
          text:
            operation === 'suppression'
              ? `INSERT INTO suppression (email_normalised,reason,source)
               SELECT email_normalised,'manual','test' FROM subscriber WHERE id=$1`
              : `UPDATE subscriber SET marketing_consent_at=NULL, marketing_consent_version=NULL,
                 marketing_consent_source=NULL WHERE id=$1`,
          values: [person],
        });
        await writer.execute({ text: 'COMMIT' });
      } finally {
        await writer.execute({ text: 'ROLLBACK' });
        writer.release();
        release.resolve();
        await sending;
      }
      assert.equal((await sending).suppressed, 1, operation);
      assert.deepEqual(h.attempted, [], operation);
    }
  } finally {
    await f.close();
  }
});

test('E8-01 a submission in progress serializes a suppression and a consent withdrawal', async () => {
  const f = await fixture();
  const release = Promise.withResolvers<void>();
  try {
    const person = await subscriber(f.owner, true);
    const submitted = Promise.withResolvers<void>();
    const h = harness(f.app, {
      onSubmit: async () => {
        submitted.resolve();
        await release.promise;
      },
    });
    await queueWithToken(f.app, h.service, person, 'in-flight', 'broadcast');
    const sending = h.service.dispatch(1);
    await submitted.promise;
    try {
      for (const text of [
        `INSERT INTO suppression (email_normalised,reason,source)
         SELECT email_normalised,'manual','test' FROM subscriber WHERE id=$1`,
        `UPDATE subscriber SET marketing_consent_at=NULL, marketing_consent_version=NULL,
           marketing_consent_source=NULL WHERE id=$1`,
      ]) {
        const writer = await f.owner.connect();
        try {
          await writer.execute({ text: 'BEGIN' });
          await writer.execute({ text: "SET LOCAL lock_timeout='50ms'" });
          await assert.rejects(
            writer.execute({ text, values: [person] }),
            /lock timeout/u,
          );
        } finally {
          await writer.execute({ text: 'ROLLBACK' });
          writer.release();
        }
      }
    } finally {
      release.resolve();
      assert.equal((await sending).sent, 1);
    }
  } finally {
    await f.close();
  }
});

test('E8-01 a crashed acceptance leaves durable evidence and cannot resend expired or changed content', async () => {
  const f = await fixture();
  try {
    await f.owner.execute({
      text: `CREATE FUNCTION crash_email_result() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'injected crash after provider acceptance'; END $$;
      CREATE TRIGGER crash_email_result BEFORE UPDATE OF state ON email_send
      FOR EACH ROW WHEN (NEW.state='sent') EXECUTE FUNCTION crash_email_result();`,
    });
    const person = await subscriber(f.owner, true);
    for (const businessKey of ['changed', 'paused']) {
      const first = harness(f.app);
      await queueWithToken(
        f.app,
        first.service,
        person,
        businessKey,
        'broadcast',
      );
      await assert.rejects(
        first.service.dispatch(1),
        /injected crash after provider acceptance/u,
      );
      assert.equal(first.sent.length, 1);
      const pending = await f.owner.readOne<{
        state: string;
        submission_sha256: string;
        submission_started_at: Date;
      }>({
        text: 'SELECT state, submission_sha256, submission_started_at FROM email_send WHERE business_key=$1',
        values: [businessKey],
      });
      assert.equal(pending?.state, 'queued');
      assert.match(pending?.submission_sha256 ?? '', /^[a-f0-9]{64}$/u);
      assert.equal(
        pending?.submission_started_at.toISOString(),
        now.toISOString(),
      );
      if (businessKey === 'paused') {
        const paused = harness(f.app, { broadcastEnabled: false });
        assert.equal((await paused.service.dispatch(1)).broadcastPaused, 1);
        assert.deepEqual(paused.attempted, []);
      }
      const recovered = harness(
        f.app,
        businessKey === 'changed'
          ? { text: 'A changed template' }
          : { clock: () => new Date(now.getTime() + 16 * 60_000) },
      );
      assert.equal((await recovered.service.dispatch(1)).failed, 1);
      assert.deepEqual(recovered.attempted, []);
      assert.deepEqual(recovered.tasks, ['provider_outcome_uncertain']);
    }
  } finally {
    await f.close();
  }
});

test('E8-01 a crashed acceptance replays the identical envelope under its business key inside the window', async () => {
  const f = await fixture();
  try {
    await f.owner.execute({
      text: `CREATE FUNCTION crash_email_result() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'injected crash after provider acceptance'; END $$;
      CREATE TRIGGER crash_email_result BEFORE UPDATE OF state ON email_send
      FOR EACH ROW WHEN (NEW.state='sent') EXECUTE FUNCTION crash_email_result();`,
    });
    const person = await subscriber(f.owner, true);
    const first = harness(f.app);
    await queueWithToken(f.app, first.service, person, 'replayed', 'broadcast');
    await assert.rejects(
      first.service.dispatch(1),
      /injected crash after provider acceptance/u,
    );
    assert.equal(first.sent.length, 1);
    await f.owner.execute({
      text: 'DROP TRIGGER crash_email_result ON email_send',
    });

    // The fixture provider's window is 14 minutes; replay one minute short.
    const recovered = harness(f.app, {
      clock: () => new Date(now.getTime() + 13 * 60_000),
    });
    assert.equal((await recovered.service.dispatch(1)).sent, 1);
    assert.deepEqual(recovered.attempted, first.attempted);
    assert.deepEqual(recovered.tasks, []);
    const row = await f.owner.readOne<{
      state: string;
      provider_message_id: string;
      submission_started_at: Date;
    }>({
      text: 'SELECT state, provider_message_id, submission_started_at FROM email_send WHERE business_key=$1',
      values: ['replayed'],
    });
    assert.equal(row?.state, 'sent');
    assert.equal(row?.provider_message_id, 'fixture-replayed');
    assert.equal(row?.submission_started_at.toISOString(), now.toISOString());
  } finally {
    await f.close();
  }
});

test('E8-01 a definite refusal releases the envelope for a changed retry; an ambiguous error keeps it bound (G8-2-I1)', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner);
    const at = (minutes: number, seconds = 0) =>
      new Date(now.getTime() + minutes * 60_000 + seconds * 1_000);
    const marker = (key: string) =>
      f.owner.readOne<{
        state: string;
        attempts: number;
        last_error: string | null;
        submission_started_at: Date | null;
        submission_sha256: string | null;
      }>({
        text: `SELECT state, attempts, last_error, submission_started_at,
          submission_sha256 FROM email_send WHERE business_key=$1`,
        values: [key],
      });

    // A live renderer whose text changes after a definite refusal still sends.
    const refusing = harness(f.app, { providerRefuses: true });
    await queueWithToken(f.app, refusing.service, person, 'refused');
    assert.equal((await refusing.service.dispatch(1)).retried, 1);
    assert.deepEqual(await marker('refused'), {
      state: 'queued',
      attempts: 1,
      last_error: 'provider_rejected',
      submission_started_at: null,
      submission_sha256: null,
    });
    const changed = harness(f.app, {
      text: 'A changed rank',
      clock: () => at(1, 1),
    });
    assert.equal((await changed.service.dispatch(1)).sent, 1);
    assert.equal(changed.sent[0]?.message.text, 'A changed rank');
    assert.equal(changed.sent[0]?.idempotencyKey, 'refused');
    assert.deepEqual(changed.tasks, []);
    const sent = await marker('refused');
    assert.equal(sent?.state, 'sent');
    assert.equal(
      sent?.submission_started_at?.toISOString(),
      at(1, 1).toISOString(),
    );

    // An ambiguous error keeps the envelope bound: a changed retry closes.
    const failing = harness(f.app, { providerFails: true });
    await queueWithToken(f.app, failing.service, person, 'ambiguous');
    assert.equal((await failing.service.dispatch(1)).retried, 1);
    assert.equal(
      (await marker('ambiguous'))?.submission_started_at?.toISOString(),
      now.toISOString(),
    );
    const closed = harness(f.app, {
      text: 'A changed rank',
      clock: () => at(1, 1),
    });
    assert.equal((await closed.service.dispatch(1)).failed, 1);
    assert.deepEqual(closed.attempted, []);
    assert.deepEqual(closed.tasks, ['provider_outcome_uncertain']);

    // A refusal of a replay cannot release an earlier ambiguous submission.
    await queueWithToken(f.app, failing.service, person, 'replay-refused');
    assert.equal((await failing.service.dispatch(1)).retried, 1);
    const replayRefused = harness(f.app, {
      providerRefuses: true,
      clock: () => at(1, 1),
    });
    assert.equal((await replayRefused.service.dispatch(1)).retried, 1);
    assert.deepEqual(replayRefused.attempted, failing.attempted.slice(1));
    const held = await marker('replay-refused');
    assert.equal(held?.attempts, 2);
    assert.equal(held?.submission_started_at?.toISOString(), now.toISOString());
    // The release is the refusal's own update, never a bare clear.
    await assert.rejects(
      f.app.execute({
        text: `UPDATE email_send SET submission_started_at = NULL,
          submission_sha256 = NULL WHERE business_key = 'replay-refused'`,
      }),
      /the email submission marker is immutable/u,
    );
    // Each release condition holds on its own: a clear that misses any one of
    // the queued state, the added attempt or the refusal is refused.
    assert.equal((await marker('ambiguous'))?.state, 'failed');
    for (const [key, assignments] of [
      [
        'replay-refused',
        `attempts = attempts + 1, last_error = 'provider_unavailable'`,
      ],
      ['replay-refused', `last_error = 'provider_rejected'`],
      [
        'ambiguous',
        `state = 'queued', attempts = attempts + 1,
          last_error = 'provider_rejected'`,
      ],
    ]) {
      await assert.rejects(
        f.app.execute({
          text: `UPDATE email_send SET submission_started_at = NULL,
            submission_sha256 = NULL, ${assignments} WHERE business_key = $1`,
          values: [key],
        }),
        /the email submission marker is immutable/u,
        assignments,
      );
    }
    const stillBound = harness(f.app, {
      text: 'A changed rank',
      clock: () => at(4),
    });
    assert.equal((await stillBound.service.dispatch(1)).failed, 1);
    assert.deepEqual(stillBound.attempted, []);
    assert.deepEqual(stillBound.tasks, ['provider_outcome_uncertain']);
  } finally {
    await f.close();
  }
});

test('E8-01 every retry of a bound envelope falls inside the provider window (G8-2-I1)', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner);
    const first = harness(f.app, { providerFails: true });
    await queueWithToken(f.app, first.service, person, 'window');
    let at = now;
    const due: number[] = [];
    const attempted: (typeof first.attempted)[number][] = [];
    for (let attempt = 1; attempt < 5; attempt += 1) {
      const failing = harness(f.app, { providerFails: true, clock: () => at });
      assert.equal((await failing.service.dispatch(1)).retried, 1);
      attempted.push(...failing.attempted);
      const row = await f.owner.readOne<{ next_attempt_at: Date }>({
        text: "SELECT next_attempt_at FROM email_send WHERE business_key='window'",
      });
      at = row!.next_attempt_at;
      due.push((at.getTime() - now.getTime()) / 60_000);
    }
    // The fixture provider's window is 14 minutes; the fifth attempt is due
    // two dispatch passes before it closes, not at 15 minutes.
    assert.deepEqual(due, [1, 3, 7, 12]);
    const fifth = harness(f.app, { clock: () => at });
    assert.equal((await fifth.service.dispatch(1)).sent, 1);
    assert.deepEqual(fifth.tasks, []);
    assert.equal(attempted.length, 4);
    for (const envelope of [...attempted.slice(1), fifth.attempted[0]])
      assert.deepEqual(envelope, attempted[0]);
  } finally {
    await f.close();
  }
});

test('E8-01 retry reproduces tokens and URLs; outage preserves queued row and bounds backoff', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner);
    const failing = harness(f.app, { providerFails: true });
    const { issued } = await queueWithToken(
      f.app,
      failing.service,
      person,
      'retry',
    );
    assert.equal((await failing.service.dispatch(1)).retried, 1);
    const row = await f.owner.readOne<{
      state: string;
      attempts: number;
      next_attempt_at: Date;
      unsubscribe_token_id: string;
      payload: { token_id: string };
    }>({
      text: 'SELECT state, attempts, next_attempt_at, unsubscribe_token_id, payload FROM email_send WHERE business_key = $1',
      values: ['retry'],
    });
    assert.equal(row?.state, 'queued');
    assert.equal(row?.attempts, 1);
    assert.equal(
      row?.next_attempt_at.toISOString(),
      new Date(now.getTime() + 60_000).toISOString(),
    );
    assert.equal(row?.payload.token_id, issued.id);
    const recovered = harness(f.app);
    await f.owner.execute({
      text: 'UPDATE email_send SET next_attempt_at = $1 WHERE business_key = $2',
      values: [now, 'retry'],
    });
    assert.equal((await recovered.service.dispatch(1)).sent, 1);
    assert.deepEqual(recovered.attempted[0], failing.attempted[0]);
    const verificationUrl = new URL(recovered.sent[0]?.message.text);
    assert.equal(verificationUrl.searchParams.get('token'), issued.token);
    const unsubscribe = deriveEmailToken(row!.unsubscribe_token_id, secret);
    assert.equal(
      recovered.sent[0]?.headers['List-Unsubscribe'],
      `<${baseUrl}/api/unsubscribe?token=${encodeURIComponent(unsubscribe)}>`,
    );
    assert.equal(
      recovered.sent[0]?.headers['List-Unsubscribe-Post'],
      'List-Unsubscribe=One-Click',
    );
    assert.deepEqual(
      [1, 2, 3, 6, 7, 8, 30].map((attempt) => backoffMs(attempt)),
      [60_000, 120_000, 240_000, 1_920_000, 3_600_000, 3_600_000, 3_600_000],
    );
    assert.equal(maxBackoffMs, 3_600_000);
  } finally {
    await f.close();
  }
});

test('E8-01 bound unsubscribe token resolves its template and stores only a hash', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner);
    const h = harness(f.app);
    const { issued } = await queueWithToken(
      f.app,
      h.service,
      person,
      'binding',
    );
    const row = await f.owner.readOne<{
      template: string;
      payload: unknown;
      id: string;
      token_hash: Buffer;
      purpose: string;
    }>({
      text: `SELECT e.template, e.payload, t.id, t.token_hash, t.purpose
        FROM email_send e JOIN verification_token t
          ON t.id = e.unsubscribe_token_id WHERE e.business_key = 'binding'`,
    });
    assert.equal(row?.template, 'verification');
    assert.equal(row?.purpose, 'unsubscribe');
    const token = deriveEmailToken(row!.id, secret);
    assert.deepEqual(
      row?.token_hash,
      createHash('sha256').update(token).digest(),
    );
    assert.ok(!JSON.stringify(row?.payload).includes(token));
    assert.ok(!JSON.stringify(row).includes(token));
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO email_send
          (id, subscriber_id, template, provider, business_key, payload,
           unsubscribe_token_id, state)
          VALUES ($1, $2, 'verification', 'fixture', 'wrong-purpose',
            $3::jsonb, $4, 'failed')`,
        values: [
          randomUUID(),
          person,
          JSON.stringify({ token_id: issued.id }),
          issued.id,
        ],
      }),
      /unsubscribe-purpose/u,
    );
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO email_send
      (id, subscriber_id, template, provider, business_key, payload, state)
      VALUES ($1, $2, 'verification', 'fixture', 'bad-payload', $3::jsonb, 'failed')`,
        values: [
          randomUUID(),
          person,
          JSON.stringify({ email: 'private@example.test' }),
        ],
      }),
      (error) =>
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23514',
    );
  } finally {
    await f.close();
  }
});

test('E8-01 rotated secret rejects old tokens and does not send invalid links', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner);
    const original = harness(f.app);
    const { issued } = await queueWithToken(
      f.app,
      original.service,
      person,
      'rotated',
    );
    const other = harness(f.app, { secret: rotated });
    const consumed = await createVerificationService(f.app, {
      clock: () => now,
      tokenSecret: rotated,
    }).consume(issued.token, 'verify');
    assert.equal(consumed, 'invalid');
    assert.equal((await other.service.dispatch(1)).failed, 1);
    assert.deepEqual(other.tasks, ['token_secret_rotated']);
    assert.equal(other.sent.length, 0);
  } finally {
    await f.close();
  }
});

test('E8-01 unregistered entries and disabled broadcast remain queued without attempts', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner, true);
    const unregistered = harness(f.app, { registered: false });
    await queueWithToken(
      f.app,
      unregistered.service,
      person,
      'unregistered',
      'unknown_template',
    );
    const issued = await createVerificationService(f.app, {
      clock: () => now,
      tokenSecret: secret,
    }).issue(person, 'verify');
    await unregistered.service.queue({
      template: 'verification',
      provider: 'missing',
      subscriberId: person,
      businessKey: 'missing-provider',
      payload: { token_id: issued.id },
    });
    assert.equal((await unregistered.service.health()).unregisteredQueued, 2);
    assert.equal((await unregistered.service.dispatch(2)).unregistered, 2);
    const registered = harness(f.app, { broadcastEnabled: false });
    await queueWithToken(
      f.app,
      registered.service,
      person,
      'flag-off',
      'broadcast',
    );
    await queueWithToken(f.app, registered.service, person, 'ready');
    assert.equal(
      (await registered.service.dispatch(1)).sent,
      1,
      'ready mail must progress ahead of older unregistered and paused rows',
    );
    const blocked = await registered.service.dispatch(3);
    assert.equal(blocked.unregistered, 2);
    assert.equal(blocked.broadcastPaused, 1);
    const rows = await f.owner.list<{ attempts: number; state: string }>(
      {
        text: "SELECT attempts, state FROM email_send WHERE business_key <> 'ready' ORDER BY business_key",
      },
      3,
    );
    assert.ok(
      rows.every((row) => row.attempts === 0 && row.state === 'queued'),
    );
    const expiresAt = new Date(now.getTime() + 1_000);
    await registered.service.queue({
      template: 'broadcast',
      provider: 'fixture',
      subscriberId: person,
      businessKey: 'expires-while-paused',
      payload: { token_id: issued.id },
      expiresAt,
    });
    const expired = harness(f.app, {
      broadcastEnabled: false,
      clock: () => expiresAt,
    });
    assert.equal((await expired.service.dispatch(4)).failed, 1);
    assert.deepEqual(expired.attempted, []);
    assert.deepEqual(expired.tasks, []);
    assert.deepEqual(
      await f.owner.readOne({
        text: "SELECT state, last_error FROM email_send WHERE business_key='expires-while-paused'",
      }),
      { state: 'failed', last_error: 'send_window_expired' },
    );
  } finally {
    await f.close();
  }
});

test('E8-01 dispatcher caps batches and raises an operator task on permanent failure', async () => {
  const f = await fixture();
  try {
    const person = await subscriber(f.owner);
    const h = harness(f.app, { providerFails: true });
    await queueWithToken(f.app, h.service, person, 'one');
    await queueWithToken(f.app, h.service, person, 'two');
    assert.equal((await h.service.dispatch(1)).scanned, 1);
    await f.owner.execute({
      text: `UPDATE email_send SET attempts = 4, next_attempt_at = NULL
      WHERE business_key = 'two'`,
    });
    assert.equal((await h.service.dispatch(2)).failed, 1);
    assert.deepEqual(h.tasks, ['provider_unavailable']);
    await assert.rejects(h.service.dispatch(101), RangeError);
  } finally {
    await f.close();
  }
});
