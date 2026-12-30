import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { QueuedEmailRow } from '../src/server/db/email.ts';
import { emailCopy } from '../src/copy/email.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { presentReferralStatus } from '../src/server/referral/status-presentation.ts';
import type { ReferralStatus } from '../src/server/referral/status.ts';
import { prepareDispatchMessage } from '../src/server/email/service.ts';
import { emailTemplates } from '../src/server/email/template-copy.ts';
import { createTransactionalTemplateData } from '../src/server/email/transactional-template-data.ts';
import {
  createTransactionalRenderers,
  type Giveaway1Settings,
  type TransactionalTemplateData,
} from '../src/server/email/transactional-templates.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import { isFlagKey } from '../src/server/flags/registry.ts';
import { transactionalDomain } from './helpers/sending-domains.ts';

const baseUrl = 'https://site.example.test';
const rulesVersion = 'VS-GW1-20260925-r1';
const awardId = '11111111-1111-4111-8111-111111111111';
const deadline = new Date('2027-04-15T09:00:00.000Z');
const referralStatus: ReferralStatus = {
  confirmedReferrals: 4,
  giveawayEntries: 6,
  ownRank: 4,
  referralLink: 'https://site.example.test/?ref=ABCDEF234567',
  subscriberStatus: 'verified',
};
interface FixtureFlags {
  readonly referralEnabled: boolean;
  readonly giveawayOpen: boolean;
  readonly socialEntries: boolean;
}

function fixtureData(flags: FixtureFlags): TransactionalTemplateData {
  return {
    async referralStatus() {
      return referralStatus;
    },
    async receiptEntries() {
      return 6;
    },
    async winnerDetails() {
      return { deadline, rulesVersion };
    },
    async referralEnabled() {
      return flags.referralEnabled;
    },
    async giveawayOpen() {
      return flags.giveawayOpen;
    },
    async socialEntries() {
      return flags.socialEntries;
    },
  };
}

const renderers = createTransactionalRenderers({
  baseUrl,
  sendingDomain: transactionalDomain,
  data: fixtureData({
    referralEnabled: true,
    giveawayOpen: false,
    socialEntries: false,
  }),
});

const cases = [
  {
    template: 'verification_test',
    payload: { token_id: 'verify-id' },
    verified: false,
    statusToken: false,
  },
  {
    template: 'verification_reminder',
    payload: { token_id: 'verify-id' },
    verified: false,
    statusToken: false,
  },
  // E7-02 item 6: the welcome's /me link carries no token.
  {
    template: 'welcome',
    payload: { status_token_id: 'status-id' },
    verified: true,
    statusToken: false,
  },
  {
    template: 'giveaway_entry_receipt',
    payload: { status_token_id: 'status-id', rules_version: rulesVersion },
    verified: true,
    statusToken: true,
  },
  {
    template: 'giveaway_winner',
    payload: { token_id: 'status-id', award_id: awardId },
    verified: true,
    statusToken: true,
  },
] as const;

function queuedRow(
  template: string,
  payload: Record<string, unknown>,
): QueuedEmailRow {
  return {
    id: 'send-id',
    subscriber_id: 'subscriber-id',
    template,
    provider: 'resend',
    business_key: `fixture:${template}`,
    payload,
    unsubscribe_token_id: 'unsubscribe-id',
    attempts: 0,
  };
}

const token = async (id: string): Promise<string> => {
  const tokens: Record<string, string> = {
    'verify-id': 'verify-signature',
    'status-id': 'status-signature',
    'unsubscribe-id': 'unsubscribe-signature',
  };
  const value = tokens[id];
  if (value === undefined) throw new Error('Fixture token missing.');
  return value;
};

test('E8-03 registers five real transactional renderers with HTML and plain text', () => {
  assert.deepEqual(
    [...renderers.keys()],
    cases.map(({ template }) => template),
  );
  assert.ok(
    [...renderers.values()].every(
      (renderer) => renderer.kind === 'transactional',
    ),
  );
});

