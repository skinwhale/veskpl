// GATE-2 run 1, finding G2-1-T1. docs/architecture/fallbacks.md, "Referral
// attribution silently stops": CI asserts `/r/{CODE}` → signed state → edge
// after OpenID. This drives the built app as a browser would: the partner
// short link, the rendered landing's signed capture, the Steam start form,
// Steam's answer and the callback, then reads the edge it wrote. A member's
// own link (`/?ref=`) takes the same path from the landing page on.
// GATE-3 run 1, findings G3-1-B1 and G3-1-T2: the comparison form, its presets
// and its typed price, with JavaScript on and off, keeps the signed capture.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { containerOwnerArguments } from './helpers/container-owner.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { projectRoot } from './helpers/rendered-site.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { freshSteamId64 } from './helpers/steam-sign-in.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';

const steamEndpoint = 'https://steamcommunity.com/openid/login';
const partnerCode = 'RENDEREDREF2';

/** The name and value of every input in the rendered Steam start form. */
function startForm(html) {
  const form =
    /<form action="\/auth\/steam\/start" method="post">([\s\S]*?)<\/form>/u.exec(
      html,
    )?.[1];
  assert.ok(form, 'the landing page renders the Steam start form');
  const fields = new globalThis.URLSearchParams();
  for (const [input] of form.matchAll(/<input\b[^>]*>/gu)) {
    const name = /\bname="([^"]*)"/u.exec(input)?.[1];
    if (name !== undefined)
      fields.append(name, /\bvalue="([^"]*)"/u.exec(input)?.[1] ?? '');
  }
  return fields;
}

/** The built app, with Steam's `check_authentication` answered `is_valid`. */
async function startAttributionApp(t, fixture, host = '127.0.0.1') {
  const app = await startAppServer({
    label: 'Rendered referral attribution',
    readyPath: '/privacy',
    nodeArguments: [
      '--import',
      'data:text/javascript,' +
        encodeURIComponent(`
        const fetchNetwork = globalThis.fetch;
        globalThis.fetch = (url, options) =>
          url === '${steamEndpoint}'
            ? Promise.resolve(new Response('ns:http://specs.openid.net/auth/2.0\\nis_valid:true\\n'))
            : fetchNetwork(url, options);
      `),
    ],
    env: (port) => ({
      ADMIN_CREDENTIAL: randomBytes(32).toString('hex'),
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: fixture.databaseUrl,
      EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
      HOST: host,
      IP_PREFIX_PEPPER: randomBytes(32).toString('hex'),
      NODE_ENV: 'test',
      P1_ALERT_WEBHOOK_TOKEN: 'local-only-alert-token',
      P1_ALERT_WEBHOOK_URL: 'http://127.0.0.1:9/local-only-alert-sink',
      REFERRAL_SIGNING_SECRET: randomBytes(32).toString('hex'),
      RESEND_API_KEY: 'fixture-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    }),
  });
  t.after(app.stop);
  const origin = `http://127.0.0.1:${app.port}`;
  const request = (path, { cookie, body } = {}) =>
    globalThis.fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(cookie === undefined ? {} : { Cookie: cookie }),
        ...(body === undefined ? {} : { Origin: origin }),
      },
      body,
      redirect: 'manual',
    });
  return { port: app.port, request };
}

/** Press "Sign in with Steam" with `fields`, and return from Steam. */
async function returnFromSteam(request, fields, steamId64) {
  const start = await request('/auth/steam/start', { body: fields });
  assert.equal(start.status, 303);
  const cookie = start.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(cookie);
  const steam = new URL(start.headers.get('location'));
  assert.equal(steam.origin + steam.pathname, steamEndpoint);
  const returned = new URL(steam.searchParams.get('openid.return_to'));
  const id = `https://steamcommunity.com/openid/id/${steamId64}`;
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z');
  for (const [key, value] of Object.entries({
    ns: 'http://specs.openid.net/auth/2.0',
    mode: 'id_res',
    op_endpoint: steamEndpoint,
    claimed_id: id,
    identity: id,
    return_to: returned.href,
    response_nonce: timestamp + randomBytes(20).toString('base64'),
    assoc_handle: '1234567890',
    signed:
      'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    sig: globalThis.Buffer.from('fixture-signature').toString('base64'),
  }))
    returned.searchParams.set(`openid.${key}`, value);
  const callback = await request(returned.pathname + returned.search, {
    cookie,
  });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), '/');
}

