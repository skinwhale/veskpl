// E11.5-11s: the trust, legal and giveaway rules pages on the final-design
// canvas (Doc.dc.html, as TrustLegit, TrustGuarantee, TrustAbout,
// LegalPrivacy, LegalTermsStorage, Rules and RulesArchived place it, and the
// document rules in the canvas stylesheet), plus the ticket's motion and finish. The
// E11.5-09 behaviour is asserted, unchanged, by
// test/document-pages-rendered.test.mjs. Geometry is read at rest (a
// reduced-motion context, design rule 12) with a 1px tolerance (rule 7), in
// both themes, at each width the canvas draws.
//
// E11.9-14 (named rewrite: geometry and style assertions only): the layout
// reads the redesign (E11.9 design rules 2 to 4): the 1280px container with
// 24px gutters on the shell's edges, the content's H1 as a left-aligned
// Display 2 heading, and from 64rem the 12-column grid with the reading
// column in columns 1-6 and the side card on the split line at column 7,
// sticky 24px below the fixed header. The motion, table and anchor tests
// keep their assertions.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { cp, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import { designThemes } from '../scripts/design/layout-checks.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { scrollSettled } from './helpers/motion.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { shownGiveawayDatabase } from './helpers/landing-render.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const browserImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const browserContainer = 'velskins-document-final-' + process.pid;
const tolerance = 1;

// E4-09 item 22 (b): the archived revisions are the versions in the content
// directory other than the current one, the latest by publication date and
// revision.
const rulesVersions = readdirSync(
  new URL('../src/content/giveaway-rules/', import.meta.url),
)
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
const archivedRoutes = rulesVersions
  .slice(0, -1)
  .map((version) => `/giveaway/rules/${version}`);
const legalRoutes = ['/privacy', '/terms'];
const rulesRoutes = ['/giveaway/rules', ...archivedRoutes];
const routes = [...legalRoutes, ...rulesRoutes];
// The redesign's measured widths (E11.9-14), as /verify's (E11.9-12): every
// page at 390, 768, 1024 and 1440.
const drawnWidths = () => [390, 768, 1024, 1440];

const serverEnv = () => ({
  ADMIN_CREDENTIAL: 'document-final-admin-credential-32-chars',
  ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  DATABASE_URL: shownGiveaway.databaseUrl,
  HOST: '0.0.0.0',
  IP_PREFIX_PEPPER: 'document-final-prefix-pepper',
  REFERRAL_SIGNING_SECRET: 'document-final-referral-secret',
  RESEND_API_KEY: 'document-final-resend-key',
  RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
  RESEND_KEY_MODE: 'test',
  RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
  RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
});

let app;
let shownGiveaway;
let browserServer;
let browser;
let origin;
let hostOrigin;
before(async () => {
  await executeFile('npm', ['run', 'build'], { cwd: root });
  // The rules pages exist only while `giveaway.visible` is on.
  shownGiveaway = await shownGiveawayDatabase();
  app = await startAppServer({
    label: 'Document pages final design',
    readyPath: '/privacy',
    env: serverEnv,
  });
  hostOrigin = 'http://127.0.0.1:' + app.port;
  origin = 'http://host.docker.internal:' + app.port;
  for (const route of routes) {
    const response = await globalThis.fetch(hostOrigin + route);
    assert.equal(response.status, 200, route);
    await response.arrayBuffer();
  }
  // E4-09 item 38: the headed fixture's own server starts here too, before
  // the browser, as the shipped pages' server does.
  const fixture = await headedRulesFixture();
  const headed = await globalThis.fetch(
    'http://127.0.0.1:' + fixture.server.port + headedRoute,
  );
  assert.equal(headed.status, 200, headedRoute);
  await headed.arrayBuffer();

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
  await headedFixture?.then(
    ({ server }) => server.stop(),
    () => {},
  );
  if (headedDirectory)
    await rm(headedDirectory, { recursive: true, force: true });
  await app?.stop();
  await shownGiveaway?.dispose();
});

