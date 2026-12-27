// E11.7-05: /partners and /partners/apply served by the built app. Asserts
// the programme page's terms and positioning line, the form's controls
// against the field schema, the refused-code round trip as a plain HTML form
// POST with no JavaScript (values kept, alternatives shown), the accepted
// answer, the emailed link's confirmation, and flag off. E11.9-15 adds the
// redesign's geometry and style at rest at 390, 768, 1024 and 1440 in both
// themes.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { testPool } from './helpers/pg-pool.ts';
import { startBrowserServer } from '../scripts/design/full-contact-sheet.mjs';
import {
  atRestContext,
  designThemes,
  settlePage,
} from '../scripts/design/layout-checks.mjs';
import { landingCopy } from '../src/copy/landing.ts';
import { partnersCopy } from '../src/copy/partners.ts';
import { partnerProgrammeContent } from '../src/server/partner/programme-content.ts';
import { partnerApplicationFieldNames } from '../src/server/partner/fields.ts';
import { createPool } from '../src/server/db/pool.ts';
import { displayNameDisclosureVersion } from '../src/server/partner/config.ts';
import { partnerIntakeJob } from '../src/server/partner/intake-job.ts';
import { createPartnerLeaderboardJob } from '../src/server/partner/leaderboard.ts';
import {
  deriveEmailToken,
  hashEmailToken,
} from '../src/server/verification/token-derivation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { startAppServer } from './helpers/listen-port.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

// Turnstile's siteverify, stubbed inside the app process: every non-empty
// token passes, so no request leaves the machine.
const siteverifyStub = `data:text/javascript,${encodeURIComponent(`
  // Exit normally on teardown so V8 records coverage for the built routes.
  process.once('SIGTERM', () => process.exit(0));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
      const body = new URLSearchParams(String(init?.body ?? ''));
      return (body.get('response') ?? '') === ''
        ? Response.json({ success: false, 'error-codes': ['missing-input-response'] })
        : Response.json({ success: true });
    }
    return realFetch(input, init);
  };
`)}`;

const decode = (value) =>
  value
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
const visibleText = (html) =>
  decode(
    html
      .replace(/<(style|script)\b[\s\S]*?<\/\1>/gu, ' ')
      .replace(/<[^>]+>/gu, ' ')
      .replace(/\s+/gu, ' '),
  );

// Every partner owner and referred friend is a verified Steam member (items
// 82, 114 and 125): the Steam create-if-absent member, the e-mail step and
// the verification completion service, before its partner, dashboard and
// referral rows are written.
async function verifiedMember(pool, now, email) {
  const member = await submitMemberEmail(
    pool,
    now,
    email === undefined ? {} : { email },
  );
  await verifyFixtureMember(pool, now, member.token);
  return member;
}

let admin;
let database;
let name;
let appUrl;
let app;

async function startApp(cwd = root) {
  return startAppServer({
    label: 'Partner pages',
    readyPath: '/privacy',
    cwd,
    nodeArguments: ['--import', siteverifyStub],
    env: () => ({
      ADMIN_CREDENTIAL: 'partner-pages-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: appUrl,
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'partner-pages-prefix-pepper',
      P1_ALERT_WEBHOOK_URL: 'http://127.0.0.1:9/alert',
      P1_ALERT_WEBHOOK_TOKEN: 'partner-pages-alert-token',
      REFERRAL_SIGNING_SECRET: 'partner-pages-referral-secret',
      RESEND_API_KEY: 'partner-pages-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'partner-pages-turnstile-secret',
    }),
  });
}

before(async () => {
  await ensureAppBuild();
  name = 'velskins_partner_pages_' + randomUUID().replaceAll('-', '');
  const adminUrl = new URL(databaseUrl);
  const fixtureUrl = new URL(adminUrl);
  fixtureUrl.pathname = '/' + name;
  const application = new URL(fixtureUrl);
  application.username = 'velskins_app';
  application.password = appPassword;
  appUrl = application.toString();
  admin = testPool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  database = testPool({ connectionString: fixtureUrl.toString() });
  await executeFile(
    'npx',
    ['tsx', 'src/server/db/run-migrations.ts', 'e11-7-05-pages-test'],
    {
      cwd: root,
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: fixtureUrl.toString(),
        VELSKINS_APP_DB_PASSWORD: appPassword,
      },
    },
  );
  await database.query(
    "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('partners.enabled', true, 'partner-pages-test')",
  );
  app = await startApp();
});

after(async () => {
  await app?.stop();
  await database?.end();
  if (admin !== undefined) {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    await admin.query('DROP DATABASE "' + name + '"');
    await admin.end();
  }
});

const origin = () => 'http://127.0.0.1:' + app.port;
const get = (path, session) =>
  globalThis.fetch(origin() + path, {
    headers: session === undefined ? {} : { Cookie: session.cookie },
  });
// A plain HTML form submission, as a browser with JavaScript off sends it.
// The addresses are at a domain with a published MX record, as the signup
// rendered tests use, because the app runs the real domain screen.
const post = (path, fields, session) =>
  globalThis.fetch(origin() + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: origin(),
      ...(session === undefined ? {} : { Cookie: session.cookie }),
    },
    body: new globalThis.URLSearchParams(fields),
  });

async function drainIntake(clock = () => new Date()) {
  const pool = createPool(appUrl);
  try {
    await partnerIntakeJob(pool, clock, async () =>
      assert.fail('intake exhausted retries'),
    ).run();
  } finally {
    await pool.close();
  }
}

function applicationFields(overrides = {}) {
  const fields = [
    ['turnstile_token', 'turnstile-ok'],
    ['handle_tiktok', '@rendered-maya'],
    ['handle_discord', '@rendered-maya'],
    ['promotion_platforms', 'tiktok'],
    ['promotion_platforms', 'discord'],
    ['follower_range', '5000_19999'],
    ['contact_method', 'email'],
    ['email_address', 'renderedmaya@gmail.com'],
    ['application_note', 'Weekly price round-ups for my community.'],
    ['no_gambling', 'yes'],
  ].filter(([key]) => !(key in overrides));
  for (const [key, value] of Object.entries(overrides))
    if (value !== null) fields.push([key, value]);
  return fields;
}

function applicationForm(html) {
  const match =
    /<form\b[^>]*data-partner-application[^>]*>([\s\S]*?)<\/form>/u.exec(html);
  assert.ok(match, 'the application form renders');
  return match[1];
}

test('/partners states the founder’s terms and positioning line, with an apply link', async () => {
  const response = await get('/partners');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
  const html = await response.text();
  const text = visibleText(html);
  const commission = new Intl.NumberFormat('en', { style: 'percent' }).format(
    getCampaignSettings().partners.commissionBps / 10_000,
  );
  for (const statement of [
    `You earn ${commission} of the seller fee generated by the people you refer, for life.`,
    'The programme is for non-gambling promotion only.',
    'A referral counts when the person signs in with Steam and confirms their e-mail address.',
  ])
    assert.ok(text.includes(statement), statement);
  // The brief's superseded terms are gone (epic decisions 2 and 3).
  for (const retired of [
    /12 months/u,
    /about double/iu,
    /founding partners keep/iu,
    /July 2027/u,
  ])
    assert.doesNotMatch(text, retired);
  assert.match(html, /href="\/partners\/apply"/u);
  assert.equal((html.match(/<h1\b/gu) ?? []).length, 1);
  assert.doesNotMatch(html, /challenges\.cloudflare\.com/u);
});