test('E8-03 required links and plain-text parity hold for each template', async () => {
  const expectedParagraphs: Record<string, readonly string[]> = {
    verification_test: [emailCopy.verify.firstLine, emailCopy.verify.body],
    verification_reminder: [
      emailCopy.reminder.firstLine,
      emailCopy.reminder.body,
    ],
    welcome: [emailCopy.welcome.firstLine, emailCopy.welcome.body],
    giveaway_entry_receipt: [
      emailCopy.receipt.firstLine,
      emailCopy.receipt.count(6, rulesVersion),
    ],
    giveaway_winner: [emailCopy.winner.firstLine, emailCopy.winner.contact],
  };
  for (const { template, payload, verified, statusToken } of cases) {
    const renderer = renderers.get(template);
    assert.ok(renderer, template);
    const { message, headers } = await prepareDispatchMessage({
      row: queuedRow(template, payload),
      recipient: 'reader@example.test',
      renderer,
      baseUrl,
      token,
    });
    assert.equal(message.to, 'reader@example.test');
    assert.match(
      message.from,
      new RegExp(`@${transactionalDomain.replaceAll('.', '\\.')}`, 'u'),
    );
    assert.ok(message.subject.length > 8);
    assert.ok(message.html);
    const paragraphs = expectedParagraphs[template];
    assert.ok(paragraphs, template);
    assert.deepEqual(
      message.text.split('\n\n').slice(0, paragraphs.length),
      paragraphs,
      `${template} plain-text prose`,
    );
    assert.deepEqual(
      [...message.html.matchAll(/<p>([^<]*)<\/p>/gu)].map((match) => match[1]),
      paragraphs,
      `${template} HTML prose`,
    );
    const pageUrl = new URL('/unsubscribe', baseUrl);
    pageUrl.searchParams.set('t', 'unsubscribe-signature');
    assert.ok(message.text.includes(pageUrl.toString()), template);
    assert.ok(message.html.includes(`href="${pageUrl.toString()}"`), template);
    const headerValue = headers['List-Unsubscribe'];
    assert.ok(headerValue);
    const headerUrl = new URL(headerValue.slice(1, -1));
    assert.equal(headerUrl.pathname, '/api/unsubscribe');
    assert.equal(
      headerUrl.searchParams.get('token'),
      pageUrl.searchParams.get('t'),
    );
    assert.equal(
      headers['List-Unsubscribe-Post'],
      'List-Unsubscribe=One-Click',
    );
    for (const match of message.html.matchAll(/<a href="([^"]+)">/gu)) {
      const url = match[1].replaceAll('&amp;', '&');
      assert.ok(
        message.text.includes(url),
        `${template} plain text lost ${url}`,
      );
    }
    assert.equal(message.text.includes('/me?t='), statusToken, template);
    assert.equal(message.html.includes('/me?t='), statusToken, template);
    if (!verified) {
      assert.ok(message.text.includes('/verify?token=verify-signature'));
      assert.ok(message.html.includes('/verify?token=verify-signature'));
    }
  }
});

test('E8-03 verification begins with its purpose', async () => {
  const verification = await renderers.get('verification_test')!.render({
    email: 'reader@example.test',
    payload: { token_id: 'verify-id' },
    token,
    unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
  });
  assert.equal(verification.text.split('\n')[0], emailCopy.verify.firstLine);
});

test('E8-03 welcome uses the shared referral presentation', async () => {
  const view = presentReferralStatus(referralStatus);
  assert.deepEqual(
    view.fields.map(({ label, value }) => [label, value]),
    [
      [
        memberStatusCopy.authenticated.status,
        memberStatusCopy.authenticated.statusValues.verified,
      ],
      [memberStatusCopy.authenticated.confirmedReferrals, '4'],
      [memberStatusCopy.authenticated.rank, '4'],
      [memberStatusCopy.authenticated.entries, '6'],
    ],
  );
  for (const template of ['welcome']) {
    const message = await renderers.get(template)!.render({
      email: 'reader@example.test',
      payload: { status_token_id: 'status-id' },
      token,
      unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
    });
    for (const field of view.fields) {
      assert.ok(message.text.includes(`${field.label}: ${field.value}`));
      assert.ok(
        message.html?.includes(`<li>${field.label}: ${field.value}</li>`),
      );
    }
    assert.ok(message.text.includes(view.referralLink));
  }
});

test('E8-03 receipt and winner use immutable rules links, and the winner e-mail states no deadline', async () => {
  const receipt = await renderers.get('giveaway_entry_receipt')!.render({
    email: 'reader@example.test',
    payload: { status_token_id: 'status-id', rules_version: rulesVersion },
    token,
    unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
  });
  const winner = await renderers.get('giveaway_winner')!.render({
    email: 'reader@example.test',
    payload: { token_id: 'status-id', award_id: awardId },
    token,
    unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
  });
  for (const message of [receipt, winner]) {
    assert.ok(message.text.includes(`/giveaway/rules/${rulesVersion}`));
    assert.ok(message.html?.includes(`/giveaway/rules/${rulesVersion}`));
  }
  assert.match(receipt.text, /6 entries under rules version/u);
  // E4-09 items 20 and 24 (P-050): the winner is asked for nothing, so the
  // e-mail states no response deadline.
  assert.ok(!winner.text.includes(deadline.toISOString()));
  assert.doesNotMatch(
    `${winner.text}\n${winner.html}`,
    /respond by|deadline/iu,
  );
  assert.ok(winner.text.includes('/giveaway/award?'));
  assert.ok(winner.html?.includes('/giveaway/award?'));
});