// E4-09 item 38: the shipped placeholder has no heading anchors, so no side
// card. A fixture rules article with two h2 headings with ids, rendered
// through the same rules layout in a temporary copy of the site and served
// by its own app server, so every stylesheet, font and script loads from
// the origin, carries the card-rise and contents assertions. The shipped
// article and its recorded hash do not change.
const headedRoute = '/headed-rules-fixture';
const fixtureParagraphs = (from) =>
  Array.from(
    { length: 24 },
    (_, index) => `<p>Fixture paragraph ${from + index}.</p>`,
  ).join('');
let headedFixture;
let headedDirectory;
function headedRulesFixture() {
  headedFixture ??= (async () => {
    const directory = await mkdtemp(join(tmpdir(), 'velskins-headed-final-'));
    // The server serves the copy's built assets, so the copy stays until
    // after().
    headedDirectory = directory;
    await Promise.all(
      ['src', 'public', 'config', 'astro.config.mjs', 'package.json'].map(
        (path) =>
          cp(join(root, path), join(directory, path), { recursive: true }),
      ),
    );
    await symlink(join(root, 'node_modules'), join(directory, 'node_modules'));
    const html =
      '<h1>Rules fixture</h1>' +
      '<h2 id="first">First section</h2>' +
      fixtureParagraphs(1) +
      '<h2 id="second">Second section</h2>' +
      fixtureParagraphs(25);
    await writeFile(
      join(directory, 'src/pages/headed-rules-fixture.astro'),
      `---
import GiveawayRulesPage from '../layouts/giveaway-rules-page.astro';
import { currentRules } from '../server/giveaway/rules-catalog.ts';
const revision = { ...currentRules(), html: ${JSON.stringify(html)} };
---
<GiveawayRulesPage revision={revision} />
`,
    );
    await executeFile(join(root, 'node_modules/.bin/astro'), ['build'], {
      cwd: directory,
    });
    const server = await startAppServer({
      label: 'Headed rules fixture',
      readyPath: headedRoute,
      cwd: directory,
      env: serverEnv,
    });
    return {
      server,
      origin: 'http://host.docker.internal:' + server.port,
    };
  })();
  return headedFixture;
}

async function openPage(
  route,
  { width, colorScheme = 'light', motion, at = origin },
) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    colorScheme,
    reducedMotion: motion ? 'no-preference' : 'reduce',
  });
  const page = await context.newPage();
  await page.goto(at + route);
  return { context, page };
}

const near = (actual, expected) => Math.abs(actual - expected) <= tolerance;

