// E11.5-09: the legal and giveaway-rules pages on the document layout.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';

import {
  checkPageLayout,
  designThemes,
  designWidths,
  enforcedPages,
} from '../scripts/design/layout-checks.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { shownGiveawayDatabase } from './helpers/landing-render.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const browserImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const browserContainer = 'velskins-document-pages-' + process.pid;

// E4-09 item 22 (b): the versions are the content directory's, and the
// current one is the latest by publication date and revision.
const rulesVersions = readdirSync(join(root, 'src/content/giveaway-rules'))
  .filter((name) => name.endsWith('.md'))
  .map((name) => {
    const match = /-(\d{8})-r([1-9]\d*)\.md$/u.exec(name);
    assert.ok(match, name);
    return {
      rulesVersion: name.slice(0, -3),
      date: match[1],
      revision: Number(match[2]),
    };
  })
  .sort((left, right) =>
    left.date === right.date
      ? left.revision - right.revision
      : left.date.localeCompare(right.date),
  )
  .map(({ rulesVersion }) => rulesVersion);
const currentRulesVersion = rulesVersions.at(-1);
assert.ok(currentRulesVersion);
const legalRoutes = ['/terms', '/privacy'];
const rulesRoutes = [
  '/giveaway/rules',
  ...rulesVersions.map((version) => `/giveaway/rules/${version}`),
];
const routes = [...legalRoutes, ...rulesRoutes];

// Every content file as it stood when E11.5-09 began. E11.5 changes no
// content file. The inherited legal files were removed by E5-16; E4-09 removed
// the prize catalogue (item 22 d) and the four earlier rules revisions (item 10).
const recordedContent = new Map([
  [
    'src/content/.gitkeep',
    '01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b',
  ],
]);

const articlePattern =
  /<article\b[^>]*data-rules-version="([^"]+)"[^>]*data-rules-sha256="([a-f0-9]{64})"[^>]*>([\s\S]*?)<\/article>/u;

let app;
let shownGiveaway;
let browserServer;
let browser;
let origin;
let hostOrigin;
const html = new Map();

const serverEnv = () => ({
  ADMIN_CREDENTIAL: 'document-pages-admin-credential-32-chars',
  ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  DATABASE_URL: shownGiveaway.databaseUrl,
  HOST: '0.0.0.0',
  IP_PREFIX_PEPPER: 'document-pages-prefix-pepper',
  REFERRAL_SIGNING_SECRET: 'document-pages-referral-secret',
  RESEND_API_KEY: 'document-pages-resend-key',
  RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
  RESEND_KEY_MODE: 'test',
  RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
  RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
});

async function frontmatterValue(file, key) {
  const source = await readFile(join(root, file), 'utf8');
  const value = new RegExp(`^${key}: (.+)$`, 'mu').exec(source)?.[1];
  assert.ok(value, `${file} has no ${key}`);
  return value.replace(/^'(.*)'$/u, '$1');
}

// The summary each page must show, read from its own source: the content
// description for rules pages, the legal.ts entry for legal pages.
async function expectedSummary(route) {
  if (route.startsWith('/giveaway/rules')) {
    const version = route.split('/')[3] ?? currentRulesVersion;
    return frontmatterValue(
      `src/content/giveaway-rules/${version}.md`,
      'description',
    );
  }
  const { legalPageCopy } = await import('../src/copy/legal.ts');
  return legalPageCopy.placeholder;
}

