import { createEmailRepository } from '../db/email.ts';
import {
  createLaunchAnnouncementRepository,
  launchAnnouncementKey,
  maxLaunchAnnouncementBatch,
} from '../db/launch-announcement.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import type { FlagService } from '../flags/types.ts';
import type { AlertTransport } from '../verification-rate/p1-webhook.ts';
import { createVerificationService } from '../verification/service.ts';

import type { QueueEmailInput, TemplateRenderer } from './service.ts';
import { emailTemplates } from './template-copy.ts';
import { renderEmailDocument, senderAddress } from './template-layout.ts';

export const launchAnnouncementTemplate = 'launch_announcement';

// A queued launch announcement may be sent for 7 days; after that dispatch
// fails it as send_window_expired, and it stays dropped (founder decision
// 2026-12-29, P-023).
export const launchAnnouncementExpiryMilliseconds = 7 * 24 * 60 * 60 * 1_000;

/** Why the send command refuses to queue anything. */
export type LaunchAnnouncementRefusal =
  'launch_announcement_off' | 'broadcast_off' | 'marketplace_url_missing';

export interface LaunchAnnouncementDependencies {
  readonly database: DatabasePool;
  readonly flags: Pick<FlagService, 'isEnabled'>;
  readonly email: {
    queue(
      input: QueueEmailInput,
      connection?: DatabaseConnection,
    ): Promise<boolean>;
  };
  readonly clock: () => Date;
  /** Signs the status token each queued row references (D-178). */
  readonly tokenSecret: string;
  /** `site.marketplaceUrl`, read when the command runs. */
  readonly marketplaceUrl: () => string | null;
  /**
   * Records the operator's audit row once the gates pass and before the first
   * row is queued, so a run that stops partway is still audited (G3-1-I2).
   */
  readonly recordRun: () => Promise<void>;
  /**
   * Records the closing audit row with the run's counts, once, after the loop
   * ends without error; a run that throws leaves only the first row (D-201).
   */
  readonly recordCompleted: (counts: {
    readonly scanned: number;
    readonly queued: number;
  }) => Promise<void>;
}

/**
 * E7-04: queues one launch announcement per verified, consenting, unsuppressed
 * member, in batches of at most 100. A re-run queues nothing twice.
 */
export function createLaunchAnnouncementSend(
  dependencies: LaunchAnnouncementDependencies,
) {
  const { database, clock } = dependencies;
  return {
    async run(
      limit = maxLaunchAnnouncementBatch,
    ): Promise<
      | { readonly refused: LaunchAnnouncementRefusal }
      | { readonly refused: null; scanned: number; queued: number }
    > {
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > maxLaunchAnnouncementBatch
      )
        throw new RangeError('Launch announcement batch is out of range.');
      if (!(await dependencies.flags.isEnabled('email.launch_announcement')))
        return { refused: 'launch_announcement_off' };
      if (!(await dependencies.flags.isEnabled('email.broadcast')))
        return { refused: 'broadcast_off' };
      if (dependencies.marketplaceUrl() === null)
        return { refused: 'marketplace_url_missing' };
      await dependencies.recordRun();
      let afterId: string | null = null;
      let scanned = 0;
      let queued = 0;
      for (;;) {
        const batch = await createLaunchAnnouncementRepository(
          database,
        ).eligible(afterId, limit);
        scanned += batch.length;
        for (const { id } of batch) {
          const inserted = await withTransaction(
            database,
            async (connection) => {
              const key = launchAnnouncementKey(id);
              const outbox = createEmailRepository(connection);
              await outbox.lockBusinessKey(key);
              if (await outbox.findByBusinessKey(key)) return false;
              // Re-check the audience inside the transaction; dispatch
              // re-checks broadcast, consent and suppression again.
              if (
                !(await createLaunchAnnouncementRepository(
                  connection,
                ).eligibleId(id))
              )
                return false;
              // D-178: the payload names a status token, which only
              // identifies the member; the e-mail carries no token.
              const status = await createVerificationService(connection, {
                clock,
                tokenSecret: dependencies.tokenSecret,
              }).issue(id, 'status');
              const queuedAt = clock();
              return dependencies.email.queue(
                {
                  template: launchAnnouncementTemplate,
                  subscriberId: id,
                  businessKey: key,
                  provider: 'brevo',
                  payload: { status_token_id: status.id },
                  expiresAt: new Date(
                    queuedAt.getTime() + launchAnnouncementExpiryMilliseconds,
                  ),
                },
                connection,
              );
            },
          );
          if (inserted) queued += 1;
        }
        if (batch.length < limit) break;
        afterId = batch.at(-1)!.id;
      }
      await dependencies.recordCompleted({ scanned, queued });
      return { refused: null, scanned, queued };
    },
  };
}

/**
 * GATE-3 (D-199 item 1, G3-1-I1): a lapsed launch row stays dropped (P-023);
 * maintenance claims the lapsed rows that have not alerted and raises one P2
 * for them, as the Steam outage P2 claims its alert. A failed alert releases
 * its claim, so the next run raises it again. The alert carries counts and a
 * time only. Nothing here re-sends or re-queues a lapsed row.
 */
export function createLaunchAnnouncementLapseAlert(
  database: DatabaseConnection,
  alerts: AlertTransport,
  clock: () => Date,
) {
  const rows = createLaunchAnnouncementRepository(database);
  return {
    async run(limit: number): Promise<{ readonly alerted: number }> {
      const at = clock();
      const claimed = await rows.claimLapsed(at, limit);
      if (claimed === 0) return { alerted: 0 };
      try {
        await alerts.send({
          severity: 'P2',
          event: 'launch_announcement_lapsed',
          occurredAt: at,
          detail: {
            newly_lapsed: claimed,
            lapsed_total: await rows.lapsedCount(),
          },
        });
      } catch {
        await rows.releaseLapsed(at);
        process.stderr.write(
          `${JSON.stringify({ event: 'launch_announcement_lapse_alert_failed', severity: 'P2' })}\n`,
        );
        return { alerted: 0 };
      }
      return { alerted: claimed };
    },
  };
}

/** The broadcast renderer: one button to `site.marketplaceUrl`. */
export function createLaunchAnnouncementTemplate(input: {
  readonly sendingDomain: string;
  /** `site.marketplaceUrl`, read at render time. */
  readonly marketplaceUrl: () => string | null;
}): TemplateRenderer {
  return {
    kind: 'broadcast',
    async render({ email, payload, unsubscribePageUrl }) {
      const statusTokenId = payload.status_token_id;
      if (typeof statusTokenId !== 'string' || statusTokenId === '')
        throw new Error('launch_status_token_missing');
      const marketplaceUrl = input.marketplaceUrl();
      if (marketplaceUrl === null)
        throw new Error('launch_marketplace_url_missing');
      const copy = emailTemplates.launch_announcement();
      return renderEmailDocument({
        from: senderAddress(input.sendingDomain),
        to: email,
        unsubscribePageUrl,
        document: {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [...copy.paragraphs],
          links: [
            {
              label: copy.button,
              url: new URL(marketplaceUrl).toString(),
            },
          ],
        },
      });
    },
  };
}
