// E5-01: the shell's header, menu and footer (design spec §4.1, §4.14) and
// the founder decisions of 2026-12-25 on its states, referral field, links,
// menu and accessibility.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile, spawn } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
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

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { layoutCopy } from '../src/copy/layout.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import { createMemberSessionService } from '../src/server/session/index.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort } from './helpers/listen-port.mjs';
import { startRenderedSiteServer } from './helpers/rendered-site.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const execFileAsync = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const browserContainer = `velskins-layout-shell-playwright-${process.pid}`;
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
// startRenderedSiteServer's signing secret.
const referral = createReferralCaptureService('rendered-site-referral-secret');
const firstRef = '?ref=ABCDEF123456&utm_source=launch';
const secondRef = '?ref=ABCDEF654321&utm_source=launch';
const steamId64 = '76561198000501001';
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// Design spec §3.3: sm < 640, md 640–1023, lg ≥ 1024.
const breakpoints = [
  { name: 'sm', width: 390 },
  { name: 'md', width: 768 },
  { name: 'lg', width: 1440 },
];

// Some, not all, of the footer's mark settings (design spec §4.14): fixture
// values on a reserved domain, never a real handle.
const socialSettings = {
  x: 'https://x.example.com/velskins-fixture',
  discord: null,
  youtube: null,
  tiktok: 'https://tiktok.example.com/@velskins-fixture',
  instagram: null,
  reddit: 'https://reddit.example.com/r/velskins-fixture',
};
const trustpilotUrl = 'https://trustpilot.example.com/review/velskins-fixture';
// E5-17: fixture company details for the social root, so the footer and the
// metadata are proved to read the settings, not the shipped values.
const fixtureCompany = {
  name: 'Fixture Trading Limited',
  address: 'Fixture Street, Fixture District',
  registrationNumber: 'FIXTURE-0001',
};

let site;
let pausedSite;
let socialSite;
let socialRoot;
let sessionCookie;
let browser;
let browserServer;
let browserServerError;