// E5-15 (D-238 items 1 to 4): the §4.10 cards and the "FAQ for partners" on
// /partners, and the reply line of the application's success states.
const percent = (bps) =>
  new Intl.NumberFormat('en', {
    style: 'percent',
    maximumFractionDigits: 2,
  }).format(bps / 10_000);

function partnerCard(html, kind) {
  const match = new RegExp(
    `<li\\b[^>]*data-partner-card="${kind}"[^>]*>([\\s\\S]*?)</li>`,
    'u',
  ).exec(html);
  assert.ok(match, `the ${kind} card renders`);
  return match[1];
}

// Both §4.10 cards, through the landing's own keys, with their ?kind= links
// and the commission from the given basis points; no "Partner program"
// heading is repeated.
function assertPartnerCards(html, commissionBps) {
  const kinds = landingCopy.partners;
  const creator = partnerCard(html, 'creator');
  assert.match(creator, /<h2\b[^>]*>Creator and community partners<\/h2>/u);
  assert.ok(
    visibleText(creator).includes(kinds.creator.body(percent(commissionBps))),
    'the creator card states the commission from partners.commissionBps',
  );
  assert.match(
    creator,
    /<a\b[^>]*href="\/partners\/apply\?kind=creator"[^>]*>\s*Apply as partner\s*<\/a>/u,
  );
  const vendor = partnerCard(html, 'vendor');
  assert.match(vendor, /<h2\b[^>]*>Bulk vendors<\/h2>/u);
  for (const line of [kinds.vendor.body, kinds.vendor.tools])
    assert.ok(visibleText(vendor).includes(line), line);
  assert.match(
    vendor,
    /<a\b[^>]*href="\/partners\/apply\?kind=vendor"[^>]*>\s*Apply for vendor access\s*<\/a>/u,
  );
  assert.ok(visibleText(html).includes(kinds.subline));
  assert.doesNotMatch(
    html,
    new RegExp(`<h[1-6]\\b[^>]*>\\s*${kinds.heading}\\s*</h[1-6]>`, 'u'),
  );
}

function partnerFaq(html) {
  const match =
    /<section\b[^>]*data-partner-faq[^>]*>([\s\S]*?)<\/section>/u.exec(html);
  assert.ok(match, 'the FAQ for partners renders');
  return match[1];
}

test('/partners shows the §4.10 cards with their ?kind= links and the commission from partners.commissionBps', async () => {
  const response = await get('/partners');
  assert.equal(response.status, 200);
  const html = await response.text();
  assertPartnerCards(html, getCampaignSettings().partners.commissionBps);
  // The cards sit beside the terms, never inside the prose article.
  const article =
    /<article\b[^>]*document__prose[^>]*>([\s\S]*?)<\/article>/u.exec(html);
  assert.ok(article);
  assert.doesNotMatch(article[1], /data-partner-card/u);
});

test('/partners shows the FAQ for partners after the terms summary as native details, with no island or FAQ structured data', async () => {
  const html = await (await get('/partners')).text();
  const { commissionBps, replyWithinDays } = getCampaignSettings().partners;
  const faq = { body: partnerFaq(html) };
  // After the terms summary: every paragraph of the content file comes first.
  const decoded = decode(html);
  const faqAt = decoded.search(/<section\b[^>]*data-partner-faq/u);
  assert.ok(faqAt > 0);
  for (const section of partnerProgrammeContent.sections)
    for (const paragraph of section.paragraphs) {
      const at = decoded.indexOf(paragraph);
      assert.ok(at >= 0 && at < faqAt, `"${paragraph}" before the FAQ`);
    }
  assert.match(
    faq.body,
    new RegExp(`<h2\\b[^>]*>${partnersCopy.faq.heading}</h2>`, 'u'),
  );
  const copy = partnersCopy.faq;
  const expected = [
    [copy.commission.question, copy.commission.answer(percent(commissionBps))],
    [copy.referral.question, copy.referral.answer],
    [copy.review.question, copy.review.answer(replyWithinDays)],
    [copy.approval.question, copy.approval.answer],
    [copy.promotion.question, copy.promotion.answer],
    [copy.payment.question, copy.payment.answer],
  ];
  const items = [
    ...faq.body.matchAll(
      /<details\b([^>]*)>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gu,
    ),
  ];
  assert.deepEqual(
    items.map(([, , summary, answer]) => [
      visibleText(summary).trim(),
      visibleText(answer).trim(),
    ]),
    expected,
  );
  // Collapsed, native and static: no open item, no island, no script, and
  // no FAQPage structured data (that belongs to the landing's FAQ).
  for (const [, attributes] of items)
    assert.doesNotMatch(attributes, /\bopen\b/u);
  assert.doesNotMatch(faq.body, /<script\b|<astro-island\b/u);
  assert.doesNotMatch(html, /FAQPage/u);
  assert.doesNotMatch(faq.body, /application\/ld\+json/u);
  assert.ok(
    copy.commission
      .answer(percent(commissionBps))
      .includes(percent(commissionBps)),
  );
  assert.ok(
    copy.review
      .answer(replyWithinDays)
      .includes(
        `within ${replyWithinDays} ${replyWithinDays === 1 ? 'day' : 'days'}`,
      ),
  );
});

test('/partners/apply renders exactly the field schema’s controls, with Turnstile and the membership line', async () => {
  const response = await get('/partners/apply');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const html = await response.text();
  const form = applicationForm(html);
  const names = [
    ...new Set(
      [
        ...form.matchAll(/<(?:input|select|textarea)\b[^>]*\bname="([^"]+)"/gu),
      ].map((match) => match[1]),
    ),
  ].sort();
  assert.deepEqual(names, [...partnerApplicationFieldNames].sort());
  assert.match(form, /class="cf-turnstile"/u);
  assert.match(html, /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/u);
  assert.doesNotMatch(
    form,
    /name="(?:country_of_residence|partner_type|age_confirmed|requested_code)"/u,
  );
  assert.match(form, /<input\b[^>]*name="no_gambling"[^>]*required/u);
  const text = visibleText(form);
  assert.ok(text.includes(partnersCopy.apply.membership));
  assert.doesNotMatch(partnersCopy.apply.membership, /waitlist|giveaway/iu);
});

