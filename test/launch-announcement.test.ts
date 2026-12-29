import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { emailCopy } from '../src/copy/email.ts';
import { createAuditService } from '../src/server/audit/service.ts';
import { createAdminHealthRepository } from '../src/server/db/admin-health.ts';
import { maxLaunchAnnouncementBatch } from '../src/server/db/launch-announcement.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import {
  createLaunchAnnouncementLapseAlert,
  createLaunchAnnouncementSend,
  createLaunchAnnouncementTemplate,
  launchAnnouncementExpiryMilliseconds,
  type LaunchAnnouncementDependencies,
} from '../src/server/email/launch-announcement.ts';
import { createEmailService } from '../src/server/email/service.ts';
import { campaignFlagRegistry } from '../src/server/flags/registry.ts';
import { createVerificationMaintenanceScheduler } from '../src/server/subscriber/maintenance.ts';
import type { Alert } from '../src/server/verification-rate/p1-webhook.ts';
import { broadcastDomain } from './helpers/sending-domains.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const secret = 'launch-announcement-test-secret-32-chars';
const marketplace = 'https://marketplace.example.test/';

async function withDatabase(
  run: (app: DatabasePool, owner: DatabasePool) => Promise<void>,
): Promise<void> {
  const name = `velskins_e704_${randomUUID().replaceAll('-', '')}`;
  const admin = createPool(adminUrl);
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const owner = createPool(ownerUrl.toString());
  let app: DatabasePool | undefined;
  try {
    await runMigrations(owner, {
      applicationRolePassword: appPassword,
      release: 'e7-04-test',
    });
    app = createPool(appUrl.toString());
    await run(app, owner);
  } finally {
    await app?.close();
    await owner.close();
    await admin.execute({ text: `DROP DATABASE "${name}" WITH (FORCE)` });
    await admin.close();
  }
}

function queueService(app: DatabasePool, clock: () => Date) {
  return createEmailService(app, {
    clock,
    tokenSecret: secret,
    baseUrl: 'https://velskins.com',
    providers: new Map(),
    renderers: new Map(),
    isBroadcastEnabled: async () => false,
    operatorTask: async () => undefined,
  });
}

async function launchRows(owner: DatabasePool) {
  return owner.list<{
    subscriber_id: string;
    business_key: string;
    provider: string;
    payload: Record<string, unknown>;
    created_at: Date;
    expires_at: Date | null;
  }>(
    {
      text: `SELECT subscriber_id, business_key, provider, payload, created_at, expires_at
        FROM email_send WHERE template = 'launch_announcement' ORDER BY subscriber_id`,
    },
    1_000,
  );
}

test('E7-04 registers email.launch_announcement off by default', () => {
  const keys = Object.keys(campaignFlagRegistry);
  assert.ok(keys.includes('email.launch_announcement'));
  assert.equal(campaignFlagRegistry['email.launch_announcement'], false);
});

