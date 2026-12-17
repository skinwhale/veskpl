import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { QueuedEmailRow } from '../src/server/db/email.ts';
import { emailCopy } from '../src/copy/email.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { presentReferralStatus } from '../src/server/referral/status-presentation.ts';
import { presentPartnerWelcomePerk } from '../src/server/referral/partner-welcome-presentation.ts';
import type { ReferralStatus } from '../src/server/referral/status.ts';
import { prepareDispatchMessage } from '../src/server/email/service.ts';
import { createTransactionalRenderers } from '../src/server/email/transactional-templates.ts';

const baseUrl = 'https://valstara.test';
const rulesVersion = 'VAL-GW-LAUNCH-20260925-r1';
const awardId = '11111111-1111-4111-8111-111111111111';
const deadline = new Date('2027-04-15T09:00:00.000Z');
const referralStatus: ReferralStatus = {
  accessWindow: 'wave-1',
  confirmedReferrals: 4,
  giveawayEntries: 6,
  ownRank: 4,
  referralLink: 'https://valstara.com/?ref=ABCDEF234567',
  subscriberStatus: 'verified',
  verificationOrderWindow: 'wave-2',
};
const renderers = createTransactionalRenderers({
  baseUrl,
  sendingDomain: 'send.valstara.com',
  data: {
    async referralStatus() {
      return referralStatus;
    },
    async memberReferral() {
      return false;
    },
    async receiptEntries() {
      return 6;
    },
    async winnerDetails() {
      return { deadline, rulesVersion };
    },
  },
});

test('a retained friend entitlement presents the perks without the erased partner code', () => {
  assert.equal(presentPartnerWelcomePerk(undefined), null);
  assert.deepEqual(presentPartnerWelcomePerk({ code: null, discount: 20 }), {
    lead: 'Your partner referral gives you early access and 20% off your first order. Early access opens on 12 September 2027.',
    code: null,
    benefits: '',
  });
});

const cases = [
  {
    template: 'verification_test',
    payload: { token_id: 'verify-id' },
    verified: false,
  },
  {
    template: 'verification_reminder',
    payload: { token_id: 'verify-id' },
    verified: false,
  },
  {
    template: 'welcome',
    payload: { status_token_id: 'status-id' },
    verified: true,
  },
  {
    template: 'milestone_reached',
    payload: { status_token_id: 'status-id', tier: 1 },
    verified: true,
  },
  {
    template: 'status_link',
    payload: { token_id: 'status-id' },
    verified: true,
  },
  {
    template: 'giveaway_entry_receipt',
    payload: { status_token_id: 'status-id', rules_version: rulesVersion },
    verified: true,
  },
  {
    template: 'giveaway_winner',
    payload: { token_id: 'status-id', award_id: awardId },
    verified: true,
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

test('E8-03 registers seven real transactional renderers with HTML and plain text', () => {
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
    welcome: [
      emailCopy.welcome.firstLine,
      emailCopy.welcome.body,
      presentReferralStatus(referralStatus).ladder.held,
    ],
    milestone_reached: [
      emailCopy.milestone.firstLine,
      presentReferralStatus(referralStatus).ladder.held,
    ],
    status_link: [emailCopy.statusLink.firstLine, emailCopy.statusLink.body],
    giveaway_entry_receipt: [
      emailCopy.receipt.firstLine,
      emailCopy.receipt.count(6, rulesVersion),
    ],
    giveaway_winner: [
      emailCopy.winner.firstLine,
      emailCopy.winner.deadline(deadline),
    ],
  };
  for (const { template, payload, verified } of cases) {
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
    assert.match(message.from, /@send\.valstara\.com/u);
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
    assert.equal(message.text.includes('/me?t='), verified, template);
    assert.equal(message.html.includes('/me?t='), verified, template);
    if (template === 'welcome') {
      const trustUrl = new URL('/legit', baseUrl).toString();
      assert.ok(message.text.includes(`${emailCopy.trust}: ${trustUrl}`));
      assert.ok(
        message.html.includes(`<a href="${trustUrl}">${emailCopy.trust}</a>`),
      );
    }
    if (!verified) {
      assert.ok(message.text.includes('/verify?token=verify-signature'));
      assert.ok(message.html.includes('/verify?token=verify-signature'));
    }
  }
});

test('E8-03 verification begins with its purpose; E11.7-04 the milestone mail states the ladder and its held condition', async () => {
  const verification = await renderers.get('verification_test')!.render({
    email: 'reader@example.test',
    payload: { token_id: 'verify-id' },
    token,
    unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
  });
  assert.equal(
    verification.text.split('\n')[0],
    'Verify your Valstara email address.',
  );
  const milestone = await renderers.get('milestone_reached')!.render({
    email: 'reader@example.test',
    payload: { status_token_id: 'status-id', tier: 1 },
    token,
    unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
  });
  assert.equal(milestone.subject, 'Your Valstara referral rewards');
  assert.ok(
    milestone.text.includes(
      'Coupon 1: 5% · 2 more confirmed referrals to 10%.',
    ),
  );
  assert.ok(
    milestone.text.includes(
      'Coupons become usable once one of your referred friends places their first order, and last 5 years after launch.',
    ),
  );
  assert.ok(
    milestone.text.includes(
      'You have early access for reaching 3 confirmed referrals.',
    ),
  );
  for (const retired of [
    /tier/iu,
    /Access-wave upgrade/u,
    /Launch discount/u,
    /Settled/u,
    /within 90 days/u,
    /Bonus entries/u,
  ])
    assert.doesNotMatch(milestone.text, retired);
});

test('E8-03 welcome and milestone use the same referral presentation as /me', async () => {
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
      [memberStatusCopy.authenticated.earlyAccess, '12 Sept 2027'],
      [memberStatusCopy.authenticated.wave, 'wave-1'],
      [memberStatusCopy.authenticated.entries, '6'],
    ],
  );
  for (const template of ['welcome', 'milestone_reached']) {
    const message = await renderers.get(template)!.render({
      email: 'reader@example.test',
      payload: { status_token_id: 'status-id', tier: 1 },
      token,
      unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
    });
    for (const field of view.fields) {
      // The early-access line says the access window in words, so the mail
      // never prints its raw name.
      if (field.key === 'accessWindow') {
        assert.ok(!message.text.includes(field.value));
        continue;
      }
      assert.ok(message.text.includes(`${field.label}: ${field.value}`));
      assert.ok(
        message.html?.includes(`<li>${field.label}: ${field.value}</li>`),
      );
    }
    for (const line of [view.ladder.line, view.earlyAccess.line]) {
      assert.ok(message.text.includes(line), `${template} ${line}`);
      assert.ok(
        message.html?.includes(`<li>${line.replaceAll("'", '&#39;')}</li>`),
        `${template} HTML ${line}`,
      );
    }
    assert.ok(message.text.includes(view.ladder.held));
    assert.ok(message.text.includes(view.referralLink));
  }
  const memberPage = readFileSync('src/pages/me.astro', 'utf8');
  assert.match(memberPage, /presentReferralStatus\(dashboardStatus, ladder\)/u);
  assert.match(memberPage, /dashboardView\.fields\.map\(\(field\) =>/u);
  assert.match(memberPage, /<dt>\{field\.label\}<\/dt>/u);
  assert.match(memberPage, /<dd[^>]*>\s*\{field\.value\}\s*<\/dd>/u);
});