// Everything the canvas fixes for one page at one width, read at rest.
function measureDocument(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const probe = document.createElement('div');
    document.body.append(probe);
    const resolve = (property, value) => {
      probe.style[property] = value;
      return getComputedStyle(probe)[property];
    };
    const font = (style) =>
      `${style.fontSize}/${style.lineHeight} ${style.fontWeight}`;
    const box = (element) => {
      if (!element) return null;
      const { top, bottom, left, right, width, height } =
        element.getBoundingClientRect();
      return { top, bottom, left, right, width, height };
    };
    const main = document.querySelector('.document__main');
    const article = main.querySelector('article.document__prose');
    const eyebrow = document.querySelector('[data-document-eyebrow]');
    const title = article.querySelector(':scope > h1');
    const summary = document.querySelector('[data-document-summary]');
    const notice = document.querySelector('[data-archived-rules-notice]');
    const aside = document.querySelector('.document__aside');
    const card = document.querySelector('.document__card');
    const cardHeading = document.querySelector('.document__card-heading');
    const band = getComputedStyle(main, '::before');
    const rule = getComputedStyle(eyebrow, '::before');
    const mainStyle = getComputedStyle(main);
    const firstH2 = article.querySelector(':scope > h2');
    const firstP = article.querySelector(':scope > p');
    const result = {
      viewport: {
        width: document.documentElement.clientWidth,
        height: globalThis.innerHeight,
      },
      header: box(document.querySelector('body > header')),
      main: box(main),
      eyebrow: box(eyebrow),
      // The band's own padding sits on the eyebrow and the summary, so the
      // text edges are read inside it.
      eyebrowText:
        eyebrow.getBoundingClientRect().top +
        Number.parseFloat(getComputedStyle(eyebrow).paddingTop),
      summaryText:
        summary.getBoundingClientRect().bottom -
        Number.parseFloat(getComputedStyle(summary).paddingBottom),
      title: box(title),
      summary: box(summary),
      body: box(article.children[1]),
      articleEnd: Math.max(
        ...[...article.children].map(
          (child) => child.getBoundingClientRect().bottom,
        ),
      ),
      eyebrowFont: font(getComputedStyle(eyebrow)),
      eyebrowColor: getComputedStyle(eyebrow).color,
      rule: {
        width: rule.width,
        height: rule.height,
        color: rule.backgroundColor,
      },
      titleFont: font(getComputedStyle(title)),
      titleTracking: getComputedStyle(title).letterSpacing,
      container: box(main.closest('[data-design-container]')),
      bodyRight: Math.max(
        ...[...article.children]
          .slice(1)
          .map((child) => child.getBoundingClientRect().right),
      ),
      titleColor: getComputedStyle(title).color,
      summaryFont: font(getComputedStyle(summary)),
      summaryColor: getComputedStyle(summary).color,
      band: {
        color: band.backgroundColor,
        shadow: band.boxShadow,
        clip: band.clipPath,
      },
      paragraphFont: firstP ? font(getComputedStyle(firstP)) : null,
      h2: firstH2
        ? {
            font: font(getComputedStyle(firstH2)),
            border: getComputedStyle(firstH2).borderTopWidth,
          }
        : null,
      columns: mainStyle.gridTemplateColumns,
      columnGap: mainStyle.columnGap,
      aside: box(aside),
      contentsLeft: document.querySelector('.document--contents-left') !== null,
      asidePosition: aside ? getComputedStyle(aside).position : null,
      asideTop: aside ? getComputedStyle(aside).top : null,
      card: box(card),
      cardHeading: box(cardHeading),
      contents: [...document.querySelectorAll('.document__contents a')].map(
        (link) => {
          // The lines the link's text takes: the narrow contents column
          // from 64rem (S-02's founder amendment) wraps a long heading.
          const range = document.createRange();
          range.selectNodeContents(link);
          const tops = new Set(
            [...range.getClientRects()].map(({ top }) => Math.round(top)),
          );
          return {
            ...box(link),
            padding: getComputedStyle(link).paddingLeft,
            lines: Math.max(1, tops.size),
            leading: Number.parseFloat(getComputedStyle(link).lineHeight),
          };
        },
      ),
      notice: notice
        ? {
            ...box(notice),
            font: font(getComputedStyle(notice)),
            color: getComputedStyle(notice).backgroundColor,
            padding: `${getComputedStyle(notice).paddingTop} ${getComputedStyle(notice).paddingBottom}`,
            icon: box(notice.querySelector('svg')),
          }
        : null,
      moments: document.querySelectorAll('[data-moment]').length,
      // IMG-01 is not built (final-design rule 3): no image, slot or box.
      media: document.querySelectorAll(
        '.document img, .document picture, .document [class*="media"]',
      ).length,
      display2: (() => {
        probe.style.fontSize = 'var(--text-display-2)';
        probe.style.lineHeight = 'var(--leading-display-2)';
        probe.style.letterSpacing = 'var(--tracking-display)';
        probe.style.fontWeight = 'var(--weight-semibold)';
        const style = getComputedStyle(probe);
        return {
          font: font(style),
          tracking: style.letterSpacing,
        };
      })(),
      tokens: {
        surface: resolve('backgroundColor', 'var(--ink-800)'),
        midnight: resolve('backgroundColor', 'var(--ink-900)'),
        coralText: resolve('color', 'var(--crimson-rose-400)'),
        coral: resolve('backgroundColor', 'var(--ash-300)'),
        coralLift: resolve('backgroundColor', 'var(--crimson-rose-400)'),
        coralTint: resolve('backgroundColor', 'var(--bone-50-alpha-16)'),
        ink: resolve('color', 'var(--bone-50)'),
        ink600: resolve('color', 'var(--ash-300)'),
        onMidnight: resolve('color', 'var(--bone-50)'),
        onMidnight600: resolve('color', 'var(--bone-50-alpha-74)'),
      },
    };
    probe.remove();
    return result;
  });
}

