// E12-05: the rendered-page privacy check, re-run against the live site
// behind Cloudflare. Run from the repository root of a machine with Docker:
//
//   node infra/cloudflare/assert-live-privacy.mjs
//
// It starts the same pinned Playwright browser the local privacy gate uses,
// opens every page the live sitemaps list plus the form and token pages they
// leave out, each in a fresh browser context, and fails when any page:
// - requests a host other than the site's, except Turnstile's on a page with
//   a protected form (scripts/ci/privacy-allowlist.json);
// - requests Cloudflare Web Analytics (static.cloudflareinsights.com or
//   /cdn-cgi/rum) or any first-party /cdn-cgi/ path;
// - receives a Set-Cookie, ends with any cookie in the browser, or ends with
//   anything stored beyond the theme key and Turnstile's `cf.turnstile.u`
//   (founder decision 2026-12-11 on Turnstile's challenge path).
// The landing's signup field is typed into so Turnstile's widget runs too;
// whether Cloudflare issues and accepts that automated token is reported.
import { execFile } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import console from 'node:console';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { promisify } from 'node:util';

import { chromium } from 'playwright';

import { siteOrigin } from './config.mjs';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('../..', import.meta.url));
export { siteOrigin };
const siteHost = new URL(siteOrigin).host;
// The image test/e11-05-page-inventory.test.mjs pins.
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const protectedFormSelector =
  'form:has(.cf-turnstile), form:has([data-turnstile-container])';
export const extraPaths = Object.freeze([
  '/verify',
  '/me',
  '/dsr',
  '/unsubscribe',
  '/partners/apply',
  '/leaderboard',
  '/not-a-page',
]);

