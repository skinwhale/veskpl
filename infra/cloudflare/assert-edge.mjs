// E12-05: the outside-in checks of the site behind Cloudflare. Run from a
// machine that is not the host:
//
//   ORIGIN_IPV4=… ORIGIN_IPV6=… node infra/cloudflare/assert-edge.mjs
//   node infra/cloudflare/assert-edge.mjs watch <private|public> [path]
//
// The first form runs every check and exits 1 on any failure. The origin
// addresses come from the environment and never appear in the output.
// `watch` polls a page once a second and prints how long the edge took to
// serve the expected Cache-Control, for the flag-generation check.
import { randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import { request } from 'node:https';
import console from 'node:console';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath, URL, URLSearchParams } from 'node:url';

import { siteOrigin, wwwName } from './config.mjs';

export { siteOrigin };
const site = new URL(siteOrigin);
export const cacheableControl = 'public, max-age=0, s-maxage=10';
export const privateControl = 'private, no-store';
const userAgent = 'velskins-e12-05-edge-check';
// Cloudflare injects its Web Analytics beacon only into responses to
// requests that ask for HTML, so every check asks as a browser does. Found
// on 2026-12-11, when a request with `Accept: */*` came back clean while a
// browser's received the beacon.
export const browserHeaders = Object.freeze({
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'user-agent': `Mozilla/5.0 (compatible; ${userAgent})`,
});

// The documented header contract per checked page (docs/api/README.md,
// threat model): the token pages send no referrer, and Cloudflare must pass
// the origin's headers through unchanged.
export const referrerFreePaths = Object.freeze(['/unsubscribe', '/dsr']);

// Cloudflare's own markers in HTML, any one of which means the zone injected
// something into the origin's page.
export const injectionMarkers = Object.freeze([
  'cloudflareinsights',
  'data-cf-beacon',
  '/cdn-cgi/',
  'email-decode',
  'rocket-loader',
]);

export function classifyDirectAttempt(outcome) {
  // The host firewall drops a non-Cloudflare peer: the attempt times out or
  // is refused. A completed connection means the origin is reachable.
  return (
    outcome === 'timeout' || outcome === 'refused' || outcome === 'unreachable'
  );
}

export function tcpAttempt(host, port, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (outcome) => {
      socket.destroy();
      resolve(outcome);
    };
    socket.setTimeout(timeoutMs, () => done('timeout'));
    socket.once('connect', () => done('connected'));
    socket.once('error', (error) => {
      if (error.code === 'ECONNREFUSED') done('refused');
      else if (
        ['ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL'].includes(error.code)
      )
        done('unreachable');
      else done(`error ${error.code}`);
    });
  });
}

// One HTTPS request straight to an address, presenting the site's name.
function directHttps(address, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const req = request(
      {
        host: address,
        port: 443,
        servername: site.hostname,
        headers: { host: site.host, ...browserHeaders },
        rejectUnauthorized: false,
        timeout: timeoutMs,
      },
      (response) => {
        response.resume();
        resolve(`HTTP ${response.statusCode}`);
      },
    );
    req.once('timeout', () => {
      req.destroy();
      resolve('timeout');
    });
    req.once('error', (error) => resolve(`error ${error.code}`));
    req.end();
  });
}

async function get(path, init = {}) {
  const response = await globalThis.fetch(new URL(path, siteOrigin), {
    redirect: 'manual',
    ...init,
    headers: { ...browserHeaders, ...init.headers },
  });
  const body = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    cache: response.headers.get('cf-cache-status'),
    control: response.headers.get('cache-control'),
    body,
  };
}

