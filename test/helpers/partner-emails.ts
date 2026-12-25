// E11.7-15: every new and changed email template of the partner programme,
// rendered through dispatch from the seeded database, with fixed previews
// for the mail the seeded programme cannot send yet. Shared by the email audit
// (test/e11-7-15-partner-audit.test.ts) and the contact sheet
// (scripts/design/partner-contact-sheet.mjs), so the sheet shows what the
// audit checked. Only exports; run on its own it does nothing.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { emailPreviewRenderers } from '../../scripts/design/email-previews.ts';
import { createCampaignFlagRepository } from '../../src/server/db/campaign-flags.ts';
import type { QueuedEmailRow } from '../../src/server/db/email.ts';
import { createPartnerWelcomeRepository } from '../../src/server/db/partner-welcome.ts';
import type { DatabasePool } from '../../src/server/db/pool.ts';
import { createEmailQueue } from '../../src/server/email/queue.ts';
import {
  prepareDispatchMessage,
  type Message,
  type TemplateRenderer,
} from '../../src/server/email/service.ts';
import { createTransactionalTemplateData } from '../../src/server/email/transactional-template-data.ts';
import { createTransactionalRenderers } from '../../src/server/email/transactional-templates.ts';
import {
  partnerDigestTemplate,
  partnerFirstSignupTemplate,
  partnerInviteTemplate,
  partnerWelcomeTemplate,
} from '../../src/server/partner/config.ts';
import { partnerIntakeJob } from '../../src/server/partner/intake-job.ts';
import { createPartnerDashboardRecovery } from '../../src/server/partner/dashboard-recovery.ts';
import {
  partnerDigestData,
  partnerDigestDispatchEligible,
  partnerDigestRenderer,
} from '../../src/server/partner/digest-template.ts';
import { createPartnerInviteJob } from '../../src/server/partner/notification-mail.ts';
import {
  partnerApplicationRenderers,
  partnerInviteRenderer,
} from '../../src/server/partner/templates.ts';
import { createVerificationService } from '../../src/server/verification/service.ts';
import { deriveEmailToken } from '../../src/server/verification/token-derivation.ts';
import { broadcastDomain, transactionalDomain } from './sending-domains.ts';

/**
 * The templates E11.7 added or changed: the programme's nine, and the two
 * member emails E11.7-04 and E11.7-08 changed (the ladder, the held
 * condition and the partner-referred perk line).
 */
export const auditedTemplates = Object.freeze([
  'welcome',
  'partner_application_confirm',
  'partner_application_received',
  'partner_approved',
  'partner_rejected',
  'partner_dashboard_link',
  'partner_welcome',
  'partner_first_signup',
  'partner_invite',
  partnerDigestTemplate,
]);

/** The founder's digest note, which the shipped content file leaves empty. */
export const auditDigestNote = 'A sample founder note for the audit.';
const broadcastSendingDomain = broadcastDomain;

export type AuditedRow = QueuedEmailRow & { readonly email: string };

export interface RenderedEmail {
  readonly row: AuditedRow;
  readonly message: Message;
}

/** The renderers the dispatcher registers (createResendDispatcher). */
export function registeredRenderers(
  database: DatabasePool,
  baseUrl: string,
): ReadonlyMap<string, TemplateRenderer> {
  return new Map([
    ...partnerApplicationRenderers(baseUrl, transactionalDomain, {
      welcomeCode: (tokenId) =>
        createPartnerWelcomeRepository(database).codeForDashboardToken(tokenId),
    }),
    ...createTransactionalRenderers({
      baseUrl,
      sendingDomain: transactionalDomain,
      data: createTransactionalTemplateData(database),
    }),
    [partnerInviteTemplate, partnerInviteRenderer(baseUrl, broadcastDomain)],
    [
      partnerDigestTemplate,
      partnerDigestRenderer({
        baseUrl,
        sendingDomain: broadcastSendingDomain,
        data: partnerDigestData(database),
        // A run skips its period while the note file is empty (D-071 Q2).
        note: () => auditDigestNote,
      }),
    ],
  ]);
}

async function one<Row extends Record<string, unknown>>(
  database: DatabasePool,
  text: string,
): Promise<Row> {
  const row = await database.readOne<Row>({ text });
  assert.ok(row, text);
  return row;
}

/**
 * Queues the audited templates the seed leaves to switches it never sets,
 * through their own jobs and services, and returns the digest's row, which
 * its job would queue only with a founder note written.
 */