function documentIssues(route, width, m) {
  const issues = [];
  const check = (ok, message) => {
    if (!ok) issues.push(message);
  };
  const equal = (actual, expected, label) =>
    check(actual === expected, `${label}: ${actual} ≠ ${expected}`);
  const gap = (actual, expected, label) =>
    check(near(actual, expected), `${label}: ${actual} ≠ ${expected}`);
  const t = m.tokens;
  const small = width < 768;

  // The redesign's container: at most 1280px wide, 24px from each viewport
  // edge at least, centred, so 80px edges at 1440 and 24px at 390.
  const content = Math.min(1280, width - 48);
  const edge = (width - content) / 2;
  gap(m.container.left, edge, 'container left edge');
  gap(m.container.right, width - edge, 'container right edge');
  gap(m.main.left, edge, 'document on the left line');
  gap(m.main.width, content, 'document width');
  // From 64rem, twelve columns 24px apart; the reading column is columns
  // 1-6 and the split line is the start of column 7.
  const column = (content - 11 * 24) / 12;
  const split = edge + 6 * (column + 24);
  // S-02 (founder, 2026-12-08): from 64rem a legal or rules page with a
  // contents menu puts the menu in columns 1-3 and the eyebrow, title,
  // summary and prose in columns 4-11.
  const contentsLeft = m.contentsLeft && width >= 1024;
  const textLeft = contentsLeft ? edge + 3 * (column + 24) : edge;
  // Without a contents menu, a legal or rules page's prose takes columns
  // 1-8.
  const documentKind =
    legalRoutes.includes(route) || rulesRoutes.includes(route);
  const textRight = contentsLeft
    ? edge + 11 * (column + 24) - 24
    : documentKind && width >= 1024
      ? edge + 8 * (column + 24) - 24
      : null;
  gap(m.eyebrow.left, textLeft, 'eyebrow on the left line');
  gap(m.title.left, textLeft, 'title on the left line');
  if (!legalRoutes.includes(route))
    gap(m.body.left, textLeft, 'body on the left line');

  // The band: 40px over the eyebrow (64 from 48rem), 12px between eyebrow,
  // title and summary, and the body 80px below the summary (40 + 40), 96
  // from 48rem (48 + 48) and 112 from 64rem (48 + 64).
  const above = m.notice ? m.notice.bottom : m.header.bottom;
  gap(m.eyebrowText - above, small ? 40 : 64, 'band top padding');
  gap(m.title.top - m.eyebrow.bottom, 12, 'eyebrow to title');
  gap(m.summary.top - m.title.bottom, 12, 'title to summary');
  const bodyGap = small ? 80 : width < 1024 ? 96 : 112;
  if (!legalRoutes.includes(route))
    gap(m.body.top - m.summaryText, bodyGap, 'summary to body');
  equal(m.moments, 0, 'scroll moments');
  equal(m.eyebrowFont, '14px/20px 600', 'eyebrow type');
  // The left-aligned display heading: Display 2, semibold, display tracking.
  equal(m.titleFont, m.display2.font, 'title type');
  equal(m.titleTracking, m.display2.tracking, 'title tracking');
  equal(m.summaryFont, '16px/24px 400', 'summary type');
  equal(m.rule.width, '16px', 'eyebrow rule width');
  equal(m.rule.height, '2px', 'eyebrow rule height');
  // The band paints surface and bleeds to both
  // viewport edges as a shadow clipped to its own height.
  const bandColour = t.surface;
  equal(m.band.color, bandColour, 'band colour');
  check(
    m.band.shadow.startsWith(bandColour) &&
      / 0px 0px 0px \d+(\.\d+)?px$/u.test(m.band.shadow),
    `band bleed: ${m.band.shadow}`,
  );
  check(/^inset\(0px -\d/u.test(m.band.clip), `band clip: ${m.band.clip}`);
  equal(m.eyebrowColor, t.ink600, 'eyebrow ink');
  equal(m.rule.color, t.coral, 'eyebrow rule');
  equal(m.titleColor, t.ink, 'title ink');
  equal(m.summaryColor, t.ink600, 'summary ink');
  equal(m.media, 0, 'image slot');

  // Prose: 16/24 paragraphs and 24/32 semibold H2s.
  if (!legalRoutes.includes(route))
    equal(m.paragraphFont, '16px/24px 400', 'paragraph type');
  if (m.h2) {
    equal(m.h2.font, '24px/32px 600', 'H2 type');
    equal(m.h2.border, '0px', 'H2 rule');
  }

  // The reading column: from 64rem it ends before the split line; below it,
  // it never passes the container's right line.
  check(
    m.bodyRight <=
      (textRight ?? (width >= 1024 ? split - 24 : width - edge)) + tolerance,
    `reading column right edge ${m.bodyRight}`,
  );
  if (width >= 1024) {
    equal(m.columns.split(' ').length, 12, 'twelve columns');
    equal(m.columnGap, '24px', 'column gap');
  }

  // The side card: below the prose under 64rem, at the column's width; from
  // 64rem, columns 7-12 from the split line to the right line, level with
  // the body's first line and sticky 24px below the fixed header.
  if (m.aside) {
    if (contentsLeft) {
      gap(m.aside.left, edge, 'contents column on the left line');
      gap(m.aside.right, textLeft - 24, 'contents column ends at column 3');
      equal(m.asidePosition, 'sticky', 'contents column position');
    } else if (width >= 1024) {
      gap(m.aside.left, split, 'side card on the split line');
      gap(m.aside.right, width - edge, 'side card on the right line');
      gap(m.aside.top, m.body.top, 'side card level with the body');
      equal(m.asidePosition, 'sticky', 'side card position');
      equal(
        m.asideTop,
        `${m.header.height + 24}px`,
        'side card sticky below the header',
      );
    } else {
      gap(m.aside.width, m.main.width, 'side card width');
      gap(m.aside.top - m.articleEnd, 40, 'side card below the prose');
    }
    // Contents links: 44px tall under 64rem, 36 from it, plus one line
    // height for each line a long heading wraps onto; each capsule's text
    // lines up with the card heading.
    for (const link of m.contents) {
      gap(
        link.height,
        (width >= 1024 ? 36 : 44) + (link.lines - 1) * link.leading,
        'contents link height',
      );
      if (width >= 1024 && !m.contentsLeft)
        equal(link.lines, 1, 'contents link on one line beside the prose');
      gap(
        link.left + Number.parseFloat(link.padding),
        m.cardHeading.left,
        'contents text edge',
      );
      check(
        link.right <= m.card.right + tolerance,
        'contents link inside the card',
      );
    }
  }

  // The archived revision's notice: coral tint, 14/20 500, a 20px icon, 16px
  // above and below, directly under the header.
  if (m.notice) {
    equal(m.notice.color, t.coralTint, 'notice tint');
    equal(m.notice.font, '14px/20px 500', 'notice type');
    equal(m.notice.padding, '16px 16px', 'notice padding');
    gap(m.notice.icon.width, 20, 'notice icon');
    gap(m.notice.top, m.header.bottom, 'notice under the header');
  }

  return issues;
}

test('every page renders to the redesign at 390, 768, 1024 and 1440, in both themes, at rest', async () => {
  const issues = [];
  for (const route of routes) {
    for (const width of drawnWidths(route)) {
      for (const colorScheme of designThemes) {
        const { context, page } = await openPage(route, { width, colorScheme });
        try {
          const label = `${route} ${width}px ${colorScheme}`;
          for (const issue of documentIssues(
            route,
            width,
            await measureDocument(page),
          ))
            issues.push(`${label} ${issue}`);
        } finally {
          await context.close();
        }
      }
    }
  }
  assert.deepEqual(issues, []);
});

// Restarts each named element's CSS animation, holds it at its first frame,
// reads it, then reads its last frame: the entrance as the browser runs it.
function readEntrance(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const read = (element) => {
      if (!element) return null;
      element.style.animationName = 'none';
      void element.offsetWidth;
      element.style.animationName = '';
      const animations = element.getAnimations();
      const state = () => {
        const style = getComputedStyle(element);
        return {
          opacity: style.opacity,
          translate: style.translate,
          transform: style.transform,
        };
      };
      if (animations.length === 0) return { name: 'none', start: state() };
      const [animation] = animations;
      animation.pause();
      animation.currentTime = 0;
      const start = state();
      const timing = animation.effect.getComputedTiming();
      animation.currentTime = timing.endTime;
      const end = state();
      animation.cancel();
      return {
        name: animation.animationName,
        count: animations.length,
        delay: timing.delay,
        duration: timing.duration,
        endTime: timing.endTime,
        start,
        end,
      };
    };
    return {
      eyebrow: read(document.querySelector('[data-document-eyebrow]')),
      title: read(document.querySelector('article.document__prose > h1')),
      summary: read(document.querySelector('[data-document-summary]')),
      card: read(document.querySelector('.document__card')),
      bar: read(document.querySelector('[data-join-bar]')),
    };
  });
}

