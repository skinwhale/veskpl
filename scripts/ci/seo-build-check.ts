import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer, type RequestListener } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { inflateSync } from 'node:zlib';
import { DomUtils, parseDocument } from 'htmlparser2';
import { Pool } from 'pg';
import sharp from 'sharp';
import {
  checkLanguageCompleteness,
  readLanguageCopy,
} from './language-check.ts';
import {
  isSupportedLanguage,
  readPublishedLanguages,
  type PublishedLanguage,
} from '../../src/server/languages/config.ts';
import { pageCopy } from '../../src/server/languages/copy.ts';
import {
  isLanguagePage,
  languagePath,
  type PageLanguage,
} from '../../src/server/languages/routes.ts';
import {
  checkLanguagePairs,
  languageAlternates,
  type LanguageSearchPage,
} from '../../src/server/languages/search.ts';
import { trustLedgerEntryFile } from '../../src/server/trust-ledger/ledger.ts';
import { priceCopyFor } from '../../src/server/prices/language-copy.ts';
import { parsePartnerProgrammeContent } from '../../src/server/partner/programme-content.ts';
import { dsrCopy } from '../../src/copy/dsr.ts';
import { errorPagesCopy } from '../../src/copy/error-pages.ts';
import { giveawayAwardCopy } from '../../src/copy/giveaway-award.ts';
import { landingCopy } from '../../src/copy/landing.ts';
import { leaderboardCopy } from '../../src/copy/leaderboard.ts';
import { legalPageCopy } from '../../src/copy/legal.ts';
import { memberStatusCopy } from '../../src/copy/member-status.ts';
import { partnerDashboardCopy } from '../../src/copy/partner-dashboard.ts';
import { partnersCopy } from '../../src/copy/partners.ts';
import { pricesCopy } from '../../src/copy/prices.ts';
import { seoCopy } from '../../src/copy/seo.ts';
import { unsubscribeCopy } from '../../src/copy/unsubscribe.ts';
import { verificationCopy } from '../../src/copy/verification.ts';
import { partnerProgrammeContent } from '../../src/server/partner/programme-content.ts';
import { readPriceSiteInputs } from '../../src/server/prices/files.ts';
import {
  createPriceSite,
  type PriceRoute,
  type PriceSite,
} from '../../src/server/prices/site.ts';
import {
  childSitemaps,
  routeFromPageFile,
  canonicalUrl,
  rulesPageMetadata,
  urlsetXml,
  localizedPriceCardLanguage,
  socialFallbackImageUrl,
  socialImageUrl,
  socialPageKind,
  socialPageKinds,
  sitemapPaths,
  validatePageMetadata,
  type PageMetadata,
} from '../../src/server/seo.ts';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const pageBindings: Record<string, string> = {
  '/': 'landingCopy.meta',
  '/404': 'errorPagesCopy.notFound.meta',
  '/500': 'errorPagesCopy.serverError.meta',
  '/about': 'entry.data',
  '/dsr': 'dsrCopy',
  '/giveaway/award': 'copy.meta',
  '/guarantee': 'entry.data',
  '/leaderboard': 'leaderboardCopy.meta',
  '/legit': 'entry.data',
  '/me': 'memberStatusCopy.meta',
  // E11.7-05: the programme page from its content file, and the application.
  '/partners': 'programme',
  '/partners/apply': 'pageCopy',
  '/partners/dashboard': 'copy',
  // E11.7-11: the print flyer, behind the same private link.
  '/partners/dashboard/flyer': 'copy.flyer',
  '/privacy': 'legalPageCopy.privacy',
  '/privacy/storage': 'legalPageCopy.storage',
  '/terms': 'legalPageCopy.terms',
  '/unsubscribe': 'unsubscribeCopy.meta',
  '/verify': 'verificationCopy.meta',
  // E11.6-10: one binding for every service × market page, generated or
  // unavailable; its metadata comes from the price site's view model.
  '/prices/[service]/[country]': 'view.meta',
  // E11.6-12: `/prices` and the hubs, from the same view model.
  '/prices': 'view.meta',
  '/prices/[service]': 'view.meta',
  '/prices/countries/[country]': 'view.meta',
  // E11.6-13: the methodology from its content file, and each monthly report
  // from the same view model.
  '/price-index': 'entry.data',
  '/price-index/[month]': 'view.meta',
  // E11.8-01: the Trust Ledger, from its "How we count" content file.
  '/trust-ledger': 'entry.data',
};

// The page files whose routes are expanded from data rather than the file
// tree: each published rules revision, each price page the bundled data
// generates or the published-URL ledger holds (E11.6-10), and each service
// and market hub the data makes (E11.6-12), and each monthly report file
// (E11.6-13).
const expandedRouteFiles = new Set([
  'giveaway/rules/[rulesVersion].astro',
  'prices/[service]/[country].astro',
  'prices/[service]/index.astro',
  'prices/countries/[country].astro',
  'price-index/[month].astro',
]);

/**
 * Every price route of the data under `root`, with its metadata: the pages,
 * the hubs and `/prices` (E11.6-12), and the monthly reports (E11.6-13). A
 * retired URL that generates no page answers 301 and has none.
 */
export async function priceSeoPages(
  root: string,
  context?: PageLanguage,
): Promise<PageMetadata[]> {
  const site = createPriceSite(
    await readPriceSiteInputs(root),
    priceCopyFor(context),
    context?.language,
  );
  return [...site.routes, ...site.hubs, site.index, ...site.monthlyReports].map(
    (route) => ({
      pathname: route.path,
      ...route.meta,
    }),
  );
}

export interface PriceSearchPage extends PageMetadata {
  kind: 'generated' | 'service-hub' | 'market-hub' | 'index' | 'monthly';
  serviceName?: string;
  heading?: string;
  intro?: string;
}

type PriceSearchMetadata = PageMetadata & Pick<PriceSearchPage, 'kind'>;

/** The price views covered by E11.10-03. */
export function priceSearchPages(site: PriceSite): PriceSearchPage[] {
  return [
    ...site.routes.filter((route) => route.kind === 'generated'),
    ...site.hubs,
    site.index,
    ...site.monthlyReports,
  ].map((view) => ({
    pathname: view.path,
    kind: view.kind,
    ...view.meta,
    ...('serviceName' in view ? { serviceName: view.serviceName } : {}),
    ...(view.kind === 'monthly' ? {} : { heading: view.heading }),
    ...(view.kind === 'index' ? { intro: view.intro } : {}),
  }));
}

function opensWithService(text: string, serviceName: string): boolean {
  return (
    text.startsWith(serviceName) &&
    !/^[\p{L}\p{M}\p{N}]/u.test(text.slice(serviceName.length))
  );
}