// E11.7-12: the auto-invite's link fills in the invited member's address.
test('the auto-invite link pre-fills the email field only, and a malformed value fills nothing', async () => {
  const address = 'invited.member+tag@example.test';
  const response = await get(
    `/partners/apply?email=${encodeURIComponent(address)}`,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  // The address in the URL never leaves in a referrer.
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const form = applicationForm(await response.text());
  const values = [
    ...form.matchAll(/<input\b[^>]*\bname="([^"]+)"[^>]*\bvalue="([^"]*)"/gu),
  ]
    .filter(([, , value]) => value !== '')
    .map(([, name, value]) => [name, decode(value)]);
  // Checkbox options carry their own fixed values; no typed field but the
  // address is filled.
  const typed = values.filter(
    ([name]) =>
      !['contact_method', 'promotion_platforms', 'no_gambling'].includes(name),
  );
  assert.deepEqual(typed, [['email_address', address]]);

  for (const malformed of [
    'not-an-address',
    '"><b>x</b>@',
    'a'.repeat(250) + '@example.test',
  ]) {
    const html = await (
      await get(`/partners/apply?email=${encodeURIComponent(malformed)}`)
    ).text();
    assert.doesNotMatch(
      applicationForm(html),
      /name="email_address"[^>]*\bvalue="[^"]+"/u,
      malformed,
    );
  }
});

test('an incomplete application returns the form with typed values, with no JavaScript', async (t) => {
  const remote = await startBrowserServer(
    'velskins-partner-native-' + process.pid,
  );
  t.after(() => remote.stop());
  const browser = await connectBrowser(remote.endpoint, {
    exposeNetwork: '<loopback>',
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ javaScriptEnabled: false });
  const address = origin();
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === address
      ? route.continue()
      : route.abort(),
  );
  async function nativeSubmit(path, fields) {
    const opened = await page.goto(address + path, {
      waitUntil: 'domcontentloaded',
    });
    assert.equal(opened.headers()['referrer-policy'], 'no-referrer');
    const result = page.waitForResponse(
      (response) => response.request().method() === 'POST',
    );
    await page.locator('main form').evaluate((form, controls) => {
      if (controls !== undefined) {
        // The fixture supplies the widget's response and fills the actual native form controls.
        const challenge = globalThis.document.createElement('input');
        challenge.type = 'hidden';
        challenge.name = 'turnstile_token';
        form.append(challenge);
        for (const element of form.elements) {
          const matching = controls.filter(([name]) => name === element.name);
          if (element.type === 'checkbox' || element.type === 'radio')
            element.checked = matching.some(
              ([, value]) => value === element.value,
            );
          else if (matching.length) element.value = matching[0][1];
        }
      }
      form.noValidate = true;
      form.requestSubmit();
    }, fields);
    const response = await result;
    const headers = await response.request().allHeaders();
    assert.equal(headers.origin, 'null');
    assert.equal(headers.referer, undefined);
    return new globalThis.Response(await response.body(), {
      status: response.status(),
      headers: response.headers(),
    });
  }
  const response = await nativeSubmit(
    '/partners/apply',
    applicationFields({ no_gambling: null }),
  );
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('set-cookie'), null);
  const html = await response.text();
  const form = applicationForm(html);
  assert.match(form, /name="handle_tiktok"[^>]*value="@rendered-maya"/u);
  assert.match(
    form,
    /name="email_address"[^>]*value="renderedmaya@gmail.com"/u,
  );
  assert.match(form, /<option value="5000_19999" selected/u);
  assert.match(form, /value="tiktok" checked/u);
  assert.match(form, /value="discord" checked/u);
  assert.doesNotMatch(form, /value="youtube" checked/u);
  assert.ok(visibleText(form).includes(partnersCopy.apply.errors.required));
  assert.doesNotMatch(form, /data-code-alternatives/u);
  // Nothing was stored for the refused application.
  const stored = await database.query(
    `SELECT count(*)::int AS count FROM subscriber WHERE email_normalised = 'renderedmaya@gmail.com'`,
  );
  assert.equal(stored.rows[0].count, 0);

  // The visitor confirms the missing field and submits again.
  const accepted = await nativeSubmit('/partners/apply', applicationFields());
  assert.equal(accepted.status, 200);
  const acceptedHtml = await accepted.text();
  assert.match(acceptedHtml, /data-task-state="accepted"/u);
  assert.ok(
    visibleText(acceptedHtml).includes(partnersCopy.apply.accepted.line),
  );
  const queued = await database.query(
    "SELECT kind FROM partner_form_intake WHERE email_normalised = 'renderedmaya@gmail.com'",
  );
  assert.deepEqual(queued.rows, [{ kind: 'application' }]);
  await drainIntake();
  const partner = await database.query(
    `SELECT p.status, p.partner_type, p.confirmation_token_id
     FROM partner p JOIN subscriber s ON s.id = p.subscriber_id
     WHERE s.email_normalised = 'renderedmaya@gmail.com'`,
  );
  assert.equal(partner.rows.length, 1);
  assert.equal(partner.rows[0].status, 'unconfirmed');
  assert.equal(partner.rows[0].partner_type, null);

  // The emailed link: GET shows a confirmation form and consumes nothing;
  // the POST confirms.
  const token = deriveEmailToken(
    partner.rows[0].confirmation_token_id,
    process.env.EMAIL_TOKEN_SECRET,
  );
  const link = await get('/partners/apply?token=' + encodeURIComponent(token));
  assert.equal(link.status, 200);
  const linkHtml = await link.text();
  assert.match(linkHtml, /data-task-state="confirm"/u);
  assert.match(linkHtml, /<input type="hidden" name="token"/u);
  assert.doesNotMatch(linkHtml, /challenges\.cloudflare\.com/u);
  const confirmed = await nativeSubmit(
    '/partners/apply?token=' + encodeURIComponent(token),
  );
  assert.equal(confirmed.status, 200);
  assert.match(await confirmed.text(), /data-task-state="confirmed"/u);
  const after = await database.query(
    `SELECT p.status, s.status AS member FROM partner p
     JOIN subscriber s ON s.id = p.subscriber_id
     WHERE s.email_normalised = 'renderedmaya@gmail.com'`,
  );
  assert.deepEqual(after.rows, [{ status: 'applied', member: 'verified' }]);
  const invalid = await post('/partners/apply', { token: 'not-a-real-link' });
  assert.equal(invalid.status, 400);
  assert.match(await invalid.text(), /data-task-state="link-invalid"/u);
});

test('the partner signup and signed-out dashboard show the exact URL beside their Steam buttons', async () => {
  const pool = createPool(appUrl);
  const member = await verifiedMember(pool, new Date()).finally(() =>
    pool.close(),
  );
  const { signupPath } = await seedPartnerDashboard(
    database,
    member.id,
    appUrl,
    'STARTURL234',
    { issueSignup: true, contactMethod: 'discord' },
  );

  const steamForm = async (path) => {
    const page = await get(path);
    assert.equal(page.status, 200);
    const html = await page.text();
    const form = html.match(
      /<main\b[^>]*>[\s\S]*?(<form\b[^>]*>[\s\S]*?<\/form>)/u,
    )?.[1];
    assert.ok(form);
    assert.match(form, /<button\b[^>]*type="submit"/u);
    return form;
  };
  const signup = await steamForm(signupPath);
  const dashboard = await steamForm('/partners/dashboard');
  assert.match(dashboard, /action="\/auth\/steam\/start"/u);
  assert.deepEqual(
    [signup, dashboard].map((form) =>
      visibleText(form).includes('Verify the exact URL: velskins.com'),
    ),
    [true, true],
    'exact URL copy in the signup and signed-out dashboard forms',
  );
});