test('E8-03 rendered subjects and bodies contain no forbidden copy', async () => {
  // E4-09 item 24 rewrote the winner e-mail: no template is exempt.
  const legacyTemplates = new Set<string>();
  const policy = JSON.parse(
    readFileSync('scripts/forbidden-copy.json', 'utf8'),
  ) as {
    entries: { term: string }[];
  };
  for (const { template, payload } of cases) {
    const message = await renderers.get(template)!.render({
      email: 'reader@example.test',
      payload,
      token,
      unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
    });
    const copy =
      `${message.subject}\n${message.text}\n${message.html}`.toLowerCase();
    for (const { term } of policy.entries) {
      if (legacyTemplates.has(template)) continue;
      assert.doesNotMatch(
        copy,
        new RegExp(`\\b${term}\\b`, 'iu'),
        `${template}: ${term}`,
      );
    }
  }
});

const unsubscribePageUrl = `${baseUrl}/unsubscribe?t=unsubscribe-signature`;

// Values unlike the shipped defaults, so a number the template invented or
// hard-coded cannot pass for one it read from the settings.
const openGiveaway: Giveaway1Settings = {
  prizeName: 'Fixture prize',
  prizeValueMinor: null,
  currency: null,
  imagePath: null,
  drawAt: '2027-08-01T18:30:00.000Z',
  entries: {
    join: 2,
    referralPerFriend: 3,
    referralMax: 4,
    xShare: 5,
    cap: 11,
  },
  prizeHoldDays: 37,
  winnerResponseDays: 7,
  // E4-14 (D-273 item 5): a sample open-country list.
  openCountries: ['DE', 'NL'],
};

async function renderWelcome(
  flags: FixtureFlags,
  giveaway1: Giveaway1Settings = openGiveaway,
) {
  const renderer = createTransactionalRenderers({
    baseUrl,
    sendingDomain: transactionalDomain,
    data: fixtureData(flags),
    giveaway1: () => giveaway1,
  }).get('welcome');
  assert.ok(renderer);
  const message = await renderer.render({
    email: 'reader@example.test',
    payload: { status_token_id: 'status-id' },
    token,
    unsubscribePageUrl,
  });
  assert.ok(message.html);
  return { text: message.text, html: message.html };
}

const giveawayCopy = emailCopy.welcome.giveaway;
const rulesUrl = new URL('/giveaway/rules', baseUrl).toString();
const blockLines = (social: boolean) => [
  giveawayCopy.heading(
    'Fixture prize',
    giveawayCopy.drawWhen('1 August 2027', '18:30'),
  ),
  giveawayCopy.howToEnter,
  giveawayCopy.join(2),
  giveawayCopy.referral(3, 4),
  ...(social ? [giveawayCopy.xShare(5)] : []),
  giveawayCopy.cap(11),
  giveawayCopy.eligibility,
];

function assertNoGiveawayBlock(message: { text: string; html: string }) {
  for (const part of [message.text, message.html]) {
    for (const line of [
      giveawayCopy.howToEnter,
      giveawayCopy.join(2),
      giveawayCopy.referral(3, 4),
      giveawayCopy.xShare(5),
      giveawayCopy.cap(11),
      giveawayCopy.eligibility,
      giveawayCopy.rules,
      'Fixture prize',
      '1 August 2027',
      rulesUrl,
    ]) {
      assert.ok(!part.includes(line), `hidden block states ${line}`);
    }
  }
}

test('E7-02 status_link is no longer a template', () => {
  assert.equal(renderers.has('status_link'), false);
  assert.equal(Object.hasOwn(emailTemplates, 'status_link'), false);
  assert.equal(Object.hasOwn(emailCopy, 'statusLink'), false);
});

test('E7-02 welcome: the button is a plain /me and the referral link follows only with referral.enabled on', async () => {
  const meUrl = new URL('/me', baseUrl).toString();
  for (const referralEnabled of [true, false]) {
    const message = await renderWelcome({
      referralEnabled,
      giveawayOpen: false,
      socialEntries: false,
    });
    for (const part of [message.text, message.html]) {
      assert.ok(!part.includes('/me?'), 'the /me link carries no query');
      assert.ok(!part.includes('status-signature'), 'no status token');
    }
    // The first link of the card is the button, labelled emailCopy.status.
    const hrefs = [
      ...message.html.matchAll(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/gu),
    ];
    assert.equal(hrefs[0]?.[1], meUrl);
    assert.equal(hrefs[0]?.[2], emailCopy.status);
    assert.ok(message.text.includes(`${emailCopy.status}: ${meUrl}`));
    const referralLine = `${emailCopy.referral}: ${referralStatus.referralLink}`;
    assert.equal(message.text.includes(referralLine), referralEnabled);
    assert.equal(
      message.text.includes(referralStatus.referralLink),
      referralEnabled,
    );
    assert.equal(
      message.html.includes(`href="${referralStatus.referralLink}"`),
      referralEnabled,
    );
    assert.equal(message.html.includes(emailCopy.referral), referralEnabled);
    assert.equal(message.text.includes(emailCopy.referral), referralEnabled);
    // The member's own facts stay in either state (item 10).
    for (const field of presentReferralStatus(referralStatus).fields) {
      assert.ok(message.text.includes(`${field.label}: ${field.value}`));
    }
  }
});