function checkPriceSearchMetadata(
  { kind, pathname, title, description }: PriceSearchMetadata,
  descriptions: Map<string, string>,
): void {
  // FOUNDER-INPUT P-020, FOUNDER-INPUT P-024 and FOUNDER-INPUT P-028: enforce the cap on these three kinds once the founder picks their titles.
  const titleLengthDeferred =
    kind === 'generated' || kind === 'service-hub' || kind === 'market-hub';
  if (!titleLengthDeferred && Array.from(title).length > 60) {
    throw new Error(`SEO price title exceeds 60 characters for ${pathname}`);
  }
  if (Array.from(description).length > 155) {
    throw new Error(
      `SEO price description exceeds 155 characters for ${pathname}`,
    );
  }
  const descriptionText = description.replace(/\s+/gu, ' ').trim();
  const sameDescription = descriptions.get(descriptionText);
  if (sameDescription !== undefined) {
    throw new Error(
      `SEO price description is shared by ${sameDescription} and ${pathname}`,
    );
  }
  descriptions.set(descriptionText, pathname);
}

export function checkPriceSearchCopy(pages: readonly PriceSearchPage[]): void {
  const descriptions = new Map<string, string>();
  const intros = new Map<string, string>();
  for (const page of pages) {
    const { kind, pathname, title, heading, intro, serviceName } = page;
    checkPriceSearchMetadata(page, descriptions);
    if (
      (kind === 'generated' || kind === 'service-hub') &&
      (!serviceName ||
        !opensWithService(title, serviceName) ||
        !opensWithService(heading ?? '', serviceName))
    ) {
      throw new Error(
        `SEO price title and H1 must open with the catalogue service name for ${pathname}`,
      );
    }
    const introText = intro?.replace(/\s+/gu, ' ').trim();
    if (kind !== 'monthly' && introText) {
      const sameIntro = intros.get(introText);
      if (sameIntro !== undefined) {
        throw new Error(
          `SEO price intro is shared by ${sameIntro} and ${pathname}`,
        );
      }
      intros.set(introText, pathname);
    }
  }
}

function frontmatterField(source: string, name: string): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(source)?.[1] ?? '';
  const value =
    new RegExp(`^${name}:\\s*(.*)$`, 'mu').exec(frontmatter)?.[1]?.trim() ?? '';
  return value.replace(/^['"]|['"]$/gu, '');
}

function page(
  pathname: string,
  metadata: { title: string; description: string },
): PageMetadata {
  return { pathname, ...metadata };
}

export async function collectSeoPages(
  root = projectRoot,
  requireAllRoutes = true,
  context?: PageLanguage,
): Promise<{
  routes: string[];
  pages: PageMetadata[];
}> {
  const pageDirectory = join(root, 'src/pages');
  const files = (await readdir(pageDirectory, { recursive: true })).filter(
    (file) => file.endsWith('.astro'),
  );
  const routes = files
    .map((file) => routeFromPageFile(`src/pages/${file}`))
    .filter((route): route is string => route !== null && !route.includes('['));
  const contentDirectory =
    context === undefined
      ? join(root, 'src/content')
      : join(root, 'src/content/languages', context.language);
  const trustPaths = ['legit', 'guarantee', 'about'] as const;
  // E11.6-13: the methodology's metadata is its content file's frontmatter.
  const methodologySource = await readFile(
    join(contentDirectory, 'price-index-methodology.md'),
    'utf8',
  );
  const methodology = page('/price-index', {
    title: frontmatterField(methodologySource, 'title'),
    description: frontmatterField(methodologySource, 'description'),
  });
  // E11.8-01: the Trust Ledger's metadata is its "How we count" content
  // file's frontmatter, whether or not an entry is committed yet.
  const trustLedgerSource = await readFile(
    join(contentDirectory, 'trust-ledger-how-we-count.md'),
    'utf8',
  );
  const trustLedger = page('/trust-ledger', {
    title: frontmatterField(trustLedgerSource, 'title'),
    description: frontmatterField(trustLedgerSource, 'description'),
  });
  const trust = await Promise.all(
    trustPaths.map(async (name) => {
      const source = await readFile(
        join(contentDirectory, `${name}.md`),
        'utf8',
      );
      return page(`/${name}`, {
        title: frontmatterField(source, 'title'),
        description: frontmatterField(source, 'description'),
      });
    }),
  );
  const rulesDirectory = join(contentDirectory, 'giveaway-rules');
  const ruleFiles = (await readdir(rulesDirectory)).filter((file) =>
    file.endsWith('.md'),
  );
  const revisions = await Promise.all(
    ruleFiles.map(async (file) => {
      const source = await readFile(join(rulesDirectory, file), 'utf8');
      return {
        rulesVersion: frontmatterField(source, 'rulesVersion'),
        title: frontmatterField(source, 'title'),
        description: frontmatterField(source, 'description'),
        publishedOn: frontmatterField(source, 'publishedOn'),
      };
    }),
  );
  const current = revisions
    .toSorted((a, b) => a.publishedOn.localeCompare(b.publishedOn))
    .at(-1);
  if (!current) throw new Error('SEO metadata is missing for /giveaway/rules');
  const pages: PageMetadata[] = [
    page('/', pageCopy(context, 'landing', { landingCopy }).landingCopy.meta),
    ...trust,
    trustLedger,
    methodology,
    page(
      '/terms',
      pageCopy(context, 'legal', { legalPageCopy }).legalPageCopy.terms,
    ),
    page(
      '/privacy',
      pageCopy(context, 'legal', { legalPageCopy }).legalPageCopy.privacy,
    ),
    page(
      '/privacy/storage',
      pageCopy(context, 'legal', { legalPageCopy }).legalPageCopy.storage,
    ),
    page(
      '/leaderboard',
      pageCopy(context, 'leaderboard', { leaderboardCopy }).leaderboardCopy
        .meta,
    ),
    page(
      '/me',
      pageCopy(context, 'member-status', { memberStatusCopy }).memberStatusCopy
        .meta,
    ),
    page(
      '/verify',
      pageCopy(context, 'verification', { verificationCopy }).verificationCopy
        .meta,
    ),
    page(
      '/unsubscribe',
      pageCopy(context, 'unsubscribe', { unsubscribeCopy }).unsubscribeCopy
        .meta,
    ),
    page('/dsr', pageCopy(context, 'dsr', { dsrCopy }).dsrCopy),
    page(
      '/giveaway/award',
      pageCopy(context, 'giveaway-award', { giveawayAwardCopy })
        .giveawayAwardCopy.meta,
    ),
    page(
      '/partners',
      context === undefined
        ? partnerProgrammeContent
        : parsePartnerProgrammeContent(
            JSON.parse(
              await readFile(
                join(contentDirectory, 'partner-programme.json'),
                'utf8',
              ),
            ),
          ),
    ),
    page(
      '/partners/apply',
      pageCopy(context, 'partners', { partnersCopy }).partnersCopy.apply,
    ),
    page(
      '/partners/dashboard',
      pageCopy(context, 'partner-dashboard', { partnerDashboardCopy })
        .partnerDashboardCopy,
    ),
    page(
      '/partners/dashboard/flyer',
      pageCopy(context, 'partner-dashboard', { partnerDashboardCopy })
        .partnerDashboardCopy.flyer,
    ),
    page('/404', errorPagesCopy.notFound.meta),
    page('/500', errorPagesCopy.serverError.meta),
    page(
      '/giveaway/rules',
      rulesPageMetadata(
        current,
        true,
        pageCopy(context, 'seo', { seoCopy }).seoCopy,
      ),
    ),
    ...revisions.map((revision) =>
      page(
        `/giveaway/rules/${revision.rulesVersion}`,
        rulesPageMetadata(
          revision,
          false,
          pageCopy(context, 'seo', { seoCopy }).seoCopy,
        ),
      ),
    ),
  ];
  // The price route's pages, from the data the build bundles (E11.6-10),
  // with the hubs and `/prices` (E11.6-12).
  const prices = files.includes('prices/[service]/[country].astro')
    ? await priceSeoPages(root, context)
    : [];
  pages.push(...prices);
  const publishedRoutes = [
    ...revisions.map((revision) => `/giveaway/rules/${revision.rulesVersion}`),
    ...prices.map((price) => price.pathname),
  ];
  validatePageMetadata(
    requireAllRoutes
      ? [...routes, ...publishedRoutes]
      : pages.map((metadata) => metadata.pathname),
    pages,
  );
  return { routes, pages };
}

async function publishedLanguagesAt(root: string) {
  const config = await readFile(
    join(root, 'config/languages.json'),
    'utf8',
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && root !== projectRoot) return '[]';
    throw error;
  });
  return readPublishedLanguages(JSON.parse(config));
}

