import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

import { validateRulesCatalog } from '../src/server/giveaway/rules.ts';
import { currentRulesFromFiles } from '../src/server/giveaway/current-rules-file.ts';

const root = new URL('../', import.meta.url);
const source = (path: string) => new URL(path, root);

function frontmatterValue(markdown: string, key: string): string {
  const frontmatter = /^---\n(?<body>[\s\S]*?)\n---/u.exec(markdown)?.groups
    ?.body;
  assert.ok(frontmatter, 'Markdown frontmatter is required');
  const value = new RegExp(`^${key}: ['"]?(?<value>[^'"\n]+)['"]?$`, 'mu').exec(
    frontmatter,
  )?.groups?.value;
  assert.ok(value, `${key} is required`);
  return value;
}

test('the checklist maps every portable Markdown source to one known storefront route and back', async () => {
  const checklist = await readFile(
    source('test/fixtures/legacy/storefront-content-checklist.txt'),
    'utf8',
  );
  async function contentFiles(directory: string): Promise<string[]> {
    const entries = (
      await readdir(source(directory), { withFileTypes: true })
    ).filter((entry) => !entry.name.startsWith('.'));
    return (
      await Promise.all(
        entries.map(async (entry) => {
          const path = `${directory}/${entry.name}`;
          return entry.isDirectory() ? contentFiles(path) : [path];
        }),
      )
    ).flat();
  }
  const contentRoot = 'src/content';
  const languageFolder = `${contentRoot}/languages/`;
  const files = await contentFiles(contentRoot);
  const allContentFiles = files.filter(
    (file) => !file.startsWith(languageFolder),
  );
  const canonicalFiles = new Set(allContentFiles);
  assert.ok(checklist.includes(`\`${languageFolder}\``));
  for (const file of files.filter((path) => path.startsWith(languageFolder))) {
    const relative = /^[a-z]{2}\/([^/].*\.(?:md|json))$/u.exec(
      file.slice(languageFolder.length),
    )?.[1];
    assert.ok(relative, `${file} must be a Markdown or JSON translation`);
    const canonical = `${contentRoot}/${relative}`;
    assert.ok(canonicalFiles.has(canonical), `${file} has no English source`);
    if (file.endsWith('.md')) {
      const [translation, english] = await Promise.all([
        readFile(source(file), 'utf8'),
        readFile(source(canonical), 'utf8'),
      ]);
      assert.equal(
        frontmatterValue(translation, 'portTarget'),
        frontmatterValue(english, 'portTarget'),
        `${file} must carry its English source's port target`,
      );
    }
  }
  const rulesFiles = (await readdir(source('src/content/giveaway-rules')))
    .filter((file) => file.endsWith('.md'))
    .map((file) => `src/content/giveaway-rules/${file}`);
  // E11.7-16: partner announcements are founder mail to partners, sent by
  // the `partners announce` command and never rendered as a page, so they
  // have no storefront port target. Every file there is an announcement.
  const announcementFolder = 'src/content/partner-announcements/';
  for (const file of allContentFiles.filter((path) =>
    path.startsWith(announcementFolder),
  ))
    assert.match(
      file.slice(announcementFolder.length),
      /^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/u,
    );
  // E11.8-03: the founder's notes in the weekly update are sent by email
  // and never rendered as a page, so they have no storefront port target.
  // Every file there is a note.
  const weeklyNoteFolder = 'src/content/weekly-notes/';
  for (const file of allContentFiles.filter((path) =>
    path.startsWith(weeklyNoteFolder),
  ))
    assert.match(
      file.slice(weeklyNoteFolder.length),
      /^[0-9]{4}-W(?:0[1-9]|[1-4][0-9]|5[0-3])\.md$/u,
    );
  assert.match(
    checklist,
    /Markdown files in `src\/content\/weekly-notes\/` \(E11\.8-03\)/u,
  );
  // E11.8-01: the Trust Ledger's entries are data files that port with
  // `/trust-ledger` and its "How we count" (its checklist row), every one
  // kept unedited. Every file there is an entry.
  const trustLedgerFolder = 'src/content/trust-ledger/';
  for (const file of allContentFiles.filter((path) =>
    path.startsWith(trustLedgerFolder),
  ))
    assert.match(
      file.slice(trustLedgerFolder.length),
      /^[0-9]{4}-(?:0[1-9]|1[0-2])\.json$/u,
    );
  assert.match(
    checklist,
    /`src\/content\/trust-ledger\/` port with `\/trust-ledger`/u,
  );
  const markdownFiles = allContentFiles
    .filter(
      (file) =>
        file.endsWith('.md') &&
        !file.startsWith(announcementFolder) &&
        !file.startsWith(weeklyNoteFolder),
    )
    .sort();
  assert.deepEqual(
    allContentFiles.filter(
      (file) => !file.endsWith('.md') && !file.startsWith(trustLedgerFolder),
    ),
    [
      'src/content/giveaway-award-catalog.json',
      // E11.5-11p (founder-authorised 2026-11-09, additive): the final call
      // to action's banner list. No prose, no storefront port target
      // (docs/brand/tokens.md).
      'src/content/landing-final.json',
      'src/content/landing-final.ts',
      // E11.5-11c (founder-authorised 2026-10-27): the landing hero's list.
      'src/content/landing-hero.json',
      'src/content/landing-hero.ts',
      // E11.7-05: the partner application's country list, and the partner
      // programme page's prose, which is campaign mechanics with no
      // storefront port target (docs/brand/tokens.md).
      'src/content/partner-countries.json',
      // E11.7-11: the partner asset kit's files list (shipped empty) and its
      // message templates; campaign mechanics with no storefront port target.
      // E11.7-13: the partner digest's founder note, shipped with no text;
      // partner mail with no storefront port target.
      'src/content/partner-digest-note.json',
      'src/content/partner-kit.json',
      'src/content/partner-message-templates.json',
      'src/content/partner-programme.json',
      'src/content/provider-showcase.json',
      'src/content/provider-showcase.ts',
      // E11.9-11 (founder-authorised 2026-12-02, additive): P14's photograph
      // resolver. No prose, no storefront port target (docs/brand/tokens.md).
      'src/content/support-photo.ts',
    ],
  );
  const rows = [
    ...checklist.matchAll(
      /^\| `(src\/content\/[^`]+\.md)` \| `([^`]+)`(?: and `([^`]+)`)? \|/gmu,
    ),
  ].map((match) => ({
    file: match[1],
    primary: match[2],
    secondary: match[3],
  }));

  assert.deepEqual(rows.map((row) => row.file).sort(), markdownFiles);
  const expectedTargets = new Set([
    '/legit',
    '/guarantee',
    '/about',
    '/terms',
    '/privacy',
    '/privacy/storage',
    // E11.6-13: the price index's methodology.
    '/price-index',
    // E11.8-01: the Trust Ledger's "How we count".
    '/trust-ledger',
    '/giveaway/rules',
    ...rulesFiles.map(
      (file) => `/giveaway/rules/${file.split('/').at(-1)?.slice(0, -3)}`,
    ),
  ]);
  const actualTargets = rows.flatMap((row) =>
    [row.primary, row.secondary].filter(Boolean),
  );
  assert.equal(actualTargets.length, new Set(actualTargets).size);
  assert.deepEqual(new Set(actualTargets), expectedTargets);
  const currentVersion = (await currentRulesFromFiles()).rulesVersion;

  for (const row of rows) {
    const markdown = await readFile(source(row.file), 'utf8');
    const target = frontmatterValue(markdown, 'portTarget');
    if (row.file.includes('/giveaway-rules/')) {
      const version = row.file.split('/').at(-1)?.slice(0, -3);
      assert.equal(frontmatterValue(markdown, 'rulesVersion'), version);
      assert.equal(row.primary, `/giveaway/rules/${version}`);
      assert.equal(
        row.secondary,
        version === currentVersion ? '/giveaway/rules' : undefined,
      );
    } else {
      assert.equal(row.secondary, undefined);
    }
    assert.equal(
      row.file.includes('/giveaway-rules/') ? '/giveaway/rules' : row.primary,
      target,
    );
  }
  assert.match(
    checklist,
    /giveaway-award-catalog\.json.*no storefront port target/u,
  );
});

test('the runbook current rules version agrees with the catalog used by currentRules()', async () => {
  const runbook = await readFile(
    source('test/fixtures/legacy/giveaway-cutover-versions.txt'),
    'utf8',
  );
  const files = (await readdir(source('src/content/giveaway-rules'))).filter(
    (file) => file.endsWith('.md'),
  );
  const revisions = await Promise.all(
    files.map(async (file) => {
      const markdown = await readFile(
        source(`src/content/giveaway-rules/${file}`),
        'utf8',
      );
      return {
        rulesVersion: frontmatterValue(markdown, 'rulesVersion'),
        publishedOn: frontmatterValue(markdown, 'publishedOn'),
        revision: Number(frontmatterValue(markdown, 'revision')),
        sha256: frontmatterValue(markdown, 'sha256'),
        html: '',
        title: '',
        description: '',
        prizeCount: Number(frontmatterValue(markdown, 'prizeCount')),
        prizeApproxRetailValueEur: Number(
          frontmatterValue(markdown, 'prizeApproxRetailValueEur'),
        ),
      };
    }),
  );
  const current = validateRulesCatalog(revisions).current;
  assert.match(
    runbook,
    new RegExp(`The current revision is \`${current.rulesVersion}\``),
  );
  for (const revision of revisions) {
    assert.match(runbook, new RegExp(revision.rulesVersion));
  }
  const catalog = await readFile(
    source('src/server/giveaway/rules-catalog.ts'),
    'utf8',
  );
  assert.match(
    catalog,
    /export function currentRules\(\)\s*\{\s*return catalog\.current;/u,
  );
});

