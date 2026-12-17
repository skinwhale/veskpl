import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DomUtils } from 'htmlparser2';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  checkPriceSearchCopy,
  checkRenderedHead,
  priceSearchPages,
} from '../scripts/ci/seo-build-check.ts';
import {
  committedPriceData,
  documentOf,
  elements,
  elementWith,
  inPool,
  servedPageText,
  startPriceAuditServer,
} from './helpers/price-audit.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('built pages emit unique metadata, permanent canonicals and valid organisation/rules data without changing published article hashes', async (t) => {
  await ensureAppBuild({
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  const { port, dispose } = await startPriceAuditServer({
    label: 'Rendered document SEO',
  });
  t.after(dispose);

  const versions = (await readdir(join(root, 'src/content/giveaway-rules')))
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -3));
  const currentVersion = [...versions].sort().at(-1);
  const paths = [
    '/',
    '/about',
    '/guarantee',
    '/legit',
    '/terms',
    '/privacy',
    '/privacy/storage',
    '/partners',
    '/giveaway/rules',
    ...versions.map((version) => `/giveaway/rules/${version}`),
  ];
  const titles = new Set();
  const descriptions = new Set();
  const structured = new Map();
  const checkedMetadata = { titles: new Set(), descriptions: new Set() };
  for (const path of paths) {
    // The landing and /legit routes are server-rendered. /legit's emitted
    // metadata is checked by the E9-08 rendered-page test.
    if (path === '/' || path === '/legit') continue;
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
    assert.ok(!titles.has(title), `duplicate title at ${path}`);
    assert.ok(
      !descriptions.has(description),
      `duplicate description at ${path}`,
    );
    titles.add(title);
    descriptions.add(description);
    assert.equal(canonical, `https://valstara.com${path}`);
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
    assert.equal(organisation['@id'], 'https://valstara.com/#organization');
    assert.equal(organisation.url, 'https://valstara.com/');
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

  // E11.6-10: /sitemap.xml is an index; the site's own routes are in
  // pages.xml, unchanged.
  const index = await servedPageText(port, '/sitemap.xml');
  assert.match(
    index,
    /<sitemap><loc>https:\/\/valstara\.com\/sitemaps\/pages\.xml<\/loc><\/sitemap>/u,
  );
  const sitemap = await readFile(
    join(root, 'dist/client/sitemaps/pages.xml'),
    'utf8',
  );
  for (const path of paths) {
    const listed = sitemap.includes(`<loc>https://valstara.com${path}</loc>`);
    const archived =
      path.startsWith('/giveaway/rules/') &&
      !path.endsWith(`/${currentVersion}`);
    assert.equal(listed, !archived, path);
  }
  assert.ok(!sitemap.includes('<loc>https://valstara.com/me</loc>'));
  assert.ok(!sitemap.includes('<loc>https://valstara.com/verify</loc>'));
});

test('every measured price page served by the build passes the search copy checks', async (t) => {
  const { site } = await committedPriceData();
  const { port, dispose } = await startPriceAuditServer({ label: 'Price SEO' });
  t.after(dispose);
  const served = await inPool(priceSearchPages(site), 8, async (page) => {
    const response = await globalThis.fetch(
      `http://127.0.0.1:${port}${page.pathname}`,
      { redirect: 'manual', signal: globalThis.AbortSignal.timeout(20_000) },
    );
    const html = await response.text();
    assert.equal(response.status, 200, page.pathname);
    const document = documentOf(html);
    const head = elementWith(document, 'head');
    assert.ok(head, page.pathname);
    const title = elementWith(head, 'title');
    const [description] = elements(
      head,
      (element) =>
        element.name === 'meta' && element.attribs.name === 'description',
    );
    assert.ok(title && description?.attribs.content, page.pathname);
    const main = elementWith(document, 'main');
    assert.ok(main, page.pathname);
    const h1 = page.kind === 'monthly' ? null : elementWith(main, 'h1');
    const [intro] = elements(
      main,
      (element) =>
        element.name === 'p' &&
        element.parent === h1?.parent &&
        element.attribs.class?.split(/\s+/u).includes('price-hub__note'),
    );
    if (page.intro !== undefined) assert.ok(intro, page.pathname);
    return {
      ...page,
      title: DomUtils.textContent(title),
      description: description.attribs.content,
      heading: h1 ? DomUtils.textContent(h1) : undefined,
      intro: intro ? DomUtils.textContent(intro) : undefined,
    };
  });
  checkPriceSearchCopy(served);
  t.diagnostic(`Checked search copy on ${served.length} served price pages.`);
});
