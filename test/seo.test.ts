import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  checkRenderedHead,
  checkRenderedLanguagePages,
  checkSeoBuild,
  collectSeoPages,
  generateOpenGraphImages,
  generateSitemap,
  socialCardSvg,
} from '../scripts/ci/seo-build-check.ts';
import {
  canonicalUrl,
  childSitemaps,
  sitemapIndexXml,
  jsonLd,
  organisationData,
  organisationId,
  rulesPageData,
  socialFallbackImageUrl,
  socialImageUrl,
  socialPageKind,
  socialPageKinds,
  sitemapPaths,
  validatePageMetadata,
} from '../src/server/seo.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  checkLanguagePairs,
  languageAlternates,
  type LanguageSearchPage,
} from '../src/server/languages/search.ts';
import {
  servedPageText,
  startPriceAuditServer,
} from './helpers/price-audit.mjs';
import { fixtureLanguage } from './helpers/language-fixture.mjs';
import { priceFixtureSite } from './helpers/price-fixture-site.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const digest = (image: Buffer) =>
  createHash('sha256').update(image).digest('hex');

test('the alternate graph rejects a one-way link, a missing target and a wrong lang', () => {
  const alternates = languageAlternates('/about', ['de', 'fr']);
  const pages: LanguageSearchPage[] = [
    { href: canonicalUrl('/about'), language: 'en', alternates },
    { href: canonicalUrl('/de/about'), language: 'de', alternates },
    { href: canonicalUrl('/fr/about'), language: 'fr', alternates },
  ];
  checkLanguagePairs(pages);
  assert.throws(
    () => checkLanguagePairs(pages.slice(0, 2)),
    /Missing language page/u,
  );
  assert.throws(
    () =>
      checkLanguagePairs(
        pages.map((page) =>
          page.language === 'fr'
            ? {
                ...page,
                alternates: alternates.filter((link) => link.language !== 'de'),
              }
            : page,
        ),
      ),
    /Nonreciprocal language link/u,
  );
  assert.throws(
    () =>
      checkLanguagePairs(
        pages.map((page) =>
          page.language === 'de' ? { ...page, language: 'it' } : page,
        ),
      ),
    /Wrong lang/u,
  );
});

test('built language responses must have complete reciprocal alternates and the declared lang', async (t) => {
  const { root } = await priceFixtureSite({ languageFixture: true });
  const { port, dispose } = await startPriceAuditServer({
    root,
    flags: { 'site.languages': true },
  });
  t.after(dispose);
  const localized = `/${fixtureLanguage}/about`;
  const run = (mutate?: (html: string) => Response, at = localized) =>
    checkRenderedLanguagePages(['/about'], [fixtureLanguage], async (path) => {
      const html = await servedPageText(port, path);
      return path === at && mutate !== undefined
        ? mutate(html)
        : new Response(html);
    });
  await run();
  await assert.rejects(
    run(
      (html) =>
        new Response(
          html.replace(/<link rel="alternate" hreflang="de"[^>]*>/u, ''),
        ),
      '/about',
    ),
    /Nonreciprocal language link/u,
  );
  await assert.rejects(
    run(() => new Response(null, { status: 404 })),
    /Missing language page.*HTTP 404/u,
  );
  await assert.rejects(
    run(
      (html) =>
        new Response(html.replace(`lang="${fixtureLanguage}"`, 'lang="fr"')),
    ),
    /Wrong lang/u,
  );
  await assert.rejects(
    run(
      (html) =>
        new Response(
          html.replace(canonicalUrl(localized), canonicalUrl('/de/missing')),
        ),
      '/about',
    ),
    /Missing language page/u,
  );
});

test('served localized pages reject duplicate metadata', async (t) => {
  const { root } = await priceFixtureSite({ languageFixture: true });
  const { port, dispose } = await startPriceAuditServer({
    root,
    flags: { 'site.languages': true },
  });
  t.after(dispose);
  const paths = ['/terms', '/privacy'];
  const [first, second] = paths.map((path) => `/${fixtureLanguage}${path}`);
  assert.equal(paths.length, 2);
  const served = new Map<string, string>();
  for (const path of [...paths, first, second]) {
    served.set(path, await servedPageText(port, path));
  }
  const run = (
    mutate: (html: string, path: string) => string = (html) => html,
  ) =>
    checkRenderedLanguagePages(paths, [fixtureLanguage], async (path) => {
      const html = served.get(path);
      assert.ok(html, path);
      return new Response(mutate(html, path));
    });
  const title = /(<title>)[^<]+(<\/title>)/u;
  const replace = (html: string, field: RegExp, text: string) => {
    assert.match(html, field);
    return html.replace(field, `$1${text}$2`);
  };
  await run();
  await assert.rejects(
    run((html, path) =>
      path === first || path === second
        ? replace(html, title, 'Doppelter Titel')
        : html,
    ),
    /SEO metadata is missing or duplicated for \/de\/privacy/u,
  );
});

