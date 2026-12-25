// E12-07: sends every email template, rendered from the preview fixtures, to
// the founder's seed mailboxes from the production host, for the manual
// rendering check in Gmail, Outlook, Apple Mail, GMX and Web.de (founder
// decision 2026-12-12). Templates on the transactional domain go through
// Resend, and templates on the broadcast domain through Brevo, so each client
// shows what that provider really delivers.
//
// No database is read and no subscriber is created: the content is the same
// fixture data the contact sheet uses, so its links carry fixture tokens and
// do not work. The idempotency key names the run, the template and the
// recipient's position, never the address, so re-running a run ID within the
// providers' replay windows sends nothing twice.
//
// Run on the host in a one-shot container of the deployed image, with the
// checkout's src and scripts mounted over the image's (docs/ops/runbook.md).
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

import {
  getBrevoConfiguration,
  getResendDispatchConfiguration,
} from '../src/server/config.ts';
import {
  canBroadcast,
  createBrevoProvider,
} from '../src/server/email/providers/brevo.ts';
import { createResendProvider } from '../src/server/email/providers/resend.ts';
import type { EmailProvider, Message } from '../src/server/email/service.ts';
import { renderEmailPreviews } from './design/email-previews.ts';

export const maxProofRecipients = 4;

export interface ProofProviders {
  readonly resend: EmailProvider;
  readonly brevo: EmailProvider | null;
}

export interface ProofSend {
  readonly template: string;
  readonly provider: string;
  readonly recipient: number;
  readonly providerMessageId: string;
}

const address = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/u;

export function parseProofArguments(argv: readonly string[]): {
  readonly run: string;
  readonly recipients: readonly string[];
} {
  let run: string | undefined;
  const recipients: string[] = [];
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`proof_argument_missing:${flag}`);
    if (flag === '--run' && run === undefined) run = value;
    else if (flag === '--to') recipients.push(value);
    else throw new Error(`proof_argument_unknown:${flag}`);
  }
  if (run === undefined || !/^[a-z0-9-]{1,40}$/u.test(run))
    throw new Error('proof_run_invalid');
  if (recipients.length < 1 || recipients.length > maxProofRecipients)
    throw new Error('proof_recipient_count_invalid');
  const normalised = recipients.map((recipient) => recipient.toLowerCase());
  if (
    recipients.some((recipient) => !address.test(recipient)) ||
    new Set(normalised).size !== normalised.length
  )
    throw new Error('proof_recipient_invalid');
  return { run, recipients };
}

function senderDomain(message: Message): string {
  const match = /([^<>\s@]+@([^<>\s@]+))>?$/u.exec(message.from.trim());
  return match?.[2]?.toLowerCase() ?? '';
}

/**
 * Sends each template to each recipient, one at a time. Every template's
 * provider is resolved before the first send, so a missing provider sends
 * nothing rather than half a run.
 */
export async function sendTemplateProofs(options: {
  readonly baseUrl: string;
  readonly run: string;
  readonly recipients: readonly string[];
  readonly providers: ProofProviders;
  readonly report?: (send: ProofSend) => void;
}): Promise<readonly ProofSend[]> {
  const previews = await renderEmailPreviews(options.baseUrl);
  const planned = previews.map(({ template, message }) => {
    const domain = senderDomain(message);
    const provider = [options.providers.resend, options.providers.brevo].find(
      (candidate) => candidate?.sendingDomain === domain,
    );
    if (provider === undefined || provider === null)
      throw new Error(`proof_provider_missing:${template}:${domain}`);
    return { template, message, provider };
  });
  const sent: ProofSend[] = [];
  for (const { template, message, provider } of planned) {
    for (const [index, recipient] of options.recipients.entries()) {
      const { providerMessageId } = await provider.send({
        message: { ...message, to: recipient },
        idempotencyKey: `template-proof:${options.run}:${template}:${index + 1}`,
        headers: {},
      });
      const record = {
        template,
        provider: provider.id,
        recipient: index + 1,
        providerMessageId,
      };
      sent.push(record);
      options.report?.(record);
    }
  }
  return sent;
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  import.meta.url === pathToFileURL(resolve(entry)).href
) {
  const { run, recipients } = parseProofArguments(process.argv.slice(2));
  const resend = getResendDispatchConfiguration();
  if (
    process.env.NODE_ENV !== 'production' ||
    resend.resendKeyMode !== 'live' ||
    resend.resendTestRecipient !== undefined
  )
    throw new Error('proof_requires_production_live_resend');
  // E7-01: both sending domains come from the settings; proofs need both.
  if (resend.resendSendingDomain === null)
    throw new Error('proof_requires_transactional_domain');
  const brevo = getBrevoConfiguration();
  const providers = {
    resend: createResendProvider(
      resend.resendApiKey,
      resend.resendSendingDomain,
    ),
    brevo: (() => {
      const provider =
        brevo === null
          ? null
          : createBrevoProvider(
              brevo.apiKey,
              brevo.sendingDomain,
              brevo.listId,
            );
      return canBroadcast(provider) ? provider : null;
    })(),
  };
  const sent = await sendTemplateProofs({
    baseUrl: resend.emailBaseUrl,
    run,
    recipients,
    providers,
    report: (send) =>
      process.stdout.write(
        `${send.template} -> ${send.provider}, recipient ${send.recipient}: ${send.providerMessageId}\n`,
      ),
  });
  process.stdout.write(`Sent ${sent.length} proof messages.\n`);
}
