import { emailCopy } from '../../copy/email.ts';
import type { ReferralStatus } from '../referral/status.ts';
import { presentReferralStatus } from '../referral/status-presentation.ts';
import {
  getCampaignSettings,
  getFreezeAt,
  type CampaignSettings,
} from '../settings/index.ts';
import { purposeLifetimeMs } from '../verification/service.ts';

import {
  renderEmailDocument,
  senderAddress,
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
  /** `referral.enabled`, read at render time (E7-02 item 6). */
  referralEnabled(): Promise<boolean>;
  /** `giveaway.open`, read at render time (E7-02 item 5). */
  giveawayOpen(): Promise<boolean>;
  /**
   * `giveaway.social_entries`, read at render time; off while E4-08 has not
   * registered the flag (E7-02 item 9).
   */
  socialEntries(): Promise<boolean>;
}

export type Giveaway1Settings = CampaignSettings['campaign']['giveaway1'];

export interface TransactionalTemplateDependencies {
  readonly baseUrl: string;
  readonly sendingDomain: string;
  readonly data: TransactionalTemplateData;
  /** Giveaway 1's settings; defaults to `campaign.giveaway1`. */
  readonly giveaway1?: () => Giveaway1Settings;
  /** The freeze (E6-03); defaults to 24 hours before `launch.at`. */
  readonly freezeAt?: () => Date | null;
  readonly clock?: () => Date;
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

function plainLink(baseUrl: string, path: string): string {
  return new URL(path, baseUrl).toString();
}

const drawDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const drawTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * The welcome's how-entries block (E7-02 item 5): shown only while
 * `giveaway.open` is on and the prize and draw date are set; otherwise
 * absent, so no entry value is stated.
 */
async function giveawayBlock(
  data: TransactionalTemplateData,
  settings: Giveaway1Settings,
  baseUrl: string,
): Promise<EmailDocument['note']> {
  const { prizeName, drawAt, entries } = settings;
  if (prizeName === null || drawAt === null) {
    return undefined;
  }
  if (!(await data.giveawayOpen())) return undefined;
  const copy = emailCopy.welcome.giveaway;
  const social = await data.socialEntries();
  const at = new Date(drawAt);
  return {
    paragraphs: [
      copy.heading(
        prizeName,
        copy.drawWhen(drawDate.format(at), drawTime.format(at)),
      ),
      copy.howToEnter,
      copy.join(entries.join),
      copy.referral(entries.referralPerFriend, entries.referralMax),
      ...(social
        ? [copy.xShare(entries.xShare), copy.discordJoin(entries.discordJoin)]
        : []),
      copy.cap(entries.cap),
      copy.eligibility,
    ],
    links: [{ label: copy.rules, url: plainLink(baseUrl, '/giveaway/rules') }],
  };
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
  const from = senderAddress(dependencies.sendingDomain);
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

  /** The deadline line, once the freeze comes before a new link's expiry. */
  const confirmBefore = (): readonly string[] => {
    const freezeAt = (dependencies.freezeAt ?? getFreezeAt)();
    const now = (dependencies.clock ?? (() => new Date()))();
    return freezeAt === null ||
      freezeAt.getTime() - now.getTime() > purposeLifetimeMs.verify
      ? []
      : [
          emailCopy.confirmBefore(
            `${drawDate.format(freezeAt)}, ${drawTime.format(freezeAt)} UTC`,
          ),
        ];
  };

  const verification: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, token, unsubscribePageUrl }) {
      const copy = emailTemplates.verification_test();
      const verifyToken = await token(reference(payload, 'token_id'));
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.body, ...confirmBefore()],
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
          paragraphs: [copy.firstLine, copy.body, ...confirmBefore()],
          links: [link(copy.action, verifyLink(base.origin, verifyToken))],
        },
        email,
        unsubscribePageUrl,
      );
    },
  };
  const welcome: TemplateRenderer = {
    kind: 'transactional',
    async render({ email, payload, unsubscribePageUrl }) {
      const labels = emailCopy;
      const copy = emailTemplates.welcome();
      const statusTokenId = reference(payload, 'status_token_id');
      const [status, referralEnabled, note] = await Promise.all([
        dependencies.data.referralStatus(statusTokenId),
        dependencies.data.referralEnabled(),
        giveawayBlock(
          dependencies.data,
          (
            dependencies.giveaway1 ??
            (() => getCampaignSettings().campaign.giveaway1)
          )(),
          base.origin,
        ),
      ]);
      const view = presentReferralStatus(status);
      return render(
        {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [copy.firstLine, copy.body],
          facts: view.fields.map(({ label, value }) => `${label}: ${value}`),
          ...(note === undefined ? {} : { note }),
          // E7-02 item 6: the button is always the plain, tokenless /me; the
          // referral link follows only while `referral.enabled` is on.
          links: [
            link(labels.status, plainLink(base.origin, '/me')),
            ...(referralEnabled
              ? [link(labels.referral, status.referralLink)]
              : []),
          ],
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
    ['giveaway_entry_receipt', receipt],
    ['giveaway_winner', winner],
  ]);
}