async function startBrowserServer() {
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
      `${projectRoot}:/work:ro`,
      '--workdir',
      '/work',
      playwrightImage,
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
  browserServer.stdout.setEncoding('utf8');
  browserServer.stderr.setEncoding('utf8');
  browserServer.stdout.on('data', (chunk) => {
    output += chunk;
  });
  browserServer.stderr.on('data', (chunk) => {
    output += chunk;
  });
  browserServer.once('error', (error) => {
    browserServerError = error;
  });
  for (let attempt = 0; attempt < 720; attempt += 1) {
    if (output.includes('Listening on')) {
      return `ws://127.0.0.1:${await publishedPort(browserContainer, 3000)}/`;
    }
    if (browserServerError !== undefined) {
      throw new Error(
        `Could not start the containerized Playwright server: ${browserServerError.message}`,
        { cause: browserServerError },
      );
    }
    if (browserServer.exitCode !== null) {
      throw new Error(
        `Containerized Playwright server exited before startup.\n${output}`,
      );
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  throw new Error(
    `Containerized Playwright server did not start within three minutes.\n${output}`,
  );
}

async function seedSignedInMember(ownerDatabaseUrl) {
  const database = createPool(ownerDatabaseUrl);
  try {
    await createSubscriberRepository(database).createSteamMember(
      steamId64,
      null,
      new Date(),
    );
    const { token } = await createMemberSessionService(database, {
      maxAgeDays: 30,
      idleDays: 14,
    }).create(steamId64);
    return `__Host-velskins_session=${token}`;
  } finally {
    await database.close();
  }
}

// The app reads config/campaign.json from its working directory per request:
// a root that links to this build, with only that file changed.
async function socialSettingsRoot() {
  const root = await mkdtemp(join(tmpdir(), 'velskins-layout-shell-social-'));
  for (const entry of await readdir(projectRoot)) {
    if (entry !== 'config')
      await symlink(join(projectRoot, entry), join(root, entry));
  }
  await mkdir(join(root, 'config'));
  for (const entry of await readdir(join(projectRoot, 'config'))) {
    if (entry !== 'campaign.json')
      await symlink(
        join(projectRoot, 'config', entry),
        join(root, 'config', entry),
      );
  }
  const campaign = JSON.parse(
    await readFile(join(projectRoot, 'config/campaign.json'), 'utf8'),
  );
  campaign.social = socialSettings;
  campaign.trustpilot = { url: trustpilotUrl };
  campaign.company = fixtureCompany;
  await writeFile(
    join(root, 'config/campaign.json'),
    `${JSON.stringify(campaign, null, 2)}\n`,
  );
  return root;
}

before(async () => {
  await ensureAppBuild();
  site = await startRenderedSiteServer({
    label: 'Layout shell',
    host: '0.0.0.0',
    // E5-18: payout.figures on, so the Fees links show; the socialSite runs
    // on the registry defaults and proves them hidden.
    flags: {
      'giveaway.visible': true,
      'referral.enabled': true,
      'payout.figures': true,
    },
  });
  pausedSite = await startRenderedSiteServer({
    label: 'Layout shell, Steam sign-in paused',
    flags: { 'auth.steam': false, 'referral.enabled': true },
  });
  socialSite = await startRenderedSiteServer({
    label: 'Layout shell, social marks set',
    host: '0.0.0.0',
    root: (socialRoot = await socialSettingsRoot()),
  });
  sessionCookie = await seedSignedInMember(site.ownerDatabaseUrl);
  browser = await connectBrowser(await startBrowserServer());
});

after(async () => {
  await browser?.close();
  if (browserServerError === undefined) {
    await execFileAsync('docker', ['rm', '--force', browserContainer]).catch(
      (error) => {
        if (!String(error.stderr).includes('No such container')) throw error;
      },
    );
  }
  if (browserServer !== undefined && browserServer.exitCode === null) {
    const exited = new Promise((resolve) =>
      browserServer.once('exit', resolve),
    );
    browserServer.kill('SIGTERM');
    await exited;
  }
  await Promise.all([
    site?.dispose(),
    pausedSite?.dispose(),
    socialSite?.dispose(),
  ]);
  if (socialRoot !== undefined)
    await rm(socialRoot, { recursive: true, force: true });
});

async function fetchPage(server, path, cookie) {
  const response = await globalThis.fetch(
    `http://127.0.0.1:${server.port}${path}`,
    {
      redirect: 'manual',
      headers: cookie === undefined ? {} : { Cookie: cookie },
      signal: globalThis.AbortSignal.timeout(20_000),
    },
  );
  assert.equal(response.status, 200, path);
  return response.text();
}

function headerOf(body) {
  const header = /<header class="site-header"[\s\S]*?<\/header>/u.exec(body);
  assert.ok(header, 'the page has the shell header');
  return header[0];
}

function steamForms(html) {
  return [
    ...html.matchAll(
      /<form\b[^>]*action="\/auth\/steam\/start"[^>]*>[\s\S]*?<\/form>/gu,
    ),
  ].map((match) => match[0]);
}

function referralFields(html) {
  return [...html.matchAll(/<input\b[^>]*name="referral_capture"[^>]*>/gu)].map(
    (match) => /\bvalue="([^"]*)"/u.exec(match[0])?.[1] ?? '',
  );
}

function signedInLinks(html) {
  return [...html.matchAll(/<a\b[^>]*href="\/me"[^>]*>([\s\S]*?)<\/a>/gu)].map(
    (match) => match[1].replace(/<[^>]+>/gu, '').trim(),
  );
}

function assertSignedOutHeader(header, where) {
  // The bar's form (from lg) and the menu's (below lg).
  assert.equal(steamForms(header).length, 2, where);
  for (const form of steamForms(header)) {
    assert.match(form, new RegExp(`>${layoutCopy.signInLabel}<`, 'u'), where);
  }
  assert.deepEqual(signedInLinks(header), [], where);
}

function assertSignedInHeader(header, where) {
  assert.deepEqual(steamForms(header), [], where);
  assert.deepEqual(
    signedInLinks(header),
    [layoutCopy.signedInLabel, layoutCopy.signedInLabel],
    where,
  );
}

function assertVerifyLines(header, where) {
  const lines = [
    ...header.matchAll(/<p class="site-verify[^"]*"[^>]*>([\s\S]*?)<\/p>/gu),
  ];
  assert.equal(lines.length, 2, `${where}: in the bar and in the menu`);
  for (const [, line] of lines) {
    assert.match(line, /<svg\b[^>]*class="site-verify__icon"/u, where);
    assert.match(line, new RegExp(`>${layoutCopy.verifyUrl}<`, 'u'), where);
  }
}