const edgeQuery = `SELECT e.referrer_id::text, e.partner_id::text, e.state,
    e.attribution_method
  FROM referral_edge e JOIN subscriber s ON s.id = e.referred_id
  WHERE s.steam_id64 = $1`;

test(
  'a partner short link and a member link each reach an edge through the rendered landing, Steam start and callback',
  { timeout: 180_000 },
  async (t) => {
    await ensureAppBuild();
    const fixture = await migratedDatabase('GATE-2-rendered-attribution');
    t.after(fixture.dispose);
    const now = new Date();
    const memberReferrer = await submitMemberEmail(fixture.app, now);
    await verifyFixtureMember(fixture.app, now, memberReferrer.token);
    const memberCode = (
      await fixture.owner.readOne({
        text: 'SELECT referral_code FROM subscriber WHERE id = $1',
        values: [memberReferrer.id],
      })
    )?.referral_code;
    assert.match(memberCode ?? '', /^[A-Z0-9]{12}$/u);
    const partnerReferrer = await submitMemberEmail(fixture.app, now);
    await verifyFixtureMember(fixture.app, now, partnerReferrer.token);
    const { partnerId } = await seedPartnerDashboard(
      {
        query: async (text, values) =>
          text.startsWith('SELECT')
            ? { rows: await fixture.owner.list({ text, values }, 1) }
            : fixture.owner.execute({ text, values }),
      },
      partnerReferrer.id,
      fixture.databaseUrl,
      partnerCode,
    );
    await fixture.owner.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', true, 'gate-2-rendered-attribution'),
               ('partners.enabled', true, 'gate-2-rendered-attribution')`,
    });

    const { request } = await startAttributionApp(t, fixture);

    /** Land on `path`, press "Sign in with Steam", and return from Steam. */
    async function signInFrom(path, steamId64) {
      const landing = await request(path);
      assert.equal(landing.status, 200, path);
      const fields = startForm(await landing.text());
      await returnFromSteam(request, fields, steamId64);
      return fields;
    }
    const edgeOf = (steamId64) =>
      fixture.owner.readOne({ text: edgeQuery, values: [steamId64] });

    const short = await request(`/r/${partnerCode.toLowerCase()}`);
    assert.equal(short.status, 302);
    const shortLanding = short.headers.get('location');
    assert.equal(shortLanding, `/?ref=${partnerCode}`);
    const partnerFriend = freshSteamId64();
    const partnerFields = await signInFrom(shortLanding, partnerFriend);
    assert.match(
      partnerFields.get('referral_capture') ?? '',
      /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u,
      'the landing signs the capture the short link carries',
    );
    assert.deepEqual(await edgeOf(partnerFriend), {
      referrer_id: partnerReferrer.id,
      partner_id: partnerId,
      state: 'attributed',
      attribution_method: 'link',
    });

    const memberFriend = freshSteamId64();
    await signInFrom(`/?ref=${memberCode}`, memberFriend);
    assert.deepEqual(await edgeOf(memberFriend), {
      referrer_id: memberReferrer.id,
      partner_id: null,
      state: 'attributed',
      attribution_method: 'link',
    });

    // Control: the same round trip from an unknown short code lands on `/`
    // and writes no edge, so the edges above came from the capture.
    const unknown = await request('/r/NOSUCHCODE2');
    assert.equal(unknown.headers.get('location'), '/');
    const unattributed = freshSteamId64();
    await signInFrom('/', unattributed);
    assert.equal(await edgeOf(unattributed), null);
  },
);

const execFileAsync = promisify(execFile);
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';

async function startBrowser(t) {
  const name = `velskins-attribution-playwright-${process.pid}`;
  await execFileAsync('docker', [
    'run',
    '-d',
    '--rm',
    '--name',
    name,
    ...containerOwnerArguments(),
    '--add-host',
    'host.docker.internal:host-gateway',
    '--publish',
    '127.0.0.1::3000',
    '--volume',
    `${projectRoot}:/work:ro`,
    '--workdir',
    '/work',
    playwrightImage,
    '/work/node_modules/.bin/playwright',
    'run-server',
    '--host',
    '0.0.0.0',
    '--port',
    '3000',
  ]);
  t.after(() => execFileAsync('docker', ['stop', name]));
  const port = await publishedPort(name, 3000);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { stdout } = await execFileAsync('docker', ['logs', name]);
    if (stdout.includes('Listening on')) break;
    await delay(100);
  }
  const browser = await connectBrowser(`ws://127.0.0.1:${port}/`, {
    timeout: 15_000,
  });
  t.after(() => browser.close());
  return browser;
}