test('the token file is directly copyable and every font URL has a bundled asset', async () => {
  const css = await readFile(source('src/styles/tokens.css'), 'utf8');
  assert.doesNotMatch(css, /@import\b|@apply\b|@tailwind\b|theme\(/u);
  const urls = [...css.matchAll(/url\(['"]?(\/fonts\/[^)'"\s]+)['"]?\)/gu)].map(
    (match) => match[1],
  );
  assert.equal(urls.length, 4);
  const assets = (await readdir(source('public/fonts'))).sort();
  assert.deepEqual(assets, [
    'OFL-Instrument-Sans.txt',
    'OFL-JetBrains-Mono.txt',
    'instrument-sans-latin-wght-normal.woff',
    'instrument-sans-latin-wght-normal.woff2',
    'jetbrains-mono-latin-wght-normal.woff',
    'jetbrains-mono-latin-wght-normal.woff2',
  ]);
  for (const url of urls) {
    assert.ok(assets.includes(url.split('/').at(-1) ?? ''));
  }
});

test('every source page and API route has a recorded cutover disposition', async () => {
  const runbook = await readFile(
    source('test/fixtures/legacy/storefront-route-dispositions.txt'),
    'utf8',
  );
  async function files(directory: string): Promise<string[]> {
    const entries = await readdir(source(directory), { withFileTypes: true });
    const nested = await Promise.all(
      entries.map(async (entry) => {
        const path = `${directory}/${entry.name}`;
        return entry.isDirectory() ? files(path) : [path];
      }),
    );
    return nested.flat();
  }
  const pages = (await files('src/pages')).filter((file) =>
    /\.(astro|ts)$/u.test(file),
  );
  const routes = pages.map((file) => {
    const route =
      file
        .replace(/^src\/pages/u, '')
        .replace(/\.(astro|ts)$/u, '')
        .replace(/\/index$/u, '') || '/';
    if (route === '/giveaway/rules/[rulesVersion]')
      return '/giveaway/rules/<rules_version>';
    if (route === '/api/webhooks/[provider]') return '/api/webhooks/<provider>';
    if (route === '/api/admin/fraud/[id]') return '/api/admin/fraud/<id>';
    // E11.7-06: the partner admin routes, named by partner id.
    if (route.startsWith('/api/admin/partners/[id]'))
      return route.replace('/[id]', '/<id>');
    return route;
  });
  assert.equal(new Set(routes).size, routes.length);
  for (const route of routes) {
    assert.ok(runbook.includes(`\`${route}\``), `${route} lacks a disposition`);
  }
});