test('item 2: "Signed in" shows only on / and /me with a session; every other page renders the signed-out header', async () => {
  for (const path of ['/', '/me']) {
    assertSignedInHeader(
      headerOf(await fetchPage(site, path, sessionCookie)),
      `${path} signed in`,
    );
    assertSignedOutHeader(
      headerOf(await fetchPage(site, path)),
      `${path} signed out`,
    );
  }

  // The cached document pages ignore cookies: whichever request fills the
  // cache, a visitor with a session gets the signed-out header.
  for (const path of ['/privacy', '/terms', '/partners', '/giveaway/rules']) {
    const first = await fetchPage(site, path, sessionCookie);
    const second = await fetchPage(site, path);
    const third = await fetchPage(site, path, sessionCookie);
    for (const body of [first, second, third]) {
      assertSignedOutHeader(headerOf(body), `${path} with a session cookie`);
      assertVerifyLines(headerOf(body), path);
    }
  }
});

function assertOwnField(body, query, where) {
  const fields = referralFields(body);
  // The header's two forms, the hero's (E5-02 founder decision 2), the
  // join block's two and the referral card's signed-out Steam form (E5-08,
  // named rewrite D-247).
  assert.equal(fields.length, 6, where);
  assert.equal(new Set(fields).size, 1, `${where}: one identical field`);
  assert.deepEqual(
    referralFields(headerOf(body)),
    [fields[0], fields[0]],
    `${where}: the header forms carry it`,
  );
  const expected = referral.capture(new URL(`http://velskins.test/${query}`));
  assert.deepEqual(
    referral.verifyRef(fields[0]),
    expected,
    `${where}: the field signs this request's own referral`,
  );
  return fields[0];
}

test('items 3 and 9: on a referral landing both Steam forms carry the identical field, the render cache gives each request its own, and no other page carries one for a code outside the registry format', async () => {
  // Three requests through the origin render cache: the first fills it, the
  // next two are served from it with their own field put back.
  const first = assertOwnField(
    await fetchPage(site, `/${firstRef}`),
    firstRef,
    'first referral',
  );
  const second = assertOwnField(
    await fetchPage(site, `/${secondRef}`),
    secondRef,
    'second referral',
  );
  const again = assertOwnField(
    await fetchPage(site, `/${firstRef}`),
    firstRef,
    'first referral again',
  );
  assert.notEqual(first, second);
  assert.ok(again);

  // Renders that bypass the cache (item 9): back from a failed sign-in, and
  // with a session cookie that resolves to no session.
  assertOwnField(
    await fetchPage(site, `/${firstRef}&join=error-cancelled`),
    firstRef,
    'a referral landing with ?join=',
  );
  assertOwnField(
    await fetchPage(
      site,
      `/${firstRef}`,
      '__Host-velskins_session=no-such-session-token',
    ),
    firstRef,
    'a referral landing with an unknown session cookie',
  );

  // Without a referral the header forms carry no field.
  assert.deepEqual(referralFields(await fetchPage(site, '/')), []);

  // E4-15: `ABCDEF123456` is outside the registry format (it holds a 1), so
  // it changes nothing on the other pages.
  for (const path of [
    '/privacy',
    '/terms',
    '/partners',
    '/giveaway/rules',
    '/verify',
    '/me',
    '/leaderboard',
  ]) {
    const header = headerOf(await fetchPage(site, `${path}${firstRef}`));
    assert.equal(steamForms(header).length, 2, path);
    assert.deepEqual(referralFields(header), [], path);
  }
});

// E4-15: an invite code in the registry format survives moving between
// pages. Codes in the registry format (ADR-005), never a real member's.
const carriedCodes = ['ABCDEFGHJKMN', 'PQRSTUVWXYZ2'];

/** Every internal link of a page (`<a href="/…">`), as rendered. */
function internalLinks(html) {
  return [...html.matchAll(/<a\b[^>]*\bhref="(\/[^"]*)"/gu)].map(
    ([, href]) => href,
  );
}