test('E7-04 the template carries the P-022 copy and one button to site.marketplaceUrl, read at render time', async () => {
  let url: string | null = marketplace;
  const renderer = createLaunchAnnouncementTemplate({
    sendingDomain: broadcastDomain,
    marketplaceUrl: () => url,
  });
  assert.equal(renderer.kind, 'broadcast');
  const render = () =>
    renderer.render({
      email: 'reader@example.test',
      payload: { status_token_id: randomUUID() },
      token: async () => assert.fail('the launch e-mail signs no token'),
      unsubscribePageUrl: 'https://velskins.com/unsubscribe?t=bound-token',
    });
  const message = await render();
  assert.equal(message.subject, emailCopy.launch.subject);
  assert.match(
    message.from,
    new RegExp(`@${broadcastDomain.replaceAll('.', '\\.')}>?$`, 'u'),
  );
  assert.ok(message.html?.includes(`href="${marketplace}"`));
  assert.ok(message.text.includes(marketplace));
  for (const paragraph of emailCopy.launch.paragraphs)
    assert.ok(message.text.includes(paragraph));
  assert.ok(message.text.includes('unsubscribe?t=bound-token'));
  // D-178: the e-mail carries no status link and no token.
  for (const body of [message.text, message.html ?? '']) {
    assert.ok(!body.includes('/me?t='));
    assert.ok(!body.includes('/me'));
  }
  await assert.rejects(
    renderer.render({
      email: 'reader@example.test',
      payload: {},
      token: async () => assert.fail('the launch e-mail signs no token'),
      unsubscribePageUrl: 'https://velskins.com/unsubscribe?t=bound-token',
    }),
    /launch_status_token_missing/u,
  );
  url = 'https://other.example.test/';
  assert.ok((await render()).text.includes('https://other.example.test/'));
  url = null;
  await assert.rejects(render(), /launch_marketplace_url_missing/u);
  const dispatch = readFileSync('src/server/email/resend-dispatch.ts', 'utf8');
  const broadcastBranch = dispatch.slice(
    dispatch.indexOf('...(brevo && broadcast'),
  );
  assert.match(
    broadcastBranch,
    /createLaunchAnnouncementTemplate\(\{\s*sendingDomain: brevo\.sendingDomain,\s*marketplaceUrl: \(\) =>\s*getCampaignSettings\(\)\.site\.marketplaceUrl,/u,
  );
});

test('E7-06 the launch e-mail renders its four texts exactly, in HTML and plain text', async () => {
  const subject = 'Velskins is open';
  const preview = 'Sign in with the Steam account you joined with.';
  const body =
    'The Velskins marketplace is live. Sign in with the same Steam account you used for the waitlist.';
  const button = 'Open Velskins';
  assert.deepEqual(emailCopy.launch, {
    subject,
    preheader: preview,
    paragraphs: [body],
    button,
  });
  const message = await createLaunchAnnouncementTemplate({
    sendingDomain: broadcastDomain,
    marketplaceUrl: () => marketplace,
  }).render({
    email: 'reader@example.test',
    payload: { status_token_id: randomUUID() },
    token: async () => assert.fail('the launch e-mail signs no token'),
    unsubscribePageUrl: 'https://velskins.com/unsubscribe?t=bound-token',
  });
  const html = message.html ?? '';
  assert.equal(message.subject, subject);
  assert.ok(html.includes(`<title>${subject}</title>`));
  // The preview text is the HTML's hidden preheader; the plain text, like
  // every e-mail's, opens with the body.
  assert.match(
    html,
    new RegExp(`>${preview.replaceAll('.', '\\.')}&zwnj;`, 'u'),
  );
  assert.ok(html.includes(`>${body}<`));
  assert.ok(html.includes(`<a href="${marketplace}"`));
  assert.match(
    html,
    new RegExp(`<a href="${marketplace}"[^>]*>${button}</a>`, 'u'),
  );
  assert.ok(message.text.startsWith(`${body}\n\n`));
  assert.ok(message.text.includes(`\n\n${button}: ${marketplace}\n\n`));
  for (const part of [message.subject, message.text, html])
    assert.doesNotMatch(part, /placeholder/iu);
});

test('E7-04 the send refuses while either flag is off or site.marketplaceUrl is empty, and queues nothing', async () => {
  const flags = { 'email.launch_announcement': false, 'email.broadcast': true };
  let url: string | null = marketplace;
  const calls: string[] = [];
  const send = createLaunchAnnouncementSend({
    database: {} as LaunchAnnouncementDependencies['database'],
    flags: {
      isEnabled: async (key) => {
        calls.push(key);
        return flags[key as keyof typeof flags] ?? false;
      },
    },
    email: { queue: async () => assert.fail('a refused send queued') },
    clock: () => new Date('2027-07-15T12:00:00Z'),
    tokenSecret: secret,
    marketplaceUrl: () => url,
    recordRun: async () => assert.fail('a refused send recorded an audit row'),
    recordCompleted: async () =>
      assert.fail('a refused send recorded a closing audit row'),
  });
  assert.deepEqual(await send.run(), { refused: 'launch_announcement_off' });
  flags['email.launch_announcement'] = true;
  flags['email.broadcast'] = false;
  assert.deepEqual(await send.run(), { refused: 'broadcast_off' });
  flags['email.broadcast'] = true;
  url = null;
  assert.deepEqual(await send.run(), { refused: 'marketplace_url_missing' });
  assert.ok(calls.includes('email.launch_announcement'));
  await assert.rejects(send.run(0), RangeError);
  await assert.rejects(send.run(maxLaunchAnnouncementBatch + 1), RangeError);
  const script = readFileSync('scripts/send-launch-announcement.ts', 'utf8');
  assert.match(script, /--actor=/u);
  assert.match(script, /if \(result\.refused !== null\)\s*throw/u);
  assert.match(script, /action: 'email\.launch_announcement_queued'/u);
});

test('E7-04 audience excludes unverified, unconsented and suppressed members; a re-run sends nothing twice', async () => {
  await withDatabase(async (app, owner) => {
    const joined = new Date('2027-06-01T00:00:00Z');
    const optedIn = { marketingOptInVersion: 'v1' };
    const members = [];
    for (let index = 0; index < 3; index += 1)
      members.push(await submitMemberEmail(app, joined, optedIn));
    const noConsent = await submitMemberEmail(app, joined);
    const suppressed = await submitMemberEmail(app, joined, optedIn);
    const unverified = await submitMemberEmail(app, joined, optedIn);
    for (const member of [...members, noConsent, suppressed])
      await verifyFixtureMember(app, joined, member.token);
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    await owner.execute({
      text: `INSERT INTO suppression (email_normalised, reason, source)
        VALUES ($1, 'manual', 'test')`,
      values: [suppressed.email],
    });
    // The unverified member consents too, so only the verified-member
    // predicate keeps it out of the audience.
    await owner.execute({
      text: `UPDATE subscriber SET marketing_consent_at = $2,
        marketing_consent_version = 'v1', marketing_consent_source = 'signup'
        WHERE id = $1`,
      values: [unverified.id, joined],
    });
    const now = new Date('2027-07-15T12:00:00Z');
    const clock = () => now;
    const email = queueService(app, clock);
    const dependencies: LaunchAnnouncementDependencies = {
      database: app,
      flags: { isEnabled: async () => true },
      email,
      clock,
      tokenSecret: secret,
      marketplaceUrl: () => marketplace,
      recordRun: async () => undefined,
      recordCompleted: async () => undefined,
    };
    // Batches of two cover the keyset continuation across batches.
    const first = await createLaunchAnnouncementSend(dependencies).run(2);
    assert.deepEqual(first, { refused: null, scanned: 3, queued: 3 });
    const rows = await launchRows(owner);
    const expected = members.map(({ id }) => id).sort();
    assert.deepEqual(
      rows.map(({ subscriber_id }) => subscriber_id),
      expected,
    );
    for (const row of rows) {
      assert.equal(row.business_key, `launch:${row.subscriber_id}`);
      assert.equal(row.provider, 'brevo');
      assert.deepEqual(Object.keys(row.payload), ['status_token_id']);
      assert.match(
        String(row.payload.status_token_id),
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
      );
      const token = await owner.readOne<{ subscriber_id: string }>({
        text: `SELECT subscriber_id FROM verification_token WHERE id = $1`,
        values: [row.payload.status_token_id],
      });
      assert.equal(token?.subscriber_id, row.subscriber_id);
      assert.equal(
        row.expires_at?.getTime(),
        now.getTime() + launchAnnouncementExpiryMilliseconds,
      );
    }
    for (const left of [noConsent, suppressed, unverified])
      assert.ok(!rows.some(({ subscriber_id }) => subscriber_id === left.id));

    const again = await createLaunchAnnouncementSend(dependencies).run();
    assert.deepEqual(again, { refused: null, scanned: 0, queued: 0 });
    // Two concurrent runs over a new member still queue it once.
    const late = await submitMemberEmail(app, joined, optedIn);
    await verifyFixtureMember(app, joined, late.token);
    const concurrent = await Promise.all([
      createLaunchAnnouncementSend(dependencies).run(),
      createLaunchAnnouncementSend(dependencies).run(),
    ]);
    assert.equal(concurrent[0].refused, null);
    assert.equal(
      concurrent.reduce(
        (sum, run) => sum + (run.refused === null ? run.queued : 0),
        0,
      ),
      1,
    );
    assert.equal((await launchRows(owner)).length, 4);
  });
});

test('G3-1-I2 the send records its audit row before it queues the first row, so a run that stops partway is audited', async () => {
  await withDatabase(async (app, owner) => {
    const joined = new Date('2027-06-01T00:00:00Z');
    for (let index = 0; index < 2; index += 1) {
      const member = await submitMemberEmail(app, joined, {
        marketingOptInVersion: 'v1',
      });
      await verifyFixtureMember(app, joined, member.token);
    }
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    const clock = () => new Date('2027-07-15T12:00:00Z');
    const email = queueService(app, clock);
    const events: string[] = [];
    const run = createLaunchAnnouncementSend({
      database: app,
      flags: { isEnabled: async () => true },
      email: {
        async queue(input, connection) {
          events.push('queue');
          const queued = await email.queue(input, connection);
          // The run stops after its first queued row.
          if (events.filter((event) => event === 'queue').length === 1)
            throw new Error('the send stopped partway');
          return queued;
        },
      },
      clock,
      tokenSecret: secret,
      marketplaceUrl: () => marketplace,
      recordRun: async () => {
        events.push('audit');
      },
      recordCompleted: async () => {
        events.push('completed');
      },
    }).run();
    await assert.rejects(run, /the send stopped partway/u);
    assert.deepEqual(events, ['audit', 'queue']);
  });
});

test('R1-N1 a completed send writes a closing audit row with its scanned and queued counts; a re-run closes with queued 0', async () => {
  await withDatabase(async (app, owner) => {
    const joined = new Date('2027-06-01T00:00:00Z');
    for (let index = 0; index < 3; index += 1) {
      const member = await submitMemberEmail(app, joined, {
        marketingOptInVersion: 'v1',
      });
      await verifyFixtureMember(app, joined, member.token);
    }
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    const clock = () => new Date('2027-07-15T12:00:00Z');
    const actor = 'launch-operator';
    const audit = createAuditService(app);
    const sendCommand = () =>
      createLaunchAnnouncementSend({
        database: app,
        flags: { isEnabled: async () => true },
        email: queueService(app, clock),
        clock,
        tokenSecret: secret,
        marketplaceUrl: () => marketplace,
        recordRun: () =>
          audit.record({
            action: 'email.launch_announcement_queued',
            actor,
            subjectType: 'email',
            subjectId: null,
          }),
        recordCompleted: ({ scanned, queued }) =>
          audit.record({
            action: 'email.launch_announcement_queued',
            actor,
            subjectType: 'email',
            subjectId: null,
            detail: { scanned, queued },
          }),
      }).run(2);
    const auditRows = () =>
      owner.list<{ actor: string; detail: Record<string, unknown> }>(
        {
          text: `SELECT actor, detail FROM audit_log
            WHERE action = 'email.launch_announcement_queued' ORDER BY at, id`,
        },
        100,
      );
    const first = await sendCommand();
    assert.equal(first.refused, null);
    if (first.refused !== null) return;
    const rows = await auditRows();
    assert.equal(rows.length, 2);
    assert.ok(rows.every((row) => row.actor === actor));
    assert.deepEqual(rows[0].detail, {});
    assert.deepEqual(rows[1].detail, {
      scanned: first.scanned,
      queued: first.queued,
    });
    assert.equal(first.queued, (await launchRows(owner)).length);
    assert.equal(first.queued, 3);

    assert.deepEqual(await sendCommand(), {
      refused: null,
      scanned: 0,
      queued: 0,
    });
    const after = await auditRows();
    assert.equal(after.length, 4);
    assert.deepEqual(after[3], { actor, detail: { scanned: 0, queued: 0 } });
  });
});

test('E7-04 dispatch re-checks broadcast, consent and suppression, and a lapsed row expires', async () => {
  await withDatabase(async (app, owner) => {
    const joined = new Date('2027-06-01T00:00:00Z');
    const optedIn = { marketingOptInVersion: 'v1' };
    const kept = await submitMemberEmail(app, joined, optedIn);
    const withdrawn = await submitMemberEmail(app, joined, optedIn);
    const lateSuppressed = await submitMemberEmail(app, joined, optedIn);
    for (const member of [kept, withdrawn, lateSuppressed])
      await verifyFixtureMember(app, joined, member.token);
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    let now = new Date('2027-07-15T12:00:00Z');
    const clock = () => now;
    const queued = await createLaunchAnnouncementSend({
      database: app,
      flags: { isEnabled: async () => true },
      email: queueService(app, clock),
      clock,
      tokenSecret: secret,
      marketplaceUrl: () => marketplace,
      recordRun: async () => undefined,
      recordCompleted: async () => undefined,
    }).run();
    assert.equal(queued.refused === null && queued.queued, 3);
    await owner.execute({
      text: `UPDATE subscriber SET marketing_consent_at = NULL,
        marketing_consent_version = NULL, marketing_consent_source = NULL
        WHERE id = $1`,
      values: [withdrawn.id],
    });
    await owner.execute({
      text: `INSERT INTO suppression (email_normalised, reason, source)
        VALUES ($1, 'manual', 'test')`,
      values: [lateSuppressed.email],
    });
    const deliveries: string[] = [];
    let broadcast = false;
    const dispatcher = (provider: 'live' | 'never') =>
      createEmailService(app, {
        clock,
        tokenSecret: secret,
        baseUrl: 'https://velskins.com',
        providers: new Map([
          [
            'brevo',
            {
              id: 'brevo',
              sendingDomain: broadcastDomain,
              capabilities: {
                broadcast: true,
                contactSync: true,
                dailyFreeCap: 300,
              },
              async send({ message }) {
                if (provider === 'never')
                  assert.fail('an expired launch e-mail reached the provider');
                deliveries.push(message.to);
                assert.ok(message.text.includes(marketplace));
                return { providerMessageId: randomUUID() };
              },
            },
          ],
        ]),
        renderers: new Map([
          [
            'launch_announcement',
            createLaunchAnnouncementTemplate({
              sendingDomain: broadcastDomain,
              marketplaceUrl: () => marketplace,
            }),
          ],
        ]),
        isBroadcastEnabled: async () => broadcast,
        operatorTask: async () => undefined,
      });
    const paused = await dispatcher('never').dispatch(10);
    assert.equal(paused.sent, 0);
    assert.deepEqual(deliveries, []);

    // Past the P-023 window every unsent row fails as send_window_expired.
    const lapsed = new Date(
      now.getTime() + launchAnnouncementExpiryMilliseconds,
    );
    const before = now;
    now = new Date(lapsed.getTime() - 1);
    broadcast = true;
    const sent = await dispatcher('live').dispatch(10);
    assert.equal(sent.sent, 1);
    assert.equal(sent.suppressed, 2);
    assert.deepEqual(deliveries, [kept.email]);

    // A second batch queued at `before` for a new member lapses unsent.
    const late = await submitMemberEmail(app, joined, optedIn);
    await verifyFixtureMember(app, joined, late.token);
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    now = before;
    await createLaunchAnnouncementSend({
      database: app,
      flags: { isEnabled: async () => true },
      email: queueService(app, clock),
      clock,
      tokenSecret: secret,
      marketplaceUrl: () => marketplace,
      recordRun: async () => undefined,
      recordCompleted: async () => undefined,
    }).run();
    now = lapsed;
    const expired = await dispatcher('never').dispatch(10);
    assert.equal(expired.sent, 0);
    const failed = await owner.readOne<{ count: string }>({
      text: `SELECT COUNT(*)::text AS count FROM email_send
        WHERE template = 'launch_announcement' AND subscriber_id = $1
          AND state = 'failed' AND last_error = 'send_window_expired'`,
      values: [late.id],
    });
    assert.equal(failed?.count, '1');
  });
});

test('G3-1-I1 a lapsed launch row is counted on admin health and alerted once by maintenance; sent and queued rows are not, and a re-run re-queues nothing', async () => {
  await withDatabase(async (app, owner) => {
    const joined = new Date('2027-06-01T00:00:00Z');
    const optedIn = { marketingOptInVersion: 'v1' };
    const early = [];
    for (let index = 0; index < 2; index += 1) {
      const member = await submitMemberEmail(app, joined, optedIn);
      await verifyFixtureMember(app, joined, member.token);
      early.push(member);
    }
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    const queuedAt = new Date('2027-07-15T12:00:00Z');
    let now = queuedAt;
    const clock = () => now;
    const sendCommand = () =>
      createLaunchAnnouncementSend({
        database: app,
        flags: { isEnabled: async () => true },
        email: queueService(app, clock),
        clock,
        tokenSecret: secret,
        marketplaceUrl: () => marketplace,
        recordRun: async () => undefined,
        recordCompleted: async () => undefined,
      }).run();
    assert.equal((await sendCommand()).refused, null);
    let broadcast = true;
    const dispatcher = createEmailService(app, {
      clock,
      tokenSecret: secret,
      baseUrl: 'https://velskins.com',
      providers: new Map([
        [
          'brevo',
          {
            id: 'brevo',
            sendingDomain: broadcastDomain,
            capabilities: {
              broadcast: true,
              contactSync: true,
              dailyFreeCap: 300,
            },
            async send() {
              return { providerMessageId: randomUUID() };
            },
          },
        ],
      ]),
      renderers: new Map([
        [
          'launch_announcement',
          createLaunchAnnouncementTemplate({
            sendingDomain: broadcastDomain,
            marketplaceUrl: () => marketplace,
          }),
        ],
      ]),
      isBroadcastEnabled: async () => broadcast,
      operatorTask: async () => undefined,
    });
    // One early row is sent inside its window; then broadcast pauses.
    now = new Date(queuedAt.getTime() + 60_000);
    assert.equal((await dispatcher.dispatch(1)).sent, 1);
    broadcast = false;
    // A later member's row is queued during the pause and stays queued.
    const late = await submitMemberEmail(app, joined, optedIn);
    await verifyFixtureMember(app, joined, late.token);
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    now = new Date(queuedAt.getTime() + 3 * 24 * 60 * 60 * 1_000);
    assert.equal((await sendCommand()).refused, null);
    const counts = () => createAdminHealthRepository(app).counts();
    assert.equal((await counts()).lapsedLaunchAnnouncements, 0);

    // Past the P-023 window the unsent early row fails as send_window_expired.
    now = new Date(queuedAt.getTime() + launchAnnouncementExpiryMilliseconds);
    assert.equal((await dispatcher.dispatch(10)).failed, 1);
    const states = await owner.list<{
      state: string;
      last_error: string | null;
    }>(
      {
        text: `SELECT state, last_error FROM email_send
          WHERE template = 'launch_announcement' ORDER BY state`,
      },
      10,
    );
    assert.deepEqual(
      states.map(({ state, last_error }) => [state, last_error]),
      [
        ['failed', 'send_window_expired'],
        ['queued', null],
        ['sent', null],
      ],
    );
    // Only the lapsed row is counted: not the sent one, not the queued one.
    assert.equal((await counts()).lapsedLaunchAnnouncements, 1);

    const alerts: Alert[] = [];
    let transportUp = false;
    const noOp = { async run() {} };
    const maintenance = createVerificationMaintenanceScheduler(
      {
        expiry: noOp,
        rateLimitRetention: noOp,
        referralCounterRepair: noOp,
        reminder: noOp,
        strandedReferral: noOp,
        verificationRate: noOp,
        verificationTokenRetention: noOp,
        launchAnnouncementLapse: createLaunchAnnouncementLapseAlert(
          app,
          {
            async send(alert) {
              if (!transportUp) throw new Error('alert transport down');
              alerts.push(alert);
            },
          },
          clock,
        ),
      },
      { clock },
    );
    // A failed alert releases its claim, so the next run raises it.
    await maintenance.runCycle();
    assert.deepEqual(alerts, []);
    transportUp = true;
    now = new Date(now.getTime() + 60_000);
    await maintenance.runCycle();
    assert.deepEqual(alerts, [
      {
        severity: 'P2',
        event: 'launch_announcement_lapsed',
        occurredAt: now,
        detail: { newly_lapsed: 1, lapsed_total: 1 },
      },
    ]);
    // Counts and a time only: no address, SteamID64 or row id.
    const raised = JSON.stringify(alerts);
    for (const member of [...early, late]) {
      assert.ok(!raised.includes(member.email));
      assert.ok(!raised.includes(member.id));
    }
    assert.doesNotMatch(raised, /\d{17}/u);
    // A second maintenance run, and two at once, send no second alert.
    now = new Date(now.getTime() + 60_000);
    await maintenance.runCycle();
    await Promise.all([maintenance.runCycle(), maintenance.runCycle()]);
    assert.equal(alerts.length, 1);
    assert.equal((await counts()).lapsedLaunchAnnouncements, 1);

    // A re-run of the send command re-queues nothing for the lapsed member.
    assert.deepEqual(await sendCommand(), {
      refused: null,
      scanned: 0,
      queued: 0,
    });
    assert.equal((await launchRows(owner)).length, 3);
    assert.equal((await counts()).lapsedLaunchAnnouncements, 1);
    const wiring = readFileSync(
      'src/server/subscriber/run-maintenance.ts',
      'utf8',
    );
    assert.match(
      wiring,
      /launchAnnouncementLapse: createLaunchAnnouncementLapseAlert\(\s*database,\s*alerts,\s*clock,\s*\)/u,
    );
  });
});