test('the build fixture rejects missing metadata, duplicate metadata and a new uncovered page', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'valstara-seo-'));
  try {
    await cp(join(root, 'src/pages'), join(fixture, 'src/pages'), {
      recursive: true,
    });
    await cp(join(root, 'src/content'), join(fixture, 'src/content'), {
      recursive: true,
    });
    await checkSeoBuild(fixture);
    const renderedAbout = join(fixture, 'dist/client/about/index.html');
    await mkdir(join(fixture, 'dist/client/about'), { recursive: true });
    await writeFile(
      renderedAbout,
      '<html><head><title>About</title><link rel="canonical" href="https://valstara.com/about"></head></html>',
    );
    await assert.rejects(
      checkSeoBuild(fixture, true),
      /rendered description is missing/u,
    );
    const about = join(fixture, 'src/content/about.md');
    const original = await readFile(about, 'utf8');
    await writeFile(
      about,
      original.replace(/^description:.*$/mu, 'description:'),
    );
    await assert.rejects(checkSeoBuild(fixture), /missing or duplicated/u);
    await writeFile(about, original);
    const index = join(fixture, 'src/pages/index.astro');
    const indexSource = await readFile(index, 'utf8');
    await writeFile(
      index,
      indexSource.replace('title={landingCopy.meta.title}', "title={''}"),
    );
    await assert.rejects(
      checkSeoBuild(fixture),
      /metadata binding is missing/u,
    );
    await writeFile(index, indexSource);
    await writeFile(
      join(fixture, 'src/pages/new.astro'),
      '<main>New page</main>',
    );
    await assert.rejects(checkSeoBuild(fixture), /missing for \/new/u);
    assert.throws(
      () =>
        validatePageMetadata(
          ['/one', '/two'],
          [
            { pathname: '/one', title: 'Same', description: 'First' },
            { pathname: '/two', title: 'Same', description: 'Second' },
          ],
        ),
      /duplicated/u,
    );
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test('sitemap routes reconcile with page files and include only the current rules revision', async () => {
  const pageFiles = (
    await readdir(join(root, 'src/pages'), { recursive: true })
  )
    .filter((file) => file.endsWith('.astro'))
    .map((file) => `src/pages/${file}`);
  const revisions = (await readdir(join(root, 'src/content/giveaway-rules')))
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -3));
  const routes = sitemapPaths(pageFiles, revisions);
  const eligiblePaths: string[] = [];
  for (const file of pageFiles) {
    if (
      file.startsWith('src/pages/api/') ||
      file.endsWith('/me.astro') ||
      file.endsWith('/verify.astro') ||
      file === 'src/pages/partners/dashboard.astro' ||
      file === 'src/pages/partners/dashboard/flyer.astro' ||
      file.endsWith('/404.astro') ||
      file.endsWith('/500.astro') ||
      // E11.8-01: the Trust Ledger follows its flag, so it is listed only by
      // its own child sitemap, served on request.
      file === 'src/pages/trust-ledger.astro'
    )
      continue;
    if (file.includes('[')) continue;
    const path = file
      .replace('src/pages/', '')
      .replace(/(?:\/index)?\.astro$/u, '');
    const eligiblePath = path === 'index' ? '/' : `/${path}`;
    eligiblePaths.push(eligiblePath);
    assert.ok(routes.includes(eligiblePath), file);
  }
  const currentVersion = 'VAL-GW-LAUNCH-20261126-r1';
  assert.ok(revisions.includes(currentVersion));
  eligiblePaths.push(`/giveaway/rules/${currentVersion}`);
  assert.ok(routes.includes(`/giveaway/rules/${currentVersion}`));
  for (const version of revisions.filter((value) => value !== currentVersion))
    assert.ok(!routes.includes(`/giveaway/rules/${version}`));
  // E11.6-10: the site's own routes moved, unchanged, to pages.xml.
  const sitemap = await readFile(
    join(root, 'public/sitemaps/pages.xml'),
    'utf8',
  );
  const generatedUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/gu)].map(
    (match) => match[1],
  );
  assert.deepEqual(
    generatedUrls.toSorted(),
    eligiblePaths.map(canonicalUrl).toSorted(),
  );
  assert.ok(
    sitemapPaths([...pageFiles, 'src/pages/new.astro'], revisions).includes(
      '/new',
    ),
  );
  assert.ok(!routes.includes('/me'));
  assert.ok(!routes.includes('/verify'));
  assert.ok(pageFiles.includes('src/pages/trust-ledger.astro'));
  assert.ok(!routes.includes('/trust-ledger'));
  assert.ok(pageFiles.includes('src/pages/partners/dashboard.astro'));
  assert.ok(!routes.includes('/partners/dashboard'));
  // E11.7-11: the print flyer is private too.
  assert.ok(pageFiles.includes('src/pages/partners/dashboard/flyer.astro'));
  assert.ok(!routes.includes('/partners/dashboard/flyer'));
  // E11.5-10: the branded error pages are noindex and never in the sitemap.
  assert.ok(pageFiles.includes('src/pages/404.astro'));
  assert.ok(pageFiles.includes('src/pages/500.astro'));
  assert.ok(!routes.includes('/404'));
  assert.ok(!routes.includes('/500'));
  assert.ok(!generatedUrls.some((url) => /\/(?:404|500)$/u.test(url)));
});