const leftOutTargets =
  /^\/(?:me|verify|dsr|unsubscribe|giveaway\/award|partners\/signup|partners\/dashboard)(?:[?#/]|$)/u;

test('E4-15: a public page opened with a code carries it in its own links and both header forms, each request its own from a warm cache', async () => {
  for (const path of [
    '/',
    '/partners',
    '/partners/apply',
    '/privacy',
    '/terms',
    '/leaderboard',
    '/giveaway/rules',
    '/giveaway/draw',
  ]) {
    // Each code twice: the second request of each comes from the cache on
    // the pages that have one.
    for (const code of [...carriedCodes, ...carriedCodes]) {
      const query = `ref=${code}&utm_source=launch`;
      const body = await fetchPage(site, `${path}?${query}`);
      const where = `${path}?${query}`;
      const links = internalLinks(body);
      assert.ok(links.length > 3, where);
      for (const href of links) {
        const target = new URL(href.replaceAll('&amp;', '&'), 'http://x');
        if (leftOutTargets.test(href) || href.startsWith('/fonts/')) {
          assert.equal(
            target.searchParams.get('ref'),
            null,
            `${where}: ${href}`,
          );
          continue;
        }
        assert.equal(target.searchParams.get('ref'), code, `${where}: ${href}`);
        assert.equal(
          target.searchParams.get('utm_source'),
          'launch',
          `${where}: ${href}`,
        );
        assert.match(
          href,
          new RegExp(`[?;]${query.replace('&', '&amp;')}(#|$)`, 'u'),
        );
      }
      for (const other of carriedCodes)
        if (other !== code)
          assert.ok(!body.includes(other), `${where}: ${other}`);
      const fields = referralFields(headerOf(body));
      assert.equal(fields.length, 2, `${where}: both header forms`);
      assert.equal(fields[0], fields[1]);
      assert.deepEqual(
        referral.verifyRef(fields[0]),
        { ref: code, utm: { source: 'launch' } },
        where,
      );
    }
  }
  // The Partners link the header and the footer name carries the code.
  const landing = await fetchPage(site, `/?ref=${carriedCodes[0]}`);
  assert.ok(
    headerOf(landing).includes(`href="/partners?ref=${carriedCodes[0]}"`),
  );
});

test('E4-15: the left-out pages, an invalid code and referral.enabled off carry nothing', async () => {
  const code = carriedCodes[0];
  for (const path of ['/verify', '/me', '/dsr', '/unsubscribe']) {
    const body = await fetchPage(site, `${path}?ref=${code}&utm_source=launch`);
    assert.deepEqual(referralFields(headerOf(body)), [], path);
    for (const href of internalLinks(body))
      assert.doesNotMatch(href, /[?;]ref=/u, `${path}: ${href}`);
  }
  for (const ref of ['ABCDEF123456', 'ABCDE', 'not-a-code']) {
    const body = await fetchPage(
      site,
      `/partners?ref=${ref}&utm_source=launch`,
    );
    assert.deepEqual(referralFields(headerOf(body)), [], ref);
    for (const href of internalLinks(body))
      assert.doesNotMatch(href, /[?;](?:ref|utm_source)=/u, `${ref}: ${href}`);
  }
  // socialSite runs on the registry defaults: referral.enabled is off.
  for (const path of ['/', '/partners', '/privacy', '/leaderboard']) {
    const body = await fetchPage(socialSite, `${path}?ref=${code}`);
    assert.deepEqual(referralFields(body), [], path);
    for (const href of internalLinks(body))
      assert.doesNotMatch(href, /[?;]ref=/u, `${path}: ${href}`);
  }
});

test('item 4: every listed link target exists, and every design spec link whose target exists is listed', async () => {
  const landing = await fetchPage(site, '/');
  const ids = new Set(
    [...landing.matchAll(/\bid="([^"]+)"/gu)].map((match) => match[1]),
  );
  const exists = async (target) => {
    if (!target.startsWith('/')) return ids.has(target);
    const response = await globalThis.fetch(
      `http://127.0.0.1:${site.port}${target}`,
      { redirect: 'manual' },
    );
    await response.arrayBuffer();
    return response.status === 200;
  };
  for (const target of layoutCopy.existingNavTargets) {
    assert.equal(await exists(target), true, `${target} exists`);
  }
  for (const { target } of layoutCopy.navLinks) {
    if (await exists(target)) {
      assert.ok(
        layoutCopy.existingNavTargets.includes(target),
        `${target} exists, so its link is listed`,
      );
    }
  }
  // No link points at the inherited sections the spec renames.
  assert.doesNotMatch(landing, /href="\/?#(?:how|rewards)"/u);

  // The header, the menu and the footer render exactly the listed links.
  const listed = layoutCopy.navLinks.filter(({ target }) =>
    layoutCopy.existingNavTargets.includes(target),
  );
  const header = headerOf(landing);
  for (const { target, label } of listed) {
    const href = target.startsWith('/') ? target : `#${target}`;
    const links = header.match(
      new RegExp(`<a\\b[^>]*href="${href}"[^>]*>${label}</a>`, 'gu'),
    );
    assert.equal(links?.length, 2, `${label} in the bar and in the menu`);
  }
  for (const { target } of layoutCopy.navLinks) {
    if (layoutCopy.existingNavTargets.includes(target)) continue;
    assert.doesNotMatch(landing, new RegExp(`href="/?#${target}"`, 'u'));
  }
});

// E5-18 founder decision 2 (2026-12-29): the Fees link follows
// payout.figures. On, the header's section links carry #comparison "Fees"
// between Partners and FAQ, and the footer's first column carries it after
// "Partner program", on / and with the / prefix on another page; off, neither
// shows.
function headerNavLinks(header) {
  const bar = /<nav class="site-nav"[\s\S]*?<\/nav>/u.exec(header);
  const menu = /<nav\s+class="site-mobile-menu__links"[\s\S]*?<\/nav>/u.exec(
    header,
  );
  assert.ok(bar && menu, 'the bar and the menu carry the section links');
  return [bar[0], menu[0]].map((nav) =>
    [...nav.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/gu)].map(
      ([, href, label]) => [href, label.trim()],
    ),
  );
}

function footerFirstColumn(body) {
  const column =
    /<ul class="footer-links site-footer__column"[^>]*>([\s\S]*?)<\/ul>/u.exec(
      body,
    );
  assert.ok(column, 'the footer has a first column');
  return [
    ...column[1].matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/gu),
  ].map(([, href, label]) => [href, label.trim()]);
}