const results = [];
function check(name, passed, detail) {
  results.push({ name, passed, detail });
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`,
  );
}

// A fresh cache key (an unused query parameter) gives a deterministic
// MISS-then-HIT; the origin keys its own decision on `ref` alone.
async function assertCachedTwice(label, path) {
  const probe = `${path}${path.includes('?') ? '&' : '?'}e12_05_probe=${randomBytes(6).toString('hex')}`;
  const first = await get(probe);
  const second = await get(probe);
  check(
    `${label}: 200, ${cacheableControl}, then a Cloudflare HIT`,
    first.status === 200 &&
      first.control === cacheableControl &&
      first.cache === 'MISS' &&
      second.cache === 'HIT',
    `${first.status} ${first.control} ${first.cache} → ${second.cache}`,
  );
  return first;
}

async function assertNeverCached(label, path) {
  const first = await get(path);
  const second = await get(path);
  check(
    `${label}: ${privateControl}, never a HIT`,
    first.control === privateControl &&
      second.control === privateControl &&
      first.cache !== 'HIT' &&
      second.cache !== 'HIT',
    `${first.status} ${first.control} ${first.cache} → ${second.cache}`,
  );
}

async function pathsFromSitemaps() {
  const index = await get('/sitemap.xml');
  const childMaps = [...index.body.matchAll(/<loc>([^<]+)<\/loc>/gu)].map(
    (match) => new URL(match[1]).pathname,
  );
  const pages = [];
  for (const child of childMaps) {
    const map = await get(child);
    for (const match of map.body.matchAll(/<loc>([^<]+)<\/loc>/gu))
      pages.push(new URL(match[1]).pathname);
  }
  return pages;
}

// One route of each price page kind (E11.6-10 to E11.6-13).
export function pricePageKinds(paths) {
  const english = paths.filter((path) =>
    /^\/(?:prices|price-index)(?:\/|$)/u.test(path),
  );
  const pick = (pattern) => english.find((path) => pattern.test(path));
  return {
    'prices hub': pick(/^\/prices\/?$/u),
    'service hub': pick(/^\/prices\/(?!countries\/)[^/]+\/?$/u),
    'country hub': pick(/^\/prices\/countries\/[^/]+\/?$/u),
    'service × country page': pick(
      /^\/prices\/(?!countries\/)[^/]+\/[^/]+\/?$/u,
    ),
    'price index': pick(/^\/price-index\/?$/u),
    'price index month': pick(/^\/price-index\/[^/]+\/?$/u),
  };
}

async function runChecks() {
  // 1. The origin is not reachable except through Cloudflare.
  const addresses = [
    ['IPv4', process.env.ORIGIN_IPV4],
    ['IPv6', process.env.ORIGIN_IPV6],
  ];
  for (const [family, address] of addresses) {
    if (!address) {
      check(
        `direct ${family}: address supplied`,
        false,
        `set ORIGIN_${family.toUpperCase()}`,
      );
      continue;
    }
    for (const port of [443, 80]) {
      const outcome = await tcpAttempt(address, port);
      check(
        `direct ${family} origin port ${port}: no connection`,
        classifyDirectAttempt(outcome),
        outcome,
      );
    }
    const https = await directHttps(address);
    check(
      `direct ${family} origin HTTPS with the site's name: no answer`,
      !https.startsWith('HTTP'),
      https,
    );
  }

  // 2. TLS, redirects and the edge.
  const landing = await get('/');
  check(
    '/ through Cloudflare: 200 from cloudflare with a release',
    landing.status === 200 &&
      landing.headers.get('server') === 'cloudflare' &&
      /^[0-9a-f]{40}$/u.test(landing.headers.get('x-velskins-release') ?? ''),
    `${landing.status} server=${landing.headers.get('server')}`,
  );
  const redirectPath = '/prices?x=1';
  const destination = new URL(redirectPath, site).href;
  const plain = await globalThis.fetch(`http://${site.host}${redirectPath}`, {
    redirect: 'manual',
    headers: browserHeaders,
  });
  check(
    'http:// redirects to https:// with path and query',
    [301, 308].includes(plain.status) &&
      plain.headers.get('location') === destination,
    `${plain.status} ${plain.headers.get('location')}`,
  );
  const www = await globalThis.fetch(`https://${wwwName}${redirectPath}`, {
    redirect: 'manual',
    headers: browserHeaders,
  });
  check(
    'www redirects 301 to the apex with path and query',
    www.status === 301 && www.headers.get('location') === destination,
    `${www.status} ${www.headers.get('location')}`,
  );
  const wwwPlain = await globalThis.fetch(`http://${wwwName}/`, {
    redirect: 'manual',
    headers: browserHeaders,
  });
  check(
    'http://www redirects toward https',
    [301, 308].includes(wwwPlain.status) &&
      (wwwPlain.headers.get('location') ?? '').startsWith('https://'),
    `${wwwPlain.status} ${wwwPlain.headers.get('location')}`,
  );

  // No mixed content: no http:// subresource in the landing's markup.
  const insecure = [
    ...landing.body.matchAll(
      /\b(?:src|href|action|srcset)=["']http:\/\/[^"']*/gu,
    ),
  ].map((match) => match[0]);
  check(
    '/ has no http:// subresource or form action',
    insecure.length === 0,
    insecure.slice(0, 3).join(' '),
  );
  const injected = injectionMarkers.filter((marker) =>
    landing.body.includes(marker),
  );
  check(
    '/ carries nothing Cloudflare injected (Web Analytics beacon, /cdn-cgi/)',
    injected.length === 0,
    injected.join(', '),
  );
  check(
    '/ sets no cookie',
    landing.headers.get('set-cookie') === null,
    landing.headers.get('set-cookie') ?? '',
  );

  // 3. The landing-cache contract.
  await assertCachedTwice('/ (ref-less, default flags)', '/');
  const spoofed = `/?e12_05_probe=${randomBytes(6).toString('hex')}`;
  await get(spoofed, {
    headers: { 'accept-language': 'de-DE', 'cf-ipcountry': 'DE' },
  });
  const otherVisitor = await get(spoofed, {
    headers: { 'accept-language': 'en-US', 'cf-ipcountry': 'US' },
  });
  check(
    'the cache key ignores visitor country and language headers',
    otherVisitor.cache === 'HIT',
    otherVisitor.cache,
  );
  await assertNeverCached(
    '/?ref=',
    `/?ref=e1205probe${randomBytes(3).toString('hex')}`,
  );
  const generation = landing.headers.get('x-velskins-flag-generation');
  check(
    '/ names its flag generation and varies on it at the origin',
    /^[0-9a-f]{16}$/u.test(generation ?? '') &&
      // Cloudflare appends Accept-Encoding when it compresses; the origin's
      // own value must survive alongside it.
      (landing.headers.get('vary') ?? '')
        .split(',')
        .map((value) => value.trim())
        .includes('X-Velskins-Flag-Generation'),
    `${generation} vary=${landing.headers.get('vary')}`,
  );

  // 4. The same contract on one route of each price page kind.
  const kinds = pricePageKinds(await pathsFromSitemaps());
  for (const [kind, path] of Object.entries(kinds)) {
    if (!path) {
      check(`${kind}: found in the sitemaps`, false, 'none listed');
      continue;
    }
    await assertCachedTwice(`${kind} ${path}`, path);
    await assertNeverCached(`${kind} ${path}?ref=`, `${path}?ref=e1205probe`);
  }

  // 5. Static assets.
  const stylesheet = landing.body.match(/\/_astro\/[^"']+\.css/u)?.[0];
  if (stylesheet) {
    await get(stylesheet);
    const asset = await get(stylesheet);
    check(
      `hashed asset ${stylesheet}: immutable, a Cloudflare HIT`,
      asset.cache === 'HIT' &&
        asset.control === 'public, max-age=31536000, immutable',
      `${asset.cache} ${asset.control}`,
    );
  } else {
    check('the landing links a hashed stylesheet', false, 'none found');
  }
  const image = landing.body.match(/\/images\/providers\/[^"']+\.svg/u)?.[0];
  if (image) {
    await get(image);
    const asset = await get(image);
    check(
      `public file ${image}: the origin's max-age=0 reaches the browser unchanged`,
      asset.status === 200 && asset.control === 'public, max-age=0',
      `${asset.cache} ${asset.control}`,
    );
  }

  // 6. Documented page headers survive the proxy.
  for (const path of referrerFreePaths) {
    const page = await get(path);
    check(
      `${path}: Referrer-Policy no-referrer, never cached`,
      page.headers.get('referrer-policy') === 'no-referrer' &&
        page.cache !== 'HIT',
      `${page.status} ${page.headers.get('referrer-policy')} ${page.cache}`,
    );
  }

  // 7. Turnstile fails closed with the production secret: a forged token
  // and a missing token are both refused before any other work.
  for (const [label, token] of [
    ['a forged token', 'e12-05-forged-token'],
    ['no token', ''],
  ]) {
    const form = new URLSearchParams({
      email: 'delivered@resend.dev',
      turnstile_token: token,
    });
    const response = await globalThis.fetch(
      new URL('/api/signup', siteOrigin),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: siteOrigin,
          'user-agent': userAgent,
        },
        body: form,
      },
    );
    const body = await response.text();
    check(
      `signup with ${label} is refused as challenge_failed`,
      response.status >= 400 && body.includes('challenge_failed'),
      `${response.status} ${body.slice(0, 120)}`,
    );
  }

  const failed = results.filter((result) => !result.passed);
  console.log(
    `\n${results.length - failed.length}/${results.length} checks passed`,
  );
  return failed.length === 0 ? 0 : 1;
}

async function watch(expected, path = '/') {
  const want = expected === 'private' ? privateControl : cacheableControl;
  const started = process.hrtime.bigint();
  for (let second = 0; second < 120; second += 1) {
    const page = await get(path);
    const elapsed = Number(process.hrtime.bigint() - started) / 1e9;
    if (
      page.control === want &&
      (expected === 'private' || page.cache === 'HIT')
    ) {
      console.log(
        `${path} served ${want}${expected === 'public' ? ' as a HIT' : ''} after ${elapsed.toFixed(1)} s (generation ${page.headers.get('x-velskins-flag-generation')}, ${page.cache})`,
      );
      return 0;
    }
    await setTimeout(1000);
  }
  console.log(`${path} did not serve ${want} within 120 s`);
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  (command === 'watch' ? watch(...rest) : runChecks()).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
