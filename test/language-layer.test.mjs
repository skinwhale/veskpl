import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { testPool } from './helpers/pg-pool.ts';
import { resendVerificationCopy } from '../src/copy/resend-verification.ts';
import { parseLeaderboardSnapshot } from '../src/islands/leaderboard.ts';
import { createLeaderboardRoute } from '../src/pages/api/leaderboard.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createMarketingRoute } from '../src/pages/api/me/marketing.ts';
import { securityCopy } from '../src/copy/security.ts';
import { createPool } from '../src/server/db/pool.ts';
import { childSitemaps, sitemapIndexXml } from '../src/server/seo.ts';
import {
  createRenderCache,
  documentKinds,
  serveCachedRender,
} from '../src/server/cache/render.ts';
import { displayNameDisclosureVersion } from '../src/server/partner/config.ts';
import { priceFixtureSite } from './helpers/price-fixture-site.mjs';
import { startAppServer } from './helpers/listen-port.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import {
  seedSteamMember,
  seedSteamSession,
  signedInMember,
  signupFixtureSession,
} from './helpers/steam-member-fixture.ts';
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
    'http://localhost:4321/api/leaderboard',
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
    const { port, databaseUrl, dispose } = await startRenderedSiteServer({
      root,
      flags: { 'giveaway.visible': true, 'signup.enabled': true },
    });
    const database = createPool(databaseUrl);
    t.after(async () => {
      await database.close();
      await dispose();
    });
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
    // The sitemap leaves the giveaway out while its code default is hidden.
    const paths = [...indexable, '/giveaway/rules', ...privatePaths];
    const served = await fetchRoutes(port, paths);
    for (const path of paths) {
      const english = served.get(path);
      assert.equal(htmlLang(english), 'en', path);
    }
    const member = await seedSteamMember(database, new Date());
    const session = await seedSteamSession(database, member.steam_id64);
    const landing = await globalThis.fetch(`http://127.0.0.1:${port}/`, {
      headers: { Cookie: session.cookie },
    });
    assert.match(await landing.text(), /name="marketing_opt_in"/u);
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
      flags: { 'giveaway.visible': true },
    });
    t.after(dispose);
    const paths = ['/', '/privacy', '/terms', '/giveaway/rules', '/partners'];
    const routes = await fetchRoutes(port, [
      '/robots.txt',
      '/sitemap.xml',
      '/missing',
      ...paths,
    ]);
    assert.equal(
      routes.get('/robots.txt').body,
      'User-agent: *\nDisallow: /api/admin/\nDisallow: /api/\nDisallow: /me\nDisallow: /verify\nDisallow: /partners/dashboard\nDisallow: /partners/signup\n',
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
        url: new URL('http://localhost:4321/privacy'),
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
        TURNSTILE_SECRET_KEY: 'language-test-turnstile-secret',
      }),
    });
    t.after(app.stop);
    const paths = ['/privacy', '/terms', '/partners'];
    // With no database to say otherwise, the giveaway stays hidden.
    const hidden = ['/giveaway/rules', ...versions];
    const routes = await fetchRoutes(app.port, [...paths, ...hidden]);
    for (const path of hidden) assert.equal(routes.get(path).status, 404, path);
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
    request: new globalThis.Request(`http://localhost:4321${path}`, {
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
    resolveSession: async () => signupFixtureSession,
    findMember: async () => signedInMember,
    consumeIpRateLimit: async () => 'ok',
    signup: async (input) => {
      received.push(input.marketingOptInVersion);
      return {
        kind: 'created',
        subscriber: {
          created: true,
          id: 'subscriber-id',
          status: 'pending',
          email: input.email,
        },
      };
    },
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'fixture-prefix-pepper',
    monotonicClock: () => 500,
    sleep: async () => undefined,
  });
  const accepted = await signup(
    post('/api/signup', {
      email: 'person@example.test',
      marketing_opt_in: 'v4',
      csrf: signupFixtureSession.csrf,
    }),
  );
  assert.equal(accepted.status, 200);
  assert.deepEqual(received, ['v4']);
  const refused = await signup(
    post('/api/signup', {
      email: 'other@example.test',
      marketing_opt_in: 'v3-unknown',
      csrf: signupFixtureSession.csrf,
    }),
  );
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).error.code, 'invalid_input');
  assert.deepEqual(received, ['v4']);
});

test('the member endpoint refuses marketing without opening a member session', async () => {
  const marketing = createMarketingRoute({
    resolveSession: async () => null,
    hasMember: async () =>
      assert.fail('The endpoint looked up a member without a session.'),
    change: async () =>
      assert.fail('The endpoint changed consent without a session.'),
    ipPrefixPepper: 'fixture-prefix-pepper',
  });
  for (const value of ['on', 'off']) {
    const context = post('/api/me/marketing', { marketing: value });
    const response = await marketing(context);
    assert.equal(context.request.bodyUsed, false);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'session_required',
        message: securityCopy.sessionRequired,
      },
    });
  }
});