async function indexedLanguagePaths(
  root: string,
  files: readonly string[],
  site: PriceSite,
) {
  const versions = (await readdir(join(root, 'src/content/giveaway-rules')))
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -3));
  const hasLedger = (
    await readdir(join(root, 'src/content/trust-ledger'))
  ).some((file) => trustLedgerEntryFile.test(file));
  return [
    ...sitemapPaths(
      files.map((file) => `src/pages/${file}`),
      versions,
    ),
    ...[
      site.sitemap,
      site.hubSitemaps.index,
      site.hubSitemaps.markets,
      site.hubSitemaps.services,
      site.monthlySitemap,
    ]
      .flat()
      .map((entry) => entry.path),
    ...(hasLedger ? ['/trust-ledger'] : []),
  ];
}

async function checkPublishedLanguageSeo(
  root: string,
  files: readonly string[],
  published: readonly PublishedLanguage[],
) {
  const inputs = await readPriceSiteInputs(root);
  const indexed = await indexedLanguagePaths(
    root,
    files,
    createPriceSite(inputs),
  );
  for (const language of published) {
    const context = {
      language,
      published,
      copy: await readLanguageCopy(root, language),
    };
    const { pages } = await collectSeoPages(root, true, context);
    const paths = new Set(pages.map((page) => page.pathname));
    const translatedSite = createPriceSite(
      inputs,
      priceCopyFor(context),
      language,
    );
    checkPriceSearchCopy(priceSearchPages(translatedSite));
    for (const path of indexed) {
      if (!isLanguagePage(path) || !paths.has(path))
        throw new Error(
          `Missing language page ${languagePath(language, path)}`,
        );
    }
  }
}

/** Check the actual response for every expected indexable language variant. */
export async function checkRenderedLanguagePages(
  paths: readonly string[],
  published: readonly PublishedLanguage[],
  fetchPage: (path: string) => Promise<Response>,
  pricePages: readonly Pick<PriceSearchPage, 'pathname' | 'kind'>[],
): Promise<void> {
  const pages: LanguageSearchPage[] = [];
  const priceKinds = new Map(
    pricePages.map(({ pathname, kind }) => [pathname, kind]),
  );
  for (const language of ['en', ...published] as const) {
    const metadata: PageMetadata[] = [];
    const priceDescriptions = new Map<string, string>();
    for (const path of paths) {
      const pathname = languagePath(language, path);
      const response = await fetchPage(pathname);
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(
          `Missing language page ${pathname}: HTTP ${response.status}`,
        );
      }
      const html = await response.text();
      const headEnd = html.indexOf('</head>');
      const document = parseDocument(html.slice(0, headEnd + '</head>'.length));
      const root = DomUtils.findOne(
        (tag) => tag.name === 'html',
        document.children,
      );
      if (root?.attribs.lang !== language)
        throw new Error(`Wrong lang at ${pathname}`);
      const head = DomUtils.findOne(
        (tag) => tag.name === 'head',
        root.children,
      );
      const links = DomUtils.findAll(
        (tag) => tag.name === 'link',
        head?.children ?? [],
      );
      const [canonical, ...duplicates] = links.filter(
        (tag) => tag.attribs.rel === 'canonical',
      );
      const href = canonicalUrl(pathname);
      if (canonical?.attribs.href !== href || duplicates.length > 0)
        throw new Error(`Invalid language canonical at ${pathname}`);
      const alternates = links
        .filter(
          (tag) =>
            tag.attribs.rel === 'alternate' &&
            Object.hasOwn(tag.attribs, 'hreflang'),
        )
        .map(({ attribs }) => {
          const code = attribs.hreflang;
          if (
            code !== 'en' &&
            code !== 'x-default' &&
            !isSupportedLanguage(code)
          )
            throw new Error(`Invalid hreflang at ${pathname}: ${code}`);
          return { language: code, href: attribs.href };
        });
      pages.push({ href, language, alternates });
      if (language === 'en') continue;

      const titles = DomUtils.findAll(
        (tag) => tag.name === 'title',
        head?.children ?? [],
      );
      const descriptions = DomUtils.findAll(
        (tag) => tag.name === 'meta' && tag.attribs.name === 'description',
        head?.children ?? [],
      );
      if (titles.length !== 1 || descriptions.length !== 1) {
        throw new Error(
          `SEO metadata is missing or duplicated for ${pathname}`,
        );
      }
      const rendered = {
        pathname,
        title: DomUtils.textContent(titles[0]),
        description: descriptions[0].attribs.content ?? '',
      };
      const kind = priceKinds.get(path);
      if (kind !== undefined) {
        checkPriceSearchMetadata({ ...rendered, kind }, priceDescriptions);
      }
      metadata.push(rendered);
    }
    if (language !== 'en') {
      validatePageMetadata(
        paths.map((path) => languagePath(language, path)),
        metadata,
      );
    }
  }
  checkLanguagePairs(pages);
  const byHref = new Map(pages.map((page) => [page.href, page]));
  for (const path of paths) {
    const expected = languageAlternates(path, published);
    for (const { language, href } of expected) {
      if (language === 'x-default') continue;
      const links = byHref.get(href)?.alternates ?? [];
      if (
        links.length !== expected.length ||
        expected.some(
          (link) =>
            !links.some(
              (actual) =>
                actual.language === link.language && actual.href === link.href,
            ),
        )
      )
        throw new Error(`Incomplete language alternates at ${href}`);
    }
  }
}

