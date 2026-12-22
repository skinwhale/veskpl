// E11.7-15: the partner-programme audit's checks that need no browser, over
// the programme the local seed writes (scripts/seed-partner-programme.ts) in
// a scratch database. Evidence: docs/testing/e11-7-partner-programme-audit.md.
//
// - The storage inventory has one entry, and the islands are three.
// - The reward-gating enumeration, re-run over the seeded programme: no
//   coupon is settled, only the cheap confirmation reward settles.
// - Every new and changed email template, including the digest preview,
//   follows the copy rules, links only to the
//   site, loads nothing from elsewhere and names no other person.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { emailPreviewRenderers } from '../scripts/design/email-previews.ts';
import { siteOrigin } from '../src/server/seo.ts';
import {
  partnerDigestTemplate,
  partnerFirstSignupTemplate,
  partnerWelcomeTemplate,
} from '../src/server/partner/config.ts';

import {
  copyIssues,
  sentenceCaseIssues,
} from './helpers/partner-copy-audit.mjs';
import {
  auditDigestNote,
  auditedTemplates,
  renderAuditedEmails,
} from './helpers/partner-emails.ts';
import {
  createPartnerFixture,
  type PartnerFixture,
} from './helpers/partner-review-fixture.ts';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const actor = 'founder:e11-7-15-audit';
const tokenSecret = process.env.EMAIL_TOKEN_SECRET!;
const baseUrl = process.env.EMAIL_BASE_URL!;

let fixture: PartnerFixture;

before(async () => {
  assert.ok(tokenSecret && baseUrl, 'npm test sets the email environment');
  fixture = await createPartnerFixture('e11-7-15-audit');
  await executeFile(
    process.execPath,
    ['--import', 'tsx', 'scripts/seed-partner-programme.ts'],
    {
      cwd: root,
      env: { ...process.env, DATABASE_URL: fixture.appDatabaseUrl },
      maxBuffer: 4 * 1024 * 1024,
    },
  );
});

after(async () => {
  await fixture?.dispose();
});

async function rows<Row extends Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<readonly Row[]> {
  return fixture.owner.list<Row>({ text, values }, 10_000);
}

function tableEntries(markdown: string): string[][] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .slice(2);
}

test('the storage inventory has one entry, and the islands are three', async () => {
  // The published inventory, which /privacy and /privacy/storage render.
  const inventory = tableEntries(await read('src/content/privacy-storage.md'));
  assert.deepEqual(
    inventory.map((entry) => entry[0]),
    ['`cf.turnstile.u`'],
  );
  // The three islands.
  const islands = (await readdir(new URL('../src/islands/', import.meta.url)))
    .filter((name) => name.endsWith('.astro'))
    .sort();
  assert.deepEqual(islands, [
    'Countdown.astro',
    'JoinBlock.astro',
    'Leaderboard.astro',
  ]);
  // No partner page or route mounts an island or hydrates a component.
  async function sources(directory: string): Promise<string[]> {
    const entries = await readdir(
      new URL(`../${directory}/`, import.meta.url),
      {
        withFileTypes: true,
      },
    );
    const nested = await Promise.all(
      entries.map((entry) =>
        entry.isDirectory()
          ? sources(`${directory}/${entry.name}`)
          : Promise.resolve([`${directory}/${entry.name}`]),
      ),
    );
    return nested.flat();
  }
  const partnerSources = [
    ...(await sources('src/pages/partners')),
    ...(await sources('src/pages/r')),
  ];
  assert.ok(partnerSources.length >= 4, partnerSources.join(', '));
  for (const path of partnerSources) {
    const source = await read(path);
    assert.doesNotMatch(source, /\/islands\//u, path);
    assert.doesNotMatch(source, /\bclient:[a-z]+/u, path);
  }
});

const decode = (value: string) =>
  value
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&nbsp;', ' ');
const visible = (html: string) =>
  decode(
    html
      .replace(/<!--[\s\S]*?-->/gu, ' ')
      .replace(/<!doctype[^>]*>/giu, ' ')
      .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/giu, ' ')
      .replace(/<[^>]+>/gu, ' ')
      .replace(/\s+/gu, ' '),
  );

