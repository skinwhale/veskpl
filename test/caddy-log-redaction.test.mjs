import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';

// E10-08 (founder decision D-234): no production Caddy log line carries a
// query string, a full client address, or the Cf-Connecting-Ip or
// X-Forwarded-For value, on any path, including when the upstream fails.
//
// The test runs the pinned image with the production Caddyfile. The container
// has no network (`--network none`), so `app` and `umami` never resolve: the
// upstream is dead and every proxied request ends in a 502 that
// `http.log.error` logs together with the request. A Cloudflare address on
// the container's own loopback lets the requests, sent from inside the
// container to that address, pass the Cloudflare-only check, so the trusted
// proxy headers are read exactly as in production. Nothing changes on the
// host's network.

const executeFile = promisify(execFile);
const image = 'caddy:2.11.4-alpine';
const caddyfileUrl = new URL('../infra/compose/Caddyfile', import.meta.url);
const siteHost = 'redaction.test';
// Inside 173.245.48.0/20, the first Cloudflare range in the Caddyfile.
const edgeAddress = '173.245.48.1';
// TEST-NET-3 (RFC 5737): a synthetic visitor address.
const clientAddress = '203.0.113.77';
const clientPrefix = '203.0.113.';
// The token pages (plan E10-08 Security), the proxied landing and the
// analytics collector: every handler that reaches an upstream.
const proxiedPaths = [
  '/verify',
  '/dsr',
  '/unsubscribe',
  '/giveaway/award',
  '/partners/signup',
  '/',
  '/analytics/api/send',
];

let directory;
let certificate;
let privateKey;
const started = [];

async function docker(args) {
  return (await executeFile('docker', args, { maxBuffer: 16 * 1024 * 1024 }))
    .stdout;
}

before(async () => {
  await removeOrphanedContainers();
  directory = await mkdtemp(join(tmpdir(), 'caddy-log-redaction-'));
  certificate = join(directory, 'origin-cert.pem');
  privateKey = join(directory, 'origin-key.pem');
  await executeFile('openssl', [
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:prime256v1',
    '-nodes',
    '-days',
    '1',
    '-subj',
    `/CN=${siteHost}`,
    '-addext',
    `subjectAltName=DNS:${siteHost}`,
    '-keyout',
    privateKey,
    '-out',
    certificate,
  ]);
  // The container's user reads the bind-mounted throwaway key.
  await chmod(privateKey, 0o644);
});

