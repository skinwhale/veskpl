import { emailCopy } from '../../copy/email.ts';
import { referralLadderCopy } from '../../copy/referral-ladder.ts';
import { pageCopy } from '../languages/copy.ts';
import type { PageLanguage } from '../languages/routes.ts';
import { ladderPresentationFor } from '../referral/ladder-presentation.ts';
import type { ReferralStatus } from '../referral/status.ts';
import { presentPartnerWelcomePerk } from '../referral/partner-welcome-presentation.ts';
import { presentReferralStatus } from '../referral/status-presentation.ts';

import {
  renderEmailDocument,
  type EmailDocument,
  type EmailLink,
} from './template-layout.ts';
import { emailLayoutCopy, emailTemplates } from './template-copy.ts';
import type { TemplateRenderer } from './service.ts';

export interface TransactionalTemplateData {
  referralStatus(statusTokenId: string): Promise<ReferralStatus>;
  /**
   * E11.8-04: whether another member, not a partner, referred the member,
   * while `email.referred_welcome_line` is on; false while it is off.
   */
  memberReferral(statusTokenId: string): Promise<boolean>;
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

/**
 * The referral section both mails share with /me: the status facts, then the
 * coupon ladder and early access in the founder's form, from the one
 * presentation. The held condition is its own paragraph (ADR-012).
 */
function referralFacts(
  view: ReturnType<typeof presentReferralStatus>,
): readonly string[] {
  return [
    // The early-access line below says this in words.
    ...view.fields
      .filter(({ key }) => key !== 'accessWindow')
      .map(({ label, value }) => `${label}: ${value}`),
    view.ladder.line,
    view.earlyAccess.line,
    view.earlyAccess.timing,
  ];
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
    language: PageLanguage | undefined,
  ) =>
    renderEmailDocument({
      document,
      from,
      to: email,
      unsubscribePageUrl,
      language,
    });
  const link = (label: string, url: string): EmailLink => ({ label, url });

  const verification: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl, language }) {
      const copy = emailTemplates.verification_test(language);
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
        language,
      );
    },
  };
  const reminder: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl, language }) {
      const copy = emailTemplates.verification_reminder(language);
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
        language,
      );
    },
  };
  const welcome: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl, language }) {
      const labels = emailLayoutCopy(language);
      const copy = emailTemplates.welcome(language);
      const statusTokenId = reference(payload, 'status_token_id');
      const [status, statusToken, memberReferral] = await Promise.all([
        dependencies.data.referralStatus(statusTokenId),
        token(statusTokenId),
        dependencies.data.memberReferral(statusTokenId),
      ]);
      const ladder = pageCopy(language, 'referral-ladder', {
        referralLadderCopy,
      }).referralLadderCopy;
      const perk = presentPartnerWelcomePerk(
        status.partnerWelcomePerk,
        ladder.partnerWelcome,
      );
      // A partner-referred member keeps only the partner line (E11.8-04).
      const referralLead =
        memberReferral && perk === null ? { lead: copy.referredByMember } : {};
      const view = presentReferralStatus(
        status,
        ladderPresentationFor(language),
      );
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [
            copy.firstLine,
            copy.body,
            ...(perk === null
              ? []
              : [perk.lead + (perk.code ?? '') + perk.benefits]),
            view.ladder.held,
          ],
          facts: referralFacts(view),
          links: [
            link(labels.status, statusLink(base.origin, statusToken)),
            {
              ...link(labels.referral, status.referralLink),
              ...referralLead,
            },
            link(labels.trust, new URL('/legit', base.origin).toString()),
          ],
        },
        email,
        unsubscribePageUrl,
        language,
      );
    },
  };
  // No milestone email has been queued since E11.7-03 retired the tiers; one
  // already queued renders the member's current ladder instead of a tier.
  const milestone: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl, language }) {
      const labels = emailLayoutCopy(language);
      const copy = emailTemplates.milestone_reached(language);
      const statusTokenId = reference(payload, 'status_token_id');
      const [status, statusToken] = await Promise.all([
        dependencies.data.referralStatus(statusTokenId),
        token(statusTokenId),
      ]);
      const view = presentReferralStatus(
        status,
        ladderPresentationFor(language),
      );
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, view.ladder.held],
          facts: referralFacts(view),
          links: [
            link(labels.status, statusLink(base.origin, statusToken)),
            link(labels.referral, status.referralLink),
          ],
        },
        email,
        unsubscribePageUrl,
        language,
      );
    },
  };
  const status: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl, language }) {
      const labels = emailLayoutCopy(language);
      const copy = emailTemplates.status_link(language);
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
        language,
      );
    },
  };
  const receipt: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl, language }) {
      const labels = emailLayoutCopy(language);
      const copy = emailTemplates.giveaway_entry_receipt(language);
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
        language,
      );
    },
  };
  const winner: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl, language }) {
      const labels = emailLayoutCopy(language);
      const copy = emailTemplates.giveaway_winner(language);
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
        language,
      );
    },
  };
  return new Map([
    ['verification_test', verification],
    ['verification_reminder', reminder],
    ['welcome', welcome],
    ['milestone_reached', milestone],
    ['status_link', status],
    ['giveaway_entry_receipt', receipt],
    ['giveaway_winner', winner],
  ]);
}
