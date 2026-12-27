import { setTimeout as sleep } from 'node:timers/promises';

import type { AppConfig } from '../config.ts';
import type { DatabasePool } from '../db/pool.ts';
import type { AlertTransport } from '../verification-rate/p1-webhook.ts';
import { getCampaignSettings } from '../settings/index.ts';
import { maintenanceLoopIntervalMs } from '../subscriber/heartbeat-file.ts';

import { createPartnerWelcomeRepository } from '../db/partner-welcome.ts';
import { dsrRenderers } from '../dsr/templates.ts';
import { partnerAnnouncementRenderer } from '../partner/announcement-template.ts';
import {
  partnerAnnouncementTemplate,
  partnerDigestTemplate,
  partnerInviteTemplate,
} from '../partner/config.ts';
import {
  partnerDigestData,
  partnerDigestRenderer,
} from '../partner/digest-template.ts';
import {
  partnerApplicationRenderers,
  partnerInviteRenderer,
} from '../partner/templates.ts';
import { createResendProvider } from './providers/resend.ts';
import { canBroadcast, type BrevoContactProvider } from './providers/brevo.ts';
import { createTransactionalTemplateData } from './transactional-template-data.ts';
import { createTransactionalRenderers } from './transactional-templates.ts';
import { createWeeklyNoteService } from './weekly-note.ts';
import { createWeeklyTemplate } from './weekly-template.ts';
import {
  createLaunchAnnouncementTemplate,
  launchAnnouncementTemplate,
} from './launch-announcement.ts';
import {
  createEmailService,
  maxDispatchBatch,
  type TemplateRenderer,
} from './service.ts';

export function createResendDispatcher(
  database: DatabasePool,
  config: Pick<
    AppConfig,
    'emailBaseUrl' | 'emailTokenSecret' | 'resendApiKey' | 'resendSendingDomain'
  >,
  alerts: AlertTransport,
  clock: () => Date,
  renderers?: ReadonlyMap<string, TemplateRenderer>,
  broadcast?: {
    readonly provider: BrevoContactProvider | null;
    readonly isEnabled: () => Promise<boolean>;
    /** `email.weekly_note` (E11.8-03); absent, no weekly note is sent. */
    readonly isWeeklyNoteEnabled?: () => Promise<boolean>;
  },
) {
  // E7-01: an empty `email.transactionalDomain` registers no Resend provider
  // and an empty `email.broadcastDomain` no Brevo sender, so their rows stay
  // queued (docs/architecture/fallbacks.md).
  const transactionalDomain = config.resendSendingDomain;
  const candidate = broadcast?.provider;
  const brevo = canBroadcast(candidate) ? candidate : null;
  return createEmailService(database, {
    clock,
    tokenSecret: config.emailTokenSecret,
    baseUrl: config.emailBaseUrl,
    providers: new Map([
      ...(transactionalDomain === null
        ? []
        : [
            [
              'resend',
              createResendProvider(config.resendApiKey, transactionalDomain),
            ] as const,
          ]),
      ...(brevo ? [['brevo', brevo] as const] : []),
    ]),
    renderers:
      renderers ??
      new Map([
        ...(transactionalDomain === null
          ? []
          : [
              ...dsrRenderers(config.emailBaseUrl, transactionalDomain),
              ...partnerApplicationRenderers(
                config.emailBaseUrl,
                transactionalDomain,
                {
                  welcomeCode: (partnerId, subscriberId) =>
                    createPartnerWelcomeRepository(
                      database,
                    ).liveCodeForRecipient(partnerId, subscriberId),
                },
              ),
              ...createTransactionalRenderers({
                baseUrl: config.emailBaseUrl,
                sendingDomain: transactionalDomain,
                data: createTransactionalTemplateData(database),
              }),
            ]),
        ...(brevo && broadcast
          ? [
              [
                'weekly_campaign_update',
                createWeeklyTemplate({
                  baseUrl: config.emailBaseUrl,
                  sendingDomain: brevo.sendingDomain,
                  // E7-03: the member's own referral status and
                  // `giveaway.open`, read-only at render time.
                  data: createTransactionalTemplateData(database),
                  clock,
                  launch: () => getCampaignSettings().launch,
                  note: createWeeklyNoteService({
                    database,
                    clock,
                    isEnabled:
                      broadcast.isWeeklyNoteEnabled ?? (async () => false),
                  }),
                }),
              ] as const,
              // E7-04: the launch announcement, a broadcast whose button
              // opens site.marketplaceUrl, read at render time.
              [
                launchAnnouncementTemplate,
                createLaunchAnnouncementTemplate({
                  sendingDomain: brevo.sendingDomain,
                  marketplaceUrl: () =>
                    getCampaignSettings().site.marketplaceUrl,
                }),
              ] as const,
              // E11.7-12: the auto-invite is a marketing broadcast.
              [
                partnerInviteTemplate,
                partnerInviteRenderer(config.emailBaseUrl, brevo.sendingDomain),
              ] as const,
              // E11.7-13: the partner digest is optional programme mail on
              // the broadcast domain, with its own dispatch consent check.
              [
                partnerDigestTemplate,
                partnerDigestRenderer({
                  baseUrl: config.emailBaseUrl,
                  sendingDomain: brevo.sendingDomain,
                  data: partnerDigestData(database),
                }),
              ] as const,
              // E11.7-16: partner announcements, on the digest's audience,
              // with their own dispatch consent check.
              [
                partnerAnnouncementTemplate,
                partnerAnnouncementRenderer({
                  baseUrl: config.emailBaseUrl,
                  sendingDomain: brevo.sendingDomain,
                }),
              ] as const,
            ]
          : []),
      ]),
    isBroadcastEnabled: broadcast?.isEnabled ?? (async () => false),
    operatorTask: async ({ emailSendId, code, provider }) => {
      await alerts.send({
        event: 'email_send_operator_task',
        detail: { email_send_id: emailSendId, code },
        occurredAt: clock(),
        severity: provider === 'brevo' ? 'P2' : 'P1',
      });
    },
  });
}

export async function runResendDispatch(
  dispatcher: Pick<ReturnType<typeof createResendDispatcher>, 'dispatch'>,
  alerts: AlertTransport,
  clock: () => Date,
  signal: AbortSignal,
  onPass?: () => Promise<void>,
): Promise<void> {
  while (!signal.aborted) {
    try {
      await dispatcher.dispatch(maxDispatchBatch);
    } catch {
      try {
        await alerts.send({
          event: 'email_dispatch_failed',
          detail: { code: 'dispatch_unavailable' },
          occurredAt: clock(),
          severity: 'P1',
        });
      } catch {
        process.stderr.write(
          `${JSON.stringify({ event: 'email_dispatch_alert_failed', code: 'alert_unavailable' })}\n`,
        );
      }
    }
    try {
      // The worker's heartbeat (G7-1-I2), after each completed pass.
      await onPass?.();
    } catch {
      // A heartbeat failure never fails the pass.
    }
    try {
      await sleep(maintenanceLoopIntervalMs.email_dispatch, undefined, {
        signal,
      });
    } catch {
      return;
    }
  }
}