/** The `ref` and `utm` a signed capture holds (its payload is not secret). */
function signedCapture(field) {
  const [payload] = (field ?? '').split('.');
  const { ref, utm } = JSON.parse(
    globalThis.Buffer.from(payload, 'base64url').toString('utf8'),
  );
  return { ref, utm };
}

test(
  'the comparison form keeps the signed capture and an edge is written, for a preset and a typed price, with JavaScript on and off',
  { timeout: 300_000 },
  async (t) => {
    await ensureAppBuild();
    const fixture = await migratedDatabase('GATE-3-comparison-attribution');
    t.after(fixture.dispose);
    const now = new Date();
    const referrer = await submitMemberEmail(fixture.app, now);
    await verifyFixtureMember(fixture.app, now, referrer.token);
    const code = (
      await fixture.owner.readOne({
        text: 'SELECT referral_code FROM subscriber WHERE id = $1',
        values: [referrer.id],
      })
    )?.referral_code;
    assert.match(code ?? '', /^[A-Z0-9]{12}$/u);
    await fixture.owner.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', true, 'gate-3-comparison-attribution'),
               ('payout.figures', true, 'gate-3-comparison-attribution')`,
    });
    const { port, request } = await startAttributionApp(t, fixture, '0.0.0.0');
    const browserOrigin = `http://host.docker.internal:${port}`;
    const browser = await startBrowser(t);
    const landing = `/?ref=${code}&utm_source=gate3&utm_campaign=comparison`;
    const expected = {
      ref: code,
      utm: { source: 'gate3', campaign: 'comparison' },
    };

    for (const javaScriptEnabled of [false, true])
      for (const path of ['preset', 'typed']) {
        const label = `${path} price, JavaScript ${javaScriptEnabled ? 'on' : 'off'}`;
        const context = await browser.newContext({ javaScriptEnabled });
        const page = await context.newPage();
        // Nothing leaves the test: no Turnstile or other third-party load.
        await page.route(
          (url) => url.origin !== browserOrigin,
          (route) => route.abort(),
        );
        await page.goto(browserOrigin + landing);
        if (javaScriptEnabled)
          await page.waitForFunction(
            () => !!globalThis.customElements.get('velskins-comparison'),
          );
        const price = path === 'preset' ? '300' : '347';
        if (path === 'preset') {
          await page
            .locator(`#comparison button[name="price"][value="${price}"]`)
            .press('Enter');
        } else {
          await page.locator('#comparison-price').fill(price);
          await page.locator('#comparison-price').press('Enter');
        }
        if (javaScriptEnabled && path === 'preset') {
          // The island shows a preset in the page; the address stays.
          await page.waitForFunction(
            (value) =>
              globalThis.document
                .querySelector(
                  `#comparison button[name="price"][value="${value}"]`,
                )
                ?.getAttribute('aria-pressed') === 'true',
            price,
          );
          assert.equal(page.url(), browserOrigin + landing, label);
        } else {
          await page.waitForURL(
            (url) => url.searchParams.get('price') === price,
          );
          const query = new URL(page.url()).searchParams;
          assert.equal(query.get('ref'), code, label);
          assert.equal(query.get('utm_source'), 'gate3', label);
          assert.equal(query.get('utm_campaign'), 'comparison', label);
        }
        const fields = new globalThis.URLSearchParams(
          await page.evaluate(() =>
            [
              ...(globalThis.document
                .querySelector('form[action="/auth/steam/start"]')
                ?.querySelectorAll('input[name]') ?? []),
            ].map((input) => [input.name, input.value]),
          ),
        );
        await context.close();
        assert.deepEqual(
          signedCapture(fields.get('referral_capture')),
          expected,
          `the page the comparison form opened signs the same capture: ${label}`,
        );
        const friend = freshSteamId64();
        await returnFromSteam(request, fields, friend);
        assert.deepEqual(
          await fixture.owner.readOne({ text: edgeQuery, values: [friend] }),
          {
            referrer_id: referrer.id,
            partner_id: null,
            state: 'attributed',
            attribution_method: 'link',
          },
          label,
        );
      }
  },
);