test('E7-02 welcome explains how entries work with giveaway.open on and the prize and draw date set', async () => {
  const message = await renderWelcome({
    referralEnabled: true,
    giveawayOpen: true,
    socialEntries: false,
  });
  const lines = blockLines(false);
  const textParagraphs = message.text.split('\n\n');
  const start = textParagraphs.indexOf(lines[0]!);
  assert.ok(start > 0, 'the block is in the plain text');
  assert.deepEqual(textParagraphs.slice(start, start + lines.length), lines);
  assert.equal(
    textParagraphs[start + lines.length],
    `${giveawayCopy.rules}: ${rulesUrl}`,
  );
  for (const line of lines) {
    assert.ok(message.html.includes(`<p>${line}</p>`), line);
  }
  assert.ok(message.html.includes(`href="${rulesUrl}"`));
  // The block sits after the member's facts and before the button.
  assert.ok(
    message.text.indexOf(memberStatusCopy.authenticated.entries) <
      message.text.indexOf(lines[0]!),
  );
  assert.ok(
    message.text.indexOf(lines[0]!) <
      message.text.indexOf(`${emailCopy.status}: `),
  );
  // The main action is still /me.
  const first = /<a href="([^"]+)"/u.exec(
    message.html.slice(message.html.indexOf('v-button')),
  );
  assert.equal(first?.[1], new URL('/me', baseUrl).toString());
  assert.ok(!message.text.includes(giveawayCopy.xShare(5)));
});

test('E7-02 welcome has no how-entries block with any of its three conditions missing', async () => {
  const flags = {
    referralEnabled: true,
    giveawayOpen: true,
    socialEntries: true,
  };
  const variants: [string, FixtureFlags, Giveaway1Settings][] = [
    ['giveaway.open off', { ...flags, giveawayOpen: false }, openGiveaway],
    ['prize name unset', flags, { ...openGiveaway, prizeName: null }],
    ['draw date unset', flags, { ...openGiveaway, drawAt: null }],
  ];
  for (const [name, variantFlags, settings] of variants) {
    const message = await renderWelcome(variantFlags, settings);
    assertNoGiveawayBlock(message);
    // Only the welcome's own prose; the member's own facts stay (item 10).
    assert.deepEqual(
      [...message.html.matchAll(/<p>([^<]*)<\/p>/gu)].map((m) => m[1]),
      [emailCopy.welcome.firstLine, emailCopy.welcome.body],
      name,
    );
    for (const field of presentReferralStatus(referralStatus).fields) {
      assert.ok(message.text.includes(`${field.label}: ${field.value}`), name);
    }
  }
});

test('E7-02 welcome shows the X row only with giveaway.social_entries on, and no Discord row (E4-13)', async () => {
  for (const socialEntries of [true, false]) {
    const message = await renderWelcome({
      referralEnabled: true,
      giveawayOpen: true,
      socialEntries,
    });
    const lines = blockLines(socialEntries);
    const textParagraphs = message.text.split('\n\n');
    const start = textParagraphs.indexOf(lines[0]!);
    assert.deepEqual(textParagraphs.slice(start, start + lines.length), lines);
    const row = giveawayCopy.xShare(5);
    assert.equal(message.text.includes(row), socialEntries, row);
    assert.equal(message.html.includes(`<p>${row}</p>`), socialEntries, row);
    assert.doesNotMatch(message.text, /discord/iu);
    assert.doesNotMatch(message.html, /discord/iu);
  }
});

test('E7-02 the real reader reads its flags through the flag service and keeps giveaway.social_entries off while it is unregistered', async () => {
  // Every registered flag the reader asks for is stored on, so an "off"
  // can only come from the key being unregistered.
  const queried: string[][] = [];
  const database = {
    async list(statement: { values?: unknown[] }) {
      const keys = statement.values?.[0] as string[];
      queried.push(keys);
      return keys.map((key) => ({ key, enabled: true }));
    },
  } as unknown as DatabasePool;
  const data = createTransactionalTemplateData(database);
  assert.equal(await data.referralEnabled(), true);
  assert.equal(await data.giveawayOpen(), true);
  assert.ok(queried.length > 0, 'the flags come from the store');
  const registered = isFlagKey('giveaway.social_entries');
  assert.equal(await data.socialEntries(), registered);
});
