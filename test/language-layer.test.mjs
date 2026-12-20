import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { parseLeaderboardSnapshot } from '../src/islands/leaderboard.ts';
import { createLeaderboardRoute } from '../src/pages/api/leaderboard.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createMarketingRoute } from '../src/pages/api/me/marketing.ts';
import { childSitemaps, sitemapIndexXml } from '../src/server/seo.ts';
import {
  createRenderCache,
  documentKinds,
  serveCachedRender,
} from '../src/server/cache/render.ts';
import {
  deriveEmailToken,
  hashEmailToken,
} from '../src/server/verification/token-derivation.ts';
import { displayNameDisclosureVersion } from '../src/server/partner/config.ts';
import { priceFixtureSite } from './helpers/price-fixture-site.mjs';
import { startAppServer } from './helpers/listen-port.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import {
  elements,
  documentOf,
  elementWith,
  fetchRoutes,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';

const htmlLang = (page) =>
  elementWith(documentOf(page.body), 'html')?.attribs.lang;
const tags = (html, name) =>
  elements(documentOf(html), (element) => element.name === name);
const alternatives = (page) =>
  Object.fromEntries(
    tags(page.body, 'link')
      .filter((link) => link.attribs.rel === 'alternate')
      .map(({ attribs }) => [attribs.hreflang, attribs.href]),
  );
const sitemap = (xml) =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/gu)].map(
    (match) => new URL(match[1]).pathname,
  );
test('the existing leaderboard poll preserves the anonymous snapshot', async () => {
  const request = new globalThis.Request(
    'https://valstara.com/api/leaderboard',
  );
  const snapshot = {
    asOf: '2026-12-05T09:00:00.000Z',
    entries: [{ rank: 1, displayHandle: 'handle', confirmedReferrals: 2345 }],
  };
  const route = createLeaderboardRoute({
    flags: { isEnabled: async () => true },
    snapshot: { read: () => snapshot },
    clock: () => new Date('2026-12-05T09:00:02.000Z'),
  });
  const response = await route({ request });
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ['as_of', 'entries']);
  const result = parseLeaderboardSnapshot(body);
  assert.deepEqual(result.entries, snapshot.entries);
});

test(
  'English crawlable and private routes retain their metadata and content',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite();
    const { port, dispose } = await startRenderedSiteServer({
      root,
    });
    t.after(dispose);
    const maps = await fetchRoutes(port, [
      '/sitemap.xml',
      '/robots.txt',
      ...Object.values(childSitemaps),
    ]);
    assert.equal(maps.get('/sitemap.xml').body, sitemapIndexXml());
    const indexable = Object.values(childSitemaps).flatMap((path) =>
      sitemap(maps.get(path).body),
    );
    const privatePaths = ['/me', '/verify', '/partners/dashboard'];
    const paths = [...indexable, ...privatePaths];
    const served = await fetchRoutes(port, paths);
    for (const path of paths) {
      const english = served.get(path);
      assert.equal(htmlLang(english), 'en', path);
    }
    assert.match(served.get('/').body, /name="marketing_opt_in"/u);
    assert.match(served.get('/giveaway/rules').body, /data-rules-sha256=/u);
  },
);