// A frame with an opaque origin (a sandboxed or about:blank frame) reports
// its origin as the string "null", which is not a URL.
export function hostOf(value) {
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

// Decides one page's findings from what the browser recorded.
//
// Founder decision 2026-12-11 (E12-05, item 5): on a protected-form page,
// Turnstile's hosts (challenges.cloudflare.com and its subdomains) and any
// storage activity inside Cloudflare's own frames (its origin, or an
// opaque-origin frame) are part of the Turnstile sanction, including the
// self-test an interactive challenge runs. What must hold is the outcome:
// no cookie is left, and nothing is left stored but `cf.turnstile.u` in
// Cloudflare's frames and the theme key on the site's own origin. The
// site's own code may touch only the theme key.
export function pageFindings(
  {
    requests,
    setCookies,
    cookies,
    storage,
    persisted = [],
    protectedForms,
    html,
  },
  { turnstileHost, turnstileKey, themeKey },
) {
  const isTurnstile = (host) =>
    host === turnstileHost || (host ?? '').endsWith(`.${turnstileHost}`);
  const findings = [];
  for (const url of requests) {
    const parsed = new URL(url);
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') continue;
    if (
      parsed.hostname === 'static.cloudflareinsights.com' ||
      parsed.pathname.startsWith('/cdn-cgi/rum')
    )
      findings.push(`Web Analytics request ${parsed.origin}${parsed.pathname}`);
    else if (parsed.host === siteHost) {
      if (parsed.pathname.startsWith('/cdn-cgi/'))
        findings.push(`first-party Cloudflare path ${parsed.pathname}`);
    } else if (!(isTurnstile(parsed.hostname) && protectedForms > 0))
      findings.push(`off-origin request to ${parsed.hostname}`);
  }
  for (const header of setCookies)
    findings.push(`Set-Cookie ${header.split('=')[0]}`);
  for (const cookie of cookies)
    findings.push(`cookie ${cookie.name} on ${cookie.domain}`);
  for (const entry of storage) {
    const allowed =
      entry.origin === siteOrigin
        ? entry.key === themeKey
        : protectedForms > 0 &&
          (entry.origin === 'null' || isTurnstile(hostOf(entry.origin)));
    if (!allowed)
      findings.push(
        `storage ${entry.method} ${entry.key ?? '(all keys)'} on ${entry.origin}`,
      );
  }
  for (const entry of persisted) {
    const allowed =
      (entry.origin === siteOrigin && entry.key === themeKey) ||
      (protectedForms > 0 &&
        isTurnstile(hostOf(entry.origin)) &&
        entry.key === turnstileKey);
    if (!allowed)
      findings.push(
        `left stored ${entry.area} ${entry.key} on ${entry.origin}`,
      );
  }
  for (const marker of ['cloudflareinsights', 'data-cf-beacon', '/cdn-cgi/'])
    if (html.includes(marker)) findings.push(`HTML contains ${marker}`);
  return findings;
}

async function startBrowser() {
  // node_modules may be a link into another checkout (a worktree); mount
  // its real directory so the container can run Playwright from it.
  const modules = await realpath(`${root}node_modules`);
  const { stdout } = await executeFile(
    'docker',
    [
      'run',
      '--detach',
      '--rm',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      `${root}:/work:ro`,
      '--volume',
      `${modules}:/work/node_modules:ro`,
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
    { timeout: 300_000 },
  );
  const container = stdout.trim();
  const stop = () =>
    executeFile('docker', ['rm', '--force', container]).catch(() => {});
  try {
    const { stdout: port } = await executeFile('docker', [
      'port',
      container,
      '3000/tcp',
    ]);
    const endpoint = `ws://${port.trim().split('\n')[0]}/`;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      try {
        return { browser: await chromium.connect(endpoint), stop };
      } catch {
        await setTimeout(1000);
      }
    }
    throw new Error('the Playwright browser did not start');
  } catch (error) {
    await stop();
    throw error;
  }
}

async function sitemapPaths() {
  const read = async (path) =>
    (await globalThis.fetch(new URL(path, siteOrigin))).text();
  const locations = (xml) =>
    [...xml.matchAll(/<loc>([^<]+)<\/loc>/gu)].map(
      (match) => new URL(match[1]).pathname,
    );
  const pages = [];
  for (const child of locations(await read('/sitemap.xml')))
    pages.push(...locations(await read(child)));
  return pages;
}

async function crawl(browser, path, policy) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const requests = [];
  const setCookies = [];
  const storage = [];
  try {
    await page.exposeBinding('__reportStorage', (_source, entry) => {
      storage.push(entry);
    });
    await page.addInitScript(() => {
      const report = (entry) =>
        void globalThis.__reportStorage({
          ...entry,
          origin: globalThis.location.origin,
        });
      const cookie = Object.getOwnPropertyDescriptor(
        globalThis.Document.prototype,
        'cookie',
      );
      Object.defineProperty(globalThis.Document.prototype, 'cookie', {
        configurable: true,
        get() {
          report({ method: 'cookie.get', key: null });
          return cookie.get.call(this);
        },
        set(value) {
          report({ method: 'cookie.set', key: String(value).split('=')[0] });
          cookie.set.call(this, value);
        },
      });
      for (const method of [
        'getItem',
        'setItem',
        'removeItem',
        'clear',
        'key',
      ]) {
        const original = globalThis.Storage.prototype[method];
        globalThis.Storage.prototype[method] = function (...args) {
          report({ method, key: args[0] ?? null });
          return original.apply(this, args);
        };
      }
    });
    page.on('request', (request) => requests.push(request.url()));
    page.on('response', async (response) => {
      const header = await response.headerValue('set-cookie').catch(() => null);
      if (header) setCookies.push(header);
    });
    const response = await page.goto(new URL(path, siteOrigin).toString(), {
      waitUntil: 'load',
      timeout: 60_000,
    });
    // A page whose Turnstile widget mounts on load keeps talking to
    // Cloudflare while it decides about an automated browser, so the
    // network never goes idle there; wait for idle up to a bound instead.
    await page
      .waitForLoadState('networkidle', { timeout: 15_000 })
      .catch(() => {});
    const html = (await response?.text()) ?? '';
    const protectedForms = await page.locator(protectedFormSelector).count();
    let turnstileToken = null;
    let turnstileVerification = null;
    if (path === '/' && protectedForms > 0) {
      // Start the hero form's Turnstile widget, as a visitor typing does.
      await page.locator('#signup-email').fill('privacy-probe@example.test');
      await page
        .waitForFunction(
          () =>
            (globalThis.document.querySelector(
              '#join input[name="turnstile_token"]',
            )?.value ?? '') !== '',
          undefined,
          { timeout: 30_000 },
        )
        .then(() => {
          turnstileToken = 'issued';
        })
        .catch(() => {
          turnstileToken = 'not issued within 30 s';
        });
      await page.waitForTimeout(3000);
      if (turnstileToken === 'issued') {
        // Prove the production secret verifies a real widget token: submit
        // it with an address that is not one. Turnstile runs first, so a
        // verified token reaches validation and is refused there, and no
        // subscriber row is ever written.
        turnstileVerification = await page.evaluate(async () => {
          const token = globalThis.document.querySelector(
            '#join input[name="turnstile_token"]',
          ).value;
          const response = await globalThis.fetch('/api/signup', {
            method: 'POST',
            body: new globalThis.URLSearchParams({
              email: 'not-an-email-address',
              turnstile_token: token,
            }),
          });
          const body = await response.json().catch(() => ({}));
          return `${response.status} ${body.error?.code ?? body.status}`;
        });
      }
    }
    const cookies = await context.cookies();
    // What each frame has left in its (partitioned) storage at the end of
    // the visit. An opaque-origin frame has no storage and throws.
    const persisted = [];
    for (const frame of page.frames()) {
      const left = await frame
        .evaluate(() => ({
          origin: globalThis.location.origin,
          local: Object.keys(globalThis.localStorage),
          session: Object.keys(globalThis.sessionStorage),
        }))
        .catch(() => null);
      if (left === null) continue;
      for (const area of ['local', 'session'])
        for (const key of left[area])
          persisted.push({ origin: left.origin, area, key });
    }
    const findings = pageFindings(
      {
        requests,
        setCookies,
        cookies,
        storage,
        persisted,
        protectedForms,
        html,
      },
      policy,
    );
    const hosts = [...new Set(requests.map((url) => hostOf(url) ?? url))];
    return {
      path,
      status: response?.status(),
      protectedForms,
      hosts,
      turnstileToken,
      turnstileVerification,
      findings,
    };
  } finally {
    await context.close();
  }
}

