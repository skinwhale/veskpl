import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  emailPreviewRenderers,
  previewMarketplaceUrl,
  previewRulesVersion,
  renderEmailPreviews,
} from '../scripts/design/email-previews.ts';
import { dsrCopy } from '../src/copy/dsr.ts';
import { emailCopy } from '../src/copy/email.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { partnerDashboardCopy } from '../src/copy/partner-dashboard.ts';
import { partnersCopy } from '../src/copy/partners.ts';
import {
  emailThemeFromCss,
  renderEmailDocument,
  senderAddress,
  type EmailDocument,
} from '../src/server/email/template-layout.ts';
import { transactionalDomain } from './helpers/sending-domains.ts';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(
  ({ replacement }: { replacement: string }) => replacement === 'Velskins',
).term;

const baseUrl = 'https://site.example.test';
const tokensCss = readFileSync('src/styles/tokens.css', 'utf8');
const previews = await renderEmailPreviews(baseUrl);

const preheaders: Readonly<Record<string, string>> = {
  verification_test: emailCopy.verify.preheader,
  verification_reminder: emailCopy.reminder.preheader,
  welcome: emailCopy.welcome.preheader,
  giveaway_entry_receipt: emailCopy.receipt.preheader,
  giveaway_winner: emailCopy.winner.preheader,
  dsr_export: dsrCopy.export.preheader,
  dsr_delete: dsrCopy.delete.preheader,
  partner_application_confirm: partnersCopy.email.confirm.preheader,
  partner_application_received: partnersCopy.email.received.preheader,
  partner_approved: partnersCopy.email.approved.preheader,
  partner_rejected: partnersCopy.email.rejected.preheader,
  partner_welcome: partnerDashboardCopy.welcome.preheader,
  partner_first_signup: partnersCopy.email.firstSignup.preheader,
  partner_invite: partnersCopy.email.invite.preheader,
  // E11.7-15 (audit finding E1): the digest was missing from the previews.
  partner_digest: partnersCopy.email.digest.preheader,
  weekly_campaign_update: emailCopy.weekly.preheader,
  launch_announcement: emailCopy.launch.preheader,
};

// The rules page for the fixture's own rules version, so the test does not
// restate the version format the renderer already validates.
const rulesPath = `/giveaway/rules/${previewRulesVersion}`;

// The main action each message exists for, by first-party path.
const mainActions: Readonly<Record<string, string>> = {
  verification_test: '/verify',
  verification_reminder: '/verify',
  welcome: '/me',
  giveaway_entry_receipt: rulesPath,
  giveaway_winner: '/giveaway/award',
  dsr_export: '/dsr',
  dsr_delete: '/dsr',
  partner_application_confirm: '/partners/apply',
  partner_application_received: '/partners',
  partner_approved: '/partners',
  partner_rejected: '/me',
  partner_welcome: '/partners/dashboard',
  partner_first_signup: '/partners/dashboard',
  partner_invite: '/partners/apply',
  partner_digest: '/partners/dashboard',
  weekly_campaign_update: '/me',
  launch_announcement: new URL(previewMarketplaceUrl()).pathname,
};

const firstPartyPaths = new Set([
  '/',
  '/verify',
  '/me',
  '/privacy',
  '/unsubscribe',
  '/dsr',
  '/giveaway/award',
  '/partners',
  '/partners/apply',
  '/partners/dashboard',
  rulesPath,
]);

function html(message: { readonly html?: string }): string {
  assert.ok(message.html, 'every template has an HTML part');
  return message.html;
}

function decode(value: string): string {
  return value.replaceAll('&amp;', '&');
}

function hrefs(markup: string): string[] {
  return [...markup.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gu)].map((match) =>
    decode(match[1]),
  );
}