// The band's entrance: the eyebrow and summary rise, the title never moves,
// and there is no join bar. With `card`, the side card rises too.
function assertBandEntrance(entrance, label, { card }) {
  const rest = { opacity: '1', translate: 'none', transform: 'none' };
  const risen = (state) => /^0px 12px$/u.test(state.translate);
  // The eyebrow (index 0) and the summary (index 2) rise 12px over
  // --duration-enter, one --stagger step apart per index. Nothing fades,
  // so every word is readable from first paint.
  for (const [part, delay] of [
    ['eyebrow', 0],
    ['summary', 120],
  ]) {
    const read = entrance[part];
    assert.equal(read.name, 'motion-enter-shift', `${label} ${part}`);
    assert.equal(read.delay, delay, `${label} ${part} delay`);
    assert.equal(read.duration, 400, `${label} ${part} duration`);
    assert.equal(read.start.opacity, '1', `${label} ${part} start`);
    assert.ok(risen(read.start), `${label} ${part} rises`);
    assert.deepEqual(read.end, rest, `${label} ${part} rest`);
  }
  // The title is the content's H1, inside the article: never animated.
  assert.equal(entrance.title.name, 'none', `${label} title`);
  assert.deepEqual(entrance.title.start, rest, `${label} title at rest`);
  if (card) {
    // The side card (index 3) only rises: its controls are at full
    // opacity and usable from first paint.
    assert.equal(entrance.card.name, 'motion-enter-shift', label);
    assert.equal(entrance.card.delay, 180, `${label} card delay`);
    assert.equal(entrance.card.start.opacity, '1', `${label} card opacity`);
    assert.ok(risen(entrance.card.start), `${label} card rises`);
    assert.deepEqual(entrance.card.end, rest, `${label} card rest`);
  } else {
    // E4-09 item 38: the heading-free placeholder has no side card.
    assert.equal(entrance.card, null, `${label} has no side card`);
  }
  for (const part of card
    ? ['eyebrow', 'summary', 'card']
    : ['eyebrow', 'summary'])
    assert.ok(
      Math.round(entrance[part].endTime) <= 580,
      `${label} ${part} ends: ${entrance[part].endTime}`,
    );
  assert.equal(entrance.bar, null, `${label} has no join bar`);
}