test('sitemap excludes r2 when r10 is published on the same day', () => {
  const r2 = 'VAL-GW-LAUNCH-20261009-r2';
  const r10 = 'VAL-GW-LAUNCH-20261009-r10';
  const routes = sitemapPaths(
    ['src/pages/giveaway/rules/index.astro'],
    [r10, r2],
  );
  assert.ok(routes.includes(`/giveaway/rules/${r10}`));
  assert.ok(!routes.includes(`/giveaway/rules/${r2}`));
});

test('robots excludes only the named private and API route prefixes', async (t) => {
  const { port, dispose } = await startPriceAuditServer({
    label: 'SEO robots exclusions',
  });
  t.after(dispose);
  const robots = await servedPageText(port, '/robots.txt');
  const directives = robots.trim().split(/\r?\n/u);
  assert.deepEqual(directives, [
    'User-agent: *',
    'Disallow: /api/admin/',
    'Disallow: /api/',
    'Disallow: /me',
    'Disallow: /verify',
    'Disallow: /partners/dashboard',
  ]);
  // The noindex error pages stay crawlable: a disallowed page's noindex is
  // never read (E11.5-10).
  for (const publicRoute of [
    '/404',
    '/500',
    '/legit',
    '/guarantee',
    '/about',
    '/terms',
    '/privacy',
    '/giveaway/rules',
  ]) {
    assert.ok(
      !directives.some(
        (line) =>
          line.startsWith('Disallow: ') &&
          publicRoute.startsWith(line.slice(10)),
      ),
    );
  }
});

test('the branded 404 and 500 pages are built noindex and send no page view', async () => {
  await ensureAppBuild();
  for (const page of ['404', '500']) {
    const html = await readFile(join(root, `dist/client/${page}.html`), 'utf8');
    const head = /<head\b[^>]*>([\s\S]*?)<\/head>/u.exec(html)?.[1] ?? '';
    assert.equal(
      [...head.matchAll(/<meta name="robots" content="noindex">/gu)].length,
      1,
      `${page} is noindex`,
    );
    assert.doesNotMatch(html, /page-view\.js/u, `${page} sends no page view`);
  }
});