function textOf(fragment) {
  return fragment
    .replace(/<[^>]+>/gu, '')
    .replace(/&#x27;|&#39;/gu, "'")
    .replace(/&amp;/gu, '&')
    .replace(/\s+/gu, ' ')
    .trim();
}

before(async () => {
  await executeFile('npm', ['run', 'build'], { cwd: root });
  // The rules pages exist only while `giveaway.visible` is on.
  shownGiveaway = await shownGiveawayDatabase();
  app = await startAppServer({
    label: 'Document pages',
    readyPath: '/privacy',
    env: serverEnv,
  });
  hostOrigin = 'http://127.0.0.1:' + app.port;
  origin = 'http://host.docker.internal:' + app.port;
  for (const route of routes) {
    const response = await globalThis.fetch(hostOrigin + route);
    assert.equal(response.status, 200, route);
    html.set(route, await response.text());
  }

  await removeOrphanedContainers();
  browserServer = spawn(
    'docker',
    [
      'run',
      ...containerOwnerArguments(),
      '--rm',
      '--name',
      browserContainer,
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      root + ':/work:ro',
      '--workdir',
      '/work',
      browserImage,
      '/work/node_modules/.bin/playwright',
      'run-server',
      '--host',
      '0.0.0.0',
      '--port',
      '3000',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  browserServer.stdout.on('data', (chunk) => {
    output += chunk;
  });
  browserServer.stderr.on('data', (chunk) => {
    output += chunk;
  });
  for (
    let attempt = 0;
    attempt < 240 && !output.includes('Listening on');
    attempt += 1
  ) {
    if (browserServer.exitCode !== null) throw new Error(output);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  assert.match(output, /Listening on/u);
  browser = await connectBrowser(
    'ws://127.0.0.1:' + (await publishedPort(browserContainer, 3000)) + '/',
  );
});

after(async () => {
  await browser?.close();
  await executeFile('docker', ['rm', '--force', browserContainer]).catch(
    () => {},
  );
  if (browserServer && browserServer.exitCode === null) {
    const exited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await exited;
  }
  await app?.stop();
  await shownGiveaway?.dispose();
});

test('no content file changed: every recorded file is byte-identical', async () => {
  const present = (
    await readdir(join(root, 'src/content'), { recursive: true })
  )
    .map((path) => `src/content/${path.replaceAll('\\', '/')}`)
    .filter((path) => /\.[a-z]+$/u.test(path) || path.endsWith('.gitkeep'));
  for (const [file, sha256] of recordedContent) {
    assert.ok(present.includes(file), `${file} was deleted`);
    const actual = createHash('sha256')
      .update(await readFile(join(root, file)))
      .digest('hex');
    assert.equal(actual, sha256, `${file} was edited`);
  }
});

test('every served rules article still matches its recorded SHA-256', async () => {
  for (const route of rulesRoutes) {
    const article = articlePattern.exec(html.get(route));
    assert.ok(article, `${route} has no rules article`);
    const version = route.split('/')[3] ?? currentRulesVersion;
    assert.equal(article[1], version);
    assert.equal(
      createHash('sha256').update(article[3], 'utf8').digest('hex'),
      article[2],
      route,
    );
    assert.equal(
      article[2],
      await frontmatterValue(
        `src/content/giveaway-rules/${version}.md`,
        'sha256',
      ),
    );
    const revisionFile = `src/content/giveaway-rules/${article[1]}.md`;
    const publishedOn = await frontmatterValue(revisionFile, 'publishedOn');
    const metadata =
      /<dl[^>]*class="rules-metadata"[^>]*>([\s\S]*?)<\/dl>/u.exec(
        html.get(route),
      );
    assert.ok(metadata, `${route} has visible rules metadata`);
    const values = Array.from(
      metadata[1].matchAll(/<dd[^>]*>([\s\S]*?)<\/dd>/gu),
      (match) => textOf(match[1]),
    );
    assert.deepEqual(values, [
      await frontmatterValue(revisionFile, 'rulesVersion'),
      article[2],
      publishedOn,
    ]);
    assert.equal(
      /<time[^>]*datetime="([^"]+)"[^>]*>/u.exec(metadata[1])?.[1],
      publishedOn,
      route,
    );
    // Every addition sits outside the hashed article.
    assert.doesNotMatch(article[3], /document__|data-document-/u);
  }
  // Superseded revisions keep their archived notice, outside the article and
  // ahead of the band; the current one has none.
  for (const route of rulesRoutes) {
    const page = html.get(route);
    const archived =
      route !== '/giveaway/rules' && !route.endsWith(currentRulesVersion);
    assert.equal(/data-archived-rules-notice/u.test(page), archived, route);
    if (archived)
      assert.ok(
        page.indexOf('data-archived-rules-notice') <
          page.indexOf('data-document-eyebrow'),
      );
  }
});

// E4-09 item 17: the closing and draw dates, from settings, in one line
// outside the hashed article, each part only once its setting is set.
const datesLinePattern = /<p\b[^>]*\bdata-rules-dates\b[^>]*>([\s\S]*?)<\/p>/u;

// The rules pages from the same build, served from a working directory whose
// config/campaign.json carries the changed settings.
async function rulesPagesWith(label, change) {
  const directory = await mkdtemp(join(tmpdir(), 'velskins-rules-dates-'));
  try {
    await cp(join(root, 'config'), join(directory, 'config'), {
      recursive: true,
    });
    const campaign = JSON.parse(
      await readFile(join(root, 'config/campaign.json'), 'utf8'),
    );
    await writeFile(
      join(directory, 'config/campaign.json'),
      JSON.stringify(change(campaign)),
    );
    await symlink(join(root, 'src'), join(directory, 'src'));
    const server = await startAppServer({
      label,
      readyPath: '/privacy',
      cwd: directory,
      entry: join(root, 'dist/server/entry.mjs'),
      env: serverEnv,
    });
    try {
      const pages = new Map();
      for (const route of rulesRoutes) {
        const response = await globalThis.fetch(
          'http://127.0.0.1:' + server.port + route,
        );
        assert.equal(response.status, 200, route);
        pages.set(route, await response.text());
      }
      return pages;
    } finally {
      await server.stop();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function assertDatesLine(pages, expected) {
  for (const route of rulesRoutes) {
    const page = pages.get(route);
    const line = datesLinePattern.exec(page);
    assert.ok(line, `${route} shows the dates line`);
    assert.equal(textOf(line[1]), expected, route);
    assert.equal(page.match(/\bdata-rules-dates\b/gu)?.length, 1, route);
    // The line sits outside the article, whose text and hash never change.
    const article = articlePattern.exec(page);
    assert.ok(article, route);
    assert.ok(line.index < article.index, `${route} line before the article`);
    assert.doesNotMatch(article[3], /data-rules-dates/u, route);
    assert.deepEqual(
      article.slice(1),
      articlePattern.exec(html.get(route)).slice(1),
      `${route} article unchanged`,
    );
  }
}

test('with neither date set, the rules pages show no dates line', async () => {
  const pages = await rulesPagesWith('Rules dates, none', (campaign) => ({
    ...campaign,
    launch: { ...campaign.launch, at: null },
    campaign: {
      ...campaign.campaign,
      giveaway1: { ...campaign.campaign.giveaway1, drawAt: null },
    },
  }));
  for (const route of rulesRoutes) {
    const page = pages.get(route);
    assert.doesNotMatch(page, /\bdata-rules-dates\b/u, route);
    assert.deepEqual(
      articlePattern.exec(page).slice(1),
      articlePattern.exec(html.get(route)).slice(1),
      `${route} article unchanged`,
    );
  }
});

test('with only launch.at set, the rules pages show only the closing date, 24 hours before launch', async () => {
  const { documentPagesCopy } = await import('../src/copy/document-pages.ts');
  const pages = await rulesPagesWith('Rules dates, close only', (campaign) => ({
    ...campaign,
    launch: { ...campaign.launch, at: '2027-07-08T12:00:00Z' },
    campaign: {
      ...campaign.campaign,
      giveaway1: { ...campaign.campaign.giveaway1, drawAt: null },
    },
  }));
  const expected = documentPagesCopy.rules.closes('7 July 2027', '12:00');
  assert.equal(
    expected,
    'Entries close 24 hours before launch, on 7 July 2027 at 12:00 UTC.',
  );
  assertDatesLine(pages, expected);
});

test('with launch.at and the draw date set, the rules pages show both in one line', async () => {
  const { documentPagesCopy } = await import('../src/copy/document-pages.ts');
  const pages = await rulesPagesWith('Rules dates, both', (campaign) => ({
    ...campaign,
    launch: { ...campaign.launch, at: '2027-07-08T12:00:00Z' },
    campaign: {
      ...campaign.campaign,
      giveaway1: {
        ...campaign.campaign.giveaway1,
        drawAt: '2027-07-09T15:30:00Z',
      },
    },
  }));
  const expected = [
    documentPagesCopy.rules.closes('7 July 2027', '12:00'),
    documentPagesCopy.rules.draw('9 July 2027', '15:30'),
  ].join(' ');
  assert.equal(
    expected,
    'Entries close 24 hours before launch, on 7 July 2027 at 12:00 UTC. The draw is on 9 July 2027 at 15:30 UTC.',
  );
  assertDatesLine(pages, expected);
});

test('exactly one H1, from the content, framed by the eyebrow and the summary', async () => {
  const { documentPagesCopy } = await import('../src/copy/document-pages.ts');
  for (const route of routes) {
    const page = html.get(route);
    assert.equal(page.match(/<h1\b/gu)?.length, 1, `${route} H1 count`);
    const kind = legalRoutes.includes(route) ? 'legal' : 'rules';
    // The eyebrow is immediately followed by the content article, whose first
    // child is the H1; the summary immediately follows the article.
    const band =
      /<p class="document__eyebrow" data-document-eyebrow>([^<]*)<\/p>\s*<article\b[^>]*class="document__prose"[^>]*>\s*<h1\b[^>]*>([\s\S]*?)<\/h1>[\s\S]*?<\/article>\s*<p class="document__summary" data-document-summary>([^<]*)<\/p>/u.exec(
        page,
      );
    assert.ok(band, `${route} band structure`);
    assert.equal(band[1], documentPagesCopy.eyebrow[kind], route);
    assert.equal(
      textOf(band[3]),
      await expectedSummary(route),
      `${route} summary source`,
    );
    assert.ok(textOf(band[2]).length > 0);
  }
});

test('these pages ship no client JavaScript beyond the page-view emitter', () => {
  for (const route of routes) {
    let page = html.get(route);
    const dataBlocks = [
      ...page.matchAll(
        /<script type="application\/ld\+json">[\s\S]*?<\/script>/gu,
      ),
    ];
    for (const block of dataBlocks) page = page.replace(block[0], '');
    const emitter =
      /<script defer src="\/page-view\.js" data-website-id="[a-f0-9-]{36}"><\/script>/u.exec(
        page,
      );
    assert.ok(emitter, `${route} needs the page-view emitter`);
    page = page.replace(emitter[0], '');
    assert.doesNotMatch(page, /<script\b/iu, `${route} ships extra script`);
    assert.doesNotMatch(
      page,
      /\son[a-z]+=/iu,
      `${route} has an inline handler`,
    );
    assert.doesNotMatch(page, new RegExp(`<${legacyName}-`, 'u'), route);
  }
});

test('the legal and rules pages have no join bar', () => {
  for (const route of routes) {
    const page = html.get(route);
    const bar =
      /<div class="document-join-bar" data-join-bar>([\s\S]*?)<\/div>/u.exec(
        page,
      );
    assert.equal(Boolean(bar), false, route);
  }
});

async function renderHeadedRulesFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'velskins-headed-rules-'));
  try {
    await Promise.all(
      ['src', 'public', 'config', 'astro.config.mjs', 'package.json'].map(
        (path) =>
          cp(join(root, path), join(directory, path), { recursive: true }),
      ),
    );
    await symlink(join(root, 'node_modules'), join(directory, 'node_modules'));
    await writeFile(
      join(directory, 'src/pages/headed-rules-fixture.astro'),
      `---
import GiveawayRulesPage from '../layouts/giveaway-rules-page.astro';
import { currentRules } from '../server/giveaway/rules-catalog.ts';

const revision = {
  ...currentRules(),
  html: '<h1>Rules fixture</h1><h2 id="first">First section</h2><h2 id="second">Second section</h2>',
};
---
<GiveawayRulesPage revision={revision} />
`,
    );
    await executeFile(join(root, 'node_modules/.bin/astro'), ['build'], {
      cwd: directory,
    });
    const server = await startAppServer({
      label: 'Headed rules fixture',
      readyPath: '/headed-rules-fixture',
      cwd: directory,
      env: serverEnv,
    });
    try {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${server.port}/headed-rules-fixture`,
      );
      assert.equal(response.status, 200);
      return await response.text();
    } finally {
      await server.stop();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('contents lists link only to heading anchors already in the content', async () => {
  for (const route of routes) {
    const page = html.get(route);
    const nav = /<nav class="document__aside"[^>]*>([\s\S]*?)<\/nav>/u.exec(
      page,
    );
    const article =
      /<article\b[^>]*class="document__prose"[^>]*>([\s\S]*?)<\/article>/u.exec(
        page,
      )[1];
    const anchors = [
      ...article.matchAll(/<h2\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/gu),
    ].map((match) => [match[1], textOf(match[2])]);
    if (anchors.length === 0) {
      assert.equal(nav, null, `${route} has no anchors, so no contents`);
      continue;
    }
    assert.ok(nav, `${route} needs a contents list`);
    const links = [
      ...nav[1].matchAll(/<a href="#([^"]+)">([\s\S]*?)<\/a>/gu),
    ].map((match) => [match[1], textOf(match[2])]);
    assert.deepEqual(links, anchors, route);
  }
  for (const route of legalRoutes)
    assert.doesNotMatch(html.get(route), /data-document-card="contents"/u);
  assert.doesNotMatch(
    html.get('/giveaway/rules'),
    /data-document-card="contents"/u,
  );

  const headed = await renderHeadedRulesFixture();
  assert.match(headed, /data-document-card="contents"/u);
  const article = articlePattern.exec(headed);
  assert.ok(article);
  const nav = /<nav class="document__aside"[^>]*>([\s\S]*?)<\/nav>/u.exec(
    headed,
  );
  assert.ok(nav);
  const anchors = [
    ...article[3].matchAll(/<h2\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/gu),
  ].map((match) => [match[1], textOf(match[2])]);
  assert.equal(anchors.length, 2);
  const links = [
    ...nav[1].matchAll(/<a href="#([^"]+)">([\s\S]*?)<\/a>/gu),
  ].map((match) => [match[1], textOf(match[2])]);
  assert.deepEqual(links, anchors);
});

test('no content element is hidden, the band reads eyebrow, title, summary, and anchors resolve', async () => {
  for (const route of routes) {
    for (const width of [320, 1440]) {
      for (const colorScheme of designThemes) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          colorScheme,
        });
        try {
          const page = await context.newPage();
          await page.goto(origin + route);
          const result = await page.evaluate(() => {
            const document = globalThis.document;
            const article = document.querySelector('article.document__prose');
            const hidden = [article, ...article.querySelectorAll('*')]
              .filter((element) => {
                const style = globalThis.getComputedStyle(element);
                if (element === article) return style.display === 'none';
                return (
                  style.display === 'none' ||
                  style.visibility !== 'visible' ||
                  Number(style.opacity) === 0 ||
                  element.getClientRects().length === 0
                );
              })
              .map((element) => element.tagName);
            const box = (selector) =>
              document.querySelector(selector).getBoundingClientRect();
            const eyebrow = box('[data-document-eyebrow]');
            const title = box('article.document__prose > h1');
            const summary = box('[data-document-summary]');
            const next = article.children[1]?.getBoundingClientRect();
            const missingTargets = [
              ...document.querySelectorAll('.document__contents a'),
            ]
              .map((link) => link.getAttribute('href').slice(1))
              .filter((id) => !article.querySelector(`[id="${id}"]`));
            return {
              hidden,
              h1Count: document.querySelectorAll('h1').length,
              order:
                eyebrow.bottom <= title.top + 1 &&
                title.bottom <= summary.top + 1 &&
                (!next || summary.bottom <= next.top + 1),
              missingTargets,
            };
          });
          const label = `${route} ${width}px ${colorScheme}`;
          assert.deepEqual(result.hidden, [], `${label} hides content`);
          assert.equal(result.h1Count, 1, label);
          assert.ok(result.order, `${label} band order`);
          assert.deepEqual(result.missingTargets, [], label);
        } finally {
          await context.close();
        }
      }
    }
  }
});

test('every page is in the enforced layout-check set and passes it at every width in both themes', async () => {
  for (const route of routes) assert.ok(enforcedPages.includes(route), route);
  for (const route of routes) {
    for (const width of designWidths) {
      for (const colorScheme of designThemes) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          colorScheme,
        });
        try {
          const page = await context.newPage();
          await page.goto(origin + route);
          assert.deepEqual(
            await checkPageLayout(page),
            [],
            `${route} ${width}px ${colorScheme}`,
          );
        } finally {
          await context.close();
        }
      }
    }
  }
});

test('every page passes axe at small and large widths in both themes', async () => {
  for (const route of routes) {
    for (const width of [320, 1440]) {
      for (const colorScheme of designThemes) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          colorScheme,
        });
        try {
          const page = await context.newPage();
          await page.goto(origin + route);
          await page.addScriptTag({ content: axe.source });
          const violations = await page.evaluate(async () =>
            (
              await globalThis.axe.run(globalThis.document, {
                runOnly: {
                  type: 'tag',
                  values: [
                    'wcag2a',
                    'wcag2aa',
                    'wcag21a',
                    'wcag21aa',
                    'wcag22aa',
                  ],
                },
              })
            ).violations.map((violation) => violation.id),
          );
          assert.deepEqual(
            violations,
            [],
            `${route} ${width}px ${colorScheme}`,
          );
        } finally {
          await context.close();
        }
      }
    }
  }
});

test('Tab brings the rules prose and footer links into view with their focus rings', async () => {
  const targets =
    'article a[href^="mailto:"], article a[href="/privacy"], .site-name--footer';
  for (const width of [390, 768, 1024, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto(origin + '/giveaway/rules');
      const checkFocus = async (targetCount) => {
        const seen = new Set();
        const tabLimit = await page
          .locator(
            'a[href], button, summary, input, select, textarea, [tabindex]',
          )
          .count();
        for (let step = 0; step < tabLimit && seen.size < targetCount; step++) {
          await page.keyboard.press('Tab');
          const focus = await page.evaluate(async (selector) => {
            const focused = globalThis.document.activeElement;
            if (!focused.matches(selector)) return null;
            // Give the browser the same 60 ms as the Taste keyboard probe.
            await new Promise((resolve) => globalThis.setTimeout(resolve, 60));
            const rect = focused.getBoundingClientRect();
            const style = globalThis.getComputedStyle(focused);
            const ring =
              parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
            const hit = globalThis.document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            );
            return {
              index: Array.from(
                globalThis.document.querySelectorAll(selector),
              ).indexOf(focused),
              label: focused.textContent.trim(),
              visible:
                rect.top - ring >= 0 &&
                rect.bottom + ring <= globalThis.innerHeight &&
                focused.contains(hit),
              outline: [
                style.outlineStyle,
                style.outlineWidth,
                style.outlineOffset,
              ],
            };
          }, targets);
          if (focus === null) continue;
          assert.ok(
            focus.visible,
            `${width}px: ${focus.label} is in view on Tab`,
          );
          assert.deepEqual(focus.outline, ['solid', '2px', '2px'], focus.label);
          seen.add(focus.index);
        }
        assert.equal(seen.size, targetCount, `${width}px keyboard tab order`);
      };
      assert.equal(await page.locator(targets).count(), 1);
      assert.equal(
        await page
          .locator(targets)
          .and(page.locator('.site-name--footer'))
          .count(),
        1,
      );
      await checkFocus(1);

      await page.evaluate(() => {
        const { document } = globalThis;
        const article = document.querySelector('article.document__prose');
        for (const [href, label] of [
          ['mailto:rules@example.invalid', 'Rules email'],
          ['/privacy', 'Privacy'],
        ]) {
          const paragraph = document.createElement('p');
          const link = document.createElement('a');
          link.href = href;
          link.textContent = label;
          paragraph.append(link);
          article.append(paragraph);
        }
        // Restart Tab navigation from the page entry point without a reload.
        document.body.setAttribute('tabindex', '-1');
        document.body.focus();
        document.body.removeAttribute('tabindex');
      });
      const targetCount = await page.locator(targets).count();
      assert.ok(targetCount >= 3, 'the rules and footer links are rendered');
      await checkFocus(targetCount);
    } finally {
      await page.close();
    }
  }
});

test('legal pages contain only the registered placeholder below their titles', async (t) => {
  const { documentPagesCopy } = await import('../src/copy/document-pages.ts');
  const { legalPageCopy } = await import('../src/copy/legal.ts');
  for (const route of legalRoutes) {
    await t.test(route, () => {
      const page = html.get(route);
      const prose =
        /<article[^>]*class="document__prose"[^>]*>\s*<h1[^>]*>[^<]*<\/h1>\s*<\/article>/u;
      assert.match(page, prose, route);
      const main = /<main\b[^>]*>([\s\S]*?)<\/main>/u.exec(page)?.[1];
      assert.ok(main, route);
      assert.equal(
        textOf(main.replace(/<[^>]+>/gu, ' ')),
        [
          documentPagesCopy.eyebrow.legal,
          legalPageCopy[route.slice(1)].title,
          'This page will be published before the site opens.',
        ].join(' '),
        route,
      );
      assert.equal(
        textOf(
          /<p[^>]*data-document-summary[^>]*>([\s\S]*?)<\/p>/u.exec(page)[1],
        ),
        'This page will be published before the site opens.',
        route,
      );
    });
  }
});

test('the retired storage page returns 404', async () => {
  const response = await globalThis.fetch(hostOrigin + '/privacy/storage', {
    redirect: 'manual',
  });
  assert.equal(response.status, 404);
});

test('the rules shorthand redirects to the current rules without a cookie or body', async () => {
  const response = await globalThis.fetch(hostOrigin + '/rules', {
    redirect: 'manual',
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/giveaway/rules');
  assert.equal(response.headers.has('set-cookie'), false);
  assert.equal(await response.text(), '');
});
