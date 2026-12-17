import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import {
  checkContentSections,
  checkLanguageCompleteness,
  checkTranslationSources,
  checkTranslationShape,
} from '../scripts/ci/language-check.ts';
import { leaderboardCopy } from '../src/copy/leaderboard.ts';
import { parseLeaderboardSnapshot } from '../src/islands/leaderboard.ts';
import { createLeaderboardRoute } from '../src/pages/api/leaderboard.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createMarketingRoute } from '../src/pages/api/me/marketing.ts';
import {
  formatLanguageDate,
  formatLanguagePrice,
} from '../src/server/languages/locale.ts';
import {
  canonicalUrl,
  childSitemaps,
  sitemapIndexXml,
  socialImageUrl,
} from '../src/server/seo.ts';
import { languagePath } from '../src/server/languages/routes.ts';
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
import {
  fixtureLanguage,
  marketsWithFixtureNames,
} from './helpers/language-fixture.mjs';
import { priceFixtureSite } from './helpers/price-fixture-site.mjs';
import { startAppServer } from './helpers/listen-port.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import { trustLedgerFixtureSite } from './helpers/trust-ledger-fixture-site.mjs';
import {
  elements,
  documentOf,
  elementWith,
  fetchRoutes,
  startPriceAuditServer,
} from './helpers/price-audit.mjs';

const language = fixtureLanguage;
const foreign = (path) => languagePath(language, path);
const child = `/sitemaps/language/${language}.xml`;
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
const foreignCanonicalPath = (path) =>
  new URL(canonicalUrl(foreign(path))).pathname;

test('language copy and content checks reject an incomplete key or section and accept it restored', () => {
  const english = { layout: { menu: 'Language', items: ['English'] } };
  const translated = { layout: { menu: 'Sprache', items: ['English'] } };
  assert.throws(
    () =>
      checkTranslationShape(english, { layout: { items: ['English'] } }, 'de'),
    /Missing de\.layout\.menu/u,
  );
  checkTranslationShape(english, translated, 'de');
  const source =
    '# Heading\n\nFirst paragraph.\n\n## A section\n\nSecond paragraph.';
  const complete =
    '# Überschrift\n\nErster Absatz.\n\n## Ein Abschnitt\n\nZweiter Absatz.';
  assert.throws(
    () =>
      checkContentSections(
        source,
        '# Überschrift\n\nErster Absatz.',
        'de/page.md',
      ),
    /Missing content section/u,
  );
  checkContentSections(source, complete, 'de/page.md');
});

test('the source check rejects stale English blobs for installed, unlisted copy', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'valstara-language-sources-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = 'export const menu = "Language";';
  for (const [path, text] of Object.entries({
    'config/languages.json': '[]',
    'src/copy/layout.ts': source,
    'src/copy/languages/de.ts': 'export default {};',
    'test/fixtures/legacy/translation-source-headers/de/copy/layout.md':
      '- Source: `src/copy/layout.ts` (English blob `261a220688a15c93ddd38fc026018325a84795df`)\n',
  })) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }
  await checkTranslationSources(root);
  await writeFile(join(root, 'src/copy/layout.ts'), `${source}\n`);
  await assert.rejects(
    checkTranslationSources(root),
    /test\/fixtures\/legacy\/translation-source-headers\/de\/copy\/layout\.md: stale English source blob for src\/copy\/layout\.ts/u,
  );
});