/** The hidden fields of each comparison form on a rendered landing. */
function comparisonForms(html) {
  return [
    ...html.matchAll(
      /<form\b[^>]*\baction="\/#comparison"[^>]*>([\s\S]*?)<\/form>/gu,
    ),
  ].map(([, form]) => {
    const fields = new globalThis.URLSearchParams();
    for (const [input] of form.matchAll(/<input\b[^>]*>/gu)) {
      if (!/\btype="hidden"/u.test(input)) continue;
      const name = /\bname="([^"]*)"/u.exec(input)?.[1];
      if (name !== undefined)
        fields.append(name, /\bvalue="([^"]*)"/u.exec(input)?.[1] ?? '');
    }
    const price = /<button\b[^>]*\bname="price"[^>]*\bvalue="([^"]*)"/u.exec(
      form,
    )?.[1];
    return { fields, price };
  });
}

/** The referral and campaign fields a comparison form carries. */
function carriedFields(fields) {
  return [...fields].filter(
    ([name]) => name === 'ref' || name.startsWith('utm_'),
  );
}

test(
  'pre-PR R1-B1: the cached landing gives each request its own comparison ref and utm, and the edge goes to its own referrer',
  { timeout: 180_000 },
  async (t) => {
    await ensureAppBuild();
    const fixture = await migratedDatabase(
      'GATE-3-comparison-cache-attribution',
    );
    t.after(fixture.dispose);
    const now = new Date();
    const referrers = [];
    for (let index = 0; index < 2; index += 1) {
      const member = await submitMemberEmail(fixture.app, now);
      await verifyFixtureMember(fixture.app, now, member.token);
      const code = (
        await fixture.owner.readOne({
          text: 'SELECT referral_code FROM subscriber WHERE id = $1',
          values: [member.id],
        })
      )?.referral_code;
      assert.match(code ?? '', /^[A-Z0-9]{12}$/u);
      referrers.push({ id: member.id, code });
    }
    const [first, second] = referrers;
    await fixture.owner.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', true, 'gate-3-comparison-cache'),
               ('payout.figures', true, 'gate-3-comparison-cache')`,
    });
    // One server, so the second landing can be served from the render cache
    // the first one filled.
    const { request } = await startAttributionApp(t, fixture);
    const land = async (path) => {
      const response = await request(path);
      assert.equal(response.status, 200, path);
      const forms = comparisonForms(await response.text());
      assert.ok(forms.length > 1, `${path} renders the comparison forms`);
      return forms;
    };

    const cases = [
      // First, a landing whose forms carry nothing fills the `ref` entry.
      ['/?ref=not-a-code', []],
      [
        `/?ref=${first.code}&utm_source=alpha&utm_campaign=one`,
        [
          ['ref', first.code],
          ['utm_source', 'alpha'],
          ['utm_campaign', 'one'],
        ],
      ],
      [
        `/?ref=${second.code}&utm_source=beta`,
        [
          ['ref', second.code],
          ['utm_source', 'beta'],
        ],
      ],
      [`/?ref=${first.code}`, [['ref', first.code]]],
      ['/?utm_source=gamma', [['utm_source', 'gamma']]],
      ['/?utm_medium=delta', [['utm_medium', 'delta']]],
      ['/', []],
    ];
    // Each landing twice, so every one of them is also served from the cache.
    for (const round of [1, 2])
      for (const [path, expected] of cases)
        for (const { fields } of await land(path))
          assert.deepEqual(
            carriedFields(fields),
            expected,
            `${path}, request ${round}`,
          );

    // The second referrer's comparison preset opens a page that signs the
    // second referrer's capture, and the sign-in from it is theirs.
    const [preset] = await land(`/?ref=${second.code}&utm_source=beta`);
    assert.ok(preset.price);
    const query = new globalThis.URLSearchParams(preset.fields);
    query.set('price', preset.price);
    const opened = await request(`/?${query}`);
    assert.equal(opened.status, 200);
    const fields = startForm(await opened.text());
    assert.deepEqual(signedCapture(fields.get('referral_capture')), {
      ref: second.code,
      utm: { source: 'beta' },
    });
    const friend = freshSteamId64();
    await returnFromSteam(request, fields, friend);
    assert.deepEqual(
      await fixture.owner.readOne({ text: edgeQuery, values: [friend] }),
      {
        referrer_id: second.id,
        partner_id: null,
        state: 'attributed',
        attribution_method: 'link',
      },
    );
  },
);

// E4-15: an invite code survives moving between pages. In a browser, with
// JavaScript off and on: the partner short link, the landing, a click on the
// header's Partners link, and a press of the header's "Sign in with Steam"
// there. The browser's own submission goes through Steam start and the
// callback, and the edge goes to the partner. A member who already exists
// gets no new edge.
test(
  'E4-15: /r/{CODE} → landing → Partners → the header sign-in writes one edge to the right referrer, with JavaScript off and on',
  { timeout: 300_000 },
  async (t) => {
    await ensureAppBuild();
    const fixture = await migratedDatabase('E4-15-carried-attribution');
    t.after(fixture.dispose);
    const now = new Date();
    const partnerReferrer = await submitMemberEmail(fixture.app, now);
    await verifyFixtureMember(fixture.app, now, partnerReferrer.token);
    const { partnerId } = await seedPartnerDashboard(
      {
        query: async (text, values) =>
          text.startsWith('SELECT')
            ? { rows: await fixture.owner.list({ text, values }, 1) }
            : fixture.owner.execute({ text, values }),
      },
      partnerReferrer.id,
      fixture.databaseUrl,
      partnerCode,
    );
    const memberReferrer = await submitMemberEmail(fixture.app, now);
    await verifyFixtureMember(fixture.app, now, memberReferrer.token);
    const memberCode = (
      await fixture.owner.readOne({
        text: 'SELECT referral_code FROM subscriber WHERE id = $1',
        values: [memberReferrer.id],
      })
    )?.referral_code;
    assert.match(memberCode ?? '', /^[A-HJ-NP-Z2-9]{12}$/u);
    await fixture.owner.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', true, 'e4-15-carried-attribution'),
               ('partners.enabled', true, 'e4-15-carried-attribution')`,
    });
    const { port, request } = await startAttributionApp(t, fixture, '0.0.0.0');
    const browserOrigin = `http://host.docker.internal:${port}`;
    const browser = await startBrowser(t);
    const edgesOf = (steamId64) =>
      fixture.owner.list({ text: edgeQuery, values: [steamId64] }, 10);

    /**
     * Opens `start` in a browser, clicks the header's Partners link, presses
     * the header's "Sign in with Steam" there, and returns the fields the
     * browser posted, with the address it posted them from.
     */
    async function browseAndSignIn(start, javaScriptEnabled) {
      const context = await browser.newContext({
        javaScriptEnabled,
        viewport: { width: 1440, height: 900 },
      });
      try {
        const page = await context.newPage();
        // Nothing leaves the test: no Turnstile or other third-party load.
        await page.route(
          (url) => url.origin !== browserOrigin,
          (route) => route.abort(),
        );
        let posted;
        await page.route('**/auth/steam/start', async (route) => {
          posted = route.request().postData();
          await route.fulfill({ status: 204 });
        });
        await page.goto(browserOrigin + start);
        await page
          .locator('header .site-nav a', { hasText: 'Partners' })
          .click();
        await page.waitForURL((url) => url.pathname === '/partners');
        const partnersUrl = new URL(page.url());
        await page
          .locator('header .site-header__buttons form button[type="submit"]')
          .click();
        await expectPosted(() => posted);
        return {
          fields: new globalThis.URLSearchParams(posted),
          partnersUrl,
        };
      } finally {
        await context.close();
      }
    }

    for (const javaScriptEnabled of [false, true]) {
      const label = `JavaScript ${javaScriptEnabled ? 'on' : 'off'}`;
      const short = await request(`/r/${partnerCode}`);
      assert.equal(short.status, 302, label);
      assert.equal(short.headers.get('location'), `/?ref=${partnerCode}`);
      const { fields, partnersUrl } = await browseAndSignIn(
        `/r/${partnerCode}`,
        javaScriptEnabled,
      );
      assert.equal(partnersUrl.searchParams.get('ref'), partnerCode, label);
      assert.deepEqual(
        signedCapture(fields.get('referral_capture')),
        { ref: partnerCode, utm: null },
        `${label}: the Partners page signs the code the landing carried`,
      );
      const friend = freshSteamId64();
      await returnFromSteam(request, fields, friend);
      assert.deepEqual(
        await edgesOf(friend),
        [
          {
            referrer_id: partnerReferrer.id,
            partner_id: partnerId,
            state: 'attributed',
            attribution_method: 'link',
          },
        ],
        label,
      );

      // The same friend, now a member, comes back through another code and
      // signs in from Partners again: still the one first edge.
      const again = await browseAndSignIn(
        `/?ref=${memberCode}`,
        javaScriptEnabled,
      );
      assert.equal(
        signedCapture(again.fields.get('referral_capture')).ref,
        memberCode,
      );
      await returnFromSteam(request, again.fields, friend);
      assert.deepEqual(
        await edgesOf(friend),
        [
          {
            referrer_id: partnerReferrer.id,
            partner_id: partnerId,
            state: 'attributed',
            attribution_method: 'link',
          },
        ],
        `${label}: a member who already exists gets no new edge`,
      );
    }

    // A member who already exists without an edge gets none either.
    const existing = freshSteamId64();
    const plain = await request('/partners');
    assert.equal(plain.status, 200);
    await returnFromSteam(
      request,
      headerStartForm(await plain.text()),
      existing,
    );
    assert.deepEqual(await edgesOf(existing), []);
    const carried = await request(`/partners?ref=${memberCode}`);
    const carriedFields = headerStartForm(await carried.text());
    assert.equal(
      signedCapture(carriedFields.get('referral_capture')).ref,
      memberCode,
    );
    await returnFromSteam(request, carriedFields, existing);
    assert.deepEqual(await edgesOf(existing), []);
  },
);

/** Waits until the browser's Steam start submission was seen. */
async function expectPosted(read) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (read() !== undefined) return;
    await delay(100);
  }
  assert.fail('the header form posted to /auth/steam/start');
}

/** The name and value of every input in the header bar's Steam form. */
function headerStartForm(html) {
  const form =
    /<form\b[^>]*\bclass="site-header__account[^"]*"[^>]*\baction="\/auth\/steam\/start"[^>]*>([\s\S]*?)<\/form>/u.exec(
      html,
    )?.[1];
  assert.ok(form, 'the page renders the header Steam form');
  const fields = new globalThis.URLSearchParams();
  for (const [input] of form.matchAll(/<input\b[^>]*>/gu)) {
    const name = /\bname="([^"]*)"/u.exec(input)?.[1];
    if (name !== undefined)
      fields.append(name, /\bvalue="([^"]*)"/u.exec(input)?.[1] ?? '');
  }
  return fields;
}
