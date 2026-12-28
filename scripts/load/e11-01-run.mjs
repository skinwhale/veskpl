import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { Agent, request as httpRequest } from 'node:http';
import { writeFile } from 'node:fs/promises';
import { clearInterval, setInterval, setTimeout } from 'node:timers';
import { promisify } from 'node:util';
import pg from 'pg';

import { generateTotp } from '../../src/server/admin-auth/totp.ts';
import { steamCallback } from '../chaos/steam-stub.mjs';
import { checkLoadTarget } from './target.mjs';
import { signupAdmission } from '../../src/server/ratelimit/admission.ts';
import { referralCodeAlphabet } from '../../src/server/referral/config.ts';
import {
  hostileIdentity,
  phaseCount,
  readProfile,
  referralCodeFor,
  retryAfterMatchesWindow,
  signupIdentity,
} from './profile.mjs';

const exec = promisify(execFile);
const wait = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));
const monotonicMs = () => Number(process.hrtime.bigint()) / 1_000_000;
const profilePath =
  process.argv[2] ?? new URL('./e11-01-profile.json', import.meta.url);
const resultPath = process.argv[3];
const profile = await readProfile(profilePath);
const baseUrl = process.env.LOAD_BASE_URL;
const requestOrigin = process.env.LOAD_REQUEST_ORIGIN;
const databaseUrl = process.env.LOAD_DATABASE_URL;
const appContainer = process.env.LOAD_APP_CONTAINER;
const postgresContainer = process.env.LOAD_POSTGRES_CONTAINER;
const umamiContainer = process.env.LOAD_UMAMI_CONTAINER;
const adminCredential = process.env.LOAD_ADMIN_CREDENTIAL;
const adminTotpSecret = process.env.LOAD_ADMIN_TOTP_SECRET;
if (
  !baseUrl ||
  !requestOrigin ||
  !databaseUrl ||
  !appContainer ||
  !postgresContainer ||
  !umamiContainer ||
  !adminCredential ||
  !adminTotpSecret
) {
  throw new Error(
    'Set LOAD_BASE_URL, LOAD_REQUEST_ORIGIN, LOAD_DATABASE_URL, all three LOAD_*_CONTAINER values, and the disposable LOAD_ADMIN_* credentials.',
  );
}
checkLoadTarget(baseUrl, requestOrigin);

const runId = randomBytes(4).toString('hex');
const database = new pg.Client({ connectionString: databaseUrl });
await database.connect();
const httpAgent = new Agent({ keepAlive: true, maxSockets: 512 });
const stage = (name) =>
  process.stderr.write(`E10-04 ${name} ${new Date().toISOString()}\n`);
const requestHost = new URL(requestOrigin).host;
// The fixture account block is separate from the chaos accounts and CSV rows.
const steamAccountBase =
  76561199000000000n + (BigInt(`0x${runId}`) % 20_000n) * 32_768n;
let nextAccount = steamAccountBase;
const steamIdsByEmail = new Map();
const waitingRoom = { turnedAway: 0 };
const signIn = { started: 0, completed: 0, failures: {} };
const signupRateLimitWindowMs = 15 * 60 * 1_000;

function newSummary() {
  return {
    count: 0,
    statuses: {},
    latenciesMs: [],
    invalidWait: 0,
    waitObservations: [],
    wrongSnapshot: 0,
    wrongPage: 0,
    transportErrors: 0,
  };
}

function observe(summary, status, latency, expectedSnapshot, responseBody) {
  summary.count += 1;
  summary.statuses[status] = (summary.statuses[status] ?? 0) + 1;
  summary.latenciesMs.push(latency);
  if (
    expectedSnapshot !== undefined &&
    (status !== 200 ||
      responseBody?.snapshot_id !== expectedSnapshot ||
      !Array.isArray(responseBody?.entries))
  )
    summary.wrongSnapshot += 1;
}