test('the build completeness check reads each published copy module and document', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'valstara-language-check-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  for (const [kind, translation, document] of [
    ['missing-key', 'export default { layout: {} };', '# Inhalt\n\nText.'],
    [
      'missing-section',
      "export default { layout: { menu: 'Sprache' } };",
      '# Inhalt',
    ],
    [
      'complete',
      "export default { layout: { menu: 'Sprache' } };",
      '# Inhalt\n\nText.',
    ],
  ]) {
    const root = join(fixture, kind);
    const files = {
      'package.json': '{"type":"module"}',
      'config/languages.json': '["de"]',
      'config/markets.json': JSON.stringify(
        marketsWithFixtureNames({
          markets: [
            {
              code: 'SE',
              name: 'Sweden',
              slug: 'sweden',
              currency: 'SEK',
              enabled: false,
            },
          ],
        }),
      ),
      'src/copy/layout.ts': "export const menu = 'Language';",
      'src/copy/languages/de.ts': translation,
      'src/content/page.md': '# Content\n\nText.',
      'src/content/languages/de/page.md': document,
    };
    for (const [path, value] of Object.entries(files)) {
      await mkdir(join(root, path, '..'), { recursive: true });
      await writeFile(join(root, path), value);
    }
    const result = checkLanguageCompleteness(root);
    if (kind === 'complete') {
      await result;
      const path = join(root, 'config/markets.json');
      const original = await readFile(path, 'utf8');
      const missing = JSON.parse(original);
      delete missing.markets[0].names[language];
      await writeFile(path, JSON.stringify(missing));
      await assert.rejects(
        checkLanguageCompleteness(root),
        /Missing de market name for SE in config\/markets\.json/u,
      );
      await writeFile(path, original);
      await checkLanguageCompleteness(root);
    } else
      await assert.rejects(
        result,
        kind === 'missing-key'
          ? /Missing de.copy.layout.menu/u
          : /Missing content section/u,
      );
  }
});

test('the server formats dates in UTC and keeps the supplied currency and precision', () => {
  assert.equal(
    formatLanguageDate('de', '2026-12-05', { dateStyle: 'long' }),
    '5. Dezember 2026',
  );
  assert.match(
    formatLanguagePrice('de', '1234.50', 'SEK'),
    /^1\.234,50\sSEK$/u,
  );
});

test('the existing leaderboard poll supplies localized display values beside the anonymous snapshot', async () => {
  const request = new globalThis.Request(
    'https://valstara.com/api/leaderboard',
  );
  const snapshot = {
    asOf: '2026-12-05T09:00:00.000Z',
    entries: [{ rank: 1, displayHandle: 'handle', confirmedReferrals: 2345 }],
  };
  const copy = {
    ...leaderboardCopy,
    rankLabel: 'Platz',
    handle: (handle) => `Anonym ${handle}`,
    confirmedReferralsLabel: () => 'bestätigte Empfehlungen',
    snapshotAsOf: 'Momentaufnahme vom',
    snapshotAge: (seconds) => `Alter: ${seconds} Sekunden.`,
  };
  const route = createLeaderboardRoute({
    flags: { isEnabled: async () => true },
    snapshot: { read: () => snapshot },
    clock: () => new Date('2026-12-05T09:00:02.000Z'),
    language: async () => ({
      language,
      published: [language],
      copy: { leaderboard: { leaderboardCopy: copy } },
    }),
  });
  const response = await route({ request });
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), [
    'as_of',
    'entries',
    'presentation',
  ]);
  assert.deepEqual(Object.keys(body.presentation).sort(), [
    'age',
    'rankLabel',
    'rows',
    'taken',
    'timestamp',
  ]);
  assert.deepEqual(Object.keys(body.presentation.rows[0]).sort(), [
    'count',
    'countLabel',
    'handle',
    'rank',
  ]);
  const result = parseLeaderboardSnapshot(body);
  assert.deepEqual(result.entries, snapshot.entries);
  assert.equal(result.presentation.rankLabel, 'Platz');
  assert.match(result.presentation.timestamp, /0?5\. Dez\. 2026/u);
  assert.equal(result.presentation.age, 'Alter: 2 Sekunden.');
  assert.deepEqual(result.presentation.rows, [
    {
      rank: '1',
      handle: 'Anonym handle',
      count: '2.345',
      countLabel: 'bestätigte Empfehlungen',
    },
  ]);
});