export async function checkBuiltLanguageResponses(handler: RequestListener) {
  // The image build has no database. Only this checker process supplies flag
  // rows to the built app. The normal middleware, routes and layouts render them.
  let unexpectedQuery = false;
  Object.defineProperty(Pool.prototype, 'query', {
    value: async (statement: string) => {
      if (/^SELECT key, enabled\s+FROM campaign_flag\b/u.test(statement)) {
        return {
          rows: [
            { key: 'site.languages', enabled: true },
            { key: 'trust_ledger.page', enabled: true },
          ],
        };
      }
      unexpectedQuery = true;
      throw new Error(
        'Unexpected database query during language SEO build check',
      );
    },
  });
  const root = process.cwd();
  const published = await publishedLanguagesAt(root);
  const files = (
    await readdir(join(root, 'src/pages'), { recursive: true })
  ).filter((file) => file.endsWith('.astro'));
  const site = createPriceSite(await readPriceSiteInputs(root));
  const paths = await indexedLanguagePaths(root, files, site);
  const pricePages = priceSearchPages(site);
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (address === null || typeof address === 'string')
      throw new Error(
        'Language SEO build check could not open a loopback port',
      );
    await checkRenderedLanguagePages(
      paths,
      published,
      (path) =>
        fetch(`http://127.0.0.1:${address.port}${path}`, {
          redirect: 'manual',
          signal: AbortSignal.timeout(10_000),
        }),
      pricePages,
    );
    if (unexpectedQuery)
      throw new Error(
        'Unexpected database query during language SEO build check',
      );
  } finally {
    await promisify(server.close.bind(server))();
  }
}

function tokenValue(tokens: string, name: string): string {
  const value = new RegExp(`--${name}:\\s*([^;]+);`, 'u').exec(tokens)?.[1];
  if (!value) throw new Error(`Social card token is missing: ${name}`);
  return value.trim();
}