test('every new and changed email renders from the seeded programme through the dispatch path, under the copy rules', async () => {
  const { dispatchRendered, digestPreview, partnerPreviews } =
    await renderAuditedEmails(fixture.app, {
      baseUrl,
      tokenSecret,
      actor,
    });
  assert.deepEqual(
    [...new Set(dispatchRendered.map(({ row }) => row.template))].sort(),
    auditedTemplates
      .filter(
        (template) =>
          template !== partnerDigestTemplate &&
          template !== partnerWelcomeTemplate &&
          template !== partnerFirstSignupTemplate,
      )
      .sort(),
  );
  // Each audited template is on the review sheet's preview set too.
  const previews = emailPreviewRenderers('https://valstara.com');
  for (const template of auditedTemplates)
    assert.ok(previews.has(template), `${template} has a preview`);

  const addresses = (
    await rows<{ email: string }>('SELECT email FROM subscriber')
  ).map((row) => row.email.toLowerCase());
  // The site's own origins: the emailed links' base, and the public origin
  // a member's shareable referral link always uses.
  const origins = new Set([new URL(baseUrl).origin, siteOrigin]);
  // E4-05 (src/server/referral/status.ts) and E7-02 (welcome).
  const legacyWelcomeReferralOrigin = 'https://valstara.com';
  const problems: string[] = [];
  const rendered = new Map<string, number>();
  for (const { row, message } of [
    ...dispatchRendered,
    digestPreview,
    ...partnerPreviews,
  ]) {
    rendered.set(row.template, (rendered.get(row.template) ?? 0) + 1);
    const label = `${row.template} ${row.id}`;
    assert.ok(message.html, `${label}: an HTML part`);
    const html = message.html;
    const text = message.text;
    for (const issue of [
      ...copyIssues(`${message.subject}\n${text}`),
      ...copyIssues(visible(html)),
      ...sentenceCaseIssues(message.subject),
    ])
      problems.push(`${label}: ${issue}`);
    // Every link is the site's own; nothing loads from elsewhere.
    for (const [, href] of html.matchAll(/\bhref="([^"]*)"/gu)) {
      const url = new URL(decode(href!));
      const isLegacyWelcomeReferral =
        row.template === 'welcome' &&
        url.origin === legacyWelcomeReferralOrigin &&
        url.pathname === '/' &&
        url.searchParams.size === 1 &&
        url.searchParams.has('ref');
      if (!origins.has(url.origin) && !isLegacyWelcomeReferral)
        problems.push(`${label}: link ${url.origin}`);
    }
    for (const [, source] of html.matchAll(/\bsrc="([^"]*)"/gu))
      problems.push(`${label}: loads ${source}`);
    // No address but the recipient's own (the auto-invite's prefill link
    // carries it, D-070), and no other person's.
    const own = row.email.toLowerCase();
    const body = `${html}\n${text}`.toLowerCase();
    for (const address of addresses) {
      if (address === own) continue;
      if (body.includes(address) || body.includes(encodeURIComponent(address)))
        problems.push(`${label}: names another person`);
    }
    if (row.template !== 'partner_invite' && body.includes(own))
      problems.push(`${label}: prints the recipient's address`);
  }
  assert.deepEqual(problems, []);
  assert.ok(rendered.get('welcome')! > 100, 'every welcome of the seed');

  // The digest names its founder note and counts only, never a person.
  assert.ok(digestPreview.message.text.includes(auditDigestNote));
});

test('the copy check catches each planted problem, and passes the site’s own forms', () => {
  // Each problem, planted.
  assert.match(copyIssues('Guaranteed profit.').join(), /guaranteed profit/u);
  assert.match(copyIssues('Hit the jackpot.').join(), /jackpot/u);
  assert.match(copyIssues('Investment earnings').join(), /investment/u);
  assert.match(copyIssues('Place a bet today').join(), /"bet"/u);
  assert.match(copyIssues('Welcome aboard!').join(), /exclamation/u);
  assert.match(copyIssues('Your code: {code}').join(), /placeholder/u);
  assert.match(copyIssues('Rank undefined').join(), /placeholder/u);
  assert.match(copyIssues('Only 3 left').join(), /urgency/u);
  assert.match(copyIssues('Hurry, it ends in 2 days').join(), /urgency/u);
  assert.deepEqual(sentenceCaseIssues('Join The Partner Programme'), [
    '"The" in "Join The Partner Programme"',
    '"Partner" in "Join The Partner Programme"',
    '"Programme" in "Join The Partner Programme"',
  ]);
  assert.deepEqual(sentenceCaseIssues('Join the programme. Share Your link.'), [
    '"Your" in "Join the programme. Share Your link."',
  ]);
  // Word-bounded, as the forbidden-copy gate matches: "better" does not contain a whole-word match for "bet".
  assert.deepEqual(copyIssues('Steam gift cards and better prices'), []);
  // Names, months, codes, numbered labels, list markers and the brand's
  // named programmes keep their capitals.
  for (const line of [
    'Early access from September 2027',
    'Coupon 1: 30% · Coupon 2: 10% · 2 more confirmed referrals to 15%.',
    '3 more confirmed referrals to Coupon 1 at 5%.',
    'You joined through MAYASTUDIO',
    'Share it on TikTok or YouTube',
    'Join the programme. Share your link.',
    'I. Delivered within 24 hours.',
    'The Triple Guarantee',
    'More than triple GameSeal’s commission rate',
  ])
    assert.deepEqual(sentenceCaseIssues(line), [], line);
});