test('the member endpoint records a grant under the English wording version and accepts a withdrawal', async () => {
  const changes = [];
  const marketing = createMarketingRoute({
    resolveSession: async () => signupFixtureSession,
    hasMember: async () => true,
    change: async (input) => {
      changes.push([input.marketing, input.version]);
      return 'accepted';
    },
    ipPrefixPepper: 'fixture-prefix-pepper',
  });
  for (const value of ['on', 'off']) {
    const response = await marketing(
      post('/api/me/marketing', {
        csrf: signupFixtureSession.csrf,
        marketing: value,
      }),
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'accepted');
  }
  assert.deepEqual(changes, [
    ['on', 'v4'],
    ['off', 'v4'],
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
      flags: {
        'signup.enabled': true,
        'member.dashboard': true,
        'partners.enabled': true,
      },
    });
    const db = testPool({ connectionString: app.ownerDatabaseUrl });
    const database = createPool(app.databaseUrl);
    t.after(async () => {
      await database.close();
      await db.end();
      await app.dispose();
    });
    const subscriberId = randomUUID();
    const steamId64 = '76561201000000001';
    await db.query(
      `INSERT INTO subscriber
    (id, email, email_normalised, email_domain, status, verified_at, referral_code, steam_id64)
    VALUES ($1, 'languageverified@gmail.com', 'languageverified@gmail.com', 'gmail.com', 'verified',
            '2026-11-01Z', 'LANGUAGE2345', $2)`,
      [subscriberId, steamId64],
    );
    const session = await seedSteamSession(database, steamId64);
    const partner = await seedPartnerDashboard(
      db,
      subscriberId,
      app.databaseUrl,
      undefined,
      { contactMethod: 'discord' },
    );
    const origin = `http://127.0.0.1:${app.port}`;
    const submit = (path, fields, cookie) =>
      globalThis.fetch(origin + path, {
        method: 'POST',
        redirect: 'manual',
        headers: cookie
          ? { Origin: origin, Cookie: cookie }
          : { Origin: origin },
        body: new globalThis.URLSearchParams({
          turnstile_token: 'fixture',
          ...fields,
        }),
      });
    const me = async () => {
      const response = await globalThis.fetch(origin + '/me', {
        headers: { Cookie: session.cookie },
      });
      return { status: response.status, body: await response.text() };
    };
    assert.match((await me()).body, /action="\/auth\/sign-out"/u);
    const signup = (status, memberSession) =>
      submit(
        '/api/signup',
        {
          // Use a domain with mail exchangers. The fixture only queues mail.
          email: `language${status}@gmail.com`,
          marketing_opt_in: 'v4',
          csrf: memberSession.csrf,
        },
        memberSession.cookie,
      );
    const pending = await seedSteamMember(database, new Date());
    const pendingSession = await seedSteamSession(database, pending.steam_id64);
    assert.equal((await signup('pending', pendingSession)).status, 200);
    const unknown = await seedSteamMember(database, new Date());
    const unknownSession = await seedSteamSession(database, unknown.steam_id64);
    const sessions = {
      unknown: unknownSession,
      pending: pendingSession,
      verified: session,
    };
    for (const status of ['unknown', 'pending', 'verified']) {
      const response = await signup(status, sessions[status]);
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
        ['languagepending@gmail.com', null, 'v4'],
        ['languageunknown@gmail.com', null, 'v4'],
        ['languageverified@gmail.com', null, null],
      ],
    );
    for (const [value, version] of [
      ['on', 'v4'],
      ['off', null],
    ]) {
      const response = await submit(
        '/api/me/marketing',
        {
          csrf: session.csrf,
          marketing: value,
        },
        session.cookie,
      );
      assert.equal(response.status, 200);
      assert.equal((await response.json()).status, 'accepted');
      assert.equal((await subscribers())[2].marketing_consent_version, version);
      assert.match((await me()).body, /action="\/auth\/sign-out"/u);
    }

    const resend = await submit(
      '/api/resend-verification',
      {
        email: 'absent@example.test',
        csrf: session.csrf,
      },
      session.cookie,
    );
    assert.equal(resend.status, 200);
    assert.equal(
      (await resend.json()).message,
      resendVerificationCopy.accepted,
    );

    // Founder decision 2026-12-09 (P-039): one partner leaderboard, and the
    // same name-sharing settings on the dashboard.
    const dashboard = '/partners/dashboard';
    const getSettings = async () => {
      const rendered = await globalThis.fetch(origin + dashboard, {
        headers: { Cookie: partner.session.cookie },
      });
      const response = { status: rendered.status, body: await rendered.text() };
      assert.equal(response.status, 200);
      const fields = tags(response.body, 'input');
      const val = (name) =>
        fields.find((field) => field.attribs.name === name)?.attribs;
      assert.ok(val('display_name'));
      assert.notEqual(val('display_name').type, 'hidden');
      assert.equal(val('show_on_leaderboard')?.type, 'checkbox');
      return {
        settings_token: val('settings_token')?.value,
        csrf: partner.session.csrf,
      };
    };
    const settings = () =>
      db
        .query(
          `SELECT display_name, display_name_disclosure_version,
    show_on_leaderboard, nonessential_email_enabled FROM partner WHERE id = $1`,
          [partner.partnerId],
        )
        .then((result) => result.rows[0]);
    const saved = await submit(
      dashboard,
      {
        ...(await getSettings()),
        display_name: 'Neuer Name',
        show_on_leaderboard: 'yes',
        nonessential_email_enabled: 'yes',
      },
      partner.session.cookie,
    );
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
        await submit(
          dashboard,
          {
            ...(await getSettings()),
            display_name: '',
          },
          partner.session.cookie,
        )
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
    const response = await submit('/verify', { token: 'induced-render-error' });
    const outage = { status: response.status, body: await response.text() };
    assert.equal(outage.status, 500);
    assert.equal(
      outage.body,
      await readFile(`${root}/dist/client/500.html`, 'utf8'),
    );
  },
);