test('E5-18: payout.figures on, the Fees link stands between Partners and FAQ in the header and after Partner program in the footer', async () => {
  for (const [path, prefix] of [
    ['/', ''],
    ['/privacy', '/'],
  ]) {
    const body = await fetchPage(site, path);
    for (const links of headerNavLinks(headerOf(body))) {
      const labels = links.map(([, label]) => label);
      const fees = labels.indexOf('Fees');
      assert.ok(fees > 0, `${path}: the header carries Fees`);
      assert.deepEqual(
        links[fees],
        [`${prefix}#comparison`, 'Fees'],
        `${path}: Fees points at the comparison`,
      );
      assert.equal(labels[fees - 1], 'Partners', path);
      assert.equal(labels[fees + 1], 'FAQ', path);
    }
    const column = footerFirstColumn(body);
    const programme = column.findIndex(
      ([, label]) => label === 'Partner program',
    );
    assert.ok(programme >= 0, `${path}: the footer carries Partner program`);
    assert.deepEqual(
      column[programme + 1],
      [`${prefix}#comparison`, 'Fees'],
      `${path}: Fees follows Partner program`,
    );
  }
});

test('E5-18: payout.figures off (the default), neither the header nor the footer shows a Fees link', async () => {
  for (const path of ['/', '/privacy']) {
    const body = await fetchPage(socialSite, path);
    for (const links of headerNavLinks(headerOf(body))) {
      const labels = links.map(([, label]) => label);
      assert.ok(!labels.includes('Fees'), `${path}: no Fees in the header`);
      // The rest of the section links stay, Partners then FAQ.
      assert.equal(labels[labels.indexOf('Partners') + 1], 'FAQ', path);
    }
    assert.ok(
      !footerFirstColumn(body).some(([, label]) => label === 'Fees'),
      `${path}: no Fees in the footer`,
    );
    assert.doesNotMatch(body, /href="\/?#comparison"/u, path);
    assert.doesNotMatch(body, /\bid="comparison"/u, path);
  }
});

test('item 10: the built 404 and 500 pages carry the signed-out Sign in form with the URL line beside it and no referral field', async () => {
  for (const page of ['404', '500']) {
    const body = await readFile(
      new URL(`../dist/client/${page}.html`, import.meta.url),
      'utf8',
    );
    const header = headerOf(body);
    assertSignedOutHeader(header, page);
    assertVerifyLines(header, page);
    assert.deepEqual(referralFields(body), [], page);
  }
});

test('item 10: with auth.steam off a server-rendered page shows no Sign in form', async () => {
  for (const path of ['/', '/privacy', '/me', `/${firstRef}`]) {
    const header = headerOf(await fetchPage(pausedSite, path));
    assert.deepEqual(steamForms(header), [], path);
    assert.deepEqual(signedInLinks(header), [], path);
    // The required line stays in the header.
    assertVerifyLines(header, path);
  }
  // The flag-on site shows it on the same pages (the flag decides).
  for (const path of ['/', '/privacy', '/me']) {
    assert.equal(steamForms(headerOf(await fetchPage(site, path))).length, 2);
  }
});

