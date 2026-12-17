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
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { Pool } from 'pg';
import { startBrowserServer } from '../scripts/design/full-contact-sheet.mjs';
import {
  atRestContext,
  designThemes,
  settlePage,
} from '../scripts/design/layout-checks.mjs';
import { partnersCopy } from '../src/copy/partners.ts';
import { partnerApplicationFieldNames } from '../src/server/partner/fields.ts';
import { createPool } from '../src/server/db/pool.ts';
import { displayNameDisclosureVersion } from '../src/server/partner/config.ts';
import { partnerIntakeJob } from '../src/server/partner/intake-job.ts';
import { createPartnerLeaderboardJob } from '../src/server/partner/leaderboard.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import { insertPartner } from './helpers/partner-review-fixture.ts';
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

let admin;
let database;
let name;
let appUrl;
let app;

async function startApp() {
  return startAppServer({
    label: 'Partner pages',
    readyPath: '/privacy',
    cwd: root,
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
      RESEND_SENDING_DOMAIN: 'send.valstara.com',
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
  admin = new Pool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  database = new Pool({ connectionString: fixtureUrl.toString() });
  // pg-pool's end() resolves before its clients' sockets close, so the
  // teardown's pg_terminate_backend can reach a backend this pool is still
  // closing; pg-pool re-emits that as 'error' on the pool, which crashes the
  // file with no listener. Query errors still reject their own promises.
  database.on('error', () => undefined);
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
const get = (path) => globalThis.fetch(origin() + path);
// A plain HTML form submission, as a browser with JavaScript off sends it.
// The addresses are at a domain with a published MX record, as the signup
// rendered tests use, because the app runs the real domain screen.
const post = (path, fields) =>
  globalThis.fetch(origin() + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: origin(),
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
    ['full_name', 'Rendered Maya'],
    ['email_address', 'renderedmaya@gmail.com'],
    ['country_of_residence', 'SE'],
    ['partner_type', 'creator'],
    ['channels', 'tiktok'],
    ['channels', 'discord'],
    ['handles', '@rendered-maya'],
    ['audience_size', '1k_10k'],
    ['promotion_plan', 'Weekly price round-ups for my community.'],
    ['requested_code', 'RENDERMAYA'],
    ['age_confirmed', 'yes'],
    ['programme_terms_agreed', 'yes'],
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
  for (const statement of [
    'You recommend. Your audience saves. You earn 10% of what they buy.',
    'until one year after public launch',
    'One level only',
    "covered by Valstara's guarantee",
    'there is no lifetime lock',
    'Commission starts with eligible early-access orders from 12 September 2027.',
    "more than triple GameSeal's commission rate on subscriptions",
    'double the rate of G2A and Eneba',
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
  // The country is a plain dropdown, with no preselected country.
  assert.match(form, /<select\b[^>]*name="country_of_residence"/u);
  assert.doesNotMatch(form, /<option value="[A-Z]{2}"[^>]*selected/u);
  const text = visibleText(form);
  assert.ok(text.includes(partnersCopy.apply.membership.waitlist));
  assert.ok(text.includes(partnersCopy.apply.ageStatement));
  // giveaway.open is off by default, so no giveaway claim is made.
  assert.ok(!text.includes(partnersCopy.apply.freeEntryDisclosure));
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
      !['channels', 'age_confirmed', 'programme_terms_agreed'].includes(name),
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

test('a refused code returns the form with the typed values and the alternatives, with no JavaScript', async (t) => {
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
    await page.locator('form').evaluate((form, controls) => {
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
    applicationFields({ requested_code: 'netflixdeals' }),
  );
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('set-cookie'), null);
  const html = await response.text();
  const form = applicationForm(html);
  assert.match(form, /name="full_name"[^>]*value="Rendered Maya"/u);
  assert.match(
    form,
    /name="email_address"[^>]*value="renderedmaya@gmail.com"/u,
  );
  assert.match(form, /name="requested_code"[^>]*value="netflixdeals"/u);
  assert.match(form, /name="handles"[^>]*value="@rendered-maya"/u);
  assert.match(form, /<option value="SE" selected/u);
  assert.match(form, /<option value="creator" selected/u);
  assert.match(form, /<option value="1k_10k" selected/u);
  assert.match(form, /value="tiktok" checked/u);
  assert.match(form, /value="discord" checked/u);
  assert.doesNotMatch(form, /value="youtube" checked/u);
  assert.ok(visibleText(form).includes(partnersCopy.apply.errors.blocked));
  const alternatives = /data-code-alternatives[^>]*>([\s\S]*?)<\/div>/u.exec(
    form,
  );
  assert.ok(alternatives, 'the alternatives are listed');
  const codes = [
    ...alternatives[1].matchAll(
      /<li class="partner-apply__alternative[^"]*"[^>]*>([A-Z0-9]{4,16})<\/li>/gu,
    ),
  ].map((match) => match[1]);
  assert.ok(codes.length >= 1 && codes.length <= 3, String(codes));
  // Nothing was stored for the refused application.
  const stored = await database.query(
    `SELECT count(*)::int AS count FROM subscriber WHERE email_normalised = 'renderedmaya@gmail.com'`,
  );
  assert.equal(stored.rows[0].count, 0);

  // The visitor takes an alternative and submits again: accepted.
  const accepted = await nativeSubmit(
    '/partners/apply',
    applicationFields({ requested_code: codes[0] }),
  );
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
    `SELECT p.status, p.requested_code, p.confirmation_token_id
     FROM partner p JOIN subscriber s ON s.id = p.subscriber_id
     WHERE s.email_normalised = 'renderedmaya@gmail.com'`,
  );
  assert.equal(partner.rows.length, 1);
  assert.equal(partner.rows[0].status, 'unconfirmed');
  assert.equal(partner.rows[0].requested_code, codes[0]);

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

test('dashboard recovery is Turnstile-first and returns the same rendered acknowledgement for eligible and unknown addresses', async () => {
  const subscriberId = randomUUID();
  const address = 'rendereddashboard@gmail.com';
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status, verified_at, referral_code)
      VALUES ($1, $2, $2, 'gmail.com', 'verified', CURRENT_TIMESTAMP, 'DBVIEWER2345')`,
    [subscriberId, address],
  );
  const original = await seedPartnerDashboard(
    database,
    subscriberId,
    process.env.EMAIL_TOKEN_SECRET,
  );
  const referredId = randomUUID();
  const referredEmail = 'dashboard-referred@example.test';
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status,
      verified_at, referral_code, referred_by_id)
     VALUES ($1, $2, $2, 'example.test', 'verified', '2026-11-05T10:01:00Z',
      'DBFRIEND2345', $3)`,
    [referredId, referredEmail, subscriberId],
  );
  await database.query(
    `INSERT INTO referral_edge (id, referrer_id, referred_id, state, reward_state,
      created_at, confirmed_at, partner_id, welcome_discount_pct, signup_confirmed_count)
     VALUES ($1, $2, $3, 'confirmed', 'none', '2026-11-05T10:00:00Z',
      '2026-11-05T10:01:00Z', $4, 15, 0)`,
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
    otherPartner = await insertPartner(
      { owner },
      {
        status: 'active',
        fullName: 'Private Application Name',
      },
    );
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
  const recoveryPath = '/partners/apply?operation=dashboard-recovery';
  const dashboardPath = '/partners/dashboard';
  const form = await (
    await get(recoveryPath + '&t=never-render-this-bearer')
  ).text();
  assert.match(form, /name="email_address"/u);
  assert.match(form, /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/u);
  assert.doesNotMatch(
    form,
    /never-render-this-bearer|name="token"|name="full_name"/u,
  );

  const bucketCount = () =>
    database.query(
      "SELECT count(*)::int AS count FROM rate_limit_bucket WHERE key LIKE 'partner-dashboard:recover:%'",
    );
  const startBuckets = await bucketCount();
  const challengeFailed = await post(recoveryPath, { email_address: address });
  assert.equal(challengeFailed.status, 400);
  assert.match(
    visibleText(await challengeFailed.text()),
    /confirm that request/u,
  );
  assert.deepEqual((await bucketCount()).rows, startBuckets.rows);

  const known = await post(recoveryPath, {
    email_address: 'R.E.N.D.E.R.E.D.DASHBOARD+alias@gmail.com',
    turnstile_token: 'ok',
  });
  const unknown = await post(recoveryPath, {
    email_address: 'unknown-rendered@example.test',
    turnstile_token: 'ok',
  });
  assert.equal(known.status, 200);
  assert.equal(unknown.status, known.status);
  const acknowledgement = await known.text();
  assert.equal(await unknown.text(), acknowledgement);
  assert.match(
    acknowledgement,
    /match your address to an eligible partnership/u,
  );
  assert.doesNotMatch(
    acknowledgement,
    /challenges\.cloudflare\.com|rendereddashboard@gmail/u,
  );
  assert.equal(known.headers.get('set-cookie'), null);

  const limited = await post(recoveryPath, {
    email_address: address,
    turnstile_token: 'fresh-challenge',
  });
  assert.equal(limited.status, 429);
  await drainIntake();
  const sends = await database.query(
    "SELECT payload FROM email_send WHERE template = 'partner_dashboard_link' AND subscriber_id = $1",
    [subscriberId],
  );
  assert.equal(sends.rows.length, 1);
  const replacementId = sends.rows[0].payload.token_id;
  assert.deepEqual(sends.rows[0].payload, { token_id: replacementId });
  const replacement = deriveEmailToken(
    replacementId,
    process.env.EMAIL_TOKEN_SECRET,
  );

  const show = (token) => get(`${dashboardPath}?t=${token}`);
  const valid = await show(replacement);
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get('set-cookie'), null);
  assert.equal(valid.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(valid.headers.get('cache-control'), 'private, no-store');
  assert.equal(valid.headers.get('x-robots-tag'), 'noindex');
  const html = await valid.text();
  assert.match(visibleText(html), /https:\/\/valstara\.com\/r\/DASHBOARD2345/u);
  assert.match(
    visibleText(html),
    /Commission starts with eligible early-access orders from 12 September 2027\./u,
  );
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
  const oldClaims = `${original.partnerId}.${replacementId}.${randomUUID()}`;
  const oldSignature = deriveEmailToken(
    `partner_dashboard_settings:${oldClaims}`,
    process.env.EMAIL_TOKEN_SECRET,
  );
  const earlier = await post(dashboardPath, {
    settings_token: `${oldClaims}.${oldSignature}`,
    display_name: 'Old form overwrite',
    show_on_leaderboard: 'yes',
  });
  assert.equal(earlier.status, 400);
  assert.match(await earlier.text(), /settings form has expired/u);
  assert.match(await (await show(replacement)).text(), /value="Earlier Name"/u);
  assert.ok(!html.includes(otherPartner.id));
  assert.ok(!html.includes(otherPartner.subscriberId));
  assert.ok(!html.includes(otherPartner.email));
  assert.doesNotMatch(html, /Private Application Name|Current Nickname/u);
  const getRobots = await get('/robots.txt');
  assert.match(await getRobots.text(), /^Disallow: \/partners\/dashboard$/mu);
  const sitemap = await get('/sitemaps/pages.xml');
  assert.doesNotMatch(await sitemap.text(), /\/partners\/dashboard/u);

  const invalid = await show('invalid');
  const retired = await show(original.token);
  assert.equal(retired.status, invalid.status);
  const invalidHtml = await invalid.text();
  assert.doesNotMatch(
    invalidHtml,
    /Partner leaderboard|Earlier Name|Your rank/u,
  );
  const noBearer = await get(dashboardPath);
  assert.equal(await noBearer.text(), invalidHtml);
  for (const path of ['/partners/leaderboard', '/api/partners/leaderboard']) {
    const outside = await get(`${path}?t=${replacement}`);
    assert.equal(outside.status, 404, path);
    assert.doesNotMatch(await outside.text(), /Partner leaderboard|Your rank/u);
  }

  assert.equal(await retired.text(), invalidHtml);
  await database.query(
    "UPDATE verification_token SET expires_at = '2026-01-01T00:00:00Z' WHERE id = $1",
    [replacementId],
  );
  const expired = await show(replacement);
  assert.equal(expired.status, invalid.status);
  assert.equal(await expired.text(), invalidHtml);
  await database.query(
    "UPDATE partner SET status = 'terminated', status_changed_at = CURRENT_TIMESTAMP WHERE id = $1",
    [original.partnerId],
  );
  const terminated = await show(replacement);
  assert.equal(terminated.status, invalid.status);
  assert.equal(await terminated.text(), invalidHtml);
});

// E11.7-15 (D-074 Q1, review R1-N2): the page itself groups the weekly
// signups and the leaderboard's confirmed signups, so a count past 999 reads
// "1,200" in both tables, never "1200".
test('the dashboard groups weekly and leaderboard counts of 1,000 or more', async () => {
  const subscriberId = randomUUID();
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status, verified_at, referral_code)
      VALUES ($1, $2, $2, 'example.test', 'verified', '2026-11-01T00:00:00Z', 'FIGVIEWER2345')`,
    [subscriberId, 'figures-partner@example.test'],
  );
  const { partnerId, token } = await seedPartnerDashboard(
    database,
    subscriberId,
    process.env.EMAIL_TOKEN_SECRET,
    'FIGURES2345',
  );
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status,
      verified_at, referral_code, referred_by_id)
     SELECT gen_random_uuid(), 'figures-' || n || '@example.test',
      'figures-' || n || '@example.test', 'example.test', 'verified',
      '2026-11-17T10:01:00Z', 'FIGFRIEND' || n, $1
     FROM generate_series(1, 1200) n`,
    [subscriberId],
  );
  await database.query(
    `INSERT INTO referral_edge (id, referrer_id, referred_id, state, reward_state,
      created_at, confirmed_at, partner_id, welcome_discount_pct, signup_confirmed_count)
     SELECT gen_random_uuid(), $1, id, 'confirmed', 'none', '2026-11-17T10:00:00Z',
      '2026-11-17T10:01:00Z', $2, 15, 0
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

  const response = await get(`/partners/dashboard?t=${token}`);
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
  const send = (headers, path = '/partners/dashboard') =>
    globalThis.fetch(origin() + path, {
      method: 'POST',
      headers,
      body: new globalThis.URLSearchParams({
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
  assert.equal(
    (await send(matched, '/partners/apply?operation=dashboard-recovery'))
      .status,
    403,
  );
  const invalidToken = await send(matched);
  assert.equal(invalidToken.status, 400);
  assert.match(await invalidToken.text(), /settings form has expired/u);
});

test('both rendered receipts match for eligible, unknown and ineligible addresses during slow and failed processing', async () => {
  const ownerUrl = new URL(databaseUrl);
  ownerUrl.pathname = '/' + name;
  const owner = createPool(ownerUrl.toString());
  try {
    const active = await insertPartner(
      { owner },
      { status: 'active', email: 'intakeactive@gmail.com' },
    );
    const applicant = randomUUID();
    const departed = randomUUID();
    await database.query(
      `INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,referral_code)
       VALUES ($1,'intakeapplicant@gmail.com','intakeapplicant@gmail.com','gmail.com','verified',CURRENT_TIMESTAMP,'INTAKEAPP234'),
              ($2,'intakedeparted@gmail.com','intakedeparted@gmail.com','gmail.com','unsubscribed',CURRENT_TIMESTAMP,'INTAKELEFT23')`,
      [applicant, departed],
    );
    await database.query(
      `CREATE FUNCTION fixture_fail_partner_intake() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.purpose IN ('partner_application', 'partner_dashboard') THEN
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
      [
        '/partners/apply?operation=dashboard-recovery',
        'recovery',
        active.email,
        'intakeunknownrecovery@gmail.com',
        'intakedeparted@gmail.com',
        active.subscriberId,
      ],
    ]) {
      await database.query(
        "DELETE FROM rate_limit_bucket WHERE key LIKE 'partner:apply:ip:%' OR key LIKE 'partner-dashboard:recover:ip:%'",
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
                kind === 'application'
                  ? applicationFields({
                      email_address: email,
                      requested_code: 'INTAKEGATE',
                    })
                  : { email_address: email, turnstile_token: 'ok' },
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
      if (kind === 'recovery')
        assert.ok(!retry.rows.some((row) => row.email_normalised === unknown));
      const effects = await database.query(
        "SELECT id FROM email_send WHERE subscriber_id = $1 AND template IN ('partner_application_confirm','partner_dashboard_link')",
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
// application, recovery, dashboard and flyer take the redesign's task card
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
    line: box(card?.querySelector('.task-card__line')),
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
    const above = entry.after === 'line' ? m.line : m.heading;
    near(m.slot.top - above.bottom, 24, `${label} content 24px below`);
  }
}

test('every partner page renders on the redesign grid at rest at 390, 768, 1024 and 1440 in both themes', async (t) => {
  const subscriberId = randomUUID();
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status, verified_at, referral_code)
      VALUES ($1, $2, $2, 'example.test', 'verified', '2026-11-01T00:00:00Z', 'GEOVIEWER2345')`,
    [subscriberId, 'geometry-partner@example.test'],
  );
  const { token } = await seedPartnerDashboard(
    database,
    subscriberId,
    process.env.EMAIL_TOKEN_SECRET,
    'GEOMETRY2345',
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
      path: '/partners/apply?operation=dashboard-recovery',
      kind: 'task',
      state: 'dashboard-recovery',
    },
    {
      path: `/partners/dashboard?t=${token}`,
      kind: 'task',
      state: 'authenticated',
      pinned: true,
      slot: '.dashboard',
    },
    { path: '/partners/dashboard?t=invalid', kind: 'task', state: 'invalid' },
    {
      path: `/partners/dashboard/flyer?t=${token}`,
      kind: 'task',
      state: 'authenticated',
      slot: '.flyer',
      after: 'line',
    },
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
          if (entry.slot === '.flyer') {
            await page.emulateMedia({ media: 'print' });
            assert.equal(
              await page
                .locator('.task-picture')
                .evaluate(
                  (picture) => globalThis.getComputedStyle(picture).display,
                ),
              'none',
              `${label} task picture is hidden in print`,
            );
          }
        } finally {
          await context.close();
        }
      }
    }
  }
});

test('flag off shows an honest paused message and accepts nothing', async () => {
  await app.stop();
  await database.query(
    `INSERT INTO campaign_flag (key, enabled, updated_by)
     VALUES ('partners.enabled', false, 'partner-pages-test')`,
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
  const recovery = await get('/partners/apply?operation=dashboard-recovery');
  assert.equal(recovery.status, 503);
  assert.doesNotMatch(await recovery.text(), /challenges\.cloudflare\.com/u);
});