test(
  'English pages retain the exact robots and index, and the error pages on disk',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite();
    const { port, dispose } = await startRenderedSiteServer({
      root,
    });
    t.after(dispose);
    const paths = [
      '/',
      '/privacy',
      '/privacy/storage',
      '/terms',
      '/giveaway/rules',
      '/partners',
    ];
    const routes = await fetchRoutes(port, [
      '/robots.txt',
      '/sitemap.xml',
      '/missing',
      ...paths,
    ]);
    assert.equal(
      routes.get('/robots.txt').body,
      'User-agent: *\nDisallow: /api/admin/\nDisallow: /api/\nDisallow: /me\nDisallow: /verify\nDisallow: /partners/dashboard\n',
    );
    assert.equal(routes.get('/sitemap.xml').body, sitemapIndexXml());
    for (const path of paths) {
      const english = routes.get(path);
      assert.equal(english.status, 200, path);
      assert.equal(htmlLang(english), 'en', path);
      assert.deepEqual(alternatives(english), {}, path);
      assert.doesNotMatch(english.body, /site-language-menu/u, path);
      if (path !== '/')
        assert.equal(
          english.headers.get('cache-control'),
          'public, max-age=0',
          path,
        );
    }
    const notFound = routes.get('/missing');
    assert.equal(notFound.status, 404);
    assert.equal(
      notFound.body,
      await readFile(`${root}/dist/client/404.html`, 'utf8'),
    );
    for (const code of [404, 500]) {
      const page = await readFile(`${root}/dist/client/${code}.html`, 'utf8');
      assert.match(page, /<html lang="en"/u);
      assert.match(page, /<meta name="robots" content="noindex"/u);
      assert.doesNotMatch(page, /hreflang|site-language-menu/u);
    }
  },
);

test('warmed legal pages retain their cache policy', async () => {
  const documents = Object.fromEntries(
    documentKinds.map((kind) => [kind, createRenderCache()]),
  );
  const dependencies = {
    cache: createRenderCache(),
    documents,
    flags: async () => [],
  };
  const serve = (render) =>
    serveCachedRender(
      {
        method: 'GET',
        url: new URL('https://valstara.com/privacy'),
        locals: {},
      },
      render,
      dependencies,
    );
  const html = (code) => async () =>
    new globalThis.Response(`<html lang="${code}"></html>`, {
      headers: { 'Content-Type': 'text/html' },
    });
  const initial = await serve(html('en'));
  const english = await serve(html('en'));
  assert.equal(initial.headers.get('cache-control'), 'public, max-age=0');
  assert.equal(english.headers.get('cache-control'), 'public, max-age=0');
  assert.match(await english.text(), /lang="en"/u);
  const warmedBody = await initial.text();
  const duringOutage = await serve(async () => {
    throw new Error('The upstream renderer is unavailable');
  });
  assert.equal(duringOutage.status, 200);
  assert.equal(duringOutage.headers.get('cache-control'), 'public, max-age=0');
  assert.equal(await duringOutage.text(), warmedBody);
});

test(
  'every moved document renders from a cold app while PostgreSQL is unreachable',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite();
    const versions = (await readdir(join(root, 'src/content/giveaway-rules')))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `/giveaway/rules/${name.slice(0, -3)}`);
    assert.ok(versions.length > 0);
    const app = await startAppServer({
      label: 'Language layer without PostgreSQL',
      cwd: root,
      readyPath: '/sitemaps/pages.xml',
      env: () => ({
        ADMIN_CREDENTIAL: 'language-test-admin-credential-32-chars',
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unreachable',
        HOST: '127.0.0.1',
        IP_PREFIX_PEPPER: 'language-test-prefix-pepper',
        REFERRAL_SIGNING_SECRET: 'language-test-referral-secret',
        RESEND_API_KEY: 'language-test-resend-key',
        RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
        RESEND_KEY_MODE: 'test',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        RESEND_SENDING_DOMAIN: 'send.valstara.com',
        TURNSTILE_SECRET_KEY: 'language-test-turnstile-secret',
      }),
    });
    t.after(app.stop);
    const paths = [
      '/privacy',
      '/privacy/storage',
      '/terms',
      '/partners',
      '/giveaway/rules',
      ...versions,
    ];
    const routes = await fetchRoutes(app.port, paths);
    for (const path of paths) {
      const page = routes.get(path);
      assert.equal(page.status, 200, path);
      assert.equal(
        page.headers.get('cache-control'),
        'public, max-age=0',
        path,
      );
      assert.equal(htmlLang(page), 'en', path);
      assert.deepEqual(alternatives(page), {}, path);
      assert.doesNotMatch(page.body, /site-language-menu/u, path);
    }
  },
);