function siteRequest(path, { method = 'GET', form, prefix, cookie }) {
  const body =
    form === undefined
      ? undefined
      : new globalThis.URLSearchParams(form).toString();
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      new URL(path, baseUrl),
      {
        method,
        agent: httpAgent,
        headers: {
          Host: requestHost,
          'X-Forwarded-For': prefix,
          ...(cookie === undefined ? {} : { Cookie: cookie }),
          ...(body === undefined
            ? {}
            : {
                Origin: requestOrigin,
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(body),
              }),
        },
      },
      (incoming) => {
        const chunks = [];
        incoming.on('data', (chunk) => chunks.push(chunk));
        incoming.on('end', () =>
          resolve({
            status: incoming.statusCode,
            headers: incoming.headers,
            body: Buffer.concat(chunks).toString(),
          }),
        );
        incoming.on('error', reject);
      },
    );
    request.setTimeout(120_000, () =>
      request.destroy(new Error('load request timed out')),
    );
    request.on('error', reject);
    request.end(body);
  });
}

function sessionCookie(response) {
  const cookie = response.headers['set-cookie']
    ?.map((value) => value.split(';', 1)[0])
    .find((value) => value.startsWith('__Host-velskins_session='));
  if (!cookie) throw new Error('Steam redirect did not set a session cookie');
  return cookie;
}

async function postSignup(identity, summary) {
  const began = monotonicMs();
  let phase = 'Steam start';
  try {
    let steamId = steamIdsByEmail.get(identity.email);
    if (steamId === undefined) {
      steamId = String(nextAccount++);
      steamIdsByEmail.set(identity.email, steamId);
    }
    // The burst from a shared prefix probes the e-mail limiter independently
    // of Steam's separate limiter. Its sessions are started on distinct prefixes.
    const prefix = identity.authPrefix ?? identity.prefix;
    const start = await siteRequest('/auth/steam/start', {
      method: 'POST',
      form: {},
      prefix,
    });
    assert.equal(start.status, 303);
    const callback = steamCallback(
      start.headers.location,
      requestOrigin,
      steamId,
      new Date(),
      randomBytes(20).toString('base64'),
    );
    signIn.started += 1;
    phase = 'Steam callback';
    const complete = await siteRequest(callback, {
      prefix,
      cookie: sessionCookie(start),
    });
    assert.equal(complete.status, 303);
    if (complete.headers.location !== '/')
      throw new Error('Steam callback did not return to the e-mail step');
    const cookie = sessionCookie(complete);
    phase = 'e-mail form';
    const page = await siteRequest('/', { prefix, cookie });
    assert.equal(page.status, 200);
    const csrf = /name="csrf" type="hidden" value="([A-Za-z0-9_-]+)"/u.exec(
      page.body,
    )?.[1];
    if (!csrf)
      throw new Error('Signed-in page did not render the e-mail form token');
    signIn.completed += 1;
    phase = 'e-mail submission';
    const requestStartedAt = new Date();
    const response = await siteRequest('/api/signup', {
      method: 'POST',
      prefix: identity.prefix,
      cookie,
      form: {
        email: identity.email,
        csrf,
        turnstile_token: 'local-load-challenge',
      },
    });
    const responseEndedAt = new Date();
    if (response.status === 429) {
      summary.waitObservations.push({
        header: response.headers['retry-after'],
        requestStartedAt,
        responseEndedAt,
      });
    }
    if (
      response.status === 503 &&
      response.headers['retry-after'] ===
        String(signupAdmission.retryAfterSeconds)
    ) {
      waitingRoom.turnedAway += 1;
    }
    observe(summary, response.status, monotonicMs() - began);
  } catch (error) {
    const label =
      error instanceof assert.AssertionError
        ? `${phase}: expected ${error.expected}, got ${error.actual}`
        : phase;
    signIn.failures[label] = (signIn.failures[label] ?? 0) + 1;
    summary.transportErrors += 1;
  }
}