async function main() {
  const allowlist = JSON.parse(
    await readFile(
      new URL('../../scripts/ci/privacy-allowlist.json', import.meta.url),
      'utf8',
    ),
  );
  const turnstile = allowlist.thirdPartyRequests.find(
    (entry) => entry.host === 'challenges.cloudflare.com',
  );
  const policy = {
    turnstileHost: turnstile.host,
    turnstileKey: turnstile.disclosureContract.processorStorage.key,
    themeKey: allowlist.themePreference.storageKey,
  };
  // Paths given on the command line are opened alone, to re-check a few.
  const requested = process.argv.slice(2);
  const paths =
    requested.length > 0
      ? requested
      : [...new Set([...(await sitemapPaths()), ...extraPaths])];
  console.log(`${paths.length} pages to open on ${siteOrigin}`);
  const { browser, stop } = await startBrowser();
  const results = [];
  try {
    const queue = [...paths];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (
          let path = queue.shift();
          path !== undefined;
          path = queue.shift()
        ) {
          const result = await crawl(browser, path, policy).catch((error) => ({
            path,
            findings: [`could not open: ${error.message.split('\n')[0]}`],
          }));
          results.push(result);
          if (result.findings.length > 0)
            console.log(`FAIL  ${path}: ${result.findings.join('; ')}`);
        }
      }),
    );
  } finally {
    await browser.close().catch(() => {});
    await stop();
  }
  const failed = results.filter((result) => result.findings.length > 0);
  const offOrigin = [
    ...new Set(results.flatMap((result) => result.hosts ?? [])),
  ].sort();
  const landing = results.find((result) => result.path === '/');
  console.log(
    JSON.stringify(
      {
        pages: results.length,
        statuses: results.reduce((counts, result) => {
          counts[result.status ?? 'error'] =
            (counts[result.status ?? 'error'] ?? 0) + 1;
          return counts;
        }, {}),
        hostsRequested: offOrigin,
        notOk: results
          .filter((result) => result.status !== 200)
          .map((result) => `${result.path} ${result.status ?? 'error'}`),
        pagesWithProtectedForms: results.filter(
          (result) => result.protectedForms > 0,
        ).length,
        landingTurnstileToken: landing?.turnstileToken ?? null,
        landingTurnstileVerification: landing?.turnstileVerification ?? null,
        failedPages: failed.length,
      },
      null,
      2,
    ),
  );
  // The Turnstile outcome is reported, not required. Cloudflare may refuse
  // or withhold a token for an automated browser, which is its bot defence
  // working; server-side verification of a real token is proved by a human
  // signup (docs/testing/e12-05-cloudflare.md).
  return failed.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
