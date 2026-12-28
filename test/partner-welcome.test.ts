// E11.7-11 (D-057, relocated from E11.7-07): the partner welcome email. It
// asserts the full message, no send while the flag is off or before the
// partner's code is live, one send for an already-active partner across
// catch-up retries and concurrent runs, one send on a later activation and
// reactivation, the batch cap, the dashboard link rules, and suppression at
// dispatch. Everything runs against a real database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';

import { partnerDashboardCopy } from '../src/copy/partner-dashboard.ts';
import { createCampaignFlagRepository } from '../src/server/db/campaign-flags.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import { createPartnerWelcomeRepository } from '../src/server/db/partner-welcome.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import {
  createEmailService,
  type EmailProvider,
  type Message,
} from '../src/server/email/service.ts';
import { createPartnerActivationJob } from '../src/server/partner/activation.ts';
import {
  partnerWelcomeBusinessKey,
  partnerWelcomeTemplate,
} from '../src/server/partner/config.ts';
import { createPartnerReviewService } from '../src/server/partner/review.ts';
import { partnerApplicationRenderers } from '../src/server/partner/templates.ts';
import {
  createPartnerWelcomeJob,
  partnerWelcomeBatchLimit,
} from '../src/server/partner/welcome.ts';
import { emailTokenSecret } from '../src/server/verification/token-derivation.ts';
import {
  createPartnerFixture,
  insertPartner,
  linkVerifiedPartner,
  type PartnerFixture,
} from './helpers/partner-review-fixture.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { senderName, transactionalDomain } from './helpers/sending-domains.ts';

const actor = 'founder:test';
const membershipInstant = new Date('2026-11-01T10:00:00.000Z');

const secret = emailTokenSecret();
const origin = 'https://velskins.com';
const now = new Date('2026-11-24T10:00:00.000Z');
const clock = () => now;
const contract = { date: '2026-11-24', version: 'partner-v1', reference: null };
const copy = partnerDashboardCopy.welcome;

let fixture: PartnerFixture;

before(async () => {
  fixture = await createPartnerFixture('partner-welcome');
});

after(async () => {
  await fixture?.dispose();
});

function emailService(
  sent: Message[],
  renderers = partnerApplicationRenderers(origin, transactionalDomain, {
    welcomeCode: (partnerId, subscriberId) =>
      createPartnerWelcomeRepository(fixture.app).liveCodeForRecipient(
        partnerId,
        subscriberId,
      ),
  }),
  expectedDispatchError?: string,
  options: {
    database?: DatabasePool;
    clock?: () => Date;
    safeReplayMilliseconds?: number;
  } = {},
) {
  const provider: EmailProvider = {
    id: 'resend',
    sendingDomain: transactionalDomain,
    safeReplayMilliseconds: options.safeReplayMilliseconds,
    capabilities: { broadcast: false, contactSync: false, dailyFreeCap: 100 },
    async send({ message }) {
      sent.push(message);
      return { providerMessageId: randomUUID() };
    },
  };
  return createEmailService(options.database ?? fixture.app, {
    clock: options.clock ?? clock,
    tokenSecret: secret,
    baseUrl: origin,
    providers: new Map([['resend', provider]]),
    renderers,
    isBroadcastEnabled: async () => false,
    operatorTask: async ({ code }) =>
      assert.equal(code, expectedDispatchError, 'unexpected dispatch error'),
  });
}

function welcomeJob() {
  return createPartnerWelcomeJob(fixture.app, {
    clock,
    email: emailService([]),
    tokenSecret: secret,
  });
}

async function setFlag(enabled: boolean) {
  await createCampaignFlagRepository(fixture.app).set(
    'partners.enabled',
    enabled,
    actor,
  );
}

async function activePartner() {
  const partner = await insertPartner(fixture, { status: 'active' });
  assert.ok(partner.code);
  await fixture.owner.readOne({
    text: 'SELECT set_partner_code_active($1, true)',
    values: [partner.id],
  });
  const linked = await linkVerifiedPartner(
    fixture,
    partner.id,
    membershipInstant,
  );
  return { ...partner, code: partner.code, email: linked.email, linked };
}