async function verifyHostileWaits(summary, startedAt) {
  const { rows } = await database.query(
    `SELECT window_start, count FROM rate_limit_bucket
     WHERE key LIKE 'signup:ip:%' AND count > 5 AND window_start >= $1`,
    [startedAt],
  );
  assert.equal(rows.length, 1, 'one hostile signup IP bucket must be present');
  assert.equal(
    Number(rows[0].count),
    summary.count,
    'hostile traffic must stay in one rate-limit window',
  );
  const windowStart = rows[0].window_start;
  for (const observation of summary.waitObservations) {
    if (
      !retryAfterMatchesWindow(
        observation.header,
        windowStart,
        signupRateLimitWindowMs,
        observation.requestStartedAt,
        observation.responseEndedAt,
      )
    ) {
      summary.invalidWait += 1;
    }
  }
  return {
    windowStart: windowStart.toISOString(),
    checked: summary.waitObservations.length,
  };
}

async function getLeaderboard(expectedSnapshot, summary) {
  const began = monotonicMs();
  try {
    const response = await globalThis.fetch(
      new URL('/api/leaderboard', baseUrl),
      { signal: globalThis.AbortSignal.timeout(10_000) },
    );
    const body = await response.json().catch(() => null);
    observe(
      summary,
      response.status,
      monotonicMs() - began,
      expectedSnapshot,
      body,
    );
  } catch {
    summary.transportErrors += 1;
  }
}

// QA gate 7 (G7-1-I4/T4): the two page renders a spike reaches the origin
// through. Both are served private, no-store, so Cloudflare cannot absorb
// them: a referral-link landing (/?ref=<code>) and the /leaderboard page.
async function getPage(path, summary, accept) {
  const began = monotonicMs();
  try {
    const response = await globalThis.fetch(new URL(path, baseUrl), {
      signal: globalThis.AbortSignal.timeout(30_000),
    });
    const body = await response.text();
    observe(summary, response.status, monotonicMs() - began);
    if (
      response.status !== 200 ||
      response.headers.get('cache-control') !== 'private, no-store' ||
      !accept(body)
    )
      summary.wrongPage += 1;
  } catch {
    summary.transportErrors += 1;
  }
}

function referralLanding(index, summary) {
  const code = referralCodeFor(
    index,
    runId,
    profile.referralCodes,
    referralCodeAlphabet,
  );
  return getPage(`/?ref=${code}`, summary, (body) =>
    body.includes('id="landing-title"'),
  );
}

function leaderboardPage(summary) {
  return getPage('/leaderboard', summary, (body) =>
    body.includes('data-leaderboard-section'),
  );
}

async function seedReferralCodes() {
  assert.ok(
    profile.referralCodes <= profile.exportRows,
    'referral codes are assigned to seeded verified rows',
  );
  const codes = Array.from({ length: profile.referralCodes }, (_, index) =>
    referralCodeFor(index, runId, profile.referralCodes, referralCodeAlphabet),
  );
  const { rowCount } = await database.query(
    `WITH chosen AS (
       SELECT id, row_number() OVER (ORDER BY email_normalised) AS n
       FROM subscriber WHERE email_normalised LIKE $1
       ORDER BY email_normalised LIMIT $2
     )
     UPDATE subscriber s SET referral_code = codes.code
     FROM chosen JOIN unnest($3::text[]) WITH ORDINALITY AS codes(code, n)
       ON codes.n = chosen.n
     WHERE s.id = chosen.id`,
    [`e1004-export-${runId}-%`, profile.referralCodes, codes],
  );
  assert.equal(rowCount, profile.referralCodes);
  return rowCount;
}

function pageResult(summary) {
  return {
    count: summary.count,
    statuses: summary.statuses,
    wrongPage: summary.wrongPage,
    transportErrors: summary.transportErrors,
    p95Ms: p95(summary.latenciesMs),
  };
}

async function runPhase(rate, seconds, operation) {
  const count = phaseCount(rate, seconds);
  const began = monotonicMs();
  const pending = new Set();
  for (let index = 0; index < count; index += 1) {
    const target = began + (index * 1000) / rate;
    const delay = target - monotonicMs();
    if (delay > 0) await wait(delay);
    const task = operation(index).finally(() => pending.delete(task));
    pending.add(task);
    if (pending.size > 1000) await Promise.race(pending);
  }
  await Promise.all(pending);
  return {
    scheduled: count,
    elapsedSeconds: (monotonicMs() - began) / 1000,
  };
}

