import type { NodeEnvironment } from '../config.ts';
import type { AlertTransport } from '../verification-rate/p1-webhook.ts';

import {
  canBroadcast,
  type BrevoBroadcastProvider,
  type BrevoContactProvider,
} from './providers/brevo.ts';

/**
 * What maintenance runs while a sending-domain setting is empty (E7-01,
 * docs/architecture/fallbacks.md). An empty `email.transactionalDomain` stops
 * all Resend mail: no Resend dispatch, no transactional seed test and no
 * domain authentication check. An empty `email.broadcastDomain` stops only
 * broadcast dispatch and the broadcast seed test; Brevo's contact sync and
 * erasure's contact deletion keep working whenever Brevo is configured.
 */
export interface EmailSendingPlan {
  /** Resend dispatch, the transactional seed test and the DNS check. */
  readonly transactionalDomain: string | null;
  /** Broadcast dispatch and the broadcast seed test. */
  readonly broadcastProvider: BrevoBroadcastProvider | null;
  /** Contact sync and erasure's contact deletion. */
  readonly contactProvider: BrevoContactProvider | null;
}

export function emailSendingPlan(input: {
  readonly transactionalDomain: string | null;
  readonly brevo: BrevoContactProvider | null;
}): EmailSendingPlan {
  return Object.freeze({
    transactionalDomain: input.transactionalDomain,
    broadcastProvider: canBroadcast(input.brevo) ? input.brevo : null,
    contactProvider: input.brevo,
  });
}

export const transactionalDomainMissingEvent =
  'email_transactional_domain_missing';

/**
 * One P1 alert at maintenance start, in production only, while the
 * transactional domain is empty. An empty broadcast domain raises none.
 */
export async function reportUnconfiguredTransactionalDomain(input: {
  readonly transactionalDomain: string | null;
  readonly nodeEnvironment: NodeEnvironment;
  readonly alerts: AlertTransport;
  readonly clock: () => Date;
  readonly writeLog?: (line: string) => void;
}): Promise<void> {
  if (input.transactionalDomain !== null) return;
  if (input.nodeEnvironment !== 'production') return;
  try {
    await input.alerts.send({
      event: transactionalDomainMissingEvent,
      detail: { setting: 'email.transactionalDomain' },
      occurredAt: input.clock(),
      severity: 'P1',
    });
  } catch {
    (input.writeLog ?? ((line) => process.stderr.write(line)))(
      `${JSON.stringify({ event: transactionalDomainMissingEvent, severity: 'P1', code: 'alert_unavailable' })}\n`,
    );
  }
}