async function welcomes(partnerId: string) {
  return fixture.owner.list<{
    template: string;
    state: string;
    payload: { status_token_id: string };
    last_error: string | null;
    expires_at: Date | null;
  }>(
    {
      text: `SELECT template, state, payload, expires_at, last_error FROM email_send
        WHERE business_key = $1`,
      values: [partnerWelcomeBusinessKey(partnerId)],
    },
    10,
  );
}

async function queuedWelcome(partner: { id: string }) {
  const rows = await welcomes(partner.id);
  assert.equal(rows.length, 1, 'exactly one welcome');
  const [row] = rows;
  assert.ok(row);
  assert.equal(row.template, partnerWelcomeTemplate);
  // A queued payload holds references only; the code is read at dispatch.
  assert.deepEqual(Object.keys(row.payload), ['status_token_id']);
  return row;
}

test('the welcome holds the dashboard link, the code, the /r/ link and the checklist', async () => {
  await setFlag(true);
  const partner = await activePartner();
  assert.equal((await welcomeJob().run(partnerWelcomeBatchLimit)) >= 1, true);
  const row = await queuedWelcome(partner);
  assert.deepEqual(
    await fixture.owner.readOne({
      text: 'SELECT purpose, subscriber_id FROM verification_token WHERE id = $1',
      values: [row.payload.status_token_id],
    }),
    { purpose: 'status', subscriber_id: partner.linked.id },
  );

  const sent: Message[] = [];
  const summary = await emailService(sent).dispatch(100);
  assert.equal(summary.sent >= 1, true);
  const message = sent.find((entry) => entry.to === partner.email);
  assert.ok(message);
  assert.equal(message.subject, copy.subject);
  assert.equal(message.from, `${senderName} <hello@${transactionalDomain}>`);
  const link = `${origin}/r/${partner.code}`;
  for (const line of [
    copy.firstLine,
    copy.dashboard,
    copy.checklist,
    ...copy.steps,
    copy.code(partner.code),
    copy.link(link),
  ]) {
    assert.ok(message.text.includes(line), `text holds: ${line}`);
  }
  assert.equal(copy.steps.length, 3);

  const hrefs = [
    ...(message.html ?? '').matchAll(/<a\b[^>]*\bhref="([^"]*)"/gu),
  ].map((match) => match[1]!.replaceAll('&amp;', '&'));
  const dashboard = hrefs.find(
    (href) => href === `${origin}/partners/dashboard`,
  );
  assert.ok(dashboard, 'the dashboard link is the main action');
  assert.equal(hrefs.indexOf(dashboard), 0, 'the dashboard link is the button');
});

test('the welcome renders a live code and rejects missing or malformed codes', async () => {
  const renderers = (code: string | null) =>
    partnerApplicationRenderers(origin, transactionalDomain, {
      welcomeCode: async (partnerId, subscriberId) =>
        partnerId === 'd1a0212e-88c5-4857-a2e7-eb47db6ce6fb' &&
        subscriberId === 'recipient'
          ? code
          : null,
    }).get(partnerWelcomeTemplate)!;
  const render = (code: string | null) =>
    renderers(code).render({
      email: 'partner@example.test',
      businessKey: 'partner-welcome:d1a0212e-88c5-4857-a2e7-eb47db6ce6fb',
      subscriberId: 'recipient',
      payload: { status_token_id: 'status-id' },
      token: async (id) => `${id}-signature`,
      unsubscribePageUrl: `${origin}/unsubscribe?t=u`,
    });
  const message = await render('PLANTED1');
  assert.ok(message.text.includes(copy.code('PLANTED1')));
  // A link whose partner has no live code, or a malformed one, never
  // renders a mail with a broken link.
  await assert.rejects(render(null), /email_token_missing/u);
  await assert.rejects(render('not a code'), /email_token_missing/u);
});