function p95(values) {
  if (values.length === 0) return null;
  const ordered = [...values].sort((a, b) => a - b);
  return Math.round(ordered[Math.ceil(ordered.length * 0.95) - 1]);
}

function parseBytes(label) {
  const match = /^([0-9.]+)\s*([KMGT]?i?B)$/.exec(label.trim());
  if (!match) throw new Error(`Cannot parse Docker memory metric: ${label}`);
  const power = {
    B: 0,
    kB: 1,
    KB: 1,
    KiB: 1,
    MB: 2,
    MiB: 2,
    GB: 3,
    GiB: 3,
    TB: 4,
    TiB: 4,
  }[match[2]];
  if (power === undefined)
    throw new Error(`Unknown Docker memory unit: ${match[2]}`);
  return Math.round(Number(match[1]) * 1024 ** power);
}

async function memorySample(container) {
  const { stdout } = await exec('docker', [
    'stats',
    '--no-stream',
    '--format',
    '{{json .}}',
    container,
  ]);
  const stat = JSON.parse(stdout.trim());
  const [used, limit] = stat.MemUsage.split('/').map(parseBytes);
  return { used, limit };
}

const memory = [];
let memoryBusy = false;
async function sampleMemory(phase = 'interval') {
  if (memoryBusy) {
    if (phase === 'interval') return;
    while (memoryBusy) await wait(25);
  }
  memoryBusy = true;
  try {
    const [app, postgres, umami] = await Promise.all([
      memorySample(appContainer),
      memorySample(postgresContainer),
      memorySample(umamiContainer),
    ]);
    memory.push({
      atSeconds: Math.round(monotonicMs() - memoryStart) / 1000,
      phase,
      app,
      postgres,
      umami,
    });
  } finally {
    memoryBusy = false;
  }
}

async function streamExport() {
  const response = await globalThis.fetch(
    new URL('/api/admin/export.csv', baseUrl),
    {
      signal: globalThis.AbortSignal.timeout(60_000),
      headers: {
        Authorization: `Bearer ${adminCredential}`,
        'X-Velskins-Totp': generateTotp(adminTotpSecret, new Date()),
      },
    },
  );
  assert.equal(
    response.status,
    200,
    'large export must be authorised and available',
  );
  assert.ok(response.body, 'large export must stream');
  let bytes = 0;
  let lines = 0;
  let nextMemoryLine = 10_000;
  await sampleMemory('export');
  for await (const chunk of response.body) {
    bytes += chunk.length;
    for (const byte of chunk) if (byte === 10) lines += 1;
    if (lines >= nextMemoryLine) {
      await sampleMemory('export');
      nextMemoryLine += 10_000;
    }
  }
  await sampleMemory('export');
  assert.ok(
    lines >= profile.exportRows + 1,
    'large export must include every seeded verified row',
  );
  return { bytes, lines };
}

async function warmConnections() {
  const exportUrl = new URL('/api/admin/export.csv', baseUrl);
  const preflight = await globalThis.fetch(exportUrl, {
    signal: globalThis.AbortSignal.timeout(60_000),
    headers: {
      Authorization: `Bearer ${adminCredential}`,
      'X-Velskins-Totp': generateTotp(adminTotpSecret, new Date()),
    },
  });
  assert.equal(preflight.status, 200, 'export preflight must connect');
  await preflight.arrayBuffer();
  const warmSignup = newSummary();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const tasks = Array.from({ length: 10 }, (_, index) =>
      postSignup(
        {
          email: `e1004-warm-${runId}-${attempt}-${index}@gmail.com`,
          prefix: `2001:db8:${runId.slice(0, 4)}:${(0xf000 + attempt * 10 + index).toString(16)}::1`,
        },
        warmSignup,
      ),
    );
    await Promise.all(tasks);
    if ((warmSignup.statuses[200] ?? 0) >= 10) break;
  }
  assert.ok(
    (warmSignup.statuses[200] ?? 0) >= 10,
    `signup warm-up did not establish working connections: ${JSON.stringify(warmSignup.statuses)}`,
  );
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await globalThis.fetch(exportUrl, {
      signal: globalThis.AbortSignal.timeout(60_000),
      headers: {
        Authorization: `Bearer ${adminCredential}`,
        'X-Velskins-Totp': generateTotp(adminTotpSecret, new Date()),
      },
    });
    if (response.status === 200) {
      for await (const chunk of response.body) {
        // Consume the stream so its repeatable-read transaction closes.
        void chunk;
      }
      return { signupRequests: warmSignup.count, exportAttempts: attempt + 1 };
    }
    await response.arrayBuffer();
  }
  throw new Error(
    'admin export warm-up did not establish a working connection',
  );
}