test(
  'published language pages mirror English crawl eligibility, with reciprocal metadata and the native menu',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite({}, { languageFixture: true });
    const { port, dispose } = await startPriceAuditServer({
      root,
      flags: { 'site.languages': true },
    });
    t.after(dispose);
    const maps = await fetchRoutes(port, [
      '/sitemap.xml',
      '/robots.txt',
      child,
      ...Object.values(childSitemaps),
    ]);
    assert.equal(maps.get('/sitemap.xml').body, sitemapIndexXml([child]));
    const indexable = Object.values(childSitemaps).flatMap((path) =>
      sitemap(maps.get(path).body),
    );
    assert.ok(indexable.includes('/price-index'));
    assert.ok(indexable.some((path) => path.startsWith('/prices/')));
    assert.deepEqual(
      sitemap(maps.get(child).body).sort(),
      indexable.map(foreignCanonicalPath).sort(),
    );
    for (const path of ['/me', '/verify', '/partners/dashboard']) {
      assert.ok(
        maps.get('/robots.txt').body.includes(`Disallow: ${foreign(path)}\n`),
      );
    }
    const privatePaths = [
      '/me',
      '/verify',
      '/partners/dashboard',
      '/partners/dashboard/flyer',
    ];
    const paths = [...indexable, ...privatePaths];
    const served = await fetchRoutes(
      port,
      paths.flatMap((path) => [path, foreign(path)]),
    );
    for (const path of paths) {
      const english = served.get(path);
      const translated = served.get(foreign(path));
      assert.equal(translated.status, 200, path);
      assert.equal(htmlLang(english), 'en', path);
      assert.equal(htmlLang(translated), language, path);
      assert.equal(translated.headers.get('set-cookie'), null, path);
      assert.ok(translated.body.includes('Sprache'), path);
      const canonical = tags(translated.body, 'link').find(
        (link) => link.attribs.rel === 'canonical',
      );
      assert.equal(canonical?.attribs.href, canonicalUrl(foreign(path)), path);
      const current = tags(translated.body, 'a').find(
        (link) =>
          link.attribs.lang === language &&
          link.attribs['aria-current'] === 'page',
      );
      assert.equal(current?.attribs.href, foreign(path), path);
      const pair = indexable.includes(path)
        ? {
            en: canonicalUrl(path),
            [language]: canonicalUrl(foreign(path)),
            'x-default': canonicalUrl(path),
          }
        : {};
      assert.deepEqual(alternatives(translated), pair, path);
      assert.deepEqual(alternatives(english), pair, path);
    }
    assert.match(
      served.get(foreign('/')).body,
      /<title>Velskins Warteliste<\/title>/u,
    );
    // Founder decision 2026-12-09 (P-038): the opt-in shows in every language.
    assert.match(
      served.get(foreign('/')).body,
      /name="marketing_opt_in"[^>]*value="v3"/u,
    );
    for (const form of tags(served.get(foreign('/')).body, 'form')) {
      const languageFields = elements(
        form,
        (element) => element.attribs.name === 'language',
      );
      assert.deepEqual(
        languageFields.map((field) => field.attribs.value),
        [language],
      );
    }
    assert.match(served.get('/').body, /name="marketing_opt_in"/u);
    assert.match(
      served.get(foreign('/privacy')).body,
      /Die englische Fassung ist verbindlich\./u,
    );
    assert.doesNotMatch(
      served.get(foreign('/giveaway/rules')).body,
      /data-rules-sha256=/u,
    );
    assert.match(served.get('/giveaway/rules').body, /data-rules-sha256=/u);

    const pricePath = '/prices/spotify/united-states';
    const hubPath = '/prices/countries/united-kingdom';
    const expectedNames = [
      [pricePath, 'the Gamma Land'],
      [hubPath, 'the Beta Land'],
      ['/prices/spotify', 'Gamma'],
      ['/prices', 'Zeta'],
      ['/price-index', '"name":"Alpha","identifier":"SE"'],
      // S-02 (founder, 2026-12-08): the report's extremes are a table of
      // market names, no longer sentences.
      ['/price-index/2026-10', 'Gamma'],
    ];
    const manifest = JSON.parse(
      await readFile(join(root, '.cache/social-cards/manifest.json'), 'utf8'),
    );
    for (const [path, name] of expectedNames) {
      const page = served.get(foreign(path));
      assert.ok(page.body.includes(name), path);
      assert.ok(!served.get(path).body.includes(name), path);
      const card = tags(page.body, 'meta').find(
        (tag) => tag.attribs.property === 'og:image',
      );
      assert.equal(card?.attribs.content, socialImageUrl(foreign(path)), path);
      const imagePath = new URL(card.attribs.content).pathname;
      const image = await globalThis.fetch(
        `http://127.0.0.1:${port}${imagePath}`,
      );
      assert.equal(image.status, 200, path);
      assert.equal(image.headers.get('content-type'), 'image/png', path);
      assert.equal(
        image.headers.get('cache-control'),
        'private, no-store',
        path,
      );
      assert.ok((await image.arrayBuffer()).byteLength > 0, path);
      if (path === pricePath || path === hubPath)
        assert.ok(
          manifest.cards[imagePath.slice(1)].title.includes(name),
          path,
        );
    }
    const unavailableCard = new URL(
      socialImageUrl(foreign('/prices/spotify/finland')),
    ).pathname;
    const unavailable = await globalThis.fetch(
      `http://127.0.0.1:${port}${unavailableCard}`,
    );
    assert.equal(unavailable.status, 200);
    assert.equal(unavailable.headers.get('content-type'), 'image/png');
    await unavailable.arrayBuffer();
  },
);