const browserOrigin = () => `http://host.docker.internal:${site.port}`;

async function openPage({ width, path = '/', signedIn = false }) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await stubTurnstileScript(page);
  if (signedIn) {
    // The browser stays cookie-free: the document comes from the server with
    // the session cookie, and every asset from the same server.
    await context.route(`${browserOrigin()}/**`, async (route) => {
      const url = new URL(route.request().url());
      const response = await globalThis.fetch(
        `http://127.0.0.1:${site.port}${url.pathname}${url.search}`,
        { headers: { Cookie: sessionCookie } },
      );
      return route.fulfill({
        status: response.status,
        contentType: response.headers.get('content-type') ?? undefined,
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
  }
  await page.goto(`${browserOrigin()}${path}`);
  await page.evaluate(() => globalThis.document.fonts.ready);
  return { context, page };
}

async function openMenu(page) {
  await page
    .getByRole('banner')
    .getByRole('button', { name: layoutCopy.menuLabel, exact: true })
    .press('Enter');
  await page.locator('#site-mobile-menu').waitFor();
}

test('item 8: wherever the Steam sign-in control is visible, the URL line is visible next to it', async () => {
  for (const width of [320, 390, 768, 1023, 1024, 1440]) {
    for (const open of width < 1024 ? [false, true] : [false]) {
      const { context, page } = await openPage({ width });
      try {
        if (open) await openMenu(page);
        const where = `${width}px, menu ${open ? 'open' : 'closed'}`;
        const pairs = await page.evaluate((label) => {
          const visible = (element) => {
            const style = globalThis.getComputedStyle(element);
            const box = element.getBoundingClientRect();
            return (
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              box.width > 0 &&
              box.height > 0
            );
          };
          return [...globalThis.document.querySelectorAll('header button')]
            .filter(
              (button) =>
                button.textContent.trim() === label && visible(button),
            )
            .map((button) => {
              const group = button.closest(
                '.site-header__actions, .site-menu__account',
              );
              const line = group.querySelector('.site-verify');
              const control = button.getBoundingClientRect();
              const box = line.getBoundingClientRect();
              return {
                lineVisible: visible(line),
                gap: box.top - control.bottom,
              };
            });
        }, layoutCopy.signInLabel);
        // The bar shows it from lg; below lg the open menu does.
        assert.equal(pairs.length, width >= 1024 || open ? 1 : 0, where);
        for (const pair of pairs) {
          assert.equal(pair.lineVisible, true, where);
          assert.ok(pair.gap >= 0 && pair.gap <= 8, `${where}: ${pair.gap}`);
        }
      } finally {
        await context.close();
      }
    }
  }
});

async function activeOutsideMenu(page) {
  return page.evaluate(() => {
    const active = globalThis.document.activeElement;
    if (active === null || active === globalThis.document.body) return null;
    return active.closest('#site-mobile-menu') === null
      ? active.outerHTML.slice(0, 80)
      : null;
  });
}

test('item 11: with the menu open Tab and Shift+Tab stay in it, and Escape closes it and returns focus to the Menu button', async () => {
  for (const [path, signedIn] of [
    ['/', false],
    ['/', true],
    ['/partners/dashboard', false],
  ]) {
    const { context, page } = await openPage({ width: 390, path, signedIn });
    try {
      const where = `${path}${signedIn ? ' signed in' : ''}`;
      await openMenu(page);
      const menu = page.locator('#site-mobile-menu');
      assert.equal(
        await menu.evaluate((element) => element.matches(':modal')),
        true,
        where,
      );
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let press = 0; press < 12; press += 1) {
          await page.keyboard.press(key);
          assert.equal(
            await activeOutsideMenu(page),
            null,
            `${where}: ${key} ${press + 1}`,
          );
        }
      }
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      assert.equal(
        await page
          .getByRole('button', { name: layoutCopy.menuLabel, exact: true })
          .evaluate((element) => element === globalThis.document.activeElement),
        true,
        where,
      );

      // The close control inside the menu closes it too.
      await openMenu(page);
      await menu
        .getByRole('button', { name: layoutCopy.closeMenuLabel, exact: true })
        .click();
      await menu.waitFor({ state: 'hidden' });
    } finally {
      await context.close();
    }
  }
});

test('item 11: /partners/dashboard ships no executable script with the new shell', async () => {
  const { context, page } = await openPage({
    width: 390,
    path: '/partners/dashboard',
  });
  try {
    assert.equal(await page.locator('#site-mobile-menu').count(), 1);
    const executable = await page.locator('script').evaluateAll((scripts) =>
      scripts
        .filter((script) => {
          const type = (script.getAttribute('type') ?? '').trim();
          return (
            type === '' ||
            type === 'module' ||
            /^(?:text|application)\/(?:java|ecma)script$/iu.test(type)
          );
        })
        .map((script) => script.outerHTML.slice(0, 80)),
    );
    assert.deepEqual(executable, []);
  } finally {
    await context.close();
  }
});

async function axeShell(page) {
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(
    async (values) =>
      (
        await globalThis.axe.run(['body > header', 'body > footer'], {
          runOnly: { type: 'tag', values },
        })
      ).violations.map(({ id, nodes }) => [
        id,
        nodes.map(({ target }) => target),
      ]),
    axeTags,
  );
}

test('item 12: the shell passes axe at sm, md and lg, with the menu closed and open, signed in and signed out', async () => {
  const pages = [
    { path: '/', signedIn: true },
    { path: '/me', signedIn: true },
    { path: '/', signedIn: false },
    { path: '/privacy', signedIn: false },
  ];
  for (const { path, signedIn } of pages) {
    for (const { name, width } of breakpoints) {
      const states =
        width < 1024 ? ['closed', 'open'] : ['closed', 'opened at md'];
      for (const state of states) {
        const where = `${path} ${signedIn ? 'signed in' : 'signed out'} ${name} ${state}`;
        const { context, page } = await openPage({
          width: state === 'opened at md' ? 768 : width,
          path,
          signedIn,
        });
        try {
          // The header shows the state the page was asked for.
          assert.equal(
            await page.getByRole('banner').locator('a[href="/me"]').count(),
            signedIn ? 2 : 0,
            where,
          );
          if (state !== 'closed') await openMenu(page);
          if (state === 'opened at md') {
            // A visitor who widens the window keeps the menu open and modal.
            await page.setViewportSize({ width, height: 900 });
            assert.equal(
              await page
                .locator('#site-mobile-menu')
                .evaluate((element) => element.matches(':modal')),
              true,
              where,
            );
          }
          assert.deepEqual(await axeShell(page), [], where);
        } finally {
          await context.close();
        }
      }
    }
  }
});

function footerOf(body) {
  const footer = /<footer\b[\s\S]*?<\/footer>/u.exec(body);
  assert.ok(footer, 'the page has the shell footer');
  return footer[0];
}

// E5-17: one quiet line under the copyright line names the company that
// runs Velskins, from company.name and company.address; the organisation
// metadata carries the same as legalName and address. The registration
// number shows nowhere.
const shippedCompany = JSON.parse(
  await readFile(new URL('../config/campaign.json', import.meta.url), 'utf8'),
).company;

function companyLinesOf(body) {
  return [
    ...footerOf(body).matchAll(
      /<address class="site-footer__company"[^>]*>([\s\S]*?)<\/address>/gu,
    ),
  ].map((match) => match[1]);
}

function organisationOf(body) {
  const data = [
    ...body.matchAll(
      /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gu,
    ),
  ]
    .map((match) => JSON.parse(match[1]))
    .find((item) => item['@type'] === 'Organization');
  assert.ok(data, 'the page carries the organisation metadata');
  return data;
}

const companyPages = [
  '/',
  '/me',
  '/privacy',
  '/terms',
  '/partners',
  '/partners/apply',
  '/leaderboard',
];

test('E5-17: every page with the footer names the company and its address from the settings, in the footer and the organisation metadata, and never the registration number', async () => {
  // The rules page is served only while giveaway.visible is on (site).
  const cases = [
    [site, shippedCompany, [...companyPages, '/giveaway/rules']],
    [socialSite, fixtureCompany, companyPages],
  ];
  assert.equal(shippedCompany.name, '3NITY Digital Limited');
  assert.equal(
    shippedCompany.address,
    '28 Yee Wo Street, Causeway Bay, Hong Kong',
  );
  for (const [server, company, paths] of cases) {
    const line = `${company.name}, ${company.address}`;
    for (const path of paths) {
      const body = await fetchPage(server, path);
      const where = `${path} (${company.name})`;
      assert.deepEqual(companyLinesOf(body), [line], where);
      // Under the copyright line, in the bottom row.
      assert.match(
        footerOf(body),
        /<div class="site-footer__lines"[^>]*>\s*<p[^>]*>[^<]*<\/p>\s*<address class="site-footer__company"/u,
        where,
      );
      const organisation = organisationOf(body);
      assert.equal(organisation.legalName, company.name, where);
      assert.equal(organisation.address, company.address, where);
      assert.ok(!body.includes(company.registrationNumber), where);
    }
  }
  // The built 404 and 500 pages carry the shipped details too.
  for (const page of ['404', '500']) {
    const body = await readFile(
      new URL(`../dist/client/${page}.html`, import.meta.url),
      'utf8',
    );
    assert.deepEqual(
      companyLinesOf(body),
      [`${shippedCompany.name}, ${shippedCompany.address}`],
      page,
    );
    assert.equal(organisationOf(body).legalName, shippedCompany.name, page);
    assert.ok(!body.includes(shippedCompany.registrationNumber), page);
  }

  // Readable at every breakpoint: visible, inside the page, upright.
  for (const { name, width } of breakpoints) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    });
    try {
      const page = await context.newPage();
      await stubTurnstileScript(page);
      await page.goto(`${browserOrigin()}/privacy`);
      const company = page.getByRole('contentinfo').locator('address');
      assert.equal(await company.count(), 1, name);
      assert.equal(await company.isVisible(), true, name);
      const box = await company.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, name);
      assert.equal(
        await company.evaluate(
          (element) => globalThis.getComputedStyle(element).fontStyle,
        ),
        'normal',
        name,
      );
      assert.equal(
        await page.evaluate(
          () => globalThis.document.documentElement.scrollWidth,
        ),
        width,
        `${name}: no sideways scroll`,
      );
    } finally {
      await context.close();
    }
  }
});