after(async () => {
  for (const id of started) {
    await docker(['rm', '--force', id]).catch((error) => {
      if (!/No such container/u.test(String(error.stderr))) throw error;
    });
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

function markers() {
  const marker = (name) => `${name}${randomBytes(12).toString('hex')}`;
  return {
    value: marker('qvalue'),
    key: marker('qkey'),
    referer: marker('qreferer'),
  };
}

async function startCaddy(caddyfile) {
  const id = (
    await docker([
      'run',
      '--detach',
      '--network',
      'none',
      '--cap-add',
      'NET_ADMIN',
      '--add-host',
      `${siteHost}:${edgeAddress}`,
      '--env',
      `SITE_HOST=${siteHost}`,
      '--volume',
      `${caddyfile}:/etc/caddy/Caddyfile:ro`,
      '--volume',
      `${certificate}:/run/secrets/caddy_origin_cert:ro`,
      '--volume',
      `${privateKey}:/run/secrets/caddy_origin_key:ro`,
      ...containerOwnerArguments(),
      image,
    ])
  ).trim();
  started.push(id);
  for (let attempt = 0; ; attempt += 1) {
    try {
      await docker([
        'exec',
        id,
        'wget',
        '-q',
        '-O',
        '/dev/null',
        'http://127.0.0.1:2019/config/',
      ]);
      break;
    } catch (error) {
      if (attempt >= 100) {
        throw new Error(`Caddy did not start: ${await docker(['logs', id])}`, {
          cause: error,
        });
      }
      await delay(100);
    }
  }
  await docker([
    'exec',
    id,
    'ip',
    'addr',
    'add',
    `${edgeAddress}/32`,
    'dev',
    'lo',
  ]);
  return id;
}

// One request from the edge address; returns every status Caddy answered,
// redirects included (busybox wget follows them and cannot be told not to).
async function request(id, url, { referer }) {
  const result = await executeFile('docker', [
    'exec',
    id,
    'wget',
    '-S',
    '-O',
    '/dev/null',
    '--no-check-certificate',
    '--header',
    `Cf-Connecting-Ip: ${clientAddress}`,
    '--header',
    `X-Forwarded-For: ${clientAddress}`,
    '--header',
    `Referer: ${referer}`,
    url,
  ]).catch((error) => error);
  const statuses = [
    ...String(result.stderr).matchAll(/^\s+HTTP\/1\.1 (\d{3})/gmu),
  ].map(([, status]) => Number(status));
  assert.ok(statuses.length > 0, `no response from ${url}: ${result.stderr}`);
  return statuses;
}

async function logs(id) {
  const { stdout, stderr } = await executeFile('docker', ['logs', id], {
    maxBuffer: 16 * 1024 * 1024,
  });
  return `${stdout}${stderr}`;
}

function entries(text) {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

// The first failure takes the only upstream out (`max_fails 1`), so later
// requests answer 503 instead of 502; both are logged with the request.
const upstreamFailed = (status) => status === 502 || status === 503;

function proxyFailures(text) {
  return entries(text).filter(
    (entry) =>
      entry.logger === 'http.log.error' && upstreamFailed(entry.status),
  );
}

// Sends every proxied path over HTTPS, and over HTTP to the redirect block
// (which sends it on to HTTPS), with the markers, then waits until Caddy has
// logged every proxy failure: two per path.
async function exercise(caddyfile) {
  const id = await startCaddy(caddyfile);
  const marks = markers();
  const query = `?t=${marks.value}&${marks.key}=1`;
  const referer = `https://${siteHost}/verify?t=${marks.referer}`;
  const statuses = await Promise.all(
    proxiedPaths.flatMap((path) => [
      request(id, `https://${siteHost}${path}${query}`, { referer }),
      request(id, `http://${siteHost}${path}${query}`, { referer }),
    ]),
  );
  assert.deepEqual(
    statuses.map((answers) =>
      answers.map((status) => (upstreamFailed(status) ? 'failed' : status)),
    ),
    proxiedPaths.flatMap(() => [['failed'], [301, 'failed']]),
    'every request reached the dead upstream, the HTTP ones through the redirect',
  );
  let text = await logs(id);
  for (let attempt = 0; proxyFailures(text).length < 2 * proxiedPaths.length;) {
    attempt += 1;
    assert.ok(attempt < 100, `Caddy did not log every proxy failure:\n${text}`);
    await delay(100);
    text = await logs(id);
  }
  return { text, marks };
}

function secretsIn(text, marks) {
  return [
    marks.value,
    marks.key,
    marks.referer,
    clientAddress,
    clientPrefix,
    edgeAddress,
  ].filter((secret) => text.includes(secret));
}

test('Caddy logs no query string, client address or forwarding header on any path when the upstream fails', async () => {
  const { text, marks } = await exercise(fileURLToPath(caddyfileUrl));
  const failures = proxyFailures(text);
  assert.deepEqual(
    failures.map(({ request }) => request.uri).sort(),
    [...proxiedPaths, ...proxiedPaths].sort(),
    'each failure keeps the path, without its query',
  );
  for (const { request } of failures) {
    assert.deepEqual(
      Object.keys(request).filter((key) =>
        ['remote_ip', 'remote_port', 'client_ip', 'headers'].includes(key),
      ),
      [],
    );
  }
  assert.deepEqual(secretsIn(text, marks), [], text);
});

// A bare site-level `log` (an access log with no options) writes through the
// filtered default logger. Its lines carry response headers, and the
// HTTP-to-HTTPS redirect's Location repeats the query, so the filter drops
// them too (threat model §3).
test('a bare site-level access log writes through the same redaction', async () => {
  const production = await readFile(caddyfileUrl, 'utf8');
  const withAccessLog = production.replace(
    /^(https?:\/\/\{\$SITE_HOST\} \{\n)/gmu,
    '$1\tlog\n',
  );
  assert.equal(
    withAccessLog.split('\tlog\n').length,
    3,
    'both site blocks gained an access log',
  );
  const path = join(directory, 'Caddyfile.access-log');
  await writeFile(path, withAccessLog);
  const { text, marks } = await exercise(path);
  const accessEntries = entries(text).filter(
    (entry) => entry.logger === 'http.log.access',
  );
  assert.ok(
    accessEntries.some((entry) => entry.status === 301),
    `the redirect was access-logged:\n${text}`,
  );
  for (const entry of accessEntries) {
    assert.equal(entry.resp_headers, undefined);
  }
  assert.deepEqual(secretsIn(text, marks), [], text);
});

// AGENTS.md §6: the same run without the redaction finds every marker, so the
// test above fails when the redaction is taken out of the Caddyfile.
test('without the redaction block the same run finds the markers and the address', async () => {
  const production = await readFile(caddyfileUrl, 'utf8');
  const unredacted = production.replace(
    /^\tlog default \{\n[\s\S]*?^\t\}\n/mu,
    '',
  );
  assert.notEqual(unredacted, production, 'the Caddyfile holds the log block');
  const path = join(directory, 'Caddyfile.unredacted');
  await writeFile(path, unredacted);
  const { text, marks } = await exercise(path);
  assert.deepEqual(secretsIn(text, marks), [
    marks.value,
    marks.key,
    marks.referer,
    clientAddress,
    clientPrefix,
    edgeAddress,
  ]);
});
