import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { parseDocument, DomUtils } from 'htmlparser2';

import {
  emailPreviewRenderers,
  renderEmailPreviews,
} from '../scripts/design/email-previews.ts';
import germanCopy from '../src/copy/languages/de.ts';
import frenchCopy from '../src/copy/languages/fr.ts';
import italianCopy from '../src/copy/languages/it.ts';
import spanishCopy from '../src/copy/languages/es.ts';
import polishCopy from '../src/copy/languages/pl.ts';
import swedishCopy from '../src/copy/languages/sv.ts';
import { dsrCopy } from '../src/copy/dsr.ts';
import { emailCopy } from '../src/copy/email.ts';
import { landingCopy } from '../src/copy/landing.ts';
import { layoutCopy } from '../src/copy/layout.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { partnerDashboardCopy } from '../src/copy/partner-dashboard.ts';
import { partnersCopy } from '../src/copy/partners.ts';
import { referralLadderCopy } from '../src/copy/referral-ladder.ts';
import { verificationCopy } from '../src/copy/verification.ts';
import { createCampaignFlagRepository } from '../src/server/db/campaign-flags.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool } from '../src/server/db/pool.ts';
import {
  dispatchEmailLanguage,
  emailRecipientKind,
  resolveEmailLanguage,
} from '../src/server/email/language.ts';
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
import type { PageLanguage } from '../src/server/languages/routes.ts';
import { partnerAnnouncementRenderer } from '../src/server/partner/announcement-template.ts';
import { createVerificationService } from '../src/server/verification/service.ts';

const baseUrl = 'https://valstara.test';
const fixtureLanguage = 'de';
const published = [fixtureLanguage] as const;
const marker = 'Sprachprobe';
const email = 'reader@example.test';
const query = '?t=sample%2Btoken&mode=a+b#section';