test('the dashboard shows the linked partner’s data and protects its settings and board', async () => {
  const address = 'rendereddashboard@gmail.com';
  const referredEmail = 'dashboard-referred@example.test';
  const memberPool = createPool(appUrl);
  let subscriberId;
  let referredId;
  try {
    subscriberId = (
      await verifiedMember(
        memberPool,
        new Date('2026-11-01T10:00:00Z'),
        address,
      )
    ).id;
    referredId = (
      await verifiedMember(
        memberPool,
        new Date('2026-11-05T10:01:00Z'),
        referredEmail,
      )
    ).id;
  } finally {
    await memberPool.close();
  }
  const original = await seedPartnerDashboard(database, subscriberId, appUrl);
  await database.query(
    'UPDATE subscriber SET referred_by_id = $2 WHERE id = $1',
    [referredId, subscriberId],
  );
  await database.query(
    `INSERT INTO referral_edge (id, referrer_id, referred_id, state,
      created_at, confirmed_at, partner_id, signup_confirmed_count)
     VALUES ($1, $2, $3, 'confirmed', '2026-11-05T10:00:00Z',
      '2026-11-05T10:01:00Z', $4, 0)`,
    [randomUUID(), subscriberId, referredId, original.partnerId],
  );
  await database.query(
    "UPDATE partner SET display_name = 'Earlier Name', show_on_leaderboard = true WHERE id = $1",
    [original.partnerId],
  );
  const ownerUrl = new URL(databaseUrl);
  ownerUrl.pathname = '/' + name;
  const owner = createPool(ownerUrl.toString());
  const rankingPool = createPool(appUrl);
  let otherPartner;
  try {
    const otherOwner = await verifiedMember(
      rankingPool,
      new Date('2026-11-01T10:00:00Z'),
    );
    const other = await seedPartnerDashboard(
      database,
      otherOwner.id,
      appUrl,
      'XTHER2345',
    );
    otherPartner = {
      id: other.partnerId,
      subscriberId: otherOwner.id,
      email: otherOwner.email,
    };
    await owner.execute({
      text: "UPDATE partner SET display_name = 'Current Nickname', display_name_disclosure_version = $2 WHERE id = $1",
      values: [otherPartner.id, displayNameDisclosureVersion],
    });
    await createPartnerLeaderboardJob(
      rankingPool,
      async () => true,
      () => new Date('2026-11-24T08:00:00Z'),
    ).run();
  } finally {
    await Promise.all([rankingPool.close(), owner.close()]);
  }
  const dashboardPath = '/partners/dashboard';
  const show = () => get(dashboardPath, original.session);
  const valid = await show();
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get('set-cookie'), null);
  assert.equal(valid.headers.get('referrer-policy'), 'same-origin');
  assert.equal(valid.headers.get('cache-control'), 'private, no-store');
  assert.equal(valid.headers.get('x-robots-tag'), 'noindex');
  const html = await valid.text();
  assert.match(visibleText(html), /https:\/\/velskins\.com\/r\/DASHBARDX2345/u);
  assert.match(visibleText(html), /fixture-v1/u);
  assert.match(
    visibleText(html),
    /Partner leaderboard As of Nov 24, 2026, 08:00 AM UTC Your rank 1 Rank Partner Confirmed signups 1 Partner 1 2 C\. N\. 0/u,
  );
  assert.match(
    html,
    /<time datetime="2026-11-24T08:00:00\.000Z"[^>]*>\s*Nov 24, 2026, 08:00 AM UTC\s*<\/time>/u,
  );
  assert.match(html, /value="Earlier Name"/u);
  assert.match(
    visibleText(html),
    /Saving a display name lets other partners see your initials on the leaderboard\./u,
  );
  assert.match(visibleText(html), /Use this name for leaderboard sharing/u);
  for (const control of ['confirm_leaderboard_name', 'show_on_leaderboard']) {
    const checkbox = html.match(
      new RegExp(`<input[^>]*name="${control}"[^>]*>`, 'u'),
    );
    assert.ok(checkbox, control);
    assert.doesNotMatch(checkbox[0], /\bchecked\b/u);
  }

  assert.match(
    visibleText(html),
    /\bConfirmed 1 Pending confirmation 0 Voided 0\b/u,
  );
  assert.ok(
    !html.includes(referredId),
    'the referred subscriber ID stays private',
  );
  assert.ok(
    !html.includes(referredEmail),
    'the referred subscriber email stays private',
  );
  assert.doesNotMatch(
    html,
    /page-view\.js|challenges\.cloudflare\.com|rendereddashboard@gmail|Dashboard Fixture/u,
  );
  const oldClaims = `${original.partnerId}.${randomUUID()}`;
  const oldSignature = deriveEmailToken(
    `partner_dashboard_settings:${oldClaims}`,
    process.env.EMAIL_TOKEN_SECRET,
  );
  const earlier = await post(
    dashboardPath,
    {
      settings_token: `${oldClaims}.${oldSignature}`,
      display_name: 'Old form overwrite',
      show_on_leaderboard: 'yes',
      csrf: original.session.csrf,
    },
    original.session,
  );
  assert.equal(earlier.status, 400);
  assert.match(await earlier.text(), /settings form has expired/u);
  assert.match(await (await show()).text(), /value="Earlier Name"/u);
  assert.ok(!html.includes(otherPartner.id));
  assert.ok(!html.includes(otherPartner.subscriberId));
  assert.ok(!html.includes(otherPartner.email));
  assert.doesNotMatch(html, /Private Application Name|Current Nickname/u);
  const getRobots = await get('/robots.txt');
  assert.match(await getRobots.text(), /^Disallow: \/partners\/dashboard$/mu);
  const sitemap = await get('/sitemaps/pages.xml');
  assert.doesNotMatch(await sitemap.text(), /\/partners\/dashboard/u);

  const invalid = await get(dashboardPath);
  const invalidHtml = await invalid.text();
  assert.doesNotMatch(
    invalidHtml,
    /Partner leaderboard|Earlier Name|Your rank/u,
  );
  for (const path of ['/partners/leaderboard', '/api/partners/leaderboard']) {
    const outside = await get(path, original.session);
    assert.equal(outside.status, 404, path);
    assert.doesNotMatch(await outside.text(), /Partner leaderboard|Your rank/u);
  }
  const oldId = randomUUID();
  const oldToken = deriveEmailToken(oldId, process.env.EMAIL_TOKEN_SECRET);
  await database.query(
    `INSERT INTO verification_token (id, subscriber_id, token_hash, purpose, expires_at)
      SELECT $2, subscriber_id, $3, 'partner_dashboard', '2099-01-01Z'
      FROM partner WHERE id = $1`,
    [original.partnerId, oldId, hashEmailToken(oldToken)],
  );
  await database.query(
    'UPDATE partner SET dashboard_token_id = $2 WHERE id = $1',
    [original.partnerId, oldId],
  );
  const legacy = await get(
    dashboardPath + '?t=' + encodeURIComponent(oldToken),
  );
  assert.equal(legacy.status, invalid.status);
  assert.equal(await legacy.text(), invalidHtml);
  assert.deepEqual(
    (
      await database.query(
        'SELECT consumed_at FROM verification_token WHERE id = $1',
        [oldId],
      )
    ).rows,
    [{ consumed_at: null }],
  );
  await database.query(
    "UPDATE partner SET status = 'terminated', status_changed_at = CURRENT_TIMESTAMP WHERE id = $1",
    [original.partnerId],
  );
  const terminated = await show();
  assert.equal(terminated.status, invalid.status);
  assert.doesNotMatch(
    await terminated.text(),
    /Partner leaderboard|Earlier Name|Your rank/u,
  );
});