test('the band and the side card rise in at first paint within 600ms and the title never moves', async () => {
  // E4-09 item 38: the shipped placeholder at 1440px, with no side card.
  {
    const { context, page } = await openPage('/giveaway/rules', {
      width: 1440,
      motion: true,
    });
    try {
      assertBandEntrance(await readEntrance(page), '/giveaway/rules 1440px', {
        card: false,
      });
    } finally {
      await context.close();
    }
  }
  const fixture = await headedRulesFixture();
  for (const [route, width, at] of [
    ...archivedRoutes.map((route) => [route, 390, origin]),
    // E4-09 item 38: the headed fixture article carries the card's rise.
    [headedRoute, 1440, fixture.origin],
    [headedRoute, 390, fixture.origin],
  ]) {
    const { context, page } = await openPage(route, {
      width,
      motion: true,
      at,
    });
    try {
      assertBandEntrance(await readEntrance(page), `${route} ${width}px`, {
        card: true,
      });
    } finally {
      await context.close();
    }
  }
});

test('under reduced motion nothing on these pages moves: no entrance, no slide-in, no link transition, and anchors jump', async () => {
  for (const route of routes) {
    for (const width of [390, 1440]) {
      const { context, page } = await openPage(route, { width });
      try {
        await page.waitForLoadState('load');
        const label = `${route} ${width}px`;
        const entrance = await readEntrance(page);
        for (const part of ['eyebrow', 'title', 'summary', 'card', 'bar']) {
          if (entrance[part] === null) continue;
          assert.equal(entrance[part].name, 'none', `${label} ${part}`);
          assert.deepEqual(
            entrance[part].start,
            { opacity: '1', translate: 'none', transform: 'none' },
            `${label} ${part} at rest`,
          );
        }
        const link = page.locator('.document__contents a').first();
        if ((await link.count()) > 0 && width >= 1024) await link.hover();
        const still = await page.evaluate(() => ({
          animations: globalThis.document.getAnimations().length,
          scroll: globalThis.getComputedStyle(
            globalThis.document.documentElement,
          ).scrollBehavior,
          contents: [
            ...globalThis.document.querySelectorAll('.document__contents a'),
          ].map(
            (element) =>
              globalThis.getComputedStyle(element).transitionProperty,
          ),
        }));
        assert.equal(still.animations, 0, `${label} animations`);
        assert.equal(still.scroll, 'auto', `${label} anchors jump`);
        for (const property of still.contents)
          assert.equal(property, 'none', `${label} contents transition`);
      } finally {
        await context.close();
      }
    }
  }
});