test('flag off sends nothing; a partner whose code is not live yet waits', async () => {
  await setFlag(true);
  // Drain anything other tests left due.
  await welcomeJob().run(partnerWelcomeBatchLimit);
  const partner = await activePartner();
  await setFlag(false);
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 0);
  assert.equal((await welcomes(partner.id)).length, 0);

  // Signed while the flag is off: active, but the code activation is
  // deferred, so the dashboard's link would not credit anyone.
  const pending = await insertPartner(fixture, { status: 'applied' });
  const review = createPartnerReviewService(fixture.app, clock);
  await review.approve(pending.id, pending.requestedCode, 'creator', actor);
  await review.contractSent(pending.id, actor);
  await review.contractSigned(pending.id, contract, actor);
  await linkVerifiedPartner(fixture, pending.id, membershipInstant);
  await setFlag(true);
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  assert.equal((await welcomes(partner.id)).length, 1);
  assert.equal((await welcomes(pending.id)).length, 0, 'code not live yet');

  await createPartnerActivationJob(fixture.app).run(100);
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  assert.equal((await welcomes(pending.id)).length, 1);
});

test('a queued welcome waits while the programme is paused and sends once after it resumes', async () => {
  await setFlag(true);
  const sent: Message[] = [];
  const email = emailService(sent);
  await email.dispatch(100);
  sent.length = 0;
  const partner = await activePartner();
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  const queued = await queuedWelcome(partner);

  await setFlag(false);
  assert.equal((await email.dispatch(100)).sent, 0);
  assert.deepEqual(sent, []);
  assert.deepEqual(await welcomes(partner.id), [queued]);

  await setFlag(true);
  assert.equal((await email.dispatch(100)).sent, 1);
  assert.equal((await email.dispatch(100)).sent, 0);
  assert.deepEqual(
    sent.map(({ to }) => to),
    [partner.email],
  );
  assert.equal((await welcomes(partner.id))[0]?.state, 'sent');
});

test('a welcome paused during reservation still sends once after the replay window', async () => {
  await setFlag(true);
  await emailService([]).dispatch(100);
  const partner = await activePartner();
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  const queued = await queuedWelcome(partner);

  let pausedDuringReservation = false;
  const app = fixture.app;
  const database: DatabasePool = {
    readOne: app.readOne.bind(app),
    list: app.list.bind(app),
    execute: app.execute.bind(app),
    close: app.close.bind(app),
    async connect() {
      const client = await app.connect();
      let pauseAfterCommit = false;
      return {
        readOne: client.readOne.bind(client),
        list: client.list.bind(client),
        release: client.release.bind(client),
        async execute(statement) {
          const count = await client.execute(statement);
          if (
            statement.text.includes(
              'UPDATE email_send SET submission_started_at',
            )
          ) {
            // Pause after the marker write. If dispatch still holds the flag's
            // transaction lock, pause at its commit before dispatch can continue.
            pausedDuringReservation = await withTransaction(
              app,
              async (connection) => {
                const flag = await connection.readOne<{ locked: boolean }>({
                  text: "SELECT pg_try_advisory_xact_lock(hashtext('velskins:partners.enabled')) AS locked",
                });
                if (!flag?.locked) return false;
                await createCampaignFlagRepository(connection).set(
                  'partners.enabled',
                  false,
                  actor,
                );
                return true;
              },
            );
            pauseAfterCommit = !pausedDuringReservation;
          } else if (pauseAfterCommit && statement.text === 'COMMIT') {
            await setFlag(false);
            pausedDuringReservation = true;
            pauseAfterCommit = false;
          }
          return count;
        },
      };
    },
  };
  const sent: Message[] = [];
  const replayWindow = 60 * 60_000;
  let at = now;
  const options = { clock: () => at, safeReplayMilliseconds: replayWindow };
  const dispatch = emailService(sent, undefined, undefined, {
    ...options,
    database,
  });
  assert.equal((await dispatch.dispatch(100)).sent, 0);
  assert.ok(pausedDuringReservation);
  assert.deepEqual(sent, []);
  assert.deepEqual(await welcomes(partner.id), [queued]);

  at = new Date(now.getTime() + replayWindow + 1);
  await setFlag(true);
  const resumed = emailService(sent, undefined, undefined, options);
  const results = await Promise.all([
    resumed.dispatch(100),
    resumed.dispatch(100),
  ]);
  assert.equal(
    results.reduce((total, result) => total + result.sent, 0),
    1,
  );
  assert.equal((await resumed.dispatch(100)).sent, 0);
  assert.deepEqual(
    sent.map(({ to }) => to),
    [partner.email],
  );
  assert.equal((await welcomes(partner.id))[0]?.state, 'sent');
});