// E11.7-15 (D-074 Q1, review R1-N2): the page itself groups the weekly
// signups and the leaderboard's confirmed signups, so a count past 999 reads
// "1,200" in both tables, never "1200".
test('the dashboard groups weekly and leaderboard counts of 1,000 or more', async () => {
  const memberPool = createPool(appUrl);
  let subscriberId;
  try {
    subscriberId = (
      await verifiedMember(
        memberPool,
        new Date('2026-11-01T00:00:00Z'),
        'figures-partner@example.test',
      )
    ).id;
  } finally {
    await memberPool.close();
  }
  const { partnerId, session } = await seedPartnerDashboard(
    database,
    subscriberId,
    appUrl,
    'FEGURES2345',
  );
  // Item 125's one departure from item 82's way in: the 1,200 friends stay
  // one bulk insert and gain only a text SteamID64 and email_submitted_at,
  // as test/partner-export.test.ts's bulk members do.
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status,
      verified_at, referral_code, referred_by_id, steam_id64, email_submitted_at)
     SELECT gen_random_uuid(), 'figures-' || n || '@example.test',
      'figures-' || n || '@example.test', 'example.test', 'verified',
      '2026-11-17T10:01:00Z', 'FEGFRENDX' || translate(n::text, '0123456789', 'ABCDEFGHJK'), $1,
      '76561198' || lpad(n::text, 9, '0'), '2026-11-17T10:01:00Z'
     FROM generate_series(1, 1200) n`,
    [subscriberId],
  );
  await database.query(
    `INSERT INTO referral_edge (id, referrer_id, referred_id, state,
      created_at, confirmed_at, partner_id, signup_confirmed_count)
     SELECT gen_random_uuid(), $1, id, 'confirmed', '2026-11-17T10:00:00Z',
      '2026-11-17T10:01:00Z', $2, 0
     FROM subscriber WHERE referred_by_id = $1`,
    [subscriberId, partnerId],
  );
  const rankingPool = createPool(appUrl);
  try {
    await createPartnerLeaderboardJob(
      rankingPool,
      async () => true,
      () => new Date('2026-11-25T08:00:00Z'),
    ).run();
  } finally {
    await rankingPool.close();
  }

  const response = await get('/partners/dashboard', session);
  assert.equal(response.status, 200);
  const html = await response.text();
  const table = (marker) => {
    const found = html
      .match(/<table\b[\s\S]*?<\/table>/gu)
      ?.find((candidate) => candidate.includes(marker));
    assert.ok(found, marker);
    return visibleText(found);
  };
  const weekly = table('Confirmed signups per week');
  assert.match(weekly, /\b2026-11-16 1,200\b/u);
  assert.doesNotMatch(weekly, /1200/u);
  const leaderboard = table('aria-labelledby="partner-leaderboard"');
  assert.match(leaderboard, /Confirmed signups 1 Partner 1,200\b/u);
  assert.doesNotMatch(leaderboard, /1200/u);
});

test('D-064 rejects other origins and metadata and still requires a valid settings token', async () => {
  const memberPool = createPool(appUrl);
  const member = await verifiedMember(
    memberPool,
    new Date('2026-11-01T10:00:00Z'),
  );
  const { session } = await seedPartnerDashboard(
    database,
    member.id,
    appUrl,
    'GUARD2345',
  );
  await memberPool.close();
  const send = (headers, path = '/partners/dashboard') =>
    globalThis.fetch(origin() + path, {
      method: 'POST',
      headers: { Cookie: session.cookie, ...headers },
      body: new globalThis.URLSearchParams({
        csrf: session.csrf,
        display_name: 'Blocked',
        settings_token: 'invalid',
      }),
    });
  for (const headers of [
    { 'Sec-Fetch-Site': 'same-origin' },
    { Origin: 'https://foreign.example', 'Sec-Fetch-Site': 'same-origin' },
    { Origin: 'null' },
    { Origin: 'null', 'Sec-Fetch-Site': 'same-site' },
    { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
  ]) {
    assert.equal((await send(headers)).status, 403, JSON.stringify(headers));
  }
  const matched = { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' };
  assert.equal((await send(matched, '/partners/signup')).status, 403);
  const invalidToken = await send(matched);
  assert.equal(invalidToken.status, 400);
  assert.match(await invalidToken.text(), /settings form has expired/u);
});

test('both rendered receipts match for eligible, unknown and ineligible addresses during slow and failed processing', async () => {
  const ownerUrl = new URL(databaseUrl);
  ownerUrl.pathname = '/' + name;
  const owner = createPool(ownerUrl.toString());
  try {
    const applicant = randomUUID();
    const departed = randomUUID();
    await database.query(
      `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,referral_code)
       VALUES ($1,'intakeapplicant@gmail.com','intakeapplicant@gmail.com','gmail.com','verified',CURRENT_TIMESTAMP,'ENTAKEAPP234'),
              ($2,'intakedeparted@gmail.com','intakedeparted@gmail.com','gmail.com','unsubscribed',CURRENT_TIMESTAMP,'ENTAKELEFT23')`,
      [applicant, departed],
    );
    await database.query(
      `CREATE FUNCTION fixture_fail_partner_intake() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.purpose = 'partner_application' THEN
            RAISE EXCEPTION 'synthetic token creation failure';
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER fixture_fail_partner_intake BEFORE INSERT ON verification_token
          FOR EACH ROW EXECUTE FUNCTION fixture_fail_partner_intake();`,
    );

    for (const [path, kind, known, unknown, blocked, id] of [
      [
        '/partners/apply',
        'application',
        'intakeapplicant@gmail.com',
        'intakeunknownapp@gmail.com',
        'intakedeparted@gmail.com',
        applicant,
      ],
    ]) {
      await database.query(
        "DELETE FROM rate_limit_bucket WHERE key LIKE 'partner:apply:ip:%'",
      );
      const held = await database.connect();
      let results;
      try {
        await held.query('BEGIN');
        await held.query('SELECT id FROM subscriber WHERE id = $1 FOR UPDATE', [
          id,
        ]);
        // A synchronous membership path would wait for this lock on the
        // eligible address. Keep it held until all three receipts arrive.
        results = await Promise.all(
          [known, unknown, blocked].map(async (email) => {
            const started = performance.now();
            const response = await globalThis.fetch(origin() + path, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Origin: origin(),
              },
              body: new globalThis.URLSearchParams(
                applicationFields({ email_address: email }),
              ),
              signal: globalThis.AbortSignal.timeout(5_000),
            });
            return {
              elapsed: performance.now() - started,
              status: response.status,
              body: await response.text(),
              headers: [
                'cache-control',
                'referrer-policy',
                'set-cookie',
                'x-robots-tag',
              ].map((header) => response.headers.get(header)),
            };
          }),
        );
      } finally {
        await held.query('ROLLBACK');
        held.release();
      }
      assert.equal(results[0].status, 200);
      for (const result of results) {
        assert.equal(result.status, results[0].status);
        assert.equal(result.body, results[0].body);
        assert.deepEqual(result.headers, results[0].headers);
        assert.ok(
          result.elapsed >= 490,
          `minimum acknowledgement time: ${result.elapsed}`,
        );
      }
      assert.equal(results[0].headers[2], null);
      const queued = await database.query(
        'SELECT attempts FROM partner_form_intake WHERE kind = $1 ORDER BY id',
        [kind],
      );
      assert.deepEqual(queued.rows, [
        { attempts: 0 },
        { attempts: 0 },
        { attempts: 0 },
      ]);
      await drainIntake();
      const retry = await database.query(
        'SELECT email_normalised, attempts FROM partner_form_intake WHERE kind = $1',
        [kind],
      );
      assert.ok(
        retry.rows.some(
          (row) => row.email_normalised === known && row.attempts === 1,
        ),
      );
      assert.ok(!retry.rows.some((row) => row.email_normalised === blocked));
      const effects = await database.query(
        "SELECT id FROM email_send WHERE subscriber_id = $1 AND template = 'partner_application_confirm'",
        [id],
      );
      assert.deepEqual(effects.rows, []);
    }
  } finally {
    await database.query(
      'DROP TRIGGER IF EXISTS fixture_fail_partner_intake ON verification_token',
    );
    await database.query(
      'DROP FUNCTION IF EXISTS fixture_fail_partner_intake()',
    );
    await drainIntake(() => new Date('2100-01-01T00:00:00Z'));
    await owner.close();
  }
});

// E11.9-15: the partner pages' redesign geometry (design rules 2 and 4), at
// rest. /partners takes the redesign's document layout (E11.9-14); the
// application, recovery and dashboard take the redesign's task card
// (E11.9-17). The long application form and the dashboard pin their
// picture's tile: from 1024px it sits 80px below the top of the panel, which
// stays as tall as the card, and stays 80px below the header on scroll.
const partnerWidths = [390, 768, 1024, 1440];

function measurePartnerPage(slotSelector) {
  const { document, getComputedStyle } = globalThis;
  globalThis.scrollTo({ top: 0, behavior: 'instant' });
  const box = (element) => {
    if (element === null || element === undefined) return null;
    const { top, left, right, bottom, width, height } =
      element.getBoundingClientRect();
    return { top, left, right, bottom, width, height };
  };
  const probe = (property, value) => {
    const element = document.createElement('div');
    element.style[property] = value;
    document.body.append(element);
    const resolved = getComputedStyle(element)[property];
    element.remove();
    return resolved;
  };
  const card = document.querySelector('[data-task-state]');
  const main = document.querySelector('.document__main');
  const anchor = card ?? main;
  const heading = document.querySelector('main h1');
  const picture = document.querySelector('.task-picture');
  const pictureTile = picture?.querySelector('.task-picture__tile') ?? null;
  const article = main?.querySelector('article.document__prose') ?? null;
  const slot = slotSelector === null ? null : card.querySelector(slotSelector);
  return {
    viewport: document.documentElement.clientWidth,
    header: box(document.querySelector('.site-header')),
    shell: box(document.querySelector('.site-header [data-design-container]')),
    container: box(anchor.closest('[data-design-container]')),
    heading: box(heading),
    headingFont: getComputedStyle(heading).fontSize,
    headingAlign: getComputedStyle(heading).textAlign,
    display: probe('fontSize', 'var(--text-display-2)'),
    reveals: document.querySelectorAll('[data-reveal]').length,
    taskDesign:
      document
        .querySelector('[data-task-design]')
        ?.getAttribute('data-task-design') ?? null,
    documentDesign:
      document
        .querySelector('[data-document-design]')
        ?.getAttribute('data-document-design') ?? null,
    card: box(card),
    slot: box(slot),
    picture: box(picture),
    picturePosition:
      picture === null ? null : getComputedStyle(picture).position,
    tilePosition:
      pictureTile === null ? null : getComputedStyle(pictureTile).position,
    pictureHidden: picture?.getAttribute('aria-hidden') ?? null,
    pictureGround:
      picture === null ? null : getComputedStyle(picture).backgroundImage,
    panelGround: probe('backgroundImage', 'var(--panel-ground)'),
    pictureTile: box(pictureTile),
    columns:
      main === null
        ? null
        : getComputedStyle(main).gridTemplateColumns.split(' ').length,
    body: box(article?.children[1]),
    bodyRight:
      article === null
        ? null
        : Math.max(
            ...[...article.children]
              .slice(1)
              .map((child) => child.getBoundingClientRect().right),
          ),
    aside: box(document.querySelector('.document__aside')),
  };
}

// Scrolls the card's middle under the header and measures the picture and
// its tile.
function measurePinned() {
  const { document } = globalThis;
  const card = document.querySelector('[data-task-state]');
  const { top, height } = card.getBoundingClientRect();
  globalThis.scrollTo({
    top: globalThis.scrollY + top + height / 2 - 450,
    behavior: 'instant',
  });
  const header = document.querySelector('.site-header').getBoundingClientRect();
  const picture = document
    .querySelector('.task-picture')
    .getBoundingClientRect();
  const tile = document
    .querySelector('.task-picture__tile')
    .getBoundingClientRect();
  return {
    scrolled: globalThis.scrollY,
    headerBottom: header.bottom,
    pictureTop: picture.top,
    pictureBottom: picture.bottom,
    tileTop: tile.top,
    tileBottom: tile.bottom,
    cardBottom: card.getBoundingClientRect().bottom,
  };
}

function near(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) <= 1,
    `${message}: expected ${expected}, got ${actual}`,
  );
}

function assertPartnerGeometry(m, entry, width, label) {
  const wide = width >= 1024;
  const gutter = 24;
  const containerWidth = Math.min(m.viewport - 2 * gutter, 1280);
  const left = (m.viewport - containerWidth) / 2;
  const column = (containerWidth - 11 * gutter) / 12;
  const half = column * 6 + 5 * gutter;
  near(m.container.left, left, `${label} container left`);
  near(m.container.width, containerWidth, `${label} container width`);
  near(m.container.left, m.shell.left, `${label} on the shell's left edge`);
  near(m.container.right, m.shell.right, `${label} on the shell's right edge`);
  assert.equal(m.headingFont, m.display, `${label} H1 is Display 2`);
  assert.match(m.headingAlign, /^(?:start|left)$/u, `${label} H1 left`);
  assert.equal(m.reveals, 0, `${label} no scroll reveal`);

  if (entry.kind === 'document') {
    assert.equal(m.documentDesign, 'redesign', `${label} document design`);
    near(m.heading.left, left, `${label} H1 on the left line`);
    near(m.body.left, left, `${label} prose on the left line`);
    assert.ok(m.aside !== null, `${label} apply card`);
    if (wide) {
      assert.equal(m.columns, 12, `${label} 12-column grid`);
      assert.ok(m.bodyRight <= left + half + 1, `${label} prose in cols 1–6`);
      near(m.aside.left, left + half + gutter, `${label} card on col 7`);
      near(m.aside.right, left + containerWidth, `${label} card to the edge`);
    } else {
      near(m.aside.left, left, `${label} card on the left line`);
      near(m.aside.width, containerWidth, `${label} card full width`);
    }
    return;
  }

  assert.equal(m.taskDesign, 'redesign', `${label} task design`);
  near(m.card.left, left, `${label} card on the left line`);
  assert.equal(m.pictureHidden, 'true', `${label} picture is decorative`);
  assert.equal(m.pictureGround, m.panelGround, `${label} panel ground`);
  near(
    m.pictureTile.left + m.pictureTile.width / 2,
    m.picture.left + m.picture.width / 2,
    `${label} picture tile centred across`,
  );
  const pinned = wide && entry.pinned === true;
  if (pinned) {
    assert.equal(m.tilePosition, 'sticky', `${label} picture tile pinned`);
    near(m.pictureTile.top - m.picture.top, 80, `${label} tile 80px down`);
  } else {
    assert.equal(m.tilePosition, 'static', `${label} picture tile in flow`);
    near(
      m.pictureTile.top + m.pictureTile.height / 2,
      m.picture.top + m.picture.height / 2,
      `${label} picture tile centred down`,
    );
  }
  assert.equal(m.picturePosition, 'static', `${label} picture in flow`);
  if (wide && pinned) {
    // S-02 (founder, 2026-12-08): a long card (the application and the
    // dashboard) is the page's content, columns 1-8, and its picture 9-12.
    const eight = column * 8 + 7 * gutter;
    const four = column * 4 + 3 * gutter;
    near(m.card.width, eight, `${label} card spans cols 1–8`);
    near(m.picture.left, left + eight + gutter, `${label} picture on col 9`);
    near(m.picture.width, four, `${label} picture spans cols 9–12`);
    near(m.picture.top, m.card.top, `${label} picture top-aligned`);
    near(m.picture.height, m.card.height, `${label} picture as tall as card`);
  } else if (wide) {
    near(m.card.width, half, `${label} card spans cols 1–6`);
    near(m.picture.left, left + half + gutter, `${label} picture on col 7`);
    near(m.picture.width, half, `${label} picture spans cols 7–12`);
    near(m.picture.top, m.card.top, `${label} picture top-aligned`);
    near(m.picture.height, m.card.height, `${label} picture as tall as card`);
  } else {
    near(m.card.width, containerWidth, `${label} card is full width`);
    near(m.picture.left, left, `${label} picture on the left line`);
    near(m.picture.width, containerWidth, `${label} picture is full width`);
    near(
      m.picture.top - m.card.bottom,
      width >= 768 ? 24 : 16,
      `${label} picture below the card`,
    );
    near(m.picture.height, 160, `${label} picture height`);
  }
  if (entry.slot !== undefined) {
    near(m.slot.top - m.heading.bottom, 24, `${label} content 24px below`);
  }
}