function xml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function wrapTitle(words: readonly string[], width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** English price and general card titles keep their existing shortening. */
function titleLines(
  title: string,
  maxLines: number,
  keepFullTitle: boolean,
): string[] {
  const words = title.trim().split(/\s+/u);
  const lines = wrapTitle(words, 20);
  if (keepFullTitle && lines.length > maxLines) {
    // Find the narrowest wrap that fits every word within the line budget.
    let minimum = 21;
    let maximum = title.length;
    while (minimum < maximum) {
      const width = Math.floor((minimum + maximum) / 2);
      if (wrapTitle(words, width).length > maxLines) minimum = width + 1;
      else maximum = width;
    }
    return wrapTitle(words, minimum);
  }
  if (lines.length > maxLines) {
    const remainder = lines.slice(maxLines - 1).join(' ');
    const suffix = words.at(-1) ?? '';
    lines.splice(
      maxLines - 1,
      lines.length - (maxLines - 1),
      suffix.length > 20
        ? `…${suffix}`
        : `…${remainder.slice(-17).trimStart()}`,
    );
  }
  return lines;
}

/** The token values a card is drawn with; `mono` sets a card's price line. */
export interface SocialCardTokens {
  readonly paper: string;
  readonly ink: string;
  readonly coral: string;
  readonly font: string;
  readonly mono?: string;
}

/** The price line's font size: 36 px, smaller only when the line needs it. */
export function priceLineFontSize(priceLine: string): number {
  return Math.min(36, Math.floor(830 / (Array.from(priceLine).length * 0.6)));
}

/** A title line's baseline step, and a card's first and last baselines. */
const titleLineStep = 82;
const titleFirstBaseline = 252;
/** A three-line title's last baseline: where every longer title ends too. */
const titleLastBaseline = titleFirstBaseline + 2 * titleLineStep;

/**
 * The methodology card still uses its front-matter title without the brand.
 */
function methodologyCardTitle(seoTitle: string): string {
  const suffix = ` — ${seoCopy.organisationName}`;
  return seoTitle.endsWith(suffix)
    ? seoTitle.slice(0, -suffix.length)
    : seoTitle;
}

/**
 * Draws a card. A price card's title (`priceCard`, D-039 Q1) may take a
 * fourth line, which starts it one line higher, so its last line, the price
 * line and the wordmark keep a three-line card's positions.
 */
export function socialCardSvg(
  title: string,
  tokens: SocialCardTokens,
  priceLine: string | null = null,
  priceCard = false,
  keepFullTitle = false,
): string {
  const lines = titleLines(title, priceCard ? 4 : 3, keepFullTitle);
  const firstBaseline =
    lines.length > 3
      ? titleLastBaseline - (lines.length - 1) * titleLineStep
      : titleFirstBaseline;
  const lastBaseline = firstBaseline + (lines.length - 1) * titleLineStep;
  // The PNG rasteriser ignores textLength. Size the localized title against
  // the longest line, allowing 1.25 em per character for wide Latin glyphs.
  const titleFontSize = keepFullTitle
    ? Math.min(
        64,
        830 /
          (1.25 * Math.max(1, ...lines.map((line) => Array.from(line).length))),
      )
    : 64;
  const titleMarkup = lines
    .map(
      (line, index) =>
        `<tspan x="112" y="${firstBaseline + index * titleLineStep}"${keepFullTitle ? '' : ` textLength="${Math.min(830, line.length * 34)}" lengthAdjust="spacingAndGlyphs"`}>${xml(line)}</tspan>`,
    )
    .join('');
  // E11.6-14: a service × market card's price line, set in the monospace
  // token below the title (D-038 Q1). A monospace glyph advances 0.6 em, so
  // the font size is chosen to keep the whole line inside the 830 px safe
  // width: the rasteriser does not honour `textLength`.
  let priceMarkup = '';
  if (priceLine !== null) {
    if (!tokens.mono)
      throw new Error('Social card token is missing: font-mono');
    // Placed from the last title baseline, so a four-line title's price
    // line sits where a three-line title's does (D-039 Q1).
    const y = lastBaseline + titleLineStep + 4;
    priceMarkup = `<text x="112" y="${y}" fill="${xml(tokens.ink)}" font-family="${xml(tokens.mono)}" font-size="${priceLineFontSize(priceLine)}" font-weight="600">${xml(priceLine)}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="${xml(tokens.paper)}"/><path d="M944 0h256v150z" fill="${xml(tokens.coral)}"/><circle cx="1120" cy="518" r="80" fill="${xml(tokens.coral)}"/><rect x="104" y="88" width="128" height="12" rx="6" fill="${xml(tokens.coral)}"/><text x="112" y="${lastBaseline}" fill="${xml(tokens.ink)}" font-family="${xml(tokens.font)}" font-size="${titleFontSize}" font-weight="650">${titleMarkup}</text>${priceMarkup}<text x="112" y="548" fill="${xml(tokens.ink)}" font-family="${xml(tokens.font)}" font-size="30" font-weight="600">${xml(seoCopy.organisationName)}</text></svg>`;
}

function sfntFromWoff(woff: Buffer): Buffer {
  if (woff.toString('ascii', 0, 4) !== 'wOFF') {
    throw new Error('Social card font must be a WOFF file');
  }
  const tableCount = woff.readUInt16BE(12);
  const sfnt = Buffer.alloc(woff.readUInt32BE(16));
  woff.copy(sfnt, 0, 4, 8);
  sfnt.writeUInt16BE(tableCount, 4);
  const entrySelector = Math.floor(Math.log2(tableCount));
  const searchRange = 16 * 2 ** entrySelector;
  sfnt.writeUInt16BE(searchRange, 6);
  sfnt.writeUInt16BE(entrySelector, 8);
  sfnt.writeUInt16BE(tableCount * 16 - searchRange, 10);
  let outputOffset = 12 + tableCount * 16;
  for (let index = 0; index < tableCount; index += 1) {
    const inputOffset = 44 + index * 20;
    const offset = woff.readUInt32BE(inputOffset + 4);
    const compressedLength = woff.readUInt32BE(inputOffset + 8);
    const originalLength = woff.readUInt32BE(inputOffset + 12);
    const compressed = woff.subarray(offset, offset + compressedLength);
    const table =
      compressedLength === originalLength
        ? compressed
        : inflateSync(compressed);
    if (table.length !== originalLength)
      throw new Error('Social card font table is invalid');
    woff.copy(sfnt, 12 + index * 16, inputOffset, inputOffset + 4);
    sfnt.writeUInt32BE(woff.readUInt32BE(inputOffset + 16), 16 + index * 16);
    sfnt.writeUInt32BE(outputOffset, 20 + index * 16);
    sfnt.writeUInt32BE(originalLength, 24 + index * 16);
    table.copy(sfnt, outputOffset);
    outputOffset += Math.ceil(originalLength / 4) * 4;
  }
  if (outputOffset !== sfnt.length)
    throw new Error('Social card font size is invalid');
  return sfnt;
}

interface SocialCardFont {
  readonly family: string;
  readonly bytes: Buffer;
  readonly digest: string;
}

/** The local WOFF source `tokens.css` declares for a font token's family. */
async function socialCardFont(
  root: string,
  tokenSource: string,
  font: string,
): Promise<SocialCardFont> {
  const family = /^['"]([^'"]+)['"]/u.exec(font)?.[1];
  const face = [...tokenSource.matchAll(/@font-face\s*\{([^}]+)\}/gu)]
    .map((match) => match[1])
    .find((block) => block.includes(`font-family: '${family}'`));
  const path =
    face && /url\(['"]?(\/fonts\/[^'")]+\.woff)['"]?\)/u.exec(face)?.[1];
  if (!family || !path)
    throw new Error('Social card brand font source is missing');
  const bytes = await readFile(join(root, 'public', path.slice(1)));
  return {
    family,
    bytes,
    digest: createHash('sha256').update(bytes).digest('hex'),
  };
}

// The fonts this process has made available to the rasteriser, by digest.
const registeredSocialCardFonts = new Set<string>();

/**
 * Makes a font available to the SVG rasteriser for this process. The font
 * file is kept, named by its digest, because the rasteriser reads it again
 * for every later card: deleting it would leave a later render, in the same
 * process, without the brand font.
 */
async function registerSocialCardFont(font: SocialCardFont): Promise<void> {
  if (registeredSocialCardFonts.has(font.digest)) return;
  const directory = join(tmpdir(), 'valstara-og-fonts');
  await mkdir(directory, { recursive: true });
  const fontfile = join(directory, `${font.digest}.ttf`);
  // Written aside and renamed, so a concurrent build never reads half a file.
  const partial = `${fontfile}.${process.pid}.tmp`;
  await writeFile(partial, sfntFromWoff(font.bytes));
  await rename(partial, fontfile);
  await sharp({
    text: {
      text: seoCopy.organisationName,
      font: `${font.family} 30`,
      fontfile,
    },
  })
    .png()
    .toBuffer();
  registeredSocialCardFonts.add(font.digest);
}

/** One card to render: its URL path, title and price line. */
export interface SocialCard {
  /** URL path relative to the site root, e.g. `images/og/<page-key>.png`. */
  readonly output: string;
  readonly title: string;
  /** The page's first plan row (D-038 Q1), or null for a title-only card. */
  readonly priceLine: string | null;
  /**
   * A price page's card (E11.6-14): its title may take four lines
   * (D-039 Q1). Absent on E9-07's cards and the typed fallbacks.
   */
  readonly priceCard?: boolean;
}

export function drawSocialCard(
  card: SocialCard,
  tokens: SocialCardTokens,
): string {
  const priceCard = card.priceCard === true;
  return socialCardSvg(
    card.title,
    tokens,
    card.priceLine,
    priceCard,
    priceCard && localizedPriceCardLanguage(card.output) !== null,
  );
}

/**
 * A price page's card: its own title, wrapped into at most four lines.
 */
export function priceSocialCard(
  output: string,
  title: string,
  priceLine: string | null,
): SocialCard {
  return {
    output,
    title,
    priceLine,
    priceCard: true,
  };
}

export interface SocialCardStats {
  /** Cards rasterised in this run. */
  readonly rendered: number;
  /** Cards copied from the cache unchanged. */
  readonly reused: number;
}

interface SocialCardManifest {
  readonly version: 1;
  /** Each cached image by content key, with the sha-256 of its PNG bytes. */
  readonly images: Record<string, string>;
  /** Each card file this cache last placed, with the key and text it holds. */
  readonly cards: Record<
    string,
    { key: string; title: string; priceLine: string | null }
  >;
}

/**
 * The card cache (D-038 Q3): rendered PNGs and their manifest, on the
 * building machine only. It sits outside `public/`, so it is never served,
 * and is git-ignored and Docker-ignored, so CI and the image build are cold.
 */
export const socialCardCacheDirectory = '.cache/social-cards';
export const socialCardManifestFile = 'manifest.json';

async function readSocialCardManifest(
  directory: string,
): Promise<SocialCardManifest> {
  try {
    const manifest = JSON.parse(
      await readFile(join(directory, socialCardManifestFile), 'utf8'),
    ) as SocialCardManifest;
    if (
      manifest?.version === 1 &&
      typeof manifest.images === 'object' &&
      typeof manifest.cards === 'object'
    ) {
      return manifest;
    }
  } catch (error) {
    // A missing or unreadable manifest is an empty cache: every card renders.
    if (
      !(error instanceof SyntaxError) &&
      (error as NodeJS.ErrnoException).code !== 'ENOENT'
    ) {
      throw error;
    }
  }
  return { version: 1, images: {}, cards: {} };
}

const sha256 = (value: Buffer | string) =>
  createHash('sha256').update(value).digest('hex');

/**
 * Renders `cards` into the cache and places public cards under `public/`.
 * The content key covers everything that changes a card's
 * pixels: its text, the token values and font file bytes it uses, the card
 * template's source and the rasteriser's version.
 */
export async function renderSocialCards(
  root: string,
  cards: readonly SocialCard[],
  // The card template's source; a test passes its own to change only that.
  templateSource?: Buffer | string,
): Promise<SocialCardStats> {
  const tokenSource = await readFile(
    join(root, 'src/styles/tokens.css'),
    'utf8',
  );
  const tokens = {
    paper: tokenValue(tokenSource, 'paper'),
    ink: tokenValue(tokenSource, 'ink'),
    coral: tokenValue(tokenSource, 'coral'),
    font: tokenValue(tokenSource, 'font-sans'),
  };
  const sans = await socialCardFont(root, tokenSource, tokens.font);
  const needsMono = cards.some((card) => card.priceLine !== null);
  const mono = needsMono ? tokenValue(tokenSource, 'font-mono') : undefined;
  const monoFont =
    mono === undefined
      ? undefined
      : await socialCardFont(root, tokenSource, mono);
  const template = sha256(
    templateSource ?? (await readFile(fileURLToPath(import.meta.url))),
  );
  const keyOf = (card: SocialCard) =>
    sha256(
      JSON.stringify({
        template,
        rasteriser: sharp.versions,
        organisationName: seoCopy.organisationName,
        title: card.title,
        priceLine: card.priceLine,
        priceCard: card.priceCard === true,
        localized: localizedPriceCardLanguage(card.output) !== null,
        tokens: card.priceLine === null ? tokens : { ...tokens, mono },
        fonts:
          card.priceLine === null
            ? [sans.digest]
            : [sans.digest, monoFont?.digest],
      }),
    );

  const cacheDirectory = join(root, socialCardCacheDirectory);
  await mkdir(cacheDirectory, { recursive: true });
  const previous = await readSocialCardManifest(cacheDirectory);
  const images: Record<string, string> = {};
  const placed: SocialCardManifest['cards'] = {};
  let fontsRegistered = false;
  let rendered = 0;
  let reused = 0;
  for (const card of cards) {
    const key = keyOf(card);
    const cachedPath = join(cacheDirectory, `${key}.png`);
    let image: Buffer | null = null;
    const expected = images[key] ?? previous.images[key];
    if (expected !== undefined) {
      try {
        const cached = await readFile(cachedPath);
        if (sha256(cached) === expected) image = cached;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    if (image === null) {
      if (!fontsRegistered) {
        await registerSocialCardFont(sans);
        if (monoFont !== undefined) await registerSocialCardFont(monoFont);
        fontsRegistered = true;
      }
      image = await sharp(
        Buffer.from(drawSocialCard(card, { ...tokens, mono })),
      )
        .png({ compressionLevel: 9 })
        .toBuffer();
      await writeFile(cachedPath, image);
      rendered += 1;
    } else {
      reused += 1;
    }
    images[key] = sha256(image);
    placed[card.output] = {
      key,
      title: card.title,
      priceLine: card.priceLine,
    };
    if (localizedPriceCardLanguage(card.output) === null) {
      const outputPath = join(root, 'public', card.output);
      await mkdir(join(outputPath, '..'), { recursive: true });
      await writeFile(outputPath, image);
    }
  }
  const manifest: SocialCardManifest = { version: 1, images, cards: placed };
  const temporary = join(cacheDirectory, `${socialCardManifestFile}.tmp`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`);
  await rename(temporary, join(cacheDirectory, socialCardManifestFile));
  // Images no card uses any more are dropped, so the cache holds one build.
  for (const file of await readdir(cacheDirectory)) {
    if (file.endsWith('.png') && images[file.slice(0, -4)] === undefined) {
      await rm(join(cacheDirectory, file), { force: true });
    }
  }
  return { rendered, reused };
}

/** Keep localized cards out of the Node adapter's static directory. */
async function placeLocalizedPriceCards(root: string) {
  const cache = join(root, socialCardCacheDirectory);
  const { cards } = await readSocialCardManifest(cache);
  const server = join(root, 'dist/server');
  await mkdir(join(server, 'images/og'), { recursive: true });
  for (const [output, { key }] of Object.entries(cards)) {
    if (localizedPriceCardLanguage(output) !== null) {
      await copyFile(join(cache, `${key}.png`), join(server, output));
    }
  }
}

/**
 * A service × market card's price line: the page's first plan row, word for
 * word as its plan table shows it (D-038 Q1). Null for an unavailable URL.
 */
export function priceCardLine(
  route: PriceRoute,
  copy = pricesCopy,
): string | null {
  if (route.kind !== 'generated') return null;
  const first = route.rows[0];
  if (first === undefined)
    throw new Error(`Social card price row is missing for ${route.path}`);
  return copy.page.socialCardLine(
    first.planName,
    first.priceText,
    first.periodText,
  );
}

/** Every card the build serves: one per page with metadata, and fallbacks. */
export async function socialCardsFor(root: string): Promise<SocialCard[]> {
  // Invalid/new route fixtures are left for Astro's parser during the build;
  // the strict postbuild metadata check still requires coverage for every route.
  const { pages } = await collectSeoPages(root, false);
  const files = (
    await readdir(join(root, 'src/pages'), { recursive: true })
  ).filter((file) => file.endsWith('.astro'));
  const inputs = files.includes('prices/[service]/[country].astro')
    ? await readPriceSiteInputs(root)
    : null;
  const site = inputs === null ? null : createPriceSite(inputs);
  const views =
    site === null
      ? []
      : [...site.routes, ...site.hubs, site.index, ...site.monthlyReports];
  const prices = new Map(views.map((view) => [view.path, view]));
  const cards: SocialCard[] = [];
  const kinds = new Set<string>();
  for (const page of pages) {
    const view = prices.get(page.pathname);
    // E11.6-14: a ledger URL that publishes no page keeps the typed prices
    // card, copied to its card URL at postbuild (D-038 Q1).
    if (view?.kind === 'unavailable') continue;
    const output = new URL(socialImageUrl(page.pathname)).pathname.slice(1);
    const kind = socialPageKind(page.pathname);
    // D-144 Q2: use the price view's card copy. The methodology still
    // takes its card title from its front matter (D-039 Q1).
    cards.push(
      kind === 'prices'
        ? priceSocialCard(
            output,
            view?.cardTitle ?? methodologyCardTitle(page.title),
            view?.kind === 'generated' ? priceCardLine(view) : null,
          )
        : { output, title: page.title, priceLine: null },
    );
    kinds.add(kind);
  }
  if (inputs !== null) {
    const published = await publishedLanguagesAt(root);
    for (const language of published) {
      const context = {
        language,
        published,
        copy: await readLanguageCopy(root, language),
      };
      const copy = priceCopyFor(context);
      const site = createPriceSite(inputs, copy, language);
      for (const view of [
        ...site.routes,
        ...site.hubs,
        site.index,
        ...site.monthlyReports,
      ]) {
        const path = languagePath(language, view.path);
        const output = new URL(socialImageUrl(path)).pathname.slice(1);
        cards.push(
          view.kind === 'unavailable'
            ? {
                output,
                title: seoCopy.socialCardFallbacks.prices,
                priceLine: null,
              }
            : priceSocialCard(
                output,
                view.cardTitle,
                view.kind === 'generated' ? priceCardLine(view, copy) : null,
              ),
        );
      }
      const methodology = await readFile(
        join(
          root,
          'src/content/languages',
          language,
          'price-index-methodology.md',
        ),
        'utf8',
      );
      const path = languagePath(language, '/price-index');
      cards.push(
        priceSocialCard(
          new URL(socialImageUrl(path)).pathname.slice(1),
          methodologyCardTitle(frontmatterField(methodology, 'title')),
          null,
        ),
      );
    }
  }
  for (const kind of socialPageKinds) {
    const fallbackTitle = seoCopy.socialCardFallbacks[kind];
    if (!fallbackTitle)
      throw new Error(`Social card fallback is missing: ${kind}`);
    cards.push({
      output: new URL(socialFallbackImageUrl(kind)).pathname.slice(1),
      title: fallbackTitle,
      priceLine: null,
    });
  }
  if (socialPageKinds.some((kind) => !kinds.has(kind))) {
    throw new Error('Social card generation is missing a page kind');
  }
  return cards;
}

export async function generateOpenGraphImages(
  root = projectRoot,
): Promise<SocialCardStats> {
  const cards = await socialCardsFor(root);
  await rm(join(root, 'public/images/og'), { recursive: true, force: true });
  return renderSocialCards(root, cards);
}

/**
 * The E9-06 and E9-07 checks on one rendered page's head: exactly one
 * non-empty title and description, each unique among the pages already
 * checked into `seen`; a self-canonical permanent URL; and the page's own
 * social card first, its page kind's typed fallback second, as a large
 * summary card. The postbuild check runs it on every prerendered page;
 * server-rendered pages (the price pages, E11.6-10) run it on their served
 * HTML.
 */
export function checkRenderedHead(
  html: string,
  pathname: string,
  seen: { titles: Set<string>; descriptions: Set<string> },
): void {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/u.exec(html)?.[1] ?? '';
  const titles = [...head.matchAll(/<title>([^<]*)<\/title>/gu)];
  const descriptions = [
    ...head.matchAll(/<meta\s+name="description"\s+content="([^"]*)"\s*\/?>/gu),
  ];
  const canonicals = [
    ...head.matchAll(/<link\s+rel="canonical"\s+href="([^"]*)"\s*\/?>/gu),
  ];
  const title = titles[0]?.[1].trim();
  const description = descriptions[0]?.[1].trim();
  if (titles.length !== 1 || !title || seen.titles.has(title)) {
    throw new Error(
      `SEO rendered title is missing or duplicated for ${pathname}`,
    );
  }
  if (
    descriptions.length !== 1 ||
    !description ||
    seen.descriptions.has(description)
  ) {
    throw new Error(
      `SEO rendered description is missing or duplicated for ${pathname}`,
    );
  }
  if (canonicals.length !== 1 || canonicals[0][1] !== canonicalUrl(pathname)) {
    throw new Error(
      `SEO rendered canonical is missing or invalid for ${pathname}`,
    );
  }
  const socialImages = [
    ...head.matchAll(
      /<meta\s+property="og:image"\s+content="([^"]+)"\s*\/?>/gu,
    ),
  ].map((match) => match[1]);
  const twitterCard =
    /<meta\s+name="twitter:card"\s+content="([^"]+)"\s*\/?>/u.exec(head)?.[1];
  if (
    socialImages[0] !== socialImageUrl(pathname) ||
    socialImages[1] !== socialFallbackImageUrl(socialPageKind(pathname)) ||
    twitterCard !== 'summary_large_image'
  ) {
    throw new Error(`SEO social card metadata is missing for ${pathname}`);
  }
  seen.titles.add(title);
  seen.descriptions.add(description);
}

/**
 * Copies each page's typed fallback to its card URL in `dist/client` where
 * the build placed no card of its own: a ledger URL that publishes no price
 * page (E11.6-14), or any card lost before postbuild.
 */
export async function copyMissingCardsFromFallback(
  root: string,
  pages: readonly PageMetadata[],
): Promise<string[]> {
  const copied: string[] = [];
  for (const page of pages) {
    const imagePath = join(
      root,
      'dist/client',
      new URL(socialImageUrl(page.pathname)).pathname.slice(1),
    );
    try {
      await access(imagePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const fallbackPath = join(
        root,
        'dist/client',
        new URL(
          socialFallbackImageUrl(socialPageKind(page.pathname)),
        ).pathname.slice(1),
      );
      await copyFile(fallbackPath, imagePath);
      copied.push(page.pathname);
    }
  }
  return copied;
}

export async function checkSeoBuild(
  root = projectRoot,
  checkRendered = false,
): Promise<void> {
  const { pages } = await collectSeoPages(root);
  const pageDirectory = join(root, 'src/pages');
  const files = (await readdir(pageDirectory, { recursive: true })).filter(
    (file) => file.endsWith('.astro'),
  );

  for (const file of files) {
    if (file.includes('[') && !expandedRouteFiles.has(file)) {
      throw new Error(`SEO route expansion is missing for ${file}`);
    }
    if (file.startsWith('api/') || file.startsWith('giveaway/rules/')) continue;
    const source = await readFile(join(pageDirectory, file), 'utf8');
    const pathname = routeFromPageFile(`src/pages/${file}`);
    const binding = pathname === null ? undefined : pageBindings[pathname];
    if (
      !binding ||
      !source.includes(`title={${binding}.title}`) ||
      !source.includes(`description={${binding}.description}`)
    ) {
      throw new Error(`SEO layout metadata binding is missing in ${file}`);
    }
  }

  if (files.includes('prices/[service]/[country].astro')) {
    const site = createPriceSite(await readPriceSiteInputs(root));
    checkPriceSearchCopy(priceSearchPages(site));
  }
  const published = await publishedLanguagesAt(root);
  if (published.length > 0) {
    await checkPublishedLanguageSeo(root, files, published);
    if (checkRendered) {
      await placeLocalizedPriceCards(root);
      try {
        await promisify(execFile)(
          process.execPath,
          [
            '--import',
            'tsx',
            '--input-type=module',
            '--eval',
            `import { handler } from './dist/server/entry.mjs';
             import { checkBuiltLanguageResponses } from './scripts/ci/seo-build-check.ts';
             await checkBuiltLanguageResponses(handler);`,
          ],
          {
            cwd: root,
            timeout: 180_000,
            env: {
              PATH: process.env.PATH,
              NODE_ENV: 'test',
              ASTRO_NODE_AUTOSTART: 'disabled',
              ADMIN_CREDENTIAL: 'seo-build-admin-credential-local-only',
              ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
              DATABASE_URL: 'postgresql://seo-build:unused@127.0.0.1:1/unused',
              EMAIL_BASE_URL: 'http://localhost:4321',
              EMAIL_TOKEN_SECRET: 'seo-build-email-token-secret-local-only',
              IP_PREFIX_PEPPER: 'seo-build-prefix-pepper',
              REFERRAL_SIGNING_SECRET: 'seo-build-referral-secret',
              RESEND_API_KEY: 'seo-build-resend-key',
              RESEND_WEBHOOK_SECRET:
                'whsec_bG9jYWwtb25seS1yZXNlbmQtd2ViaG9vay1rZXk=',
              RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
              RESEND_KEY_MODE: 'test',
              RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
              RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
              RESEND_SENDING_DOMAIN: 'send.valstara.com',
              BREVO_WEBHOOK_TOKEN: 'seo-build-brevo-webhook-token-local-only',
              TURNSTILE_SECRET_KEY: 'seo-build-turnstile-secret',
            },
          },
        );
      } catch (error) {
        throw new Error('Built language responses failed SEO validation', {
          cause: error,
        });
      }
    }
  }

  if (checkRendered) {
    const renderedDirectory = join(root, 'dist/client');
    const renderedFiles = (
      await readdir(renderedDirectory, { recursive: true })
    ).filter(
      (file) => file.endsWith('/index.html') || /^(404|500)\.html$/u.test(file),
    );
    if (renderedFiles.length === 0) {
      throw new Error('SEO rendered pages are missing');
    }
    const renderedTitles = new Set<string>();
    const renderedDescriptions = new Set<string>();
    for (const file of renderedFiles) {
      const pathname = `/${file.replace(/(?:\/index)?\.html$/u, '')}`;
      if (!pages.some((metadata) => metadata.pathname === pathname)) {
        throw new Error(`SEO rendered route is unknown: ${pathname}`);
      }
      const html = await readFile(join(renderedDirectory, file), 'utf8');
      checkRenderedHead(html, pathname, {
        titles: renderedTitles,
        descriptions: renderedDescriptions,
      });
    }
    await copyMissingCardsFromFallback(root, pages);
    const assets = new Set<string>();
    for (const page of pages) {
      assets.add(socialImageUrl(page.pathname));
      assets.add(socialFallbackImageUrl(socialPageKind(page.pathname)));
    }
    for (const asset of assets) {
      const imagePath = new URL(asset).pathname;
      const image = await sharp(
        join(root, 'dist/client', imagePath.slice(1)),
      ).metadata();
      if (
        image.format !== 'png' ||
        image.width !== 1200 ||
        image.height !== 630
      ) {
        throw new Error(
          `SEO social card image is missing or invalid: ${imagePath}`,
        );
      }
    }
  }
}

export async function generateSitemap(root = projectRoot): Promise<void> {
  const files = (await readdir(join(root, 'src/pages'), { recursive: true }))
    .filter((file) => file.endsWith('.astro'))
    .map((file) => `src/pages/${file}`);
  const versions = (await readdir(join(root, 'src/content/giveaway-rules')))
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -3));
  // E11.6-10: /sitemap.xml is an index over the child sitemaps. The site's
  // own routes keep exactly their previous entries, now in pages.xml. The
  // price sitemap lists the generated service × market pages only, each with
  // its verification date as lastmod: an unavailable ledger URL is noindex
  // and absent.
  const prices = createPriceSite(await readPriceSiteInputs(root));
  await mkdir(join(root, 'public/sitemaps'), { recursive: true });
  await writeFile(
    join(root, 'public', childSitemaps.pages),
    urlsetXml(sitemapPaths(files, versions).map((path) => ({ path }))),
  );
  await writeFile(
    join(root, 'public', childSitemaps.pricesServiceMarket),
    urlsetXml(prices.sitemap),
  );
  // E11.6-12: each kind of hub has its own child sitemap, every hub dated
  // from the newest verification it shows; `/prices` is listed only while a
  // page is live.
  await writeFile(
    join(root, 'public', childSitemaps.pricesIndex),
    urlsetXml(prices.hubSitemaps.index),
  );
  await writeFile(
    join(root, 'public', childSitemaps.pricesServiceHubs),
    urlsetXml(prices.hubSitemaps.services),
  );
  await writeFile(
    join(root, 'public', childSitemaps.pricesMarketHubs),
    urlsetXml(prices.hubSitemaps.markets),
  );
  // E11.6-13: the monthly reports have their own child sitemap, each dated
  // by the build of the snapshot it reports, never the site's build date.
  await writeFile(
    join(root, 'public', childSitemaps.priceIndexMonthly),
    urlsetXml(prices.monthlySitemap),
  );
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) ===
    fileURLToPath(new URL(`file://${process.argv[1]}`))
) {
  if (process.argv.includes('--check')) await checkSeoBuild(projectRoot, true);
  else if (process.argv.includes('--sitemap')) {
    await checkLanguageCompleteness(projectRoot);
    const pendingBuildFile = 'data/price-index/.pending-build.json';
    const interrupted = await access(join(projectRoot, pendingBuildFile)).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    );
    if (interrupted)
      throw new Error(
        `${pendingBuildFile}: finish the interrupted price build before building the site.`,
      );
    await generateSitemap();
    const { rendered, reused } = await generateOpenGraphImages();
    console.log(
      `Social cards: ${rendered} rendered, ${reused} reused from ${socialCardCacheDirectory}.`,
    );
  }
}