function post(path, fields) {
  return {
    clientAddress: '192.0.2.1',
    request: new globalThis.Request(`https://valstara.com${path}`, {
      method: 'POST',
      body: new globalThis.URLSearchParams({
        turnstile_token: 'fixture',
        ...fields,
      }),
    }),
  };
}

test('signup accepts a grant under the English wording version and refuses an unknown one', async () => {
  const received = [];
  const signup = createSignupRoute({
    isSignupEnabled: async () => true,
    verifyTurnstile: async () => 'verified',
    consumeIpRateLimit: async () => 'ok',
    signup: async (input) => {
      received.push(input.marketingOptInVersion);
      return {
        kind: 'created',
        subscriber: { created: true, id: 'subscriber-id', status: 'pending' },
      };
    },
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'fixture-prefix-pepper',
    verifyReferralCapture: () => null,
    monotonicClock: () => 500,
    sleep: async () => undefined,
  });
  const accepted = await signup(
    post('/api/signup', {
      email: 'person@example.test',
      marketing_opt_in: 'v3',
    }),
  );
  assert.equal(accepted.status, 200);
  assert.deepEqual(received, ['v3']);
  const refused = await signup(
    post('/api/signup', {
      email: 'other@example.test',
      marketing_opt_in: 'v3-unknown',
    }),
  );
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).error.code, 'invalid_input');
  assert.deepEqual(received, ['v3']);
});

test('the member endpoint records a grant under the English wording version and accepts a withdrawal', async () => {
  const changes = [];
  const marketing = createMarketingRoute({
    verifyTurnstile: async () => 'verified',
    change: async (input) => {
      changes.push([input.marketing, input.version]);
      return 'accepted';
    },
    ipPrefixPepper: 'fixture-prefix-pepper',
  });
  for (const value of ['on', 'off']) {
    const response = await marketing(
      post('/api/me/marketing', { t: 'valid-link-fixture', marketing: value }),
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'accepted');
  }
  assert.deepEqual(changes, [
    ['on', 'v3'],
    ['off', 'v3'],
  ]);
});