test('the published llms.txt summarizes only existing public routes', async () => {
  const llms = await readFile(join(root, 'public/llms.txt'), 'utf8');
  assert.match(llms, /^# Valstara\n/u);
  for (const path of [
    '/about',
    '/legit',
    '/guarantee',
    '/giveaway/rules',
    '/terms',
    '/privacy',
    '/privacy/storage',
  ]) {
    assert.ok(llms.includes(`https://valstara.com${path}`), path);
  }
  assert.doesNotMatch(llms, /https?:\/\/(?!valstara\.com)/u);
  assert.doesNotMatch(llms, /\/api\/|\/me(?:\b|\/)|\/verify\b/u);
});

test('organisation and every rules-page schema have permanent URLs and only approved claims', async () => {
  const org = organisationData();
  assert.deepEqual(org, {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': organisationId,
    name: 'Valstara',
    legalName: '3NITY DIGITAL LIMITED',
    url: 'https://valstara.com/',
  });
  assert.equal(jsonLd({ name: '</script>' }), '{"name":"\\u003c/script>"}');
  const files = (
    await readdir(join(root, 'src/content/giveaway-rules'))
  ).filter((file) => file.endsWith('.md'));
  const revisions = await Promise.all(
    files.map(async (file) => {
      const source = await readFile(
        join(root, 'src/content/giveaway-rules', file),
        'utf8',
      );
      const value = (name: string) =>
        new RegExp(`^${name}:\\s*(.*)$`, 'mu').exec(source)?.[1]?.trim() ?? '';
      return {
        rulesVersion: value('rulesVersion'),
        publishedOn: value('publishedOn'),
        title: value('title'),
        description: value('description'),
      };
    }),
  );
  const current = revisions
    .toSorted((a, b) => a.publishedOn.localeCompare(b.publishedOn))
    .at(-1);
  assert.ok(current);
  for (const [revision, path] of [
    [current, '/giveaway/rules'],
    ...revisions.map(
      (revision) =>
        [revision, `/giveaway/rules/${revision.rulesVersion}`] as const,
    ),
  ] as const) {
    const data = rulesPageData(
      {
        ...revision,
        sha256: '',
        html: '',
        revision: 1,
        prizeCount: 5,
        prizeApproxRetailValueEur: 300,
      },
      path,
    );
    assert.deepEqual(
      Object.keys(data).sort(),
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
    assert.equal(data['@type'], 'WebPage');
    assert.equal(data.url, canonicalUrl(path));
    assert.deepEqual(data.publisher, { '@id': organisationId });
    assert.equal(data.version, revision.rulesVersion);
    assert.equal(data.datePublished, revision.publishedOn);
  }
});

test('build generates page-specific PNGs and typed fallback crops from brand tokens', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'valstara-og-'));
  try {
    await cp(join(root, 'src/pages'), join(fixture, 'src/pages'), {
      recursive: true,
    });
    await cp(join(root, 'src/content'), join(fixture, 'src/content'), {
      recursive: true,
    });
    await cp(
      join(root, 'src/styles/tokens.css'),
      join(fixture, 'src/styles/tokens.css'),
    );
    await mkdir(join(fixture, 'public/fonts'), { recursive: true });
    await cp(
      join(root, 'public/fonts/instrument-sans-latin-wght-normal.woff'),
      join(fixture, 'public/fonts/instrument-sans-latin-wght-normal.woff'),
    );
    const { pages } = await collectSeoPages(fixture);
    await generateOpenGraphImages(fixture);

    assert.ok(pages.length > 0);
    const landingImagePath = new URL(socialImageUrl('/')).pathname;
    const termsImagePath = new URL(socialImageUrl('/terms')).pathname;
    assert.notDeepEqual(
      await readFile(join(fixture, 'public', landingImagePath.slice(1))),
      await readFile(join(fixture, 'public', termsImagePath.slice(1))),
      'page titles produce page-specific images',
    );
    const revisions = pages.filter((page) =>
      page.pathname.startsWith('/giveaway/rules/'),
    );
    assert.ok(revisions.length >= 2);
    for (const revision of revisions) {
      const rulesVersion = revision.pathname.split('/').at(-1);
      assert.ok(rulesVersion);
      const svg = socialCardSvg(revision.title, {
        paper: '#fafafa',
        ink: '#101014',
        coral: '#e8654a',
        font: 'Instrument Sans, sans-serif',
      });
      assert.match(
        svg,
        new RegExp(`>…?${rulesVersion}</tspan>`, 'u'),
        `${rulesVersion} must remain intact in the rendered card title`,
      );
    }
    assert.notEqual(
      digest(
        await readFile(
          join(
            fixture,
            'public',
            new URL(socialImageUrl(revisions[0].pathname)).pathname.slice(1),
          ),
        ),
      ),
      digest(
        await readFile(
          join(
            fixture,
            'public',
            new URL(socialImageUrl(revisions[1].pathname)).pathname.slice(1),
          ),
        ),
      ),
      'published revision suffixes remain visible in their cards',
    );
    const originalLanding = await readFile(
      join(fixture, 'public', landingImagePath.slice(1)),
    );
    const tokensPath = join(fixture, 'src/styles/tokens.css');
    const originalTokens = await readFile(tokensPath, 'utf8');
    await cp(
      join(root, 'public/fonts/jetbrains-mono-latin-wght-normal.woff'),
      join(fixture, 'public/fonts/jetbrains-mono-latin-wght-normal.woff'),
    );
    await writeFile(
      tokensPath,
      originalTokens
        .replace(
          "font-family: 'Instrument Sans';",
          "font-family: 'JetBrains Mono';",
        )
        .replaceAll(
          'instrument-sans-latin-wght-normal.woff',
          'jetbrains-mono-latin-wght-normal.woff',
        )
        .replace(
          "--font-sans:\n    'Instrument Sans'",
          "--font-sans:\n    'JetBrains Mono'",
        ),
    );
    await generateOpenGraphImages(fixture);
    assert.notEqual(
      digest(
        await readFile(join(fixture, 'public', landingImagePath.slice(1))),
      ),
      digest(originalLanding),
      'changing the local font and font token changes the rendered pixels',
    );
    for (const page of pages) {
      const imagePath = new URL(socialImageUrl(page.pathname)).pathname;
      const metadata = await sharp(
        join(fixture, 'public', imagePath.slice(1)),
      ).metadata();
      assert.equal(metadata.format, 'png', page.pathname);
      assert.equal(metadata.width, 1200, page.pathname);
      assert.equal(metadata.height, 630, page.pathname);
    }

    for (const kind of socialPageKinds) {
      const fallbackPath = new URL(socialFallbackImageUrl(kind)).pathname;
      const imagePath = join(fixture, 'public', fallbackPath.slice(1));
      const metadata = await sharp(imagePath).metadata();
      assert.equal(metadata.width, 1200, kind);
      assert.equal(metadata.height, 630, kind);
    }

    const landingPath = new URL(socialImageUrl('/')).pathname;
    const landingImage = join(fixture, 'public', landingPath.slice(1));
    const crops = [
      { name: 'Meta and Slack', width: 1200, height: 630 },
      { name: 'X', width: 1200, height: 628 },
      { name: 'LinkedIn', width: 1200, height: 627 },
    ];
    for (const crop of crops) {
      const result = await sharp(landingImage)
        .extract({ left: 0, top: 0, width: crop.width, height: crop.height })
        .png()
        .toBuffer({ resolveWithObject: true });
      assert.equal(result.info.width, crop.width, crop.name);
      assert.equal(result.info.height, crop.height, crop.name);
      assert.ok(result.data.length > 0, crop.name);
    }

    assert.equal(
      socialPageKind('/giveaway/rules/VAL-GW-LAUNCH-20261001-r1'),
      'rules',
    );
    assert.equal(socialPageKind('/privacy/storage'), 'legal');
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test('a missing page PNG serves the typed fallback through both rendered card layouts', async (t) => {
  await ensureAppBuild();
  const { port, dispose } = await startPriceAuditServer({
    label: 'SEO social fallback',
  });
  t.after(dispose);
  for (const pathname of ['/terms', '/about']) {
    const imageUrl = socialImageUrl(pathname);
    const kind = socialPageKind(pathname);
    const fallbackUrl = socialFallbackImageUrl(kind);
    const imagePath = join(
      root,
      'dist/client',
      new URL(imageUrl).pathname.slice(1),
    );
    const fallbackPath = join(
      root,
      'dist/client',
      new URL(fallbackUrl).pathname.slice(1),
    );
    await rm(imagePath);
    try {
      await checkSeoBuild(root, true);
      const head =
        /<head\b[^>]*>([\s\S]*?)<\/head>/u.exec(
          await servedPageText(port, pathname),
        )?.[1] ?? '';
      const twitterImage =
        /<meta\s+name="twitter:image"\s+content="([^"]+)"/u.exec(head)?.[1];
      assert.equal(twitterImage, imageUrl);
      assert.deepEqual(await readFile(imagePath), await readFile(fallbackPath));
      assert.ok(head.includes(`content="${fallbackUrl}"`));
    } finally {
      await cp(fallbackPath, imagePath);
    }
  }
});