test(
  'the flag off keeps English, the exact robots and index, and the error pages on disk',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite({}, { languageFixture: true });
    const { port, dispose } = await startPriceAuditServer({
      root,
      flags: { 'site.languages': false },
    });
    t.after(dispose);
    const paths = [
      '/',
      '/about',
      '/guarantee',
      '/privacy',
      '/privacy/storage',
      '/terms',
      '/giveaway/rules',
      '/partners',
    ];
    const routes = await fetchRoutes(port, [
      '/robots.txt',
      '/sitemap.xml',
      child,
      '/de/missing',
      '/prices/spotify/united-states',
      foreign('/prices/spotify/united-states'),
      ...paths.flatMap((path) => [path, foreign(path)]),
    ]);
    const pricePath = '/prices/spotify/united-states';
    const price = routes.get(pricePath);
    assert.equal(price.status, 200);
    assert.match(price.body, /Spotify Premium price in the United States/u);
    assert.doesNotMatch(price.body, /Gamma/u);
    assert.equal(routes.get(foreign(pricePath)).status, 404);
    const cardPath = (path) => new URL(socialImageUrl(path)).pathname;
    const cards = await fetchRoutes(port, [
      cardPath(pricePath),
      ...[
        pricePath,
        '/prices/spotify/finland',
        '/prices/spotify',
        '/prices/countries/united-kingdom',
        '/prices',
        '/price-index',
        '/price-index/2026-10',
      ].map((path) => cardPath(foreign(path))),
    ]);
    assert.equal(cards.get(cardPath(pricePath)).status, 200);
    assert.equal(
      cards.get(cardPath(pricePath)).headers.get('content-type'),
      'image/png',
    );
    for (const [path, card] of cards) {
      if (path === cardPath(pricePath)) continue;
      assert.equal(card.status, 404, path);
      assert.equal(
        card.headers.get('cache-control'),
        'private, no-store',
        path,
      );
    }
    assert.equal(
      routes.get('/robots.txt').body,
      'User-agent: *\nDisallow: /api/admin/\nDisallow: /api/\nDisallow: /me\nDisallow: /verify\nDisallow: /partners/dashboard\n',
    );
    assert.equal(routes.get('/sitemap.xml').body, sitemapIndexXml());
    assert.equal(routes.get(child).status, 404);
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
      assert.equal(routes.get(foreign(path)).status, 404, path);
    }
    const notFound = routes.get('/de/missing');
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

test('warmed trust and legal pages retain their cache policy and are isolated by language and flag', async () => {
  const documents = Object.fromEntries(
    documentKinds.map((kind) => [kind, createRenderCache()]),
  );
  let enabled = true;
  const dependencies = {
    cache: createRenderCache(),
    priceCache: createRenderCache(),
    documents,
    flags: async () => [{ key: 'site.languages', enabled }],
  };
  const serve = (code, render) =>
    serveCachedRender(
      {
        method: 'GET',
        url: new URL('https://valstara.com/privacy'),
        locals: {
          pageLanguage: {
            language: code,
            published: enabled ? [language] : [],
          },
        },
      },
      render,
      dependencies,
    );
  const html = (code) => async () =>
    new globalThis.Response(`<html lang="${code}"></html>`, {
      headers: { 'Content-Type': 'text/html' },
    });
  const initial = await serve(language, html(language));
  const english = await serve('en', html('en'));
  assert.equal(initial.headers.get('cache-control'), 'public, max-age=0');
  assert.equal(english.headers.get('cache-control'), 'public, max-age=0');
  assert.match(await english.text(), /lang="en"/u);
  const warmedBody = await initial.text();
  const duringOutage = await serve(language, async () => {
    throw new Error('The upstream renderer is unavailable');
  });
  assert.equal(duringOutage.status, 200);
  assert.equal(duringOutage.headers.get('cache-control'), 'public, max-age=0');
  assert.equal(await duringOutage.text(), warmedBody);
  enabled = false;
  const off = await serve('en', html('en-off'));
  assert.match(await off.text(), /lang="en-off"/u);
});

