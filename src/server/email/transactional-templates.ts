import { emailCopy } from '../../copy/email.ts';
import type { ReferralStatus } from '../referral/status.ts';
import { presentReferralStatus } from '../referral/status-presentation.ts';

import {
  renderEmailDocument,
  type EmailDocument,
  type EmailLink,
} from './template-layout.ts';
import { emailTemplates } from './template-copy.ts';
import type { TemplateRenderer } from './service.ts';

export interface TransactionalTemplateData {
  referralStatus(statusTokenId: string): Promise<ReferralStatus>;
  receiptEntries(statusTokenId: string, rulesVersion: string): Promise<number>;
  winnerDetails(
    awardId: string,
    statusTokenId: string,
  ): Promise<{ readonly deadline: Date; readonly rulesVersion: string }>;
}

export interface TransactionalTemplateDependencies {
  readonly baseUrl: string;
  readonly sendingDomain: string;
  readonly data: TransactionalTemplateData;
}

function reference(
  payload: Readonly<Record<string, unknown>>,
  name: string,
): string {
  const value = payload[name];
  if (typeof value !== 'string' || value === '') {
    throw new Error('email_template_reference_missing');
  }
  return value;
}

function rulesVersion(payload: Readonly<Record<string, unknown>>): string {
  const version = reference(payload, 'rules_version');
  if (!/^VAL-GW-[A-Z0-9]+-\d{8}-r[1-9]\d*$/u.test(version)) {
    throw new Error('email_template_rules_version_invalid');
  }
  return version;
}

function statusLink(baseUrl: string, token: string): string {
  const target = new URL('/me', baseUrl);
  target.searchParams.set('t', token);
  return target.toString();
}

function verifyLink(baseUrl: string, token: string): string {
  const target = new URL('/verify', baseUrl);
  target.searchParams.set('token', token);
  return target.toString();
}

function rulesLink(baseUrl: string, version: string): string {
  return new URL(`/giveaway/rules/${version}`, baseUrl).toString();
}

function awardLink(baseUrl: string, awardId: string, token: string): string {
  const target = new URL('/giveaway/award', baseUrl);
  target.searchParams.set('award', awardId);
  target.searchParams.set('t', token);
  return target.toString();
}

export function createTransactionalRenderers(
  dependencies: TransactionalTemplateDependencies,
): ReadonlyMap<string, TemplateRenderer> {
  const base = new URL(dependencies.baseUrl);
  const from = `${emailCopy.senderName} <hello@${dependencies.sendingDomain}>`;
  const render = (
    document: EmailDocument,
    email: string,
    unsubscribePageUrl: string,
  ) =>
    renderEmailDocument({
      document,
      from,
      to: email,
      unsubscribePageUrl,
    });
  const link = (label: string, url: string): EmailLink => ({ label, url });

  const verification: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl }) {
      const copy = emailTemplates.verification_test();
      const verifyToken = await token(reference(payload, 'token_id'));
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.body],
          links: [link(copy.action, verifyLink(base.origin, verifyToken))],
        },
        email,
        unsubscribePageUrl,
      );
    },
  };
  const reminder: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl }) {
      const copy = emailTemplates.verification_reminder();
      const verifyToken = await token(reference(payload, 'token_id'));
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.body],
          links: [link(copy.action, verifyLink(base.origin, verifyToken))],
        },
        email,
        unsubscribePageUrl,
      );
    },
  };
  const welcome: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl }) {
      const labels = emailCopy;
      const copy = emailTemplates.welcome();
      const statusTokenId = reference(payload, 'status_token_id');
      const [status, statusToken] = await Promise.all([
        dependencies.data.referralStatus(statusTokenId),
        token(statusTokenId),
      ]);
      const view = presentReferralStatus(status);
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.body],
          facts: view.fields.map(({ label, value }) => `${label}: ${value}`),
          links: [
            link(labels.status, statusLink(base.origin, statusToken)),
            link(labels.referral, status.referralLink),
          ],
        },
        email,
        unsubscribePageUrl,
      );
    },
  };
  const status: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl }) {
      const labels = emailCopy;
      const copy = emailTemplates.status_link();
      const statusToken = await token(reference(payload, 'token_id'));
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.body],
          links: [link(labels.status, statusLink(base.origin, statusToken))],
        },
        email,
        unsubscribePageUrl,
      );
    },
  };
  const receipt: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl }) {
      const labels = emailCopy;
      const copy = emailTemplates.giveaway_entry_receipt();
      const statusTokenId = reference(payload, 'status_token_id');
      const version = rulesVersion(payload);
      const [entries, statusToken] = await Promise.all([
        dependencies.data.receiptEntries(statusTokenId, version),
        token(statusTokenId),
      ]);
      if (!Number.isInteger(entries) || entries < 1) {
        throw new Error('email_template_receipt_entries_missing');
      }
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.count(entries, version)],
          links: [
            link(labels.rules, rulesLink(base.origin, version)),
            link(labels.status, statusLink(base.origin, statusToken)),
          ],
        },
        email,
        unsubscribePageUrl,
      );
    },
  };
  const winner: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl }) {
      const labels = emailCopy;
      const copy = emailTemplates.giveaway_winner();
      const awardId = reference(payload, 'award_id');
      const statusTokenId = reference(payload, 'token_id');
      const [details, statusToken] = await Promise.all([
        dependencies.data.winnerDetails(awardId, statusTokenId),
        token(statusTokenId),
      ]);
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.deadline(details.deadline)],
          links: [
            link(copy.action, awardLink(base.origin, awardId, statusToken)),
            link(labels.rules, rulesLink(base.origin, details.rulesVersion)),
            link(labels.status, statusLink(base.origin, statusToken)),
          ],
        },
        email,
        unsubscribePageUrl,
      );
    },
  };
  return new Map([
    ['verification_test', verification],
    ['verification_reminder', reminder],
    ['welcome', welcome],
    ['status_link', status],
    ['giveaway_entry_receipt', receipt],
    ['giveaway_winner', winner],
  ]);
}
