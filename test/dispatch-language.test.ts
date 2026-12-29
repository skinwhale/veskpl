import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import {
  emailPreviewRenderers,
  renderEmailPreviews,
} from '../scripts/design/email-previews.ts';
import { emailCopy } from '../src/copy/email.ts';
import { partnersCopy } from '../src/copy/partners.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool } from '../src/server/db/pool.ts';
import {
  createEmailService,
  EmailProviderRefusal,
  initialBackoffMs,
  prepareDispatchMessage,
  type EmailProvider,
} from '../src/server/email/service.ts';
import { emailTemplates } from '../src/server/email/template-copy.ts';
import { renderEmailDocument } from '../src/server/email/template-layout.ts';
import { createWeeklyTemplate } from '../src/server/email/weekly-template.ts';
import { partnerAnnouncementRenderer } from '../src/server/partner/announcement-template.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import {
  broadcastDomain,
  transactionalDomain,
} from './helpers/sending-domains.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';

const baseUrl = 'https://site.example.test';
const email = 'reader@example.test';
const query = '?t=sample%2Btoken&mode=a+b#section';

function hrefs(html: string | undefined): string[] {
  assert.ok(html);
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gu)].map((match) =>
    match[1]!.replaceAll('&amp;', '&'),
  );
}

test('every queued template renders English copy, page links and footer in both parts', async () => {
  const english = await renderEmailPreviews(baseUrl);
  const contactEmail = getCampaignSettings().contact.email;
  const { company } = getCampaignSettings();
  assert.ok(company.name !== null && company.address !== null);
  const companyLine = `${company.name}, ${company.address}`;
  assert.deepEqual(
    [...english.map(({ template }) => template), 'partner_announcement'].sort(),
    Object.keys(emailTemplates).sort(),
  );
  for (const { message, template } of english) {
    assert.match(message.html ?? '', /<html lang="en">/u, template);
    const copy = emailTemplates[template as keyof typeof emailTemplates]();
    assert.ok(message.html?.includes(copy.preheader), template);
    const links = hrefs(message.html);
    for (const link of links) assert.ok(message.text.includes(link), link);
    assert.ok(
      message.text.includes(
        `${emailCopy.unsubscribe}: ${baseUrl}/unsubscribe?t=unsubscribe-signature`,
      ),
    );
    // E7-01: the support address is the contact.email setting, shown in
    // both parts only while it is set. E5-17 (named rewrite): the
    // legal-entity line is there, from company.name and company.address,
    // above the unsubscribe link in both parts; the registration number is
    // not.
    const footer = /<td class="v-muted"[^>]*>([\s\S]*?)<\/td>/u.exec(
      message.html ?? '',
    )?.[1];
    assert.ok(footer, `${template} HTML footer`);
    assert.ok(
      footer.includes(`>${companyLine}</div><div class="v-link-small">`),
      `${template} HTML footer company line`,
    );
    const paragraphs = message.text.split('\n\n');
    assert.equal(
      paragraphs.at(-2),
      companyLine,
      `${template} text company line`,
    );
    assert.ok(
      !`${message.html}\n${message.text}`.includes(company.registrationNumber!),
      `${template} carries no registration number`,
    );
    if (contactEmail === null) {
      assert.equal(
        footer.split('<div').length - 1,
        2,
        `${template} HTML footer has no support address`,
      );
    } else {
      assert.equal(paragraphs.at(-3), contactEmail, template);
      assert.ok(
        footer.includes(`>${contactEmail}</div>`),
        `${template} HTML footer support address`,
      );
    }
    assert.ok(
      message.html?.includes(
        `href="${baseUrl}/unsubscribe?t=unsubscribe-signature">${emailCopy.unsubscribe}</a>`,
      ),
      `${template} HTML unsubscribe label`,
    );
    if (template === 'partner_welcome')
      assert.ok(message.text.includes(`${baseUrl}/r/DASHBOARD2345`));
  }
});