test(
  'every moved document renders from a cold app while PostgreSQL is unreachable',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite({}, { languageFixture: true });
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
      '/about',
      '/guarantee',
      '/privacy',
      '/privacy/storage',
      '/terms',
      '/partners',
      '/giveaway/rules',
      ...versions,
    ];
    const routes = await fetchRoutes(app.port, [...paths, foreign('/privacy')]);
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
    assert.equal(routes.get(foreign('/privacy')).status, 404);
  },
);

test(
  'a prices pause preserves the sitemap and returns a localized 503 without hreflang',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite({}, { languageFixture: true });
    const { port, dispose } = await startPriceAuditServer({
      root,
      flags: { 'site.languages': true, 'prices.pages': false },
    });
    t.after(dispose);
    const maps = await fetchRoutes(port, [
      child,
      ...Object.values(childSitemaps),
    ]);
    const listed = Object.values(childSitemaps).flatMap((path) =>
      sitemap(maps.get(path).body),
    );
    assert.deepEqual(
      sitemap(maps.get(child).body).sort(),
      listed.map(foreignCanonicalPath).sort(),
    );
    const path = listed.find((item) => item.startsWith('/prices/netflix/'));
    assert.ok(path);
    const page = (await fetchRoutes(port, [foreign(path)])).get(foreign(path));
    assert.equal(page.status, 503);
    assert.equal(page.headers.get('retry-after'), '3600');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex');
    assert.equal(htmlLang(page), language);
    assert.deepEqual(alternatives(page), {});
  },
);

test(
  'the localized Trust Ledger follows the English publication flag',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await trustLedgerFixtureSite(undefined, {
      languageFixture: true,
    });
    const { port, dispose } = await startPriceAuditServer({
      root,
      flags: { 'site.languages': true, 'trust_ledger.page': true },
    });
    t.after(dispose);
    const localized = foreign('/trust-ledger');
    const pages = await fetchRoutes(port, ['/trust-ledger', localized, child]);
    assert.equal(pages.get('/trust-ledger').status, 200);
    assert.equal(pages.get(localized).status, 200);
    assert.equal(htmlLang(pages.get(localized)), language);
    assert.equal(
      alternatives(pages.get(localized)).en,
      canonicalUrl('/trust-ledger'),
    );
    assert.ok(sitemap(pages.get(child).body).includes(localized));
  },
);

function post(path, fields) {
  return {
    clientAddress: '192.0.2.1',
    request: new globalThis.Request(`https://valstara.com${path}`, {
      method: 'POST',
      body: new globalThis.URLSearchParams({
        turnstile_token: 'fixture',
        language,
        ...fields,
      }),
    }),
  };
}

test('signup accepts a language-page grant under the English wording version and refuses an unknown one', async () => {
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
      marketing_opt_in: `v3-${language}`,
    }),
  );
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).error.code, 'invalid_input');
  assert.deepEqual(received, ['v3']);
});

test('the member endpoint records a language-page grant under the English wording version and accepts a withdrawal', async () => {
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
  'localized native consent forms grant and withdraw under the English wording versions against PostgreSQL',
  { timeout: 180_000 },
  async (t) => {
    const { root } = await priceFixtureSite({}, { languageFixture: true });
    const app = await startPriceAuditServer({
      root,
      flags: { 'site.languages': true },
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
    (id, email, email_normalised, email_domain, status, verified_at, referral_code, access_window)
    VALUES ($1, 'languageverified@gmail.com', 'languageverified@gmail.com', 'gmail.com', 'verified',
            '2026-11-01Z', 'LANGUAGE2345', 'wave-1'),
           ($2, 'languagepending@gmail.com', 'languagepending@gmail.com', 'gmail.com', 'pending',
            NULL, NULL, NULL)`,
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
          language,
          turnstile_token: 'fixture',
          ...fields,
        }),
      });
    const me = foreign(`/me?t=${statusToken}`);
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
      'Die Antwort folgt per E-Mail.',
    );

    // Founder decision 2026-12-09 (P-039): one partner leaderboard, and the
    // same name-sharing settings on every dashboard language.
    const dashboard = foreign('/partners/dashboard');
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