test('social card SVG escapes the page title and uses supplied token values', () => {
  const svg = socialCardSvg('A <clear> & honest title', {
    paper: '#fafafa',
    ink: '#101014',
    coral: '#e8654a',
    font: 'Instrument Sans, sans-serif',
  });
  assert.match(svg, /A &lt;clear&gt; &amp; honest/u);
  assert.match(svg, />title</u);
  assert.match(svg, /fill="#fafafa"/u);
  assert.match(svg, /fill="#e8654a"/u);
  assert.match(svg, /font-family="Instrument Sans, sans-serif"/u);
  assert.doesNotMatch(svg, /<clear>/u);
});

test('the /sitemap.xml index lists pages.xml and the Trust Ledger sitemap', async (t) => {
  const { port, dispose } = await startPriceAuditServer({
    label: 'SEO sitemap index',
  });
  t.after(dispose);
  const index = await servedPageText(port, '/sitemap.xml');
  assert.equal(index, sitemapIndexXml());
  assert.deepEqual(
    [...index.matchAll(/<sitemap><loc>([^<]+)<\/loc><\/sitemap>/gu)].map(
      (match) => match[1],
    ),
    [
      'https://valstara.com/sitemaps/pages.xml',
      // E11.8-01: the Trust Ledger's, served on request.
      'https://valstara.com/sitemaps/trust-ledger.xml',
    ],
  );
  assert.deepEqual(Object.values(childSitemaps), [
    '/sitemaps/pages.xml',
    '/sitemaps/trust-ledger.xml',
  ]);
});