export async function queueRemainingTemplates(
  database: DatabasePool,
  options: { readonly tokenSecret: string; readonly actor: string },
): Promise<AuditedRow> {
  const clock = () => new Date();
  const flags = createCampaignFlagRepository(database);
  // The auto-invite is a broadcast, queued only while `email.broadcast` is on.
  await flags.set('email.broadcast', true, options.actor);
  try {
    const invited = await createPartnerInviteJob(database, {
      clock,
      email: createEmailQueue(database, clock),
      tokenSecret: options.tokenSecret,
    }).run(100);
    assert.equal(invited, 1, 'the consenting member at 10 referrals');
  } finally {
    await flags.set('email.broadcast', false, options.actor);
  }
  // A replacement dashboard link, through the recovery form's service.
  const standard = await one<{ email: string }>(
    database,
    `SELECT s.email FROM partner p JOIN subscriber s ON s.id = p.subscriber_id
      WHERE p.status = 'active' AND p.partner_type = 'standard'`,
  );
  const form = new FormData();
  form.set('email_address', standard.email);
  form.set('turnstile_token', 'passed-in-the-audit');
  assert.equal(
    await createPartnerDashboardRecovery(database, {
      isEnabled: async () => true,
      hashIpPrefix: () => 'e11715'.padEnd(64, '0'),
      verifyTurnstile: async () => 'verified',
      tokenSecret: options.tokenSecret,
      sleep: async () => undefined,
    })(form, '203.0.113.7'),
    'accepted',
  );
  await partnerIntakeJob(database, clock, async () =>
    assert.fail('partner intake failed'),
  ).run();
  // The digest, as its job queues it (business key, period and status-token
  // reference), for the active creator, rendered for the current period.
  const creator = await one<{ subscriber_id: string; email: string }>(
    database,
    `SELECT p.subscriber_id, s.email FROM partner p
      JOIN subscriber s ON s.id = p.subscriber_id
      WHERE p.status = 'active' AND p.partner_type = 'creator'`,
  );
  const verification = createVerificationService(database, {
    clock,
    tokenSecret: options.tokenSecret,
  });
  const status = await verification.issue(creator.subscriber_id, 'status');
  const unsubscribe = await verification.issue(
    creator.subscriber_id,
    'unsubscribe',
  );
  const period = clock().toISOString().slice(0, 7);
  return {
    id: randomUUID(),
    subscriber_id: creator.subscriber_id,
    template: partnerDigestTemplate,
    provider: 'brevo',
    business_key: `partner-digest:${period}:audit`,
    payload: { period, status_token_id: status.id },
    unsubscribe_token_id: unsubscribe.id,
    attempts: 0,
    email: creator.email,
  };
}

/** Renders the queued audit emails and checks the seeded digest's dispatch. */
export async function renderAuditedEmails(
  database: DatabasePool,
  options: {
    readonly baseUrl: string;
    readonly tokenSecret: string;
    readonly actor: string;
  },
) {
  const digest = await queueRemainingTemplates(database, options);
  const queued = await database.list<AuditedRow>(
    {
      text: `SELECT q.id, q.subscriber_id, q.template, q.provider,
          q.business_key, q.payload, q.unsubscribe_token_id, q.attempts,
          s.email
        FROM email_send q JOIN subscriber s ON s.id = q.subscriber_id
        WHERE q.template = ANY($1) ORDER BY q.template, q.created_at, q.id`,
      values: [auditedTemplates],
    },
    10_000,
  );
  // E4-06 restores both templates' seeded dispatch.
  const previewOnly = [
    [partnerWelcomeTemplate, { token_id: 'dashboard-id' }],
    [partnerFirstSignupTemplate, { status_token_id: 'status-id' }],
  ] as const;
  for (const [template] of previewOnly)
    assert.equal(queued.filter((row) => row.template === template).length, 0);

  const renderers = registeredRenderers(database, options.baseUrl);
  const render = (row: AuditedRow, renderer: TemplateRenderer) =>
    prepareDispatchMessage({
      row,
      recipient: row.email,
      renderer,
      baseUrl: options.baseUrl,
      token: async (id) => deriveEmailToken(id, options.tokenSecret),
    });
  const dispatchRendered: RenderedEmail[] = [];
  for (const row of queued) {
    const renderer = renderers.get(row.template);
    assert.ok(renderer, row.template);
    const { message } = await render(row, renderer);
    dispatchRendered.push({ row, message });
  }

  // E4-06 restores dispatch for the seeded creator.
  assert.equal(
    await partnerDigestDispatchEligible(database, digest.subscriber_id),
    false,
  );
  const digestRenderer = renderers.get(partnerDigestTemplate);
  assert.ok(digestRenderer);
  await assert.rejects(render(digest, digestRenderer), {
    message: 'email_token_missing',
  });
  const { message } = await render(
    digest,
    partnerDigestRenderer({
      baseUrl: options.baseUrl,
      sendingDomain: broadcastSendingDomain,
      note: () => auditDigestNote,
      async data() {
        return {
          confirmedInPeriod: 7,
          confirmedTotal: 24,
          rank: { kind: 'ranked', rank: 3, asOf: '2026-11-01T09:00:00.000Z' },
          waitlistVerifiedInPeriod: 412,
          waitlistVerifiedTotal: 1_830,
        };
      },
    }),
  );
  const previewRenderers = emailPreviewRenderers(options.baseUrl);
  const unsubscribePageUrl = new URL('/unsubscribe', options.baseUrl);
  unsubscribePageUrl.searchParams.set('t', 'unsubscribe-signature');
  const partnerPreviews = await Promise.all(
    previewOnly.map(async ([template, payload]) => {
      const renderer = previewRenderers.get(template);
      assert.ok(renderer, template);
      const row = { id: digest.id, email: digest.email, template };
      const message = await renderer.render({
        email: row.email,
        payload,
        token: async (id) => `${id}-signature`,
        unsubscribePageUrl: unsubscribePageUrl.toString(),
      });
      return { row, message };
    }),
  );
  return {
    dispatchRendered,
    digestPreview: { row: digest, message },
    partnerPreviews,
  };
}