test('E8-03 receipt and winner use immutable rules links and the winner deadline', async () => {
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
  assert.ok(winner.text.includes(deadline.toISOString()));
  assert.ok(winner.text.includes('/giveaway/award?'));
  assert.ok(winner.html?.includes('/giveaway/award?'));
});

test('E8-03 rendered subjects and bodies contain no forbidden copy', async () => {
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
      assert.doesNotMatch(
        copy,
        new RegExp(`\\b${term}\\b`, 'iu'),
        `${template}: ${term}`,
      );
    }
  }
});

test('E11.8-04 the friend line leads the referral link for a member-referred member, and yields to the partner line', async () => {
  const render = (status: ReferralStatus, memberReferral: boolean) =>
    createTransactionalRenderers({
      baseUrl,
      sendingDomain: 'send.valstara.com',
      data: {
        referralStatus: async () => status,
        memberReferral: async () => memberReferral,
        receiptEntries: async () => 6,
        winnerDetails: async () => ({ deadline, rulesVersion }),
      },
    })
      .get('welcome')!
      .render({
        email: 'reader@example.test',
        payload: { status_token_id: 'status-id' },
        token,
        unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
      });
  const line = emailCopy.welcome.referredByMember;
  assert.equal(
    line,
    "You joined because a friend invited you. If you'd like to do the same, here's your own link.",
  );
  const referralLine = `${emailCopy.referral}: ${referralStatus.referralLink}`;

  const friend = await render(referralStatus, true);
  const lines = friend.text.split('\n\n');
  assert.equal(lines.filter((entry) => entry === line).length, 1);
  assert.equal(lines[lines.indexOf(line) + 1], referralLine);
  assert.ok(
    friend.html?.includes(
      `<p>${line.replaceAll("'", '&#39;')}</p></td></tr><tr><td class="v-text v-link"`,
    ),
  );
  assert.ok(
    friend.html!.indexOf(line.replaceAll("'", '&#39;')) <
      friend.html!.indexOf(`<a href="${referralStatus.referralLink}">`),
  );

  const plain = await render(referralStatus, false);
  assert.equal(friend.text.replace(`${line}\n\n`, ''), plain.text);
  assert.ok(!plain.text.includes(line));

  // A partner perk wins: the partner line only, never both.
  const partnerStatus: ReferralStatus = {
    ...referralStatus,
    partnerWelcomePerk: { code: 'MAYA', discount: 15 },
  };
  const partner = await render(partnerStatus, true);
  assert.ok(!partner.text.includes(line));
  assert.ok(!partner.html?.includes(line.replaceAll("'", '&#39;')));
  assert.ok(partner.text.includes('You joined through MAYA'));
  assert.deepEqual(partner, await render(partnerStatus, false));
});