test(
  'English native consent forms grant and withdraw under the English wording versions against PostgreSQL',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite();
    const app = await startRenderedSiteServer({
      root,
      turnstileFixture: true,
    });
    const db = new Pool({ connectionString: app.ownerDatabaseUrl });
    t.after(async () => {
      await db.end();
      await app.dispose();
    });
    const subscriberId = randomUUID();
    const pendingId = randomUUID();
    await db.query(
      `INSERT INTO subscriber
    (id, email, email_normalised, email_domain, status, verified_at, referral_code)
    VALUES ($1, 'languageverified@gmail.com', 'languageverified@gmail.com', 'gmail.com', 'verified',
            '2026-11-01Z', 'LANGUAGE2345'),
           ($2, 'languagepending@gmail.com', 'languagepending@gmail.com', 'gmail.com', 'pending',
            NULL, NULL)`,
      [subscriberId, pendingId],
    );
    const statusId = randomUUID();
    const secret = process.env.EMAIL_TOKEN_SECRET;
    const statusToken = deriveEmailToken(statusId, secret);
    await db.query(
      `INSERT INTO verification_token (id, subscriber_id, purpose, token_hash, expires_at)
    VALUES ($1, $2, 'status', $3, '2099-01-01Z')`,
      [statusId, subscriberId, hashEmailToken(statusToken)],
    );
    const partner = await seedPartnerDashboard(db, subscriberId, secret);
    const origin = `http://127.0.0.1:${app.port}`;
    const get = async (path) => (await fetchRoutes(app.port, [path])).get(path);
    const submit = (path, fields) =>
      globalThis.fetch(origin + path, {
        method: 'POST',
        redirect: 'manual',
        headers: { Origin: origin },
        body: new globalThis.URLSearchParams({
          turnstile_token: 'fixture',
          ...fields,
        }),
      });
    const me = `/me?t=${statusToken}`;
    assert.match((await get(me)).body, /name="marketing"[^>]*value="on"/u);
    for (const status of ['unknown', 'pending', 'verified']) {
      const response = await submit('/api/signup', {
        // Signup runs the live MX screen, so these use a domain with mail
        // exchangers. Nothing is sent to them.
        email: `language${status}@gmail.com`,
        marketing_opt_in: 'v3',
      });
      assert.equal(response.status, 200, status);
    }
    const subscribers = () =>
      db
        .query(
          `SELECT email_normalised, marketing_consent_version,
    marketing_opt_in_pending_version FROM subscriber ORDER BY email_normalised`,
        )
        .then((result) => result.rows);
    assert.deepEqual(
      (await subscribers()).map((row) => Object.values(row)),
      [
        ['languagepending@gmail.com', null, 'v3'],
        ['languageunknown@gmail.com', null, 'v3'],
        ['languageverified@gmail.com', null, null],
      ],
    );
    const memberGrant = await submit('/api/me/marketing', {
      t: statusToken,
      marketing: 'on',
    });
    assert.equal(memberGrant.status, 200);
    assert.equal((await memberGrant.json()).status, 'accepted');
    assert.equal((await subscribers())[2].marketing_consent_version, 'v3');
    assert.match((await get(me)).body, /name="marketing"[^>]*value="off"/u);
    const withdrew = await submit('/api/me/marketing', {
      t: statusToken,
      marketing: 'off',
    });
    assert.equal(withdrew.status, 200);
    assert.equal((await withdrew.json()).status, 'accepted');
    assert.equal((await subscribers())[2].marketing_consent_version, null);

    const resend = await submit('/api/resend-verification', {
      email: 'absent@example.test',
    });
    assert.equal(resend.status, 200);
    assert.equal(
      (await resend.json()).message,
      resendVerificationCopy.accepted,
    );

    // Founder decision 2026-12-09 (P-039): one partner leaderboard, and the
    // same name-sharing settings on the dashboard.
    const dashboard = '/partners/dashboard';
    const getSettings = async () => {
      const response = await get(`${dashboard}?t=${partner.token}`);
      assert.equal(response.status, 200);
      const fields = tags(response.body, 'input');
      const val = (name) =>
        fields.find((field) => field.attribs.name === name)?.attribs;
      assert.ok(val('display_name'));
      assert.notEqual(val('display_name').type, 'hidden');
      assert.equal(val('show_on_leaderboard')?.type, 'checkbox');
      return { settings_token: val('settings_token')?.value };
    };
    const settings = () =>
      db
        .query(
          `SELECT display_name, display_name_disclosure_version,
    show_on_leaderboard, nonessential_email_enabled FROM partner WHERE id = $1`,
          [partner.partnerId],
        )
        .then((result) => result.rows[0]);
    const saved = await submit(dashboard, {
      ...(await getSettings()),
      display_name: 'Neuer Name',
      show_on_leaderboard: 'yes',
      nonessential_email_enabled: 'yes',
    });
    assert.equal(saved.status, 303);
    assert.ok(saved.headers.get('location').startsWith(dashboard + '?'));
    assert.deepEqual(await settings(), {
      display_name: 'Neuer Name',
      display_name_disclosure_version: displayNameDisclosureVersion,
      show_on_leaderboard: true,
      nonessential_email_enabled: true,
    });
    await db.query(
      "DELETE FROM rate_limit_bucket WHERE key LIKE 'partner-dashboard:settings:ip:%'",
    );
    assert.equal(
      (
        await submit(dashboard, {
          ...(await getSettings()),
          display_name: '',
        })
      ).status,
      303,
    );
    assert.deepEqual(await settings(), {
      display_name: null,
      display_name_disclosure_version: null,
      show_on_leaderboard: false,
      nonessential_email_enabled: false,
    });
    await db.query(
      'ALTER TABLE verification_token RENAME TO test_unavailable_verification_token',
    );
    const outage = await get(me);
    assert.equal(outage.status, 500);
    assert.equal(
      outage.body,
      await readFile(`${root}/dist/client/500.html`, 'utf8'),
    );
  },
);