async function seedExport() {
  await database.query(
    `INSERT INTO subscriber (id, email, email_normalised, email_domain, status, verified_at, steam_id64)
     SELECT gen_random_uuid(), 'e1004-export-' || $1::text || '-' || n || '@gmail.com',
       'e1004-export-' || $1::text || '-' || n || '@gmail.com',
       'gmail.com', 'verified', CURRENT_TIMESTAMP,
       '80' || lpad($3::bigint::text, 10, '0') || lpad(n::text, 5, '0')
     FROM generate_series(1, $2::int) AS n`,
    [runId, profile.exportRows, BigInt(`0x${runId}`).toString()],
  );
}

async function verifySignup(expected) {
  const {
    rows: [subscribers],
  } = await database.query(
    `SELECT count(*)::int AS rows, count(DISTINCT email_normalised)::int AS distinct_rows
     FROM subscriber WHERE email_normalised LIKE $1`,
    [`e1004-${runId}-%`],
  );
  const {
    rows: [emails],
  } = await database.query(
    `SELECT count(*)::int AS rows, count(DISTINCT e.business_key)::int AS distinct_keys,
       count(*) FILTER (WHERE e.state = 'sent')::int AS sent,
       count(*) FILTER (WHERE e.state = 'queued')::int AS queued,
       count(*) FILTER (WHERE e.state = 'failed')::int AS failed
     FROM email_send e JOIN subscriber s ON s.id = e.subscriber_id
     WHERE s.email_normalised LIKE $1 AND e.template = 'verification_test'`,
    [`e1004-${runId}-%`],
  );
  const {
    rows: [queue],
  } = await database.query(
    "SELECT count(*)::int AS queued FROM email_send WHERE state = 'queued'",
  );
  assert.equal(
    subscribers.rows,
    expected,
    'subscriber count must equal accepted unique addresses',
  );
  assert.equal(
    subscribers.distinct_rows,
    expected,
    'normalised email must be unique',
  );
  assert.equal(
    emails.rows,
    expected,
    'one verification mail must exist per accepted unique address',
  );
  assert.equal(
    emails.distinct_keys,
    expected,
    'verification business keys must be unique',
  );
  assert.equal(emails.queued, 0, 'verification queue must drain');
  assert.equal(queue.queued, 0, 'the email queue must fully drain');
  assert.equal(emails.failed, 0, 'verification mail must not fail');
  assert.equal(
    emails.sent,
    expected,
    'fake sink must receive each verification mail',
  );
  return { subscribers, emails, queue };
}

async function seedSnapshot() {
  const id = randomUUID();
  await database.query(
    `INSERT INTO leaderboard_snapshot (id, as_of, entries)
     VALUES ($1, CURRENT_TIMESTAMP, '[{"rank":1,"display_handle":"loadtest0001","confirmed_referrals":7}]'::jsonb)`,
    [id],
  );
  await database.query(
    `INSERT INTO leaderboard_served_snapshot (singleton, snapshot_id)
     VALUES (true, $1) ON CONFLICT (singleton) DO UPDATE
     SET snapshot_id = EXCLUDED.snapshot_id`,
    [id],
  );
  const deadline = monotonicMs() + 60_000;
  while (monotonicMs() < deadline) {
    try {
      const response = await globalThis.fetch(
        new URL('/api/leaderboard', baseUrl),
        { signal: globalThis.AbortSignal.timeout(10_000) },
      );
      const body = await response.json().catch(() => null);
      if (response.status === 200 && body?.snapshot_id === id) return id;
    } catch {
      // The cache starts asynchronously; retry only during this bounded warm-up.
    }
    await wait(500);
  }
  throw new Error('The leaderboard did not load its seeded snapshot');
}