// Every element inside the article, and its generated boxes: no animation
// name, and no transition that could run; and no live animation of any kind
// targets one.
function articleMotion(page) {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis;
    const article = document.querySelector('article.document__prose');
    const moving = [];
    for (const element of [article, ...article.querySelectorAll('*')]) {
      for (const pseudo of [null, '::before', '::after', '::marker']) {
        const style = getComputedStyle(element, pseudo);
        const durations = style.transitionDuration
          .split(',')
          .map((value) => Number.parseFloat(value));
        if (
          style.animationName !== 'none' ||
          (style.transitionProperty !== 'none' &&
            durations.some((value) => value > 0))
        )
          moving.push(`${element.tagName.toLowerCase()}${pseudo ?? ''}`);
      }
    }
    const live = document
      .getAnimations()
      .filter((animation) => article.contains(animation.effect?.target))
      .map((animation) => animation.effect.target.tagName.toLowerCase());
    return { moving, live, links: article.querySelectorAll('a').length };
  });
}

test('no element inside the article carries an animation or transition at any time', async () => {
  for (const route of routes) {
    for (const width of [390, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        reducedMotion: 'no-preference',
      });
      try {
        const page = await context.newPage();
        const label = `${route} ${width}px`;
        // At first paint, while the band and card are entering.
        await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
        let motion = await articleMotion(page);
        assert.deepEqual(motion.moving, [], `${label} at first paint`);
        assert.deepEqual(motion.live, [], `${label} live at first paint`);
        // At rest, and while a reader hovers and focuses the article's links.
        await page.waitForLoadState('load');
        const links = page.locator('article.document__prose a');
        const count = Math.min(await links.count(), 6);
        for (let index = 0; index < count; index += 1) {
          const link = links.nth(index);
          await link.scrollIntoViewIfNeeded();
          await link.hover();
          await link.focus();
          motion = await articleMotion(page);
          assert.deepEqual(motion.moving, [], `${label} link ${index}`);
          assert.deepEqual(motion.live, [], `${label} live, link ${index}`);
        }
      } finally {
        await context.close();
      }
    }
  }
});