test('every partner page renders on the redesign grid at rest at 390, 768, 1024 and 1440 in both themes', async (t) => {
  const subscriberId = randomUUID();
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status, verified_at, referral_code)
      VALUES ($1, $2, $2, 'example.test', 'verified', '2026-11-01T00:00:00Z', 'GEAVEAWER2345')`,
    [subscriberId, 'geometry-partner@example.test'],
  );
  const { session } = await seedPartnerDashboard(
    database,
    subscriberId,
    appUrl,
    'GEAMETRY2345',
  );
  const entries = [
    { path: '/partners', kind: 'document' },
    {
      path: '/partners/apply',
      kind: 'task',
      state: 'application',
      pinned: true,
    },
    {
      path: '/partners/signup',
      kind: 'task',
      state: 'invalid',
    },
    {
      path: '/partners/dashboard',
      session,
      kind: 'task',
      state: 'authenticated',
      pinned: true,
      slot: '.dashboard',
    },
    { path: '/partners/dashboard', kind: 'task', state: 'signed_out' },
  ];
  const remote = await startBrowserServer(
    'velskins-partner-geometry-' + process.pid,
  );
  t.after(() => remote.stop());
  const browser = await connectBrowser(remote.endpoint, {
    exposeNetwork: '<loopback>',
  });
  t.after(() => browser.close());
  const address = origin();
  for (const entry of entries) {
    for (const width of partnerWidths) {
      for (const theme of designThemes) {
        const label = `${entry.path.replace(/t=[^&]+/u, 't=…')} ${width}px ${theme}`;
        const context = await browser.newContext({
          ...atRestContext,
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        try {
          if (entry.session !== undefined)
            await context.addCookies([
              {
                name: '__Host-velskins_session',
                value: entry.session.token,
                domain: new URL(address).hostname,
                path: '/',
                secure: true,
                httpOnly: true,
                sameSite: 'Lax',
              },
            ]);
          const page = await context.newPage();
          await page.route('**/*', (route) =>
            new URL(route.request().url()).origin === address
              ? route.continue()
              : route.abort(),
          );
          await page.goto(address + entry.path, {
            waitUntil: 'domcontentloaded',
          });
          await settlePage(page);
          if (entry.state !== undefined)
            assert.equal(
              await page
                .locator('[data-task-state]')
                .getAttribute('data-task-state'),
              entry.state,
              label,
            );
          const m = await page.evaluate(measurePartnerPage, entry.slot ?? null);
          assertPartnerGeometry(m, entry, width, label);
          if (entry.pinned && width >= 1024) {
            const pinned = await page.evaluate(measurePinned);
            assert.ok(pinned.scrolled > 0, `${label} scrolled`);
            near(
              pinned.tileTop - pinned.headerBottom,
              80,
              `${label} tile 80px below the header`,
            );
            assert.ok(
              pinned.pictureTop < pinned.headerBottom &&
                pinned.tileBottom <= pinned.pictureBottom + 1,
              `${label} tile stays inside its panel`,
            );
          }
        } finally {
          await context.close();
        }
      }
    }
  }
});

// A root whose config/campaign.json sets the given partners.* settings; the
// app reads config/campaign.json from its working directory at boot.
async function rootWithPartnerSettings(partners) {
  const settingsRoot = await mkdtemp(join(tmpdir(), 'velskins-partner-pages-'));
  await cp(join(root, 'config'), join(settingsRoot, 'config'), {
    recursive: true,
  });
  for (const linked of ['dist', 'node_modules', 'package.json'])
    await symlink(join(root, linked), join(settingsRoot, linked));
  const configPath = join(settingsRoot, 'config/campaign.json');
  const campaign = JSON.parse(await readFile(configPath, 'utf8'));
  Object.assign(campaign.partners, partners);
  await writeFile(configPath, JSON.stringify(campaign));
  return settingsRoot;
}

async function restartApp(cwd = root) {
  await app.stop();
  app = await startApp(cwd);
}

const replyLines = (html) =>
  [...html.matchAll(/<p\b[^>]*data-partner-reply[^>]*>([\s\S]*?)<\/p>/gu)].map(
    ([, line]) => visibleText(line).trim(),
  );

async function confirmationToken(email) {
  const partner = await database.query(
    `SELECT p.confirmation_token_id FROM partner p
     JOIN subscriber s ON s.id = p.subscriber_id
     WHERE s.email_normalised = $1`,
    [email],
  );
  assert.equal(partner.rows.length, 1);
  return deriveEmailToken(
    partner.rows[0].confirmation_token_id,
    process.env.EMAIL_TOKEN_SECRET,
  );
}

test('the apply success states say when the reply comes, from partners.replyWithinDays', async () => {
  await database.query(
    "DELETE FROM rate_limit_bucket WHERE key LIKE 'partner:apply:ip:%'",
  );
  const days = getCampaignSettings().partners.replyWithinDays;
  const line = `We reply within ${days} ${days === 1 ? 'day' : 'days'}.`;
  assert.equal(partnersCopy.apply.replyWithin(days), line);

  // The form and a refused application carry no reply line.
  assert.deepEqual(replyLines(await (await get('/partners/apply')).text()), []);
  const refused = await post(
    '/partners/apply',
    applicationFields({
      email_address: 'replylinerefused@gmail.com',
      no_gambling: null,
    }),
  );
  assert.equal(refused.status, 400);
  assert.deepEqual(replyLines(await refused.text()), []);

  // An e-mail application: accepted, then confirmed through its link.
  const email = 'replylineapplicant@gmail.com';
  const accepted = await post(
    '/partners/apply',
    applicationFields({ email_address: email }),
  );
  assert.equal(accepted.status, 200);
  const acceptedHtml = await accepted.text();
  assert.match(acceptedHtml, /data-task-state="accepted"/u);
  assert.ok(
    visibleText(acceptedHtml).includes(partnersCopy.apply.accepted.line),
  );
  assert.deepEqual(replyLines(acceptedHtml), [line]);
  await drainIntake();
  const confirmed = await post('/partners/apply', {
    token: await confirmationToken(email),
  });
  assert.equal(confirmed.status, 200);
  const confirmedHtml = await confirmed.text();
  assert.match(confirmedHtml, /data-task-state="confirmed"/u);
  assert.deepEqual(replyLines(confirmedHtml), [line]);

  // An application with another contact method: received at once.
  const received = await post(
    '/partners/apply',
    applicationFields({
      contact_method: 'discord',
      email_address: null,
      discord_username: 'replyline_partner',
    }),
  );
  assert.equal(received.status, 200);
  const receivedHtml = await received.text();
  assert.match(receivedHtml, /data-task-state="accepted"/u);
  assert.ok(
    visibleText(receivedHtml).includes(partnersCopy.apply.received.line),
  );
  assert.deepEqual(replyLines(receivedHtml), [line]);
});

test('with partners.replyWithinDays at 1 the reply says "day", and /partners follows both partner settings', async (t) => {
  const settingsRoot = await rootWithPartnerSettings({
    replyWithinDays: 1,
    commissionBps: 1500,
  });
  t.after(() => rm(settingsRoot, { recursive: true, force: true }));
  await restartApp(settingsRoot);
  try {
    const html = await (await get('/partners')).text();
    assertPartnerCards(html, 1500);
    const faq = visibleText(partnerFaq(html));
    assert.ok(
      faq.includes(
        'Partners earn 15% of the seller fee generated by the people they refer, for life.',
      ),
    );
    assert.ok(
      faq.includes(
        'The founder reviews each application and replies within 1 day.',
      ),
    );

    await database.query(
      "DELETE FROM rate_limit_bucket WHERE key LIKE 'partner:apply:ip:%'",
    );
    const accepted = await post(
      '/partners/apply',
      applicationFields({ email_address: 'replylineoneday@gmail.com' }),
    );
    assert.equal(accepted.status, 200);
    assert.deepEqual(replyLines(await accepted.text()), [
      'We reply within 1 day.',
    ]);
  } finally {
    await restartApp();
  }
});

test('flag off shows an honest paused message and accepts nothing', async () => {
  await app.stop();
  await database.query(
    `INSERT INTO campaign_flag (key, enabled, updated_by)
     VALUES ('partners.enabled', false, 'partner-pages-test')
     ON CONFLICT (key) DO UPDATE SET enabled = false`,
  );
  app = await startApp();
  const page = await get('/partners/apply');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /data-task-state="paused"/u);
  assert.ok(visibleText(html).includes(partnersCopy.apply.paused));
  assert.doesNotMatch(html, /data-partner-application/u);
  assert.doesNotMatch(html, /challenges\.cloudflare\.com/u);

  const submitted = await post(
    '/partners/apply',
    applicationFields({ email_address: 'pausedrender@gmail.com' }),
  );
  assert.equal(submitted.status, 200);
  assert.match(await submitted.text(), /data-task-state="paused"/u);
  const stored = await database.query(
    `SELECT count(*)::int AS count FROM subscriber WHERE email_normalised = 'pausedrender@gmail.com'`,
  );
  assert.equal(stored.rows[0].count, 0);
  const confirm = await post('/partners/apply', { token: 'any-link' });
  assert.match(
    await confirm.text(),
    /data-task-state="(?:paused|link-invalid)"/u,
  );
  const dashboard = await get('/partners/dashboard?t=invalid');
  assert.equal(dashboard.status, 503);
  assert.match(await dashboard.text(), /The partner programme is paused/u);
  const signup = await get('/partners/signup');
  assert.doesNotMatch(await signup.text(), /challenges\.cloudflare\.com/u);
});

test('with partners.enabled off /partners renders in full and its apply buttons lead to the paused application', async () => {
  await app.stop();
  await database.query(
    `INSERT INTO campaign_flag (key, enabled, updated_by)
     VALUES ('partners.enabled', false, 'partner-pages-test')
     ON CONFLICT (key) DO UPDATE SET enabled = false`,
  );
  app = await startApp();
  const response = await get('/partners');
  assert.equal(response.status, 200);
  const html = await response.text();
  assertPartnerCards(html, getCampaignSettings().partners.commissionBps);
  assert.equal(
    [...partnerFaq(html).matchAll(/<details\b/gu)].length,
    6,
    'the FAQ renders in full',
  );
  const text = visibleText(html);
  for (const section of partnerProgrammeContent.sections)
    assert.ok(text.includes(section.heading), section.heading);
  assert.match(html, /href="\/partners\/apply"/u);
  for (const kind of ['creator', 'vendor']) {
    const paused = await get(`/partners/apply?kind=${kind}`);
    assert.equal(paused.status, 200);
    const pausedHtml = await paused.text();
    assert.match(pausedHtml, /data-task-state="paused"/u);
    assert.ok(visibleText(pausedHtml).includes(partnersCopy.apply.paused));
    assert.doesNotMatch(pausedHtml, /data-partner-application/u);
    assert.deepEqual(replyLines(pausedHtml), []);
  }
});