function hexColours(source: string): string[] {
  return [...source.matchAll(/#[0-9a-f]{3,8}\b/giu)].map((match) =>
    match[0].toLowerCase(),
  );
}

function px(value: string): number {
  const match = /^(\d+)px$/u.exec(value.trim());
  assert.ok(match, `${value} is a px length`);
  return Number(match[1]);
}

function declaration(styleText: string, property: string): string {
  const match = new RegExp(`(?:^|;)${property}:([^;]+)`, 'u').exec(styleText);
  assert.ok(match, `${property} in ${styleText}`);
  return match[1];
}

// Independent of the layout's parser: the colour values and font family
// names that appear anywhere in tokens.css.
function tokenColours(css: string): Set<string> {
  return new Set(hexColours(css));
}

function tokenFamilies(css: string): Set<string> {
  const families = new Set<string>();
  for (const [, stack] of css.matchAll(/--font-(?:body|mono):([^;]+);/gu))
    for (const family of stack.split(','))
      families.add(family.trim().replaceAll(/^'|'$/gu, ''));
  for (const [, name] of css.matchAll(/local\('([^']+)'\)/gu))
    families.add(name);
  return families;
}

function inlinedFamilies(markup: string): string[] {
  return [...markup.matchAll(/font-family:([^;"}]+)/gu)].flatMap(([, stack]) =>
    stack
      .replace(/\s*!important\s*$/u, '')
      .split(',')
      .map((family) => family.trim().replaceAll(/^'|'$/gu, '')),
  );
}

const document: EmailDocument = {
  subject: 'Fixture subject',
  preheader: 'Fixture preheader.',
  paragraphs: ['Fixture first line.', 'A <b>marked</b> & "quoted" line.'],
  facts: ['Confirmed referrals: 3'],
  links: [
    { label: 'Main action', url: `${baseUrl}/me?t=a&b=c` },
    { label: 'Secondary', url: `${baseUrl}/privacy` },
  ],
};

// E5-17: fixture company details, not the shipped ones, so a footer that
// ignored the passed details would fail.
const fixtureCompany = {
  name: 'Fixture Trading Limited',
  address: 'Fixture Street, Fixture District',
} as const;
const fixtureCompanyLine =
  'Fixture Trading Limited, Fixture Street, Fixture District';
const noCompany = { name: null, address: null } as const;

function renderFixture(
  css: string,
  supportEmail?: string | null,
  company?: { readonly name: string | null; readonly address: string | null },
) {
  return renderEmailDocument({
    from: senderAddress(transactionalDomain),
    to: 'reader@example.test',
    document,
    unsubscribePageUrl: `${baseUrl}/unsubscribe?t=unsubscribe-signature`,
    theme: emailThemeFromCss(css),
    supportEmail,
    company,
  });
}

// E7-01: the footer's support address is the contact.email setting.
const fixtureSupportEmail = 'support@example.test';

function footerOf(markup: string): string {
  const footer = /<td class="v-muted"[^>]*>([\s\S]*?)<\/td>/u.exec(markup);
  assert.ok(footer);
  return footer[1];
}

test('previews cover every template the dispatcher registers', () => {
  const dispatch = readFileSync('src/server/email/resend-dispatch.ts', 'utf8');
  assert.match(dispatch, /\.\.\.dsrRenderers\(/u);
  assert.match(dispatch, /\.\.\.partnerApplicationRenderers\(/u);
  assert.match(dispatch, /\.\.\.createTransactionalRenderers\(/u);
  assert.match(dispatch, /'weekly_campaign_update',\s*createWeeklyTemplate\(/u);
  assert.match(dispatch, /partnerInviteTemplate,\s*partnerInviteRenderer\(/u);
  assert.deepEqual(
    [...emailPreviewRenderers(baseUrl).keys()].sort(),
    Object.keys(preheaders).sort(),
  );
  assert.equal(previews.length, Object.keys(preheaders).length);
});

test('every template has no var(, no image and no remote URL beyond its first-party links', () => {
  for (const { template, message } of previews) {
    const markup = html(message);
    assert.ok(!markup.includes('var('), `${template}: var(`);
    assert.doesNotMatch(
      markup,
      /<(?:img|picture|svg|link|script|iframe|object|embed|video|audio|form|base)\b/iu,
      `${template}: embedded or remote element`,
    );
    assert.doesNotMatch(
      markup,
      /\b(?:src|srcset|background|poster|action|data)\s*=|url\(|@import/iu,
      `${template}: resource reference`,
    );
    // E7-04 (item 6): the launch button alone may open the exact
    // configured marketplace address, once, as its v-button link.
    const offSite =
      template === 'launch_announcement' ? previewMarketplaceUrl() : null;
    if (offSite !== null) {
      assert.notEqual(new URL(offSite).origin, baseUrl, template);
      assert.equal(markup.split(offSite).length, 2, `${template}: once`);
      assert.equal(
        decode(
          /<td class="v-button"[^>]*><a href="([^"]+)"/u.exec(markup)?.[1] ??
            '',
        ),
        offSite,
        `${template}: the marketplace link is the button`,
      );
    }
    for (const [url] of markup.matchAll(/[a-z][\w+.-]*:\/\/[^\s"'<>)]+/giu)) {
      if (offSite !== null && decode(url) === offSite) continue;
      assert.equal(new URL(decode(url)).origin, baseUrl, `${template}: ${url}`);
    }
    assert.doesNotMatch(markup, /=\s*"\/\//u, `${template}: protocol-relative`);
    const links = hrefs(markup);
    assert.ok(links.length >= 2, template);
    for (const link of links) {
      if (offSite !== null && link === offSite) continue;
      const url = new URL(link);
      assert.equal(url.origin, baseUrl, `${template}: ${link}`);
      // A wrapped or rewritten link would leave this closed set of routes.
      assert.ok(firstPartyPaths.has(url.pathname), `${template}: ${link}`);
    }
  }
});

test('every inlined colour and font in every template traces to tokens.css', () => {
  const colours = tokenColours(tokensCss);
  const families = tokenFamilies(tokensCss);
  for (const { template, message } of previews) {
    const markup = html(message);
    assert.doesNotMatch(markup, /\b(?:rgba?|hsla?)\(/u, template);
    const used = hexColours(markup);
    assert.ok(used.length > 0, template);
    for (const colour of used)
      assert.ok(colours.has(colour), `${template}: ${colour}`);
    // No named colour slips past the hex trace.
    for (const [, property, value] of markup.matchAll(
      /(?:^|[;{"])\s*(color|background-color|border-color|border)\s*:\s*([^;"}]+)/gu,
    ))
      assert.match(value, /#[0-9a-f]{3,8}\b/iu, `${template}: ${property}`);
    for (const [, value] of markup.matchAll(/bgcolor="([^"]+)"/gu))
      assert.ok(colours.has(value.toLowerCase()), `${template}: ${value}`);
    const fonts = inlinedFamilies(markup);
    assert.ok(fonts.length > 0, template);
    for (const family of fonts)
      assert.ok(families.has(family), `${template}: font ${family}`);
  }
});

test('changing a token fixture changes the inlined colours, fonts and sizes', () => {
  const real = tokenColours(tokensCss);
  let next = 0x100000;
  const replacements = new Map<string, string>();
  const fixtureCss = tokensCss
    .replaceAll(/#[0-9a-f]{3,8}\b/giu, (colour) => {
      const key = colour.toLowerCase();
      let replacement = replacements.get(key);
      if (replacement === undefined) {
        do {
          replacement = `#${(next += 0x010101).toString(16).padStart(6, '0')}`;
        } while (real.has(replacement));
        replacements.set(key, replacement);
      }
      return replacement;
    })
    .replaceAll('IBM Plex Sans', 'Fixture Sans')
    .replaceAll('IBM Plex Mono', 'Fixture Mono')
    .replaceAll("local('Arial')", "local('Fixture Local Sans')")
    .replaceAll("local('Courier New')", "local('Fixture Local Mono')")
    .replace('--step-2: 1rem;', '--step-2: 1.125rem;')
    .replace('--tap-min: 2.75rem;', '--tap-min: 3rem;');
  assert.notEqual(fixtureCss, tokensCss);
  const fixtureColours = new Set(replacements.values());

  const baseline = html(renderFixture(tokensCss));
  const changed = html(renderFixture(fixtureCss));
  assert.notEqual(changed, baseline);

  const used = hexColours(changed);
  assert.ok(used.length > 0);
  for (const colour of used) {
    assert.ok(fixtureColours.has(colour), `fixture colour ${colour}`);
    assert.ok(!real.has(colour), `real colour ${colour} survived`);
  }
  // Coral follows its token in the bgcolor attribute and the inline style.
  assert.ok(changed.includes(`bgcolor="${replacements.get('#9b1b30')}"`));
  assert.match(
    changed,
    new RegExp(
      `class="v-button"[^>]*style="[^"]*background-color:${replacements.get('#9b1b30')}`,
      'u',
    ),
  );

  const fonts = new Set(inlinedFamilies(changed));
  for (const family of [
    'Fixture Sans',
    'Fixture Mono',
    'Fixture Local Sans',
    'Fixture Local Mono',
  ])
    assert.ok(fonts.has(family), family);
  for (const family of [
    'IBM Plex Sans',
    'IBM Plex Mono',
    'Arial',
    'Courier New',
  ])
    assert.ok(!fonts.has(family), `real font ${family} survived`);

  assert.match(baseline, /font-size:16px;line-height:24px/u);
  assert.match(changed, /font-size:18px;line-height:24px/u);
  assert.match(changed, /height="48"/u);
});

test('the layout resolves var() references and rejects missing or unsafe tokens', () => {
  const aliased = html(
    renderFixture(
      tokensCss.replace('--space-3: 1.5rem;', '--space-3: var(--space-4);'),
    ),
  );
  assert.match(aliased, /display:block;padding:10px 32px/u);
  assert.throws(
    () => emailThemeFromCss(tokensCss.replace(/--crimson-600: #9b1b30;/u, '')),
    /email_design_token_missing/u,
  );
  assert.throws(
    () =>
      emailThemeFromCss(
        tokensCss.replace(
          '--bone-50: #f3eee7;',
          '--bone-50: #f3eee7" onload="x;',
        ),
      ),
    /email_design_token_invalid/u,
  );
  assert.throws(
    () => emailThemeFromCss(tokensCss.replace(':root {', '.x {')),
    /email_design_tokens_missing/u,
  );
});

test('every template carries its hidden preheader from the copy layer', () => {
  for (const { template, message } of previews) {
    const markup = html(message);
    const preheader = preheaders[template];
    assert.ok(preheader, template);
    const hidden = /<body\b[^>]*><div style="([^"]+)">([^<]*)<\/div>/u.exec(
      markup,
    );
    assert.ok(hidden, `${template}: preheader is the body's first element`);
    assert.ok(hidden[2].startsWith(preheader), template);
    assert.match(hidden[1], /(?:^|;)display:none(?:;|$)/u, template);
    assert.match(hidden[1], /(?:^|;)mso-hide:all(?:;|$)/u, template);
    assert.match(hidden[1], /(?:^|;)max-height:0px(?:;|$)/u, template);
    assert.equal(markup.split(preheader).length, 2, `${template}: once`);
    // The plain text still opens with the message's own first line.
    assert.ok(!message.text.includes(preheader), template);
  }
  assert.equal(
    previews
      .find(({ template }) => template === 'verification_test')
      ?.message.text.split('\n')[0],
    emailCopy.verify.firstLine,
  );
  // E11.7-05 added the partner application's two emails, and E11.7-06 the
  // "approved" and "rejected" emails. E11.7-11 adds the partner welcome. E11.7-12 adds the first-signup email and
  // the auto-invite. E11.7-15 adds E11.7-13's digest, which the previews
  // had left out. E7-04 adds the launch announcement.
  assert.equal(new Set(Object.values(preheaders)).size, 17);
});

test('the layout is at most 600px wide and its one button is at least 44px tall', () => {
  const theme = emailThemeFromCss(tokensCss);
  for (const { template, message } of previews) {
    const markup = html(message);
    assert.match(
      markup,
      /<table role="presentation" width="600"[^>]*style="width:100%;max-width:600px"/u,
      template,
    );
    for (const [, width] of markup.matchAll(/\bwidth="(\d+)"/gu))
      assert.ok(Number(width) <= 600, `${template}: width ${width}`);
    for (const [, width] of markup.matchAll(
      /(?:^|[;{"])\s*(?:min-|max-)?width:\s*(\d+)px/gu,
    ))
      assert.ok(Number(width) <= 600, `${template}: width ${width}px`);

    const buttons = [
      ...markup.matchAll(
        /<td class="v-button"[^>]*height="(\d+)"[^>]*bgcolor="([^"]+)"[^>]*style="([^"]+)"><a href="([^"]+)" style="([^"]+)">([^<]+)<\/a><\/td>/gu,
      ),
    ];
    assert.equal(buttons.length, 1, `${template}: one primary button`);
    const [, height, background, cellStyle, href, anchorStyle] = buttons[0];
    assert.ok(Number(height) >= 44, `${template}: cell height ${height}`);
    assert.ok(px(declaration(cellStyle, 'height')) >= 44, template);
    assert.equal(background, theme.palette.coral, template);
    const [paddingBlock] = declaration(anchorStyle, 'padding').split(' ');
    const anchorHeight =
      2 * px(paddingBlock) + px(declaration(anchorStyle, 'line-height'));
    assert.ok(anchorHeight >= 44, `${template}: anchor height ${anchorHeight}`);
    assert.equal(declaration(anchorStyle, 'display'), 'block', template);
    const main = mainActions[template];
    assert.ok(main, template);
    assert.equal(new URL(decode(href)).pathname, main, template);
    assert.equal(markup.split('class="v-button"').length, 2, template);
  }
});

// E11.5-12 (founder decision 2026-11-13, finding E1): every link in every
// template, not only the button, is a 44px tap target. The button's anchor
// is padded inline; every other link sits in a cell or line whose class the
// head's style block pads around its one line of text.
test('every link in every template is at least 44px tall', () => {
  const theme = emailThemeFromCss(tokensCss);
  for (const { template, message } of previews) {
    const markup = html(message);
    const head = /<style>([\s\S]*?)<\/style>/u.exec(markup)?.[1] ?? '';
    const tapRule = (name: string, leading: number): void => {
      const rule = new RegExp(
        `\\.${name} a\\{display:block;padding:(\\d+)px 0\\}`,
        'u',
      ).exec(head);
      assert.ok(rule, `${template}: .${name} has no tap rule`);
      const height = 2 * Number(rule[1]) + leading;
      assert.ok(height >= 44, `${template}: .${name} links are ${height}px`);
    };
    tapRule('v-link', theme.px.bodyLeading);
    tapRule('v-link-small', theme.px.labelLeading);
    const anchors = [...markup.matchAll(/<a href="[^"]*"[^>]*>/gu)];
    for (const found of anchors) {
      const before = markup.slice(0, found.index);
      const opener = /<(td|div)( class="([^"]*)")?[^>]*>$/u.exec(before);
      const classes = opener?.[3]?.split(' ') ?? [];
      assert.ok(
        classes.includes('v-button') ||
          classes.includes('v-link') ||
          classes.includes('v-link-small'),
        `${template}: ${found[0]} is not a tap target`,
      );
    }
    assert.ok(anchors.length >= 2, `${template}: the button and the footer`);
  }
});

test('the footer carries the support address only while contact.email is set, the company line from the settings and the unsubscribe link, and plain text keeps every link', () => {
  const contactEmail = getCampaignSettings().contact.email;
  const { company } = getCampaignSettings();
  // E5-17 (named rewrite): the legal-entity line is there, in both parts,
  // built from company.name and company.address; the registration number
  // never shows.
  const line = `${company.name}, ${company.address}`;
  assert.equal(emailCopy.companyLine(company), line);
  assert.equal('footer' in emailCopy, false);
  for (const { template, message } of previews) {
    const markup = html(message);
    const footer = /<td class="v-muted"[^>]*>([\s\S]*?)<\/td>/u.exec(markup);
    assert.ok(footer, template);
    assert.match(
      footer[1],
      new RegExp(
        `<div style="[^"]+">${line}</div><div class="v-link-small"><a href="${baseUrl}/unsubscribe\\?t=unsubscribe-signature">${emailCopy.unsubscribe}</a>`,
        'u',
      ),
      `${template}: the company line above the unsubscribe link`,
    );
    const text = message.text.split('\n\n');
    assert.equal(text.at(-2), line, `${template}: plain-text company line`);
    for (const part of [markup, message.text]) {
      assert.ok(
        !part.includes(company.registrationNumber!),
        `${template}: no registration number`,
      );
    }
    if (contactEmail === null) {
      assert.ok(
        footer[1].startsWith(`<div style="`) &&
          footer[1].split('<div').length - 1 === 2,
        `${template}: no support address`,
      );
    } else {
      assert.ok(footer[1].includes(contactEmail), template);
      assert.equal(text.at(-3), contactEmail, template);
    }
    assert.ok(markup.includes(`>${emailCopy.wordmark}</td>`), template);
    // Every link in the HTML, the button included, is in the plain text.
    for (const link of hrefs(markup))
      assert.ok(message.text.includes(link), `${template}: ${link}`);
  }

  const unsubscribeLine = `${emailCopy.unsubscribe}: ${baseUrl}/unsubscribe?t=unsubscribe-signature`;
  const set = renderFixture(tokensCss, fixtureSupportEmail, fixtureCompany);
  const setFooter = footerOf(html(set));
  assert.match(
    setFooter,
    /^<div style="[^"]+">support@example\.test<\/div><div style="[^"]+">Fixture Trading Limited, Fixture Street, Fixture District<\/div><div class="v-link-small">/u,
  );
  assert.equal(setFooter.split('<div').length - 1, 3);
  assert.deepEqual(set.text.split('\n\n').slice(-3), [
    fixtureSupportEmail,
    fixtureCompanyLine,
    unsubscribeLine,
  ]);
  assert.ok(!html(set).includes(company.name!), 'the passed details win');

  // The name alone while the address is empty.
  const nameOnly = renderFixture(tokensCss, null, {
    name: fixtureCompany.name,
    address: null,
  });
  assert.match(
    footerOf(html(nameOnly)),
    /^<div style="[^"]+">Fixture Trading Limited<\/div><div class="v-link-small">/u,
  );
  assert.deepEqual(nameOnly.text.split('\n\n').slice(-2), [
    fixtureCompany.name,
    unsubscribeLine,
  ]);

  // Both settings empty: no support address and no company line.
  const empty = renderFixture(tokensCss, null, noCompany);
  const emptyFooter = footerOf(html(empty));
  assert.ok(emptyFooter.startsWith('<div class="v-link-small">'));
  assert.equal(emptyFooter.split('<div').length - 1, 1);
  assert.ok(!html(empty).includes(fixtureSupportEmail));
  assert.ok(!html(empty).includes(fixtureCompany.name));
  assert.deepEqual(empty.text.split('\n\n').slice(-2), [
    `Secondary: ${baseUrl}/privacy`,
    unsubscribeLine,
  ]);

  // Without passed details the footer reads the settings.
  const shipped = renderFixture(tokensCss, null);
  assert.ok(footerOf(html(shipped)).includes(`>${line}</div>`));
  assert.equal(shipped.text.split('\n\n').at(-2), line);
});

test('E7-01 the rendered layout and the chrome of every template carry no retired brand name', () => {
  const legacy = new RegExp(legacyName, 'iu');
  for (const supportEmail of [fixtureSupportEmail, null]) {
    const message = renderFixture(tokensCss, supportEmail, fixtureCompany);
    assert.doesNotMatch(message.from, legacy);
    assert.doesNotMatch(html(message), legacy);
    assert.doesNotMatch(message.text, legacy);
  }
  // Template body copy owned by E7-02, E7-03, E4-07 and E4-09 is not the
  // layout's; the From line, the wordmark and the footer are.
  for (const { template, message } of previews) {
    const markup = html(message);
    assert.doesNotMatch(message.from, legacy, template);
    assert.ok(markup.includes(`>${emailCopy.wordmark}</td>`), template);
    assert.doesNotMatch(emailCopy.wordmark, legacy);
    assert.doesNotMatch(footerOf(markup), legacy, template);
    assert.doesNotMatch(
      message.text.split('\n\n').at(-1) ?? '',
      legacy,
      template,
    );
  }
});

test('the layout reads the one token palette and declares itself dark only', () => {
  const theme = emailThemeFromCss(tokensCss);
  assert.equal('light' in theme, false);
  assert.equal('dark' in theme, false);
  assert.equal(theme.palette.paper, '#121012');
  const foregroundLuminance = (hex: string): number => {
    const channels = [1, 3, 5].map((offset) => {
      const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const [lighter, darker] = [
    foregroundLuminance(theme.palette.midnight),
    foregroundLuminance(theme.palette.coral),
  ].sort((first, second) => second - first);
  assert.ok((lighter + 0.05) / (darker + 0.05) >= 4.5);
  const inlineButton =
    /class="v-button"[^>]*>[\s\S]*?<a\b[^>]*style="([^"]+)"/u.exec(
      html(renderFixture(tokensCss)),
    );
  assert.ok(inlineButton);
  assert.ok(
    inlineButton[1].split(';').includes(`color:${theme.palette.midnight}`),
  );

  for (const { template, message } of previews) {
    const markup = html(message);
    assert.match(markup, /<meta name="color-scheme" content="dark">/u);
    assert.match(
      markup,
      /<meta name="supported-color-schemes" content="dark">/u,
    );
    assert.doesNotMatch(markup, /prefers-color-scheme/u, template);
    assert.ok(
      markup.includes(
        `<body class="v-page" style="margin:0px;padding:0px;background-color:${theme.palette.paper}">`,
      ),
      template,
    );
  }
});

test('the layout escapes copy and keeps paragraphs, facts and links in reading order', () => {
  const message = renderFixture(tokensCss, fixtureSupportEmail, fixtureCompany);
  const markup = html(message);
  assert.ok(
    markup.includes(
      '<p>A &lt;b&gt;marked&lt;/b&gt; &amp; &quot;quoted&quot; line.</p>',
    ),
  );
  assert.ok(markup.includes(`href="${baseUrl}/me?t=a&amp;b=c"`));
  const order = [
    '<p>Fixture first line.</p>',
    '<li>Confirmed referrals: 3</li>',
    '>Main action</a>',
    '>Secondary</a>',
    `>${fixtureSupportEmail}</div>`,
    `>${fixtureCompanyLine}</div>`,
    `>${emailCopy.unsubscribe}</a>`,
  ].map((marker) => markup.indexOf(marker));
  assert.ok(order.every((index) => index > 0));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.equal(message.text.split('\n\n')[0], 'Fixture first line.');
  assert.ok(
    message.text.endsWith(
      `${emailCopy.unsubscribe}: ${baseUrl}/unsubscribe?t=unsubscribe-signature`,
    ),
  );
});