test('the SEO build rejects duplicate metadata in the published language fixture', async (t) => {
  const built = await priceFixtureSite({ languageFixture: true });
  const fixture = await mkdtemp(join(tmpdir(), 'valstara-seo-language-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  for (const directory of ['src', 'config'])
    await cp(join(built.root, directory), join(fixture, directory), {
      recursive: true,
    });
  await symlink(join(root, 'node_modules'), join(fixture, 'node_modules'));
  const copyPath = join(fixture, 'src/copy/languages', `${fixtureLanguage}.ts`);
  const original = await readFile(copyPath, 'utf8');
  await checkSeoBuild(fixture);
  await writeFile(
    copyPath,
    `
${original.replace('export default {', 'const fixture = {')}
const legalPageCopy = fixture.legal.legalPageCopy;
export default {
  ...fixture,
  legal: { legalPageCopy: {
    ...legalPageCopy,
    privacy: { ...legalPageCopy.privacy, ...legalPageCopy.terms },
  } },
};`,
  );
  await assert.rejects(
    checkSeoBuild(fixture),
    /SEO metadata is missing or duplicated for \/privacy/u,
  );
  await writeFile(copyPath, original);
  await checkSeoBuild(fixture);
});

test('the build writes the committed pages sitemap', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-pages-sitemap-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await cp(join(root, 'src/pages'), join(fixture, 'src/pages'), {
    recursive: true,
  });
  await cp(join(root, 'src/content'), join(fixture, 'src/content'), {
    recursive: true,
  });
  await generateSitemap(fixture);
  assert.equal(
    await readFile(join(fixture, 'public', childSitemaps.pages), 'utf8'),
    await readFile(join(root, 'public', childSitemaps.pages), 'utf8'),
  );
  const { port, dispose } = await startPriceAuditServer({
    label: 'Pages sitemap index',
  });
  t.after(dispose);
  assert.equal(await servedPageText(port, '/sitemap.xml'), sitemapIndexXml());
});

test('the rendered-head check refuses a duplicate title and a missing typed fallback', () => {
  const head = (path: string, title: string, fallback: string) =>
    `<html><head><title>${title}</title><meta name="description" content="${title} description"><link rel="canonical" href="${canonicalUrl(path)}"><meta property="og:image" content="${socialImageUrl(path)}"><meta property="og:image" content="${fallback}"><meta name="twitter:card" content="summary_large_image"></head></html>`;
  const seen = { titles: new Set<string>(), descriptions: new Set<string>() };
  const legal = socialFallbackImageUrl('legal');
  checkRenderedHead(head('/terms', 'Legal page', legal), '/terms', seen);
  assert.throws(
    () =>
      checkRenderedHead(
        head('/privacy', 'Legal page', legal),
        '/privacy',
        seen,
      ),
    /title is missing or duplicated/u,
  );
  assert.throws(
    () =>
      checkRenderedHead(
        head('/privacy/storage', 'Storage', socialFallbackImageUrl('campaign')),
        '/privacy/storage',
        seen,
      ),
    /social card metadata is missing/u,
  );
});