test('founder note and announcement content keep their exact URLs in both parts', async () => {
  const noteUrl = `${baseUrl}/privacy${query}`;
  const announcementUrl = `${baseUrl}/partners${query}`;
  const founderParagraph = 'The founder writes this sentence.';
  const note = createWeeklyTemplate({
    baseUrl,
    sendingDomain: broadcastDomain,
    data: {
      referralStatus: async () => ({
        confirmedReferrals: 2,
        giveawayEntries: 1,
        ownRank: 5,
        referralLink: `${baseUrl}/?ref=ABCDEF234567`,
        subscriberStatus: 'verified',
      }),
      giveawayOpen: async () => false,
    },
    clock: () => new Date('2026-12-01T09:00:00Z'),
    note: {
      forDispatch: async (isoWeek) => ({
        isoWeek,
        paragraphs: [founderParagraph],
        link: { label: 'Read the privacy notice', path: `/privacy${query}` },
        hash: 'a'.repeat(64),
      }),
    },
  });
  const announcement = partnerAnnouncementRenderer({
    baseUrl,
    sendingDomain: broadcastDomain,
    announcement: (id) => ({
      id,
      subject: 'Partner news from the founder',
      paragraphs: [founderParagraph],
      links: [{ label: 'Read the programme', path: `/partners${query}` }],
    }),
  });
  const input = {
    email,
    token: async () => 'status-token',
    unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-token`,
  };
  const payload = { status_token_id: 'token-id' };
  const weekly = await note.render({
    ...input,
    payload: { ...payload, snapshot_id: 'snapshot-id', period: '2026-W49' },
  });
  const partner = await announcement.render({
    ...input,
    payload: { ...payload, announcement_id: '2026-12-06-news' },
  });
  assert.equal(partner.subject, 'Partner news from the founder');
  for (const [message, exact] of [
    [weekly, noteUrl],
    [partner, announcementUrl],
  ] as const) {
    assert.ok(message.text.includes(founderParagraph));
    assert.ok(message.html?.includes(founderParagraph));
    assert.ok(message.text.includes(exact));
    assert.ok(hrefs(message.html).includes(exact));
  }
  assert.ok(hrefs(partner.html).includes(`${baseUrl}/me?t=status-token`));
  // The weekly status link is the plain /me (E7-03 item 6).
  assert.ok(hrefs(weekly.html).includes(`${baseUrl}/me`));
  assert.ok(weekly.text.includes(`${baseUrl}/me\n`));
  assert.ok(!weekly.text.includes('/me?t='));
  assert.ok(!weekly.html?.includes('/me?t='));
  assert.ok(weekly.text.includes(`${emailCopy.weekly.noteHeading}`));
  assert.ok(
    partner.text.includes(`${partnersCopy.email.announcement.dashboard}`),
  );
  assert.ok(hrefs(partner.html).includes(`${baseUrl}/partners/dashboard`));
});

test('email links keep queries, fragments, mailto, permanent codes and the one-click header', async () => {
  const urls = [
    `${baseUrl}/leaderboard${query}`,
    `${baseUrl}/r/AB12${query}`,
    'mailto:support@example.test?subject=Hello%20there',
    'https://another.example/me?t=opaque',
    `${baseUrl}/admin/me${query}`,
  ];
  const message = renderEmailDocument({
    from: 'sender@example.test',
    to: email,
    document: {
      subject: 'Fixture',
      preheader: 'Fixture',
      paragraphs: [],
      links: [
        { label: 'Leaderboard', url: urls[0]! },
        ...urls.slice(1).map((url) => ({ label: 'Fixture', url })),
      ],
    },
    unsubscribePageUrl: `${baseUrl}/unsubscribe${query}`,
  });
  const expected = [
    `${baseUrl}/leaderboard${query}`,
    ...urls.slice(1),
    `${baseUrl}/unsubscribe${query}`,
  ];
  assert.deepEqual(hrefs(message.html), expected);
  for (const link of expected) assert.ok(message.text.includes(link));

  const renderer = emailPreviewRenderers(baseUrl).get('verification_test');
  assert.ok(renderer);
  const prepared = await prepareDispatchMessage({
    recipient: email,
    renderer,
    baseUrl,
    token: async (id) => `${id}+opaque`,
    row: {
      id: 'send',
      subscriber_id: 'subscriber',
      template: 'verification_test',
      provider: 'resend',
      business_key: 'verify',
      unsubscribe_token_id: 'unsubscribe',
      attempts: 0,
      payload: { token_id: 'verify' },
    },
  });
  assert.deepEqual(prepared.headers, {
    'List-Unsubscribe': `<${baseUrl}/api/unsubscribe?token=unsubscribe%2Bopaque>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
  assert.deepEqual(hrefs(prepared.message.html), [
    `${baseUrl}/verify?token=verify%2Bopaque`,
    `${baseUrl}/unsubscribe?t=unsubscribe%2Bopaque`,
  ]);
});

test('dispatch sends English for members and partners, and rerenders when retrying', async (t) => {
  const adminUrl = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const name = `velskins_email_language_${randomUUID().replaceAll('-', '')}`;
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password =
    process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  const app = createPool(appUrl.toString());
  t.after(async () => {
    await app.close();
    await owner.close();
    await admin.execute({ text: `DROP DATABASE "${name}"` });
    await admin.close();
  });
  await runMigrations(owner, {
    applicationRolePassword: appUrl.password,
    release: 'e111005-test',
  });

  let now = new Date('2026-12-06T08:00:00Z');
  const clock = () => now;
  const tokenSecret = 'email-language-test-fixture-secret';
  const subscriber = randomUUID();
  await owner.execute({
    text: `INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
      VALUES ($1, $2, $2, 'example.test', 'pending')`,
    values: [subscriber, email],
  });
  const attempted: Parameters<EmailProvider['send']>[0][] = [];
  const operator: string[] = [];
  let providerError: Error | undefined;
  const provider: EmailProvider = {
    id: 'resend',
    sendingDomain: transactionalDomain,
    safeReplayMilliseconds: 60 * 60 * 1000,
    capabilities: { broadcast: false, contactSync: false, dailyFreeCap: 100 },
    async send(input) {
      attempted.push(input);
      if (providerError !== undefined) throw providerError;
      return { providerMessageId: `accepted-${attempted.length}` };
    },
  };
  const renderers = new Map(emailPreviewRenderers(baseUrl));
  const verification = renderers.get('verification_test')!;
  const firstSubject = 'Verification before retry';
  renderers.set('verification_test', {
    ...verification,
    async render(input) {
      const message = await verification.render(input);
      return providerError === undefined
        ? message
        : { ...message, subject: firstSubject };
    },
  });
  const service = createEmailService(app, {
    baseUrl,
    clock,
    tokenSecret,
    providers: new Map([[provider.id, provider]]),
    renderers,
    isBroadcastEnabled: async () => false,
    operatorTask: async ({ code }) => {
      operator.push(code);
    },
  });
  const tokens = createVerificationService(app, { clock, tokenSecret });
  async function queue(
    template: 'verification_test' | 'partner_application_confirm',
  ) {
    const token = await tokens.issue(
      subscriber,
      template === 'verification_test' ? 'verify' : 'partner_application',
    );
    assert.ok(
      await service.queue({
        template,
        subscriberId: subscriber,
        provider: provider.id,
        businessKey: `${template}:${token.id}`,
        payload: { token_id: token.id },
      }),
    );
  }

  for (const template of [
    'verification_test',
    'partner_application_confirm',
  ] as const) {
    await queue(template);
    assert.equal((await service.dispatch(1)).sent, 1);
    const actual = attempted.at(-1);
    assert.equal(actual?.message.subject, emailTemplates[template]().subject);
    assert.match(actual?.message.html ?? '', /<html lang="en">/u);
    assert.match(
      actual?.message.text ?? '',
      /https:\/\/site\.example\.test\/unsubscribe\?t=/u,
    );
  }

  for (const error of [
    new EmailProviderRefusal('refusal'),
    new Error('ambiguous'),
  ]) {
    await queue('verification_test');
    providerError = error;
    assert.equal((await service.dispatch(1)).retried, 1);
    const first = attempted.at(-1);
    assert.equal(first?.message.subject, firstSubject);
    assert.match(first?.message.html ?? '', /<html lang="en">/u);

    providerError = undefined;
    now = new Date(now.getTime() + initialBackoffMs);
    const calls = attempted.length;
    const retry = await service.dispatch(1);
    if (error instanceof EmailProviderRefusal) {
      assert.equal(retry.sent, 1);
      assert.equal(attempted.length, calls + 1);
      assert.equal(attempted.at(-1)?.message.subject, emailCopy.verify.subject);
      assert.equal(attempted.at(-1)?.idempotencyKey, first?.idempotencyKey);
      assert.deepEqual(attempted.at(-1)?.headers, first?.headers);
    } else {
      assert.equal(retry.failed, 1);
      assert.equal(attempted.length, calls);
      assert.deepEqual(operator, ['provider_outcome_uncertain']);
    }
  }
});