for (const { code, month, installed } of [
  { code: 'de', month: 'Oktober 2026', installed: germanCopy },
  { code: 'fr', month: 'octobre 2026', installed: frenchCopy },
  { code: 'pl', month: 'październik 2026', installed: polishCopy },
  { code: 'sv', month: 'oktober 2026', installed: swedishCopy },
  { code: 'it', month: 'ottobre 2026', installed: italianCopy },
  { code: 'es', month: 'octubre de 2026', installed: spanishCopy },
] as const) {
  test(`every email renders ${code} copy in its subject and both body parts`, async () => {
    const localized = {
      language: code,
      published: [code],
      copy: installed,
    } as const;
    const htmlText = (html: string | undefined) =>
      DomUtils.textContent(parseDocument(html ?? ''));
    const previews = await renderEmailPreviews(baseUrl, localized);
    assert.deepEqual(
      [
        ...previews.map(({ template }) => template),
        'partner_announcement',
      ].sort(),
      Object.keys(emailTemplates).sort(),
    );
    for (const { template, message } of previews) {
      const copy =
        emailTemplates[template as keyof typeof emailTemplates](localized);
      assert.ok('subject' in copy, template);
      assert.equal(
        message.subject,
        typeof copy.subject === 'function' ? copy.subject(month) : copy.subject,
        template,
      );
      assert.match(
        message.html ?? '',
        new RegExp(`<html lang="${code}">`, 'u'),
        template,
      );
      assert.ok(htmlText(message.html).includes(copy.preheader), template);
      const dynamicFirstLine = {
        partner_digest:
          installed.partners.partnersCopy.email.digest.firstLine(month),
        partner_invite:
          installed.partners.partnersCopy.email.invite.firstLine(10),
      } as const;
      const firstLine =
        template === 'partner_digest' || template === 'partner_invite'
          ? dynamicFirstLine[template]
          : 'firstLine' in copy && typeof copy.firstLine === 'string'
            ? copy.firstLine
            : 'body' in copy
              ? copy.body
              : undefined;
      assert.ok(firstLine, template);
      assert.ok(message.text.startsWith(firstLine), template);
      assert.ok(htmlText(message.html).includes(firstLine), template);
      assert.ok(
        message.text.includes(installed.email.emailCopy.footer.legalLine),
        template,
      );
      assert.ok(
        hrefs(message.html).some((link) =>
          link.startsWith(`${baseUrl}/${code}/`),
        ),
        template,
      );
    }
    const announcement = partnerAnnouncementRenderer({
      baseUrl,
      sendingDomain: 'mail.valstara.com',
      announcement: (id) => ({
        id,
        subject: 'Founder update',
        paragraphs: ['The founder’s words.'],
        links: [],
      }),
    });
    const message = await announcement.render({
      email,
      token: async () => 'status-token',
      unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-token`,
      payload: {
        status_token_id: 'token-id',
        announcement_id: '2026-12-06-news',
      },
      language: localized,
    });
    const copy = installed.partners.partnersCopy.email.announcement;
    assert.equal(message.subject, 'Founder update');
    assert.match(message.html ?? '', new RegExp(`<html lang="${code}">`, 'u'));
    assert.ok(htmlText(message.html).includes(copy.preheader));
    assert.ok(message.text.includes(copy.choice));
    assert.ok(message.text.includes('The founder’s words.'));
  });
}

function fixtureText(template: object) {
  return Object.fromEntries(
    Object.entries(template as Record<string, unknown>).map(([key, value]) => [
      key,
      typeof value === 'string' ? `${marker} ${value}` : value,
    ]),
  );
}

// A test-only language uses distinctive strings in every template. None is
// listed in the production publication list.
const copy = {
  email: {
    emailCopy: {
      ...emailCopy,
      unsubscribe: `${marker} Unsubscribe`,
      footer: { ...emailCopy.footer, legalLine: `${marker} Legal line` },
      verify: fixtureText(emailCopy.verify),
      reminder: fixtureText(emailCopy.reminder),
      welcome: fixtureText(emailCopy.welcome),
      milestone: fixtureText(emailCopy.milestone),
      statusLink: fixtureText(emailCopy.statusLink),
      receipt: fixtureText(emailCopy.receipt),
      winner: fixtureText(emailCopy.winner),
      weekly: fixtureText(emailCopy.weekly),
    },
  },
  dsr: {
    dsrCopy: {
      ...dsrCopy,
      export: fixtureText(dsrCopy.export),
      delete: fixtureText(dsrCopy.delete),
      emailBody: `${marker} Confirm the request.`,
    },
  },
  partners: {
    partnersCopy: {
      ...partnersCopy,
      email: {
        ...Object.fromEntries(
          Object.entries(partnersCopy.email).map(([key, value]) => [
            key,
            fixtureText(value),
          ]),
        ),
        digest: {
          ...fixtureText(partnersCopy.email.digest),
          subject: (period: string) =>
            `${marker} ${partnersCopy.email.digest.subject(period)}`,
        },
      },
    },
  },
  'partner-dashboard': {
    partnerDashboardCopy: {
      ...partnerDashboardCopy,
      mail: fixtureText(partnerDashboardCopy.mail),
      welcome: fixtureText(partnerDashboardCopy.welcome),
    },
  },
  'member-status': {
    memberStatusCopy: {
      ...memberStatusCopy,
      authenticated: {
        ...memberStatusCopy.authenticated,
        confirmedReferrals: `${marker} Referrals`,
      },
    },
  },
  'referral-ladder': { referralLadderCopy },
  landing: { landingCopy },
  layout: { layoutCopy },
  verification: { verificationCopy },
};
const language: PageLanguage = { language: fixtureLanguage, published, copy };

function hrefs(html: string | undefined): string[] {
  assert.ok(html);
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gu)].map((match) =>
    match[1]!.replaceAll('&amp;', '&'),
  );
}

test('every queued template renders its fixture copy, page links and footer in both parts', async () => {
  const english = await renderEmailPreviews(baseUrl);
  const localized = await renderEmailPreviews(baseUrl, language);
  assert.deepEqual(
    [
      ...localized.map(({ template }) => template),
      'partner_announcement',
    ].sort(),
    Object.keys(emailTemplates).sort(),
  );
  for (const [index, { message, template }] of localized.entries()) {
    const original = english[index]!.message;
    assert.match(message.html ?? '', /<html lang="de">/u, template);
    assert.ok(
      message.html?.includes(
        `${marker} ${emailTemplates[template as keyof typeof emailTemplates]().preheader}`,
      ),
      template,
    );
    assert.equal(message.subject, `${marker} ${original.subject}`, template);
    assert.ok(
      message.text
        .split('\n\n')
        .slice(0, -3)
        .some((line) => line.startsWith(marker)),
      template,
    );
    if (template === 'partner_digest')
      assert.match(message.text, /1\. Nov\. 2026, 09:00/u);
    const links = hrefs(message.html);
    assert.deepEqual(
      links,
      hrefs(original.html).map((link) =>
        link.replace(baseUrl, `${baseUrl}/de`),
      ),
      template,
    );
    for (const link of links) assert.ok(message.text.includes(link), link);
    assert.match(
      message.text,
      /Sprachprobe Unsubscribe: https:\/\/valstara\.test\/de\/unsubscribe\?t=unsubscribe-signature/u,
    );
    assert.match(message.text, /Sprachprobe Legal line/u);
    assert.ok(
      message.html?.includes(
        'href="https://valstara.test/de/unsubscribe?t=unsubscribe-signature">Sprachprobe Unsubscribe</a>',
      ),
      `${template} HTML unsubscribe label`,
    );
    assert.ok(
      message.html?.includes('>Sprachprobe Legal line</div>'),
      `${template} HTML footer legal line`,
    );
    if (template === 'welcome' || template === 'milestone_reached')
      assert.match(message.text, /Sprachprobe Referrals: 4/u);
    if (template === 'partner_welcome')
      assert.ok(message.text.includes(`${baseUrl}/r/DASHBOARD2345`));
  }
});

test('founder note and announcement content keep their exact URLs in both parts', async () => {
  const noteUrl = `${baseUrl}/trust-ledger${query}`;
  const announcementUrl = `${baseUrl}/partners${query}`;
  const founderParagraph = 'The founder writes this sentence.';
  const note = createWeeklyTemplate({
    baseUrl,
    sendingDomain: 'mail.valstara.com',
    snapshotById: async (id) => ({
      id,
      asOf: '2026-12-01T09:00:00Z',
      entries: [],
    }),
    note: {
      forDispatch: async (isoWeek) => ({
        isoWeek,
        paragraphs: [founderParagraph],
        link: { label: 'Read the Ledger', path: `/trust-ledger${query}` },
        hash: 'a'.repeat(64),
      }),
    },
  });
  const announcement = partnerAnnouncementRenderer({
    baseUrl,
    sendingDomain: 'mail.valstara.com',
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
    language,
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
    assert.ok(hrefs(message.html).includes(`${baseUrl}/de/me?t=status-token`));
  }
  assert.ok(weekly.text.includes(`${marker} ${emailCopy.weekly.noteHeading}`));
  assert.ok(
    partner.text.includes(
      `${marker} ${partnersCopy.email.announcement.dashboard}`,
    ),
  );
  assert.ok(
    hrefs(partner.html).includes(
      `${baseUrl}/de/partners/apply?operation=dashboard-recovery`,
    ),
  );
});

test('link localization keeps queries, fragments, mailto, permanent codes and the one-click header', async () => {
  const urls = [
    `${baseUrl}/leaderboard${query}`,
    `${baseUrl}/r/AB12${query}`,
    'mailto:support@valstara.test?subject=Hello%20there',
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
    language,
  });
  const expected = [
    `${baseUrl}/de/leaderboard${query}`,
    ...urls.slice(1),
    `${baseUrl}/de/unsubscribe${query}`,
  ];
  assert.deepEqual(hrefs(message.html), expected);
  for (const link of expected) assert.ok(message.text.includes(link));

  const renderer = emailPreviewRenderers(baseUrl).get('verification_test');
  assert.ok(renderer);
  const prepared = await prepareDispatchMessage({
    recipient: email,
    renderer,
    baseUrl,
    language,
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
    `${baseUrl}/de/verify?token=verify%2Bopaque`,
    `${baseUrl}/de/unsubscribe?t=unsubscribe%2Bopaque`,
  ]);
});

test('only active published language copy is loaded, and P-040 selects English for every template', async () => {
  const on = async () => true;
  const off = async () => false;
  const unavailable = async () => {
    throw new Error('flag unavailable');
  };
  const load = async () => copy;
  const unexpectedLoad = async () =>
    assert.fail('Inactive languages must not load');
  assert.deepEqual(
    await resolveEmailLanguage(fixtureLanguage, on, published, load),
    language,
  );
  assert.equal(
    await resolveEmailLanguage(fixtureLanguage, off, published, unexpectedLoad),
    undefined,
  );
  assert.equal(
    await resolveEmailLanguage(
      fixtureLanguage,
      unavailable,
      published,
      unexpectedLoad,
    ),
    undefined,
  );
  assert.equal(
    await resolveEmailLanguage('fr', on, published, unexpectedLoad),
    undefined,
  );
  for (const template of Object.keys(emailTemplates)) {
    assert.equal(
      await dispatchEmailLanguage(template, on, published),
      undefined,
      template,
    );
    assert.equal(
      await dispatchEmailLanguage(template, off, published),
      undefined,
      template,
    );
  }
  assert.deepEqual(
    Object.keys(emailTemplates)
      .filter((template) => emailRecipientKind(template) === 'partner')
      .sort(),
    [
      'partner_announcement',
      'partner_application_confirm',
      'partner_application_received',
      'partner_approved',
      'partner_dashboard_link',
      'partner_digest',
      'partner_first_signup',
      'partner_rejected',
      'partner_welcome',
    ],
  );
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
  const flags = createCampaignFlagRepository(app);
  const isEnabled = async () =>
    (await flags.list(['site.languages']))[0]?.enabled ?? false;
  const toggle = (enabled: boolean) =>
    flags.set('site.languages', enabled, 'language-test');
  const attempted: Parameters<EmailProvider['send']>[0][] = [];
  const operator: string[] = [];
  let providerError: Error | undefined;
  const provider: EmailProvider = {
    id: 'resend',
    sendingDomain: 'send.valstara.com',
    safeReplayMilliseconds: 60 * 60 * 1000,
    capabilities: { broadcast: false, contactSync: false, dailyFreeCap: 100 },
    async send(input) {
      attempted.push(input);
      if (providerError !== undefined) throw providerError;
      return { providerMessageId: `accepted-${attempted.length}` };
    },
  };
  let renderLanguage = (template: string) =>
    dispatchEmailLanguage(template, isEnabled, published);
  const service = createEmailService(app, {
    baseUrl,
    clock,
    tokenSecret,
    providers: new Map([[provider.id, provider]]),
    renderers: emailPreviewRenderers(baseUrl),
    isBroadcastEnabled: async () => false,
    renderLanguage: (template) => renderLanguage(template),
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

  for (const enabled of [true, false]) {
    await toggle(enabled);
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
        /https:\/\/valstara\.test\/unsubscribe\?t=/u,
      );
    }
  }

  renderLanguage = () =>
    resolveEmailLanguage(
      fixtureLanguage,
      isEnabled,
      published,
      async () => copy,
    );
  for (const error of [
    new EmailProviderRefusal('refusal'),
    new Error('ambiguous'),
  ]) {
    await toggle(true);
    await queue('verification_test');
    providerError = error;
    assert.equal((await service.dispatch(1)).retried, 1);
    const first = attempted.at(-1);
    assert.equal(first?.message.subject, copy.email.emailCopy.verify.subject);
    assert.match(first?.message.html ?? '', /<html lang="de">/u);

    await toggle(false);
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