async function queryCounts() {
  const { rows } = await database.query(
    'SELECT query, calls FROM pg_stat_statements',
  );
  const relevant = rows.filter(({ query }) =>
    /\b(subscriber|leaderboard_snapshot)\b/i.test(query),
  );
  return relevant.map(({ query, calls }) => ({
    query: query.replace(/\s+/g, ' ').slice(0, 180),
    calls: Number(calls),
  }));
}

const signup = newSummary();
const hostile = newSummary();
const leaderboard = newSummary();
const signupWithPages = newSummary();
const landingAlone = newSummary();
const pageAlone = newSummary();
const landingWithSignup = newSummary();
const pageWithSignup = newSummary();
const pageSummaries = [
  landingAlone,
  pageAlone,
  landingWithSignup,
  pageWithSignup,
];
let sustainedP95Ms;
let burstP95Ms;
let landingPhase;
let pagePhase;
let landingQueries;
let pageQueries;
let combinedSignup;
let combinedLanding;
let combinedPage;
const startedAt = new Date().toISOString();
const memoryStart = monotonicMs();
const memoryTimer = setInterval(() => {
  void sampleMemory().catch((error) => {
    process.stderr.write(`Memory sampling failed: ${error.message}\n`);
  });
}, profile.memorySampleSeconds * 1000);
let outcome;
try {
  await database.query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
  stage('snapshot seed');
  const snapshotId = await seedSnapshot();
  stage('snapshot seeded');
  stage('warmup');
  const warmup = await warmConnections();
  stage('seed export');
  await seedExport();
  const seededReferralCodes = await seedReferralCodes();
  await database.query('CHECKPOINT');
  await sampleMemory();
  const exportTask = (async () => {
    await wait(10_000);
    return streamExport();
  })().then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  const hostileTask = runPhase(
    profile.hostileRate,
    profile.hostileSeconds,
    (index) => postSignup(hostileIdentity(index, runId), hostile),
  );
  const sustained = await runPhase(
    profile.signupRate,
    profile.signupSeconds,
    (index) => postSignup(signupIdentity(index, runId), signup),
  );
  sustainedP95Ms = p95(signup.latenciesMs);
  stage('sustained complete');
  const burst = await runPhase(
    profile.burstRate,
    profile.burstSeconds,
    (index) =>
      postSignup(signupIdentity(sustained.scheduled + index, runId), signup),
  );
  burstP95Ms = p95(signup.latenciesMs.slice(sustained.scheduled));
  stage('burst complete');
  // Each uncacheable page render alone at spike rate, then both together
  // with signups. The hostile phase and the export finish first, and no
  // signup is in flight, so a subscriber query during the leaderboard page
  // phase would be the page's own.
  const hostilePhase = await hostileTask;
  const exportResult = await exportTask;
  stage('export complete');
  await database.query('SELECT pg_stat_statements_reset()');
  landingPhase = await runPhase(
    profile.referralLandingRate,
    profile.pageSeconds,
    (index) => referralLanding(index, landingAlone),
  );
  stage('referral landings complete');
  landingQueries = await queryCounts();
  await database.query('SELECT pg_stat_statements_reset()');
  pagePhase = await runPhase(
    profile.leaderboardPageRate,
    profile.pageSeconds,
    () => leaderboardPage(pageAlone),
  );
  stage('leaderboard page complete');
  pageQueries = await queryCounts();
  // Both uncacheable page renders at spike rate, concurrently with signups
  // at the sustained rate (the E12-06 combined profile, founder decision
  // 2026-11-13). The signups join the row and mail invariants below.
  [combinedSignup, combinedLanding, combinedPage] = await Promise.all([
    runPhase(profile.signupRate, profile.pageSeconds, (index) =>
      postSignup(
        signupIdentity(sustained.scheduled + burst.scheduled + index, runId),
        signupWithPages,
      ),
    ),
    runPhase(profile.referralLandingRate, profile.pageSeconds, (index) =>
      referralLanding(index, landingWithSignup),
    ),
    runPhase(profile.leaderboardPageRate, profile.pageSeconds, () =>
      leaderboardPage(pageWithSignup),
    ),
  ]);
  stage('pages with signups complete');
  if ('error' in exportResult) throw exportResult.error;
  const largeExport = exportResult.value;
  assert.equal(
    (signup.statuses[429] ?? 0) + (signupWithPages.statuses[429] ?? 0),
    0,
    'ordinary traffic must not be rate limited',
  );
  assert.equal(
    signup.statuses[200] ?? 0,
    sustained.scheduled + burst.scheduled,
  );
  assert.equal(
    signupWithPages.statuses[200] ?? 0,
    combinedSignup.scheduled,
    'signups alongside the page spike must all succeed',
  );
  assert.ok(
    (hostile.statuses[429] ?? 0) > 0,
    'hostile prefix must be rate limited',
  );
  const hostileWaits = await verifyHostileWaits(hostile, startedAt);
  assert.equal(
    hostile.invalidWait,
    0,
    'hostile 429s must carry an honest Retry-After',
  );
  const expectedRows =
    (sustained.scheduled + burst.scheduled + combinedSignup.scheduled) * 0.9 +
    Math.min(5, hostilePhase.scheduled);
  const { stdout: drained } = await exec('docker', [
    'exec',
    appContainer,
    'node',
    '/app/scripts/load/drain-email.ts',
  ]);
  stage('email drain complete');
  const signupDatabase = await verifySignup(expectedRows);
  stage('signup verified');
  await database.query('SELECT pg_stat_statements_reset()');
  const boardPhase = await runPhase(
    profile.leaderboardRate,
    profile.leaderboardSeconds,
    () => getLeaderboard(snapshotId, leaderboard),
  );
  stage('leaderboard complete');
  const boardQueries = await queryCounts();
  assert.equal(
    leaderboard.wrongSnapshot,
    0,
    'all leaderboard responses must use the cached snapshot',
  );
  assert.equal(leaderboard.statuses[200] ?? 0, boardPhase.scheduled);
  assert.equal(
    boardQueries.filter(({ query }) => /\bsubscriber\b/i.test(query)).length,
    0,
    'leaderboard load must not query subscriber',
  );
  assert.equal(
    pageQueries.filter(({ query }) => /\bsubscriber\b/i.test(query)).length,
    0,
    'leaderboard page renders must not query subscriber',
  );
  for (const [summary, phase] of [
    [landingAlone, landingPhase],
    [pageAlone, pagePhase],
    [landingWithSignup, combinedLanding],
    [pageWithSignup, combinedPage],
  ]) {
    assert.equal(summary.statuses[200] ?? 0, phase.scheduled);
    assert.equal(summary.wrongPage, 0, 'page renders must be correct');
  }
  const snapshotReads = boardQueries
    .filter(({ query }) => /\bleaderboard_snapshot\b/i.test(query))
    .reduce((total, entry) => total + Number(entry.calls), 0);
  assert.ok(
    snapshotReads <= 5,
    'leaderboard reads exceeded the bounded background cache refresh',
  );
  const fiveHundreds = [
    signup,
    signupWithPages,
    hostile,
    leaderboard,
    ...pageSummaries,
  ].reduce(
    (total, phase) =>
      total +
      Object.entries(phase.statuses).reduce(
        (count, [status, hits]) => count + (Number(status) >= 500 ? hits : 0),
        0,
      ),
    0,
  );
  assert.ok(fiveHundreds <= profile.maxFiveHundreds, '5xx tolerance exceeded');
  assert.equal(
    signup.transportErrors +
      signupWithPages.transportErrors +
      hostile.transportErrors +
      leaderboard.transportErrors +
      pageSummaries.reduce((total, page) => total + page.transportErrors, 0),
    0,
  );
  await sampleMemory();
  assert.ok(
    memory.some((sample) => sample.phase === 'export'),
    'container memory must be sampled during the large export',
  );
  for (const sample of memory) {
    assert.ok(
      sample.app.used < sample.app.limit,
      'app memory reached its limit',
    );
    assert.ok(
      sample.postgres.used < sample.postgres.limit,
      'PostgreSQL memory reached its limit',
    );
    assert.ok(
      sample.umami.used < sample.umami.limit,
      'Umami memory reached its limit',
    );
  }
  outcome = {
    status: 'passed',
    signIn,
    waitingRoom,
    runId,
    startedAt,
    profile,
    warmup,
    sustained,
    burst,
    hostilePhase,
    boardPhase,
    seededReferralCodes,
    landingPhase,
    pagePhase,
    combinedPhase: {
      signup: combinedSignup,
      referralLanding: combinedLanding,
      leaderboardPage: combinedPage,
    },
    signup: {
      count: signup.count,
      statuses: signup.statuses,
      p95Ms: p95(signup.latenciesMs),
      sustainedP95Ms,
      burstP95Ms,
    },
    signupWithPages: {
      count: signupWithPages.count,
      statuses: signupWithPages.statuses,
      transportErrors: signupWithPages.transportErrors,
      p95Ms: p95(signupWithPages.latenciesMs),
    },
    hostile: {
      count: hostile.count,
      statuses: hostile.statuses,
      invalidWait: hostile.invalidWait,
      waits: hostileWaits,
    },
    leaderboard: {
      count: leaderboard.count,
      statuses: leaderboard.statuses,
      p95Ms: p95(leaderboard.latenciesMs),
    },
    referralLanding: pageResult(landingAlone),
    leaderboardPage: pageResult(pageAlone),
    referralLandingWithSignup: pageResult(landingWithSignup),
    leaderboardPageWithSignup: pageResult(pageWithSignup),
    largeExport,
    drained: JSON.parse(drained.trim()),
    signupDatabase,
    boardQueries,
    landingQueries,
    pageQueries,
    memory,
  };
} catch (error) {
  outcome = {
    status: 'failed',
    signIn,
    waitingRoom,
    runId,
    startedAt,
    profile,
    error: error.message,
    signup: {
      count: signup.count,
      statuses: signup.statuses,
      transportErrors: signup.transportErrors,
      p95Ms: p95(signup.latenciesMs),
      sustainedP95Ms,
      burstP95Ms,
    },
    signupWithPages: {
      count: signupWithPages.count,
      statuses: signupWithPages.statuses,
      transportErrors: signupWithPages.transportErrors,
      p95Ms: p95(signupWithPages.latenciesMs),
    },
    hostile: {
      count: hostile.count,
      statuses: hostile.statuses,
      invalidWait: hostile.invalidWait,
    },
    leaderboard: {
      count: leaderboard.count,
      statuses: leaderboard.statuses,
      wrongSnapshot: leaderboard.wrongSnapshot,
    },
    landingPhase,
    pagePhase,
    combinedPhase: {
      signup: combinedSignup,
      referralLanding: combinedLanding,
      leaderboardPage: combinedPage,
    },
    referralLanding: pageResult(landingAlone),
    leaderboardPage: pageResult(pageAlone),
    referralLandingWithSignup: pageResult(landingWithSignup),
    leaderboardPageWithSignup: pageResult(pageWithSignup),
    landingQueries,
    pageQueries,
    memory,
  };
} finally {
  clearInterval(memoryTimer);
  httpAgent.destroy();
  await database.end();
}
if (resultPath)
  await writeFile(resultPath, `${JSON.stringify(outcome, null, 2)}\n`);
process.stdout.write(
  `${JSON.stringify({ ...outcome, memory: { samples: memory.length } })}\n`,
);
if (outcome.status !== 'passed') process.exitCode = 1;