test('a pause does not release a welcome whose provider acceptance was not saved', async () => {
  await setFlag(true);
  await emailService([]).dispatch(100);
  const partner = await activePartner();
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  const sent: Message[] = [];
  const replayWindow = 60 * 60_000;
  let at = now;
  const options = { clock: () => at, safeReplayMilliseconds: replayWindow };
  await fixture.owner.execute({
    text: `CREATE FUNCTION crash_welcome_result() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'injected crash after welcome acceptance'; END $$;
      CREATE TRIGGER crash_welcome_result BEFORE UPDATE OF state ON email_send
      FOR EACH ROW WHEN (NEW.state = 'sent') EXECUTE FUNCTION crash_welcome_result();`,
  });
  try {
    const dispatch = emailService(sent, undefined, undefined, options);
    await assert.rejects(
      dispatch.dispatch(100),
      /injected crash after welcome acceptance/u,
    );
    assert.equal(sent.length, 1);
    const queued = await queuedWelcome(partner);
    assert.equal(queued.state, 'queued');

    await setFlag(false);
    at = new Date(now.getTime() + replayWindow + 1);
    assert.equal((await dispatch.dispatch(100)).sent, 0);
    assert.deepEqual(await welcomes(partner.id), [queued]);

    await setFlag(true);
    const resumed = emailService(
      sent,
      undefined,
      'provider_outcome_uncertain',
      options,
    );
    assert.equal((await resumed.dispatch(100)).failed, 1);
    assert.equal(sent.length, 1);
    assert.equal(
      (await welcomes(partner.id))[0]?.last_error,
      'provider_outcome_uncertain',
    );
  } finally {
    await fixture.owner.execute({
      text: 'DROP TRIGGER crash_welcome_result ON email_send',
    });
  }
});

test('catch-up is idempotent across retries and concurrent runs, and batch-capped', async () => {
  await setFlag(true);
  await welcomeJob().run(partnerWelcomeBatchLimit);
  const first = await activePartner();
  const second = await activePartner();
  const third = await activePartner();

  assert.equal(await welcomeJob().run(1), 1, 'one per batch of one');
  const results = await Promise.all([
    welcomeJob().run(partnerWelcomeBatchLimit),
    welcomeJob().run(partnerWelcomeBatchLimit),
    welcomeJob().run(partnerWelcomeBatchLimit),
  ]);
  assert.equal(
    results.reduce((sum, count) => sum + count, 0),
    2,
    'the concurrent runs queue each remaining partner once',
  );
  const partners = [first, second, third];
  const queued = await Promise.all(partners.map(queuedWelcome));
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 0);
  assert.deepEqual(await Promise.all(partners.map(queuedWelcome)), queued);
  for (const limit of [0, partnerWelcomeBatchLimit + 1, 1.5]) {
    await assert.rejects(welcomeJob().run(limit), RangeError);
  }
});

test('a later activation and a reactivation each get the welcome once', async () => {
  await setFlag(true);
  await welcomeJob().run(partnerWelcomeBatchLimit);
  const review = createPartnerReviewService(fixture.app, clock);
  const partner = await insertPartner(fixture, { status: 'applied' });
  assert.ok(
    (await review.approve(partner.id, partner.requestedCode, 'creator', actor))
      .after.code,
  );
  await review.contractSent(partner.id, actor);
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 0);

  await review.contractSigned(partner.id, contract, actor);
  await linkVerifiedPartner(fixture, partner.id, membershipInstant);
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  await queuedWelcome(partner);

  await review.pause(partner.id, actor);
  await review.reactivate(partner.id, actor);
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 0);
  assert.equal((await welcomes(partner.id)).length, 1);

  // A partner paused before the welcome shipped gets it on reactivation.
  const paused = await activePartner();
  await fixture.owner.execute({
    text: "UPDATE partner SET status = 'paused' WHERE id = $1",
    values: [paused.id],
  });
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 0);
  await review.reactivate(paused.id, actor);
  await createPartnerActivationJob(fixture.app).run(100);
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  await queuedWelcome(paused);
});