test('the footer shows a self-hosted mark for each social and Trustpilot setting that is set, and only those', async () => {
  const expected = [
    [socialSettings.x, layoutCopy.socialLabels.x],
    [socialSettings.tiktok, layoutCopy.socialLabels.tiktok],
    [socialSettings.reddit, layoutCopy.socialLabels.reddit],
    [trustpilotUrl, layoutCopy.socialLabels.trustpilot],
  ];
  for (const path of ['/', '/privacy']) {
    const footer = footerOf(await fetchPage(socialSite, path));
    const nav = new RegExp(
      `<nav\\b[^>]*class="site-footer__social"[^>]*aria-label="${layoutCopy.socialNavLabel}"[^>]*>([\\s\\S]*?)</nav>`,
      'u',
    ).exec(footer);
    assert.ok(nav, `${path}: the marks row renders`);
    const links = [...nav[1].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gu)];
    assert.deepEqual(
      links.map(([, attributes]) => [
        /\bhref="([^"]*)"/u.exec(attributes)?.[1],
        /\baria-label="([^"]*)"/u.exec(attributes)?.[1],
      ]),
      expected,
      path,
    );
    for (const [, , inner] of links) {
      // An inline mark drawn in the text colour: nothing is fetched for it.
      assert.match(
        inner,
        /^\s*<svg\b[^>]*aria-hidden="true"[^>]*>\s*<path\b[^>]*fill="currentColor"[^>]*><\/path>\s*<\/svg>\s*$/u,
        path,
      );
      assert.doesNotMatch(inner, /<img\b|<use\b|\b(?:src|href)=/u, path);
    }
  }
  // Unset, the row stays out.
  assert.doesNotMatch(
    footerOf(await fetchPage(site, '/')),
    /site-footer__social/u,
  );

  for (const { name, width } of breakpoints) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    });
    try {
      const page = await context.newPage();
      await stubTurnstileScript(page);
      await page.goto(`http://host.docker.internal:${socialSite.port}/`);
      await page.evaluate(() => globalThis.document.fonts.ready);
      const row = page
        .getByRole('contentinfo')
        .getByRole('navigation', { name: layoutCopy.socialNavLabel });
      for (const [href, label] of expected) {
        const link = row.getByRole('link', { name: label, exact: true });
        assert.equal(await link.getAttribute('href'), href, `${name} ${label}`);
        assert.equal(await link.isVisible(), true, `${name} ${label}`);
      }
      assert.equal(await row.getByRole('link').count(), expected.length);
      assert.deepEqual(await axeShell(page), [], `${name} with the marks set`);
    } finally {
      await context.close();
    }
  }
});
