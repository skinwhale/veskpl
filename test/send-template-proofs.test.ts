import assert from 'node:assert/strict';
import test from 'node:test';

import type { EmailProvider } from '../src/server/email/service.ts';
import { renderEmailPreviews } from '../scripts/design/email-previews.ts';
import {
  parseProofArguments,
  sendTemplateProofs,
} from '../scripts/send-template-proofs.ts';
import {
  broadcastDomain,
  transactionalDomain,
} from './helpers/sending-domains.ts';

interface Captured {
  readonly provider: string;
  readonly to: string;
  readonly from: string;
  readonly subject: string;
  readonly idempotencyKey: string;
}

function fakeProvider(
  id: string,
  sendingDomain: string,
  captured: Captured[],
): EmailProvider {
  return {
    id,
    sendingDomain,
    capabilities: { broadcast: false, contactSync: false, dailyFreeCap: 100 },
    async send({ message, idempotencyKey }) {
      captured.push({
        provider: id,
        to: message.to,
        from: message.from,
        subject: message.subject,
        idempotencyKey,
      });
      return { providerMessageId: `${id}-${captured.length}` };
    },
  };
}

const baseUrl = 'https://velskins.test';
const recipients = [
  'seed-gmail@example.test',
  'seed-outlook@example.test',
  'seed-gmx@example.test',
  'seed-webde@example.test',
];

test('every template reaches every seed recipient through its own sending domain provider', async () => {
  const captured: Captured[] = [];
  const reported: string[] = [];
  const previews = await renderEmailPreviews(baseUrl);
  const sent = await sendTemplateProofs({
    baseUrl,
    run: 'e12-07-first',
    recipients,
    providers: {
      resend: fakeProvider('resend', transactionalDomain, captured),
      brevo: fakeProvider('brevo', broadcastDomain, captured),
    },
    report: (send) => reported.push(send.template),
  });

  assert.equal(previews.length >= 17, true);
  assert.equal(sent.length, previews.length * recipients.length);
  assert.equal(reported.length, sent.length);
  for (const { template, message } of previews) {
    const forTemplate = captured.filter((send) =>
      send.idempotencyKey.startsWith(
        `template-proof:e12-07-first:${template}:`,
      ),
    );
    assert.deepEqual(
      forTemplate.map((send) => send.to),
      recipients,
      `${template} goes to each recipient once, in order`,
    );
    const expected = message.from.includes(`@${broadcastDomain}`)
      ? 'brevo'
      : 'resend';
    for (const send of forTemplate) {
      assert.equal(send.provider, expected, `${template} provider`);
      assert.equal(send.subject, message.subject);
      assert.equal(send.from, message.from);
    }
  }
  // Broadcast-domain templates exist and go through Brevo.
  for (const template of [
    'partner_invite',
    'partner_digest',
    'weekly_campaign_update',
  ])
    assert.ok(
      captured.some(
        (send) =>
          send.provider === 'brevo' &&
          send.idempotencyKey.includes(`:${template}:`),
      ),
      `${template} is sent through Brevo`,
    );
  // Keys are unique, name no address, and are stable for a rerun.
  const keys = captured.map((send) => send.idempotencyKey);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.every((key) => !key.includes('@')));
  const rerun: Captured[] = [];
  await sendTemplateProofs({
    baseUrl,
    run: 'e12-07-first',
    recipients,
    providers: {
      resend: fakeProvider('resend', transactionalDomain, rerun),
      brevo: fakeProvider('brevo', broadcastDomain, rerun),
    },
  });
  assert.deepEqual(
    rerun.map((send) => send.idempotencyKey),
    keys,
  );
});

test('a missing broadcast provider sends nothing at all', async () => {
  const captured: Captured[] = [];
  await assert.rejects(
    sendTemplateProofs({
      baseUrl,
      run: 'no-brevo',
      recipients,
      providers: {
        resend: fakeProvider('resend', transactionalDomain, captured),
        brevo: null,
      },
    }),
    new RegExp(
      `proof_provider_missing:.*:${broadcastDomain.replaceAll('.', '\\.')}$`,
      'u',
    ),
  );
  assert.equal(captured.length, 0);
});

test('a provider failure stops the run at that send', async () => {
  const captured: Captured[] = [];
  const failing: EmailProvider = {
    ...fakeProvider('resend', transactionalDomain, captured),
    async send() {
      throw new Error('resend_send_rejected');
    },
  };
  await assert.rejects(
    sendTemplateProofs({
      baseUrl,
      run: 'failing',
      recipients,
      providers: {
        resend: failing,
        brevo: fakeProvider('brevo', broadcastDomain, captured),
      },
    }),
    /resend_send_rejected/u,
  );
});

test('the arguments name a run and one to four distinct addresses', () => {
  assert.deepEqual(
    parseProofArguments(['--run', 'e12-07', '--to', 'a@example.test']),
    { run: 'e12-07', recipients: ['a@example.test'] },
  );
  for (const argv of [
    ['--to', 'a@example.test'],
    ['--run', 'Bad Run', '--to', 'a@example.test'],
    ['--run', 'e12-07'],
    ['--run', 'e12-07', '--to', 'not-an-address'],
    ['--run', 'e12-07', '--to', 'a@example.test', '--to', 'A@example.test'],
    [
      '--run',
      'e12-07',
      ...['a', 'b', 'c', 'd', 'e'].flatMap((name) => [
        '--to',
        `${name}@example.test`,
      ]),
    ],
    ['--run', 'e12-07', '--to', 'a@example.test', '--from', 'x'],
    ['--run'],
  ])
    assert.throws(
      () => parseProofArguments(argv),
      /^Error: proof_/u,
      argv.join(' '),
    );
});