test('suppression is checked before queueing and again at dispatch', async () => {
  await setFlag(true);
  await welcomeJob().run(partnerWelcomeBatchLimit);
  const sent: Message[] = [];
  await emailService(sent).dispatch(100);

  const before = await activePartner();
  await fixture.owner.execute({
    text: "INSERT INTO suppression (email_normalised, reason, source) VALUES ($1, 'complaint', 'resend')",
    values: [before.email],
  });
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 0);
  assert.equal((await welcomes(before.id)).length, 0);

  const during = await activePartner();
  assert.equal(await welcomeJob().run(partnerWelcomeBatchLimit), 1);
  await fixture.owner.execute({
    text: "INSERT INTO suppression (email_normalised, reason, source) VALUES ($1, 'bounce_hard', 'resend')",
    values: [during.email],
  });
  sent.length = 0;
  const summary = await emailService(sent).dispatch(100);
  assert.equal(summary.suppressed, 1);
  assert.equal(summary.sent, 0);
  assert.deepEqual(sent, []);
  const [row] = await welcomes(during.id);
  assert.equal(row?.state, 'failed');
  assert.equal(
    await welcomeJob().run(partnerWelcomeBatchLimit),
    0,
    'never re-sent',
  );
});

test('an old welcome payload renders using the business key and never reads the old bearer reference', async () => {
  const partner = await activePartner();
  const sent: Message[] = [];
  const email = emailService(sent);
  assert.ok(
    await email.queue({
      subscriberId: partner.linked.id,
      businessKey: partnerWelcomeBusinessKey(partner.id),
      provider: 'resend',
      template: partnerWelcomeTemplate,
      payload: { token_id: randomUUID() },
    }),
  );
  await email.dispatch(100);
  const welcome = sent.find((message) => message.to === partner.email);
  assert.ok(welcome?.text.includes(`${origin}/r/${partner.code}`));
  assert.ok(welcome?.text.includes(`${origin}/partners/dashboard`));
});

test('the welcome renderer rejects a working partner code for another subscriber', async () => {
  const partner = await activePartner();
  const other = await submitMemberEmail(fixture.app, membershipInstant);
  await verifyFixtureMember(fixture.app, membershipInstant, other.token);
  const sent: Message[] = [];
  const email = emailService(sent, undefined, 'email_token_missing');
  const status = await createVerificationService(fixture.app, { clock }).issue(
    other.id,
    'status',
  );
  assert.ok(
    await email.queue({
      subscriberId: other.id,
      businessKey: partnerWelcomeBusinessKey(partner.id),
      provider: 'resend',
      template: partnerWelcomeTemplate,
      payload: { status_token_id: status.id },
    }),
  );
  await email.dispatch(100);
  assert.ok(!sent.some((message) => message.to === other.email));
  assert.equal(
    (await welcomes(partner.id))[0]?.last_error,
    'email_token_missing',
  );
});

test('a queued welcome fails when the recipient no longer has a live code at dispatch', async () => {
  const partner = await activePartner();
  await welcomeJob().run(partnerWelcomeBatchLimit);
  await queuedWelcome(partner);
  await createPartnerReviewService(fixture.app, clock).pause(partner.id, actor);
  const sent: Message[] = [];
  await emailService(sent, undefined, 'email_token_missing').dispatch(100);
  assert.ok(!sent.some((message) => message.to === partner.email));
  assert.equal(
    (await welcomes(partner.id))[0]?.last_error,
    'email_token_missing',
  );
});