test('contents links scroll smoothly to the heading anchors already in the content, and take the link motion on hover', async () => {
  // E4-09 item 38: the shipped placeholder scrolls smoothly but has no
  // heading anchors, so no contents links.
  {
    const { context, page } = await openPage('/giveaway/rules', {
      width: 1440,
      motion: true,
    });
    try {
      await page.waitForLoadState('load');
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.getComputedStyle(globalThis.document.documentElement)
              .scrollBehavior,
        ),
        'smooth',
        '/giveaway/rules 1440px',
      );
      assert.equal(
        await page.locator('.document__contents a').count(),
        0,
        '/giveaway/rules 1440px has no contents links',
      );
    } finally {
      await context.close();
    }
  }
  const fixture = await headedRulesFixture();
  for (const [route, width, at] of [
    ...archivedRoutes.map((route) => [route, 390, origin]),
    // E4-09 item 38: the headed fixture article carries the contents links.
    [headedRoute, 1440, fixture.origin],
    [headedRoute, 390, fixture.origin],
  ]) {
    const { context, page } = await openPage(route, {
      width,
      motion: true,
      at,
    });
    try {
      await page.waitForLoadState('load');
      const label = `${route} ${width}px`;
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.getComputedStyle(globalThis.document.documentElement)
              .scrollBehavior,
        ),
        'smooth',
        label,
      );
      const link = page.locator('.document__contents a').nth(1);
      const id = (await link.getAttribute('href')).slice(1);
      // The link motion (E11.5-11k): colour, fill and underline colour over
      // --duration-fast with --ease-out.
      const motion = await link.evaluate((element) => {
        const style = globalThis.getComputedStyle(element);
        return [
          style.transitionProperty,
          style.transitionDuration,
          style.transitionTimingFunction,
        ];
      });
      assert.deepEqual(
        motion,
        [
          'color, background-color, text-decoration-color',
          '0.15s',
          'cubic-bezier(0.16, 1, 0.3, 1)',
        ],
        `${label} link motion`,
      );
      // Clicking scrolls through intermediate positions, then rests with
      // the heading 24px below the fixed header (scroll padding plus margin).
      const positions = await page.evaluate(
        (target) =>
          new Promise((resolve) => {
            const seen = [];
            const sample = () => {
              seen.push(globalThis.scrollY);
              if (seen.length < 120) globalThis.requestAnimationFrame(sample);
              else resolve(seen);
            };
            globalThis.document
              .querySelector(`.document__contents a[href="#${target}"]`)
              .click();
            globalThis.requestAnimationFrame(sample);
          }),
        id,
      );
      await scrollSettled(page);
      const landed = await page.evaluate((target) => {
        const heading = globalThis.document.getElementById(target);
        return {
          gap:
            heading.getBoundingClientRect().top -
            globalThis.document
              .querySelector('.site-header')
              .getBoundingClientRect().bottom,
          tag: heading.tagName,
          inArticle: Boolean(heading.closest('article.document__prose')),
          hash: globalThis.location.hash,
          y: globalThis.scrollY,
        };
      }, id);
      assert.equal(landed.tag, 'H2', label);
      assert.ok(landed.inArticle, `${label} anchor in the content`);
      assert.equal(landed.hash, `#${id}`, label);
      assert.ok(
        near(landed.gap, 24),
        `${label} gap below the header ${landed.gap}`,
      );
      const between = new Set(
        positions.filter((y) => y > 0 && y < landed.y - tolerance),
      );
      assert.ok(between.size >= 2, `${label} scrolls smoothly`);
    } finally {
      await context.close();
    }
  }
});
