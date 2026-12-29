import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { checkRenderedHead } from '../scripts/ci/seo-build-check.ts';
import {
  servedPageText,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('built pages emit unique metadata, permanent canonicals and valid organisation/rules data without changing published article hashes', async (t) => {
  await ensureAppBuild({
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  const { port, dispose } = await startRenderedSiteServer({
    label: 'Rendered document SEO',
    // E4-15: referral on, so a page opened with a code carries it.
    flags: {
      'giveaway.visible': true,
      'partners.enabled': true,
      'referral.enabled': true,
    },
  });
  t.after(dispose);

  const versions = (await readdir(join(root, 'src/content/giveaway-rules')))
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -3));
  const currentVersion = [...versions].sort().at(-1);
  const paths = [
    '/',
    '/me',
    '/leaderboard',
    '/unsubscribe',
    '/verify',
    '/dsr',
    '/giveaway/award',
    // E4-09 item 18 (P-049): the draw proof page.
    '/giveaway/draw',
    '/partners/apply',
    '/partners/dashboard',
    '/terms',
    '/privacy',
    '/partners',
    '/giveaway/rules',
    ...versions.map((version) => `/giveaway/rules/${version}`),
  ];
  const titles = new Set();
  const descriptions = new Set();
  const structured = new Map();
  const checkedMetadata = { titles: new Set(), descriptions: new Set() };
  for (const path of paths) {
    const html = await servedPageText(port, path);
    checkRenderedHead(html, path, checkedMetadata);
    const title = /<title>([^<]+)<\/title>/u.exec(html)?.[1];
    const description =
      /<meta name="description" content="([^"]+)"\s*\/?\s*>/u.exec(html)?.[1];
    const canonical = /<link rel="canonical" href="([^"]+)"\s*\/?\s*>/u.exec(
      html,
    )?.[1];
    assert.ok(title, path);
    assert.ok(description, path);
    if (['/', '/me', '/leaderboard', '/unsubscribe'].includes(path)) {
      assert.match(title, /^Velskins CS2\b/u);
      assert.match(
        description,
        /\bVelskins CS2\b|\bVelskins, a peer-to-peer CS2\b/u,
      );
      assert.ok(html.includes(`<meta property="og:title" content="${title}">`));
      assert.ok(
        html.includes(
          `<meta property="og:description" content="${description}">`,
        ),
      );
    }
    assert.ok(!titles.has(title), `duplicate title at ${path}`);
    assert.ok(
      !descriptions.has(description),
      `duplicate description at ${path}`,
    );
    titles.add(title);
    descriptions.add(description);
    assert.equal(canonical, `https://velskins.com${path}`);
    const jsonLd = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gu,
      ),
    ].map((match) => JSON.parse(match[1]));
    const organisation = jsonLd.find(
      (data) => data['@type'] === 'Organization',
    );
    assert.ok(organisation, `missing Organisation at ${path}`);
    assert.equal(organisation['@context'], 'https://schema.org');
    assert.equal(organisation['@id'], 'https://velskins.com/#organization');
    assert.equal(organisation.url, 'https://velskins.com/');
    if (path.startsWith('/giveaway/rules')) {
      const webPage = jsonLd.find((data) => data['@type'] === 'WebPage');
      assert.ok(webPage, `missing WebPage at ${path}`);
      assert.equal(webPage['@context'], 'https://schema.org');
      assert.equal(webPage.url, canonical);
      assert.deepEqual(webPage.publisher, { '@id': organisation['@id'] });
      assert.deepEqual(
        Object.keys(webPage).sort(),
        [
          '@context',
          '@type',
          'name',
          'url',
          'publisher',
          'version',
          'datePublished',
        ].sort(),
      );
      assert.match(webPage.datePublished, /^\d{4}-\d{2}-\d{2}$/u);
      structured.set(path, webPage);
      const article =
        /<article[^>]*data-rules-version="([^"]+)"[^>]*data-rules-sha256="([a-f0-9]{64})"[^>]*>([\s\S]*?)<\/article>/u.exec(
          html,
        );
      assert.ok(article, `missing rules article at ${path}`);
      assert.equal(webPage.version, article[1]);
      assert.equal(
        createHash('sha256').update(article[3], 'utf8').digest('hex'),
        article[2],
      );
      const source = await readFile(
        join(root, 'src/content/giveaway-rules', `${article[1]}.md`),
        'utf8',
      );
      assert.equal(
        article[2],
        /^sha256: ['"]?([a-f0-9]{64})/mu.exec(source)?.[1],
      );
    }
  }
  assert.equal(structured.size, versions.length + 1);
  for (const version of versions)
    assert.ok(structured.has(`/giveaway/rules/${version}`));

  // /sitemap.xml is an index. Individual routes are in pages.xml.
  const index = await servedPageText(port, '/sitemap.xml');
  assert.match(
    index,
    /<sitemap><loc>https:\/\/velskins\.com\/sitemaps\/pages\.xml<\/loc><\/sitemap>/u,
  );
  const sitemap = await servedPageText(port, '/sitemaps/pages.xml');
  assert.equal(
    await servedPageText(port, '/llms.txt'),
    await readFile(join(root, 'public/llms.txt'), 'utf8'),
  );
  const privatePaths = new Set(['/me', '/verify', '/partners/dashboard']);
  for (const path of paths) {
    const listed = sitemap.includes(`<loc>https://velskins.com${path}</loc>`);
    const archived =
      path.startsWith('/giveaway/rules/') &&
      !path.endsWith(`/${currentVersion}`);
    // The sitemap follows the code default of `giveaway.visible`: hidden.
    const hidden = path.startsWith('/giveaway/');
    assert.equal(listed, !privatePaths.has(path) && !archived && !hidden, path);
  }
  // E4-15: opened with an invite code, a page's links carry it, but its
  // canonical link, social cards and structured data name the page alone,
  // and neither the sitemap nor llms.txt ever carries a code.
  const carried = 'ref=ABCDEFGHJKMN&utm_source=launch';
  const headOf = (html) =>
    [
      ...html.matchAll(
        /<(?:link rel="canonical"|meta (?:property|name)="(?:og|twitter):[a-z:]+")[^>]*>/gu,
      ),
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gu,
      ),
    ].map(([tag]) => tag);
  for (const path of paths) {
    const plain = await servedPageText(port, path);
    const withCode = await servedPageText(port, `${path}?${carried}`);
    assert.deepEqual(headOf(withCode), headOf(plain), path);
    for (const tag of headOf(withCode))
      assert.doesNotMatch(
        tag,
        /ABCDEFGHJKMN|utm_|[?&]ref=/u,
        `${path}: ${tag}`,
      );
    // The code is really carried on the public pages, so the head's
    // silence is not for want of one.
    if (
      !privatePaths.has(path) &&
      !['/unsubscribe', '/dsr', '/giveaway/award'].includes(path)
    )
      assert.match(
        withCode,
        /href="\/\?ref=ABCDEFGHJKMN&amp;utm_source=launch"/u,
        path,
      );
  }
  for (const document of ['/sitemap.xml', '/sitemaps/pages.xml', '/llms.txt'])
    assert.doesNotMatch(
      await servedPageText(port, document),
      /ABCDEFGHJKMN|utm_|[?&]ref=/u,
      document,
    );
  assert.ok(!sitemap.includes('<loc>https://velskins.com/me</loc>'));
  assert.ok(!sitemap.includes('<loc>https://velskins.com/verify</loc>'));
});
