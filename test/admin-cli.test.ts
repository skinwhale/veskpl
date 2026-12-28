import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { APIContext, APIRoute } from 'astro';

import { createAdminExportRoute } from '../src/pages/api/admin/export.csv.ts';
import { createMemberLookupRoute } from '../src/pages/api/admin/members/lookup.ts';
import { createShowPartnerRoute } from '../src/pages/api/admin/partners/[id].ts';
import { createUnvoidReferralRoute } from '../src/pages/api/admin/referrals/unvoid.ts';
import { createVoidReferralRoute } from '../src/pages/api/admin/referrals/void.ts';
import { createAdminAuthenticator } from '../src/server/admin-auth/authenticate.ts';
import { createAdminAuthMiddleware } from '../src/server/admin-auth/middleware.ts';
import { generateTotp } from '../src/server/admin-auth/totp.ts';
import {
  adminWriteLimit,
  createAdminWriteLimiter,
  type AdminWriteLimiter,
} from '../src/server/admin-auth/write-limit.ts';
import {
  adminApiOrigin,
  AdminCommandError,
  runAdminCommand,
} from '../src/server/admin/cli.ts';
import { createMemberLookupService } from '../src/server/admin/member-lookup.ts';
import { createAuditService } from '../src/server/audit/service.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createPartnerReviewService } from '../src/server/partner/review.ts';
import {
  createReferralVoidService,
  createReferredSteamId64Resolver,
} from '../src/server/referral/void.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { createAdminExportService } from '../src/server/subscriber/export.ts';
import {
  insertMember,
  insertPartner,
  linkVerifiedPartner,
  type PartnerFixture,
} from './helpers/partner-review-fixture.ts';
import {
  seedSteamMember,
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

// E11.7-02: the founder command line, run as its own process against a test
// server that serves the real admin middleware and routes over a real
// database. The command line itself holds no database access.
// E8-01: the harness also serves the member lookup, the admin CSV and
// `partners show`, and passes the real admin write limiter over the test's own
// database with the request's loopback address (item 8).

const cliPath = fileURLToPath(
  new URL('../src/server/admin/cli.ts', import.meta.url),
);
const credential = 'test-admin-credential-with-32-characters';
const totpSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const instant = new Date('2026-10-20T12:00:00.000Z');
const code = generateTotp(totpSecret, instant);
const pepper = 'test-ip-prefix-pepper-for-the-admin-write-limit';
// A SteamID64 no seeded member has (the fixtures count up from 7656119800…).
const unknownSteamId64 = '76561197999999999';

interface Harness {
  readonly owner: DatabasePool;
  readonly app: DatabasePool;
  readonly origin: string;
  readonly home: string;
  readonly requests: string[];
  close(): Promise<void>;
}

async function harness(
  options: { readonly limiter?: AdminWriteLimiter } = {},
): Promise<Harness> {
  const name = `velskins_e1172cli_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
  );
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${name}`;
  const appUrl = new URL(databaseUrl);
  appUrl.username = 'velskins_app';
  appUrl.password =
    process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(databaseUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword: appUrl.password,
    release: 'e11-7-02-cli-test',
  });
  const app = createPool(appUrl.toString());

  const service = createReferralVoidService(app, () => instant);
  const resolveReferred = createReferredSteamId64Resolver(app);
  const routes: Record<string, APIRoute> = {
    'POST /api/admin/referrals/void': createVoidReferralRoute(
      service,
      resolveReferred,
    ),
    'POST /api/admin/referrals/unvoid': createUnvoidReferralRoute(
      service,
      resolveReferred,
    ),
    'POST /api/admin/members/lookup': createMemberLookupRoute(
      createMemberLookupService(app),
    ),
    'GET /api/admin/export.csv': createAdminExportRoute(
      createAdminExportService(app, createAuditService(app)),
    ),
  };
  const showPartner = createShowPartnerRoute(
    createPartnerReviewService(app, () => instant),
  );
  const middleware = createAdminAuthMiddleware<{
    locals: Record<string, string>;
    request: Request;
    url: URL;
    clientAddress: string;
  }>(
    createAdminAuthenticator({ credential, totpSecret }, () => instant),
    {
      limiter:
        options.limiter ?? createAdminWriteLimiter(app, pepper, () => instant),
      clientAddress: (context) => context.clientAddress,
    },
  );
  const requests: string[] = [];
  const server: Server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
    requests.push(`${incoming.method} ${url.pathname}`);
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(key, value);
    }
    const request = new Request(url, {
      method: incoming.method,
      headers,
      body: chunks.length === 0 ? undefined : Buffer.concat(chunks),
    });
    const locals = {};
    const clientAddress = incoming.socket.remoteAddress ?? '';
    const response = await middleware(
      { locals, request, url, clientAddress },
      async () => {
        const partner = /^\/api\/admin\/partners\/([^/]+)$/u.exec(url.pathname);
        const route =
          request.method === 'GET' && partner !== null
            ? showPartner
            : routes[`${request.method} ${url.pathname}`];
        if (route === undefined) return new Response(null, { status: 404 });
        return route({
          locals,
          params:
            partner === null
              ? {}
              : { id: decodeURIComponent(partner[1] ?? '') },
          request,
          url,
        } as unknown as APIContext);
      },
    );
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const home = await mkdtemp(join(tmpdir(), 'velskins-admin-cli-'));

  return {
    owner,
    app,
    origin: `http://127.0.0.1:${port}`,
    home,
    requests,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(home, { recursive: true, force: true });
      await app.close();
      await owner.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [name],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${name}"` });
      await admin.close();
    },
  };
}

async function referral(owner: DatabasePool) {
  const edgeId = randomUUID();
  // E4-02: both sides are Steam members whose e-mail is verified.
  const members: { id: string; steamId64: string }[] = [];
  for (let i = 0; i < 2; ++i) {
    const member = await submitMemberEmail(owner, instant);
    await verifyFixtureMember(owner, instant, member.token);
    members.push(member);
  }
  const [referrer, referred] = members as [
    { id: string; steamId64: string },
    { id: string; steamId64: string },
  ];
  const referrerId = referrer.id;
  const referredId = referred.id;
  await owner.execute({
    text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
           VALUES ($1, $2, $3, 'confirmed', $4)`,
    values: [edgeId, referrerId, referredId, instant],
  });
  await owner.execute({
    text: 'UPDATE subscriber SET confirmed_referrals = 1 WHERE id = $1',
    values: [referrerId],
  });
  return {
    referrerId,
    referredId,
    referredSteamId64: referred.steamId64,
    edgeId,
  };
}

/** Run the shipped command line as a child process, with a bare environment. */
function runCli(
  h: Harness,
  args: readonly string[],
  stdin: string,
  environment: Record<string, string> = { ADMIN_CREDENTIAL: credential },
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: h.home,
      env: {
        PATH: process.env.PATH ?? '',
        HOME: h.home,
        XDG_CONFIG_HOME: h.home,
        ADMIN_API_ORIGIN: h.origin,
        ...environment,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += String(chunk)));
    child.stderr.on('data', (chunk) => (stderr += String(chunk)));
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

test('the command line voids and un-voids a referral through the admin API, audited as the operator', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const { referrerId, referredSteamId64, edgeId } = await referral(h.owner);

  const voided = await runCli(
    h,
    [
      'referrals',
      'void',
      referredSteamId64,
      '--reason',
      'Bulk signups from one household',
    ],
    `${code}\n`,
  );
  assert.equal(voided.status, 0, voided.stderr);
  assert.deepEqual(voided.stdout.trim().split('\n'), [
    `Referral of ${referredSteamId64} is now voided.`,
    `Referrer ${referrerId} has 0 confirmed referrals.`,
    'Giveaway entry: none.',
  ]);
  // Prompts go to stderr; neither the key nor the code is ever echoed.
  assert.equal(voided.stderr.includes(code), false);
  assert.equal(voided.stderr.includes(credential), false);
  const edge = await h.owner.readOne<{
    void_reason: string;
    voided_by: string;
  }>({
    text: 'SELECT void_reason, voided_by FROM referral_edge WHERE id = $1',
    values: [edgeId],
  });
  assert.deepEqual(edge, {
    void_reason: 'Bulk signups from one household',
    voided_by: 'admin.operator',
  });

  // The key may also be typed at the prompt instead of set in the environment.
  const unvoided = await runCli(
    h,
    ['referrals', 'unvoid', referredSteamId64, '--reason', 'Cleared on appeal'],
    `${credential}\n${code}\n`,
    {},
  );
  assert.equal(unvoided.status, 0, unvoided.stderr);
  assert.match(
    unvoided.stdout,
    /is now not voided\.\nReferrer .* has 1 confirmed referrals\./u,
  );

  const audits = await h.owner.list<{ action: string; actor: string }>(
    {
      text: `SELECT action, actor FROM audit_log WHERE subject_id = $1 ORDER BY at`,
      values: [edgeId],
    },
    10,
  );
  assert.deepEqual(audits, [
    { action: 'referral.voided', actor: 'admin.operator' },
    { action: 'referral.unvoided', actor: 'admin.operator' },
  ]);
  assert.deepEqual(h.requests, [
    'POST /api/admin/referrals/void',
    'POST /api/admin/referrals/unvoid',
  ]);
  // Nothing was written to the working directory or the home directory.
  assert.deepEqual(await readdir(h.home), []);
});

test('the command line refuses to run without the authenticator code, and sends nothing', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const { referredSteamId64, edgeId } = await referral(h.owner);
  const args = [
    'referrals',
    'void',
    referredSteamId64,
    '--reason',
    'Bulk signups',
  ];

  for (const stdin of ['', '\n', '12345\n', 'abcdef\n', '1234567\n']) {
    const run = await runCli(h, args, stdin);
    assert.equal(run.status, 1, JSON.stringify(stdin));
    assert.match(
      run.stderr,
      /A six-digit authenticator code is required\. Nothing was sent\./u,
    );
  }
  // No key at all is refused too, before the code is even asked for.
  const noKey = await runCli(h, args, `\n${code}\n`, {});
  assert.equal(noKey.status, 1);
  assert.match(noKey.stderr, /The secret key is required\./u);
  assert.deepEqual(h.requests, []);

  // A wrong code reaches the boundary and is refused there, changing nothing.
  const wrong = await runCli(
    h,
    args,
    `${code === '000000' ? '111111' : '000000'}\n`,
  );
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /unauthorized: Authentication required\./u);
  assert.deepEqual(h.requests, ['POST /api/admin/referrals/void']);
  const edge = await h.owner.readOne<{ voided_at: Date | null }>({
    text: 'SELECT voided_at FROM referral_edge WHERE id = $1',
    values: [edgeId],
  });
  assert.equal(edge?.voided_at, null);

  // A refused void is reported with its message from the copy layer.
  const unknown = await runCli(
    h,
    ['referrals', 'void', unknownSteamId64, '--reason', 'Bulk signups'],
    `${code}\n`,
  );
  assert.equal(unknown.status, 1);
  assert.match(
    unknown.stderr,
    /invalid_input: No referral exists for that subscriber\./u,
  );
  assert.deepEqual(await readdir(h.home), []);
});

test('the command line refuses a missing reason, an unknown command and an insecure origin before asking for anything', async () => {
  const prompts: string[] = [];
  const io = {
    prompt: async (question: string) => {
      prompts.push(question);
      return code;
    },
    write: () => undefined,
    writeChunk: () => undefined,
  };
  const requests: string[] = [];
  const request = (async (input: string | URL | Request) => {
    requests.push(String(input));
    return Response.json({});
  }) as typeof fetch;
  const id = unknownSteamId64;
  for (const [args, environment, message] of [
    [['referrals', 'void', id], {}, /A reason is required/u],
    [['referrals', 'void', id, '--reason'], {}, /A reason is required/u],
    [['referrals', 'void', id, '--reason', '  '], {}, /A reason is required/u],
    [
      ['referrals', 'void', '--reason', 'x'],
      {},
      /Name the referred subscriber/u,
    ],
    [
      ['referrals', 'void', id, id, '--reason', 'x'],
      {},
      /Name the referred subscriber/u,
    ],
    [['referrals', 'delete', id], {}, /Unknown command/u],
    [[], {}, /Unknown command/u],
    [
      ['referrals', 'void', id, '--reason', 'x'],
      { ADMIN_API_ORIGIN: 'http://velskins.com' },
      /bare HTTPS origin/u,
    ],
    [
      ['referrals', 'void', id, '--reason', 'x'],
      { ADMIN_API_ORIGIN: 'https://velskins.com/api' },
      /bare HTTPS origin/u,
    ],
    [
      ['referrals', 'void', id, '--reason', 'x'],
      { ADMIN_API_ORIGIN: 'https://user:pw@velskins.com' },
      /bare HTTPS origin/u,
    ],
    [
      ['referrals', 'void', id, '--reason', 'x'],
      { ADMIN_API_ORIGIN: 'not a url' },
      /not a valid URL/u,
    ],
  ] as const) {
    await assert.rejects(
      runAdminCommand(args, environment, io, request),
      (error: unknown) =>
        error instanceof AdminCommandError && message.test(error.message),
      JSON.stringify(args),
    );
  }
  assert.deepEqual(prompts, []);
  assert.deepEqual(requests, []);
  assert.equal(
    adminApiOrigin({}).origin,
    `https://${getCampaignSettings().site.canonicalHost}`,
  );
  assert.equal(
    adminApiOrigin({ ADMIN_API_ORIGIN: 'http://localhost:4321' }).origin,
    'http://localhost:4321',
  );
});

test('the command line never connects to the database and holds no credential on disk', async () => {
  const source = await readFile(cliPath, 'utf8');
  const imports = [...source.matchAll(/^import[^'"]*['"]([^'"]+)['"]/gmu)].map(
    (match) => match[1],
  );
  // Two Node built-ins and the settings module (E8-01 item 12): no database
  // layer, no driver, no file system of its own.
  assert.deepEqual(imports, [
    'node:readline',
    'node:url',
    '../settings/index.ts',
  ]);
  assert.equal(/\bprocess\.env\.\w+\s*=/u.test(source), false);
  assert.equal(/writeFile|appendFile|createWriteStream/u.test(source), false);

  // Everything cli.ts reaches, followed through relative `import` and
  // `export … from` specifiers: nothing under src/server/db/, only the
  // allowed packages, and nothing that writes a file.
  const databaseDirectory = fileURLToPath(
    new URL('../src/server/db/', import.meta.url),
  );
  const allowedPackages = new Set([
    'node:readline',
    'node:url',
    'node:fs',
    'zod',
  ]);
  const specifierPatterns = [
    /^import[^'"]*['"]([^'"]+)['"]/gmu,
    /^export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*['"]([^'"]+)['"]/gmu,
  ];
  const reached = new Set<string>();
  const queue = [cliPath];
  while (queue.length > 0) {
    const file = queue.shift() ?? '';
    if (reached.has(file)) continue;
    assert.equal(
      file.startsWith(databaseDirectory),
      false,
      `cli.ts reaches the database layer: ${relative(process.cwd(), file)}`,
    );
    reached.add(file);
    const text = await readFile(file, 'utf8');
    assert.equal(
      /writeFile|appendFile|createWriteStream/u.test(text),
      false,
      `cli.ts reaches a module that writes files: ${relative(process.cwd(), file)}`,
    );
    for (const pattern of specifierPatterns) {
      for (const [, specifier = ''] of text.matchAll(pattern)) {
        if (specifier.startsWith('.')) {
          queue.push(resolve(dirname(file), specifier));
        } else {
          assert.ok(
            allowedPackages.has(specifier),
            `cli.ts reaches the package ${specifier} through ${relative(process.cwd(), file)}`,
          );
        }
      }
    }
  }
  // The walk is not vacuous: it followed the settings module to its schema.
  assert.ok(
    reached.has(
      fileURLToPath(
        new URL('../src/server/settings/schema.ts', import.meta.url),
      ),
    ),
  );
});

/** The test database as the partner fixture helpers take it. */
function partnerFixture(h: Harness): PartnerFixture {
  return {
    owner: h.owner,
    app: h.app,
    appDatabaseUrl: '',
    dispose: async () => undefined,
  };
}

function adminFetch(
  h: Harness,
  method: 'GET' | 'POST',
  path: string,
  options: {
    readonly body?: Record<string, unknown>;
    readonly totp?: string | null;
    readonly credential?: string | null;
  } = {},
): Promise<Response> {
  const key =
    options.credential === undefined ? credential : options.credential;
  const totp = options.totp === undefined ? code : options.totp;
  return fetch(new URL(path, h.origin), {
    method,
    headers: {
      ...(key === null ? {} : { Authorization: `Bearer ${key}` }),
      ...(totp === null ? {} : { 'X-Velskins-TOTP': totp }),
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(method === 'POST' ? { body: JSON.stringify(options.body ?? {}) } : {}),
  });
}

test('members lookup finds a member by SteamID64 or by verified e-mail only, and audits only the kind and the outcome', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const shared = 'shared.person@example.test';
  // A pending member who submitted the address first, and never confirmed it.
  const pending = await submitMemberEmail(h.app, instant, { email: shared });
  // One verification mail per address per 15 minutes: the second holder
  // submits the same address after that window.
  const later = new Date(instant.getTime() + 16 * 60 * 1_000);
  const verified = await submitMemberEmail(h.app, later, { email: shared });
  await verifyFixtureMember(h.app, later, verified.token);
  const signedIn = await seedSteamMember(h.app, instant);

  const lookup = async (identifier: string) => {
    const run = await runCli(h, ['members', 'lookup', identifier], `${code}\n`);
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim().split('\n');
  };

  // By SteamID64, whatever the status; a pending address is never shown.
  assert.deepEqual(await lookup(verified.steamId64), [
    `steam_id64: ${verified.steamId64}`,
    'status: verified',
    `email: ${shared}`,
  ]);
  assert.deepEqual(await lookup(pending.steamId64), [
    `steam_id64: ${pending.steamId64}`,
    'status: pending',
    'email: no verified e-mail',
  ]);
  assert.deepEqual(await lookup(signedIn.steam_id64), [
    `steam_id64: ${signedIn.steam_id64}`,
    'status: signed_in',
    'email: no verified e-mail',
  ]);
  // By e-mail, normalised first: only the member who confirmed it.
  assert.deepEqual(await lookup('Shared.Person+admin@Example.TEST'), [
    `steam_id64: ${verified.steamId64}`,
    'status: verified',
    `email: ${shared}`,
  ]);
  assert.deepEqual(await lookup(unknownSteamId64), ['No member matches.']);
  assert.deepEqual(await lookup('nobody@example.test'), ['No member matches.']);

  // The API answers with exactly the three fields, or member: null.
  const answer = await adminFetch(h, 'POST', '/api/admin/members/lookup', {
    body: { email: shared },
  });
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await answer.json(), {
    member: {
      steam_id64: verified.steamId64,
      status: 'verified',
      email: shared,
    },
  });
  const none = await adminFetch(h, 'POST', '/api/admin/members/lookup', {
    body: { steam_id64: unknownSteamId64 },
  });
  assert.equal(none.status, 200);
  assert.deepEqual(await none.json(), { member: null });

  // Exactly one well-formed identifier, or 400 invalid_input; none audited.
  for (const body of [
    {},
    { steam_id64: verified.steamId64, email: shared },
    { steam_id64: Number(verified.steamId64) },
    { steam_id64: '7656119800' },
    { email: 'not an address' },
    { email: shared, actor: 'me' },
  ]) {
    const refused = await adminFetch(h, 'POST', '/api/admin/members/lookup', {
      body,
    });
    assert.equal(refused.status, 400, JSON.stringify(body));
    assert.equal((await refused.json()).error.code, 'invalid_input');
  }

  const audits = await h.owner.list<{
    actor: string;
    subject_type: string;
    subject_id: string;
    detail: Record<string, unknown>;
  }>(
    {
      text: `SELECT actor, subject_type, subject_id, detail FROM audit_log
        WHERE action = 'subscriber.looked_up' ORDER BY at, id`,
    },
    20,
  );
  assert.equal(audits.length, 8);
  const matched = audits.filter((row) => row.detail.matched === true);
  const unmatched = audits.filter((row) => row.detail.matched === false);
  assert.equal(matched.length, 5);
  assert.equal(unmatched.length, 3);
  // A matched lookup names the matched subscriber; an unmatched one, unknown.
  assert.deepEqual(
    matched.find((row) => row.subject_id === pending.id),
    {
      actor: 'admin.operator',
      subject_type: 'subscriber',
      subject_id: pending.id,
      detail: { identifier: 'steam_id64', matched: true },
    },
  );
  assert.deepEqual(
    audits.filter(
      (row) =>
        row.subject_id === verified.id && row.detail.identifier === 'email',
    ).length,
    2,
  );
  for (const row of unmatched) {
    assert.equal(row.subject_type, 'subscriber');
    assert.equal(row.subject_id, 'unknown');
    assert.equal(row.actor, 'admin.operator');
  }
  assert.deepEqual(
    unmatched
      .map((row) => row.detail)
      .sort((a, b) => String(a.identifier).localeCompare(String(b.identifier))),
    [
      { identifier: 'email', matched: false },
      { identifier: 'steam_id64', matched: false },
      { identifier: 'steam_id64', matched: false },
    ].sort((a, b) => a.identifier.localeCompare(b.identifier)),
  );
  // The submitted identifier is never written to the audit log.
  const logged = JSON.stringify(audits);
  for (const identifier of [
    verified.steamId64,
    pending.steamId64,
    unknownSteamId64,
    'shared.person',
    'nobody@example.test',
    'example.test',
  ]) {
    assert.equal(logged.includes(identifier), false, identifier);
  }
  // The identifier travels in the body, never in the URL.
  assert.equal(
    h.requests.every((line) => line === 'POST /api/admin/members/lookup'),
    true,
  );
  assert.deepEqual(await readdir(h.home), []);
});

test('the admin CSV route adds the member SteamID64 as the ninth column', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const member = await submitMemberEmail(h.app, instant, {
    email: 'csv.member@example.test',
  });
  await verifyFixtureMember(h.app, instant, member.token);
  // A pending member is not exported.
  await submitMemberEmail(h.app, instant, {
    email: 'csv.pending@example.test',
  });

  const response = await adminFetch(h, 'GET', '/api/admin/export.csv');
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('content-disposition'),
    'attachment; filename="velskins-waitlist.csv"',
  );
  const lines = (await response.text()).trimEnd().split('\r\n');
  assert.equal(
    lines[0],
    'email,email_normalised,referral_code,confirmed_referrals,source,marketing_consent_at,marketing_consent_version,marketing_consent_source,steam_id64',
  );
  assert.equal(lines.length, 2);
  const fields = (lines[1] ?? '').split(',');
  assert.equal(fields.length, 9);
  assert.equal(fields[0], 'csv.member@example.test');
  assert.equal(fields[8], member.steamId64);
});

test('partners show names each flagged referral by its SteamID64, or says there is none', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const fixture = partnerFixture(h);
  const partner = await insertPartner(fixture, { status: 'active' });
  const linked = await linkVerifiedPartner(fixture, partner.id, instant);
  const friend = await submitMemberEmail(h.app, instant);
  await verifyFixtureMember(h.app, instant, friend.token);
  // A referred row without a SteamID64 (an e-mail-only record).
  const emailOnly = await insertMember(fixture);
  for (const [referredId, createdAt] of [
    [friend.id, '2026-11-05T10:00:00.000Z'],
    [emailOnly.id, '2026-11-06T10:00:00.000Z'],
  ] as const) {
    await h.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, created_at, confirmed_at)
        VALUES ($1, $2, $3, 'confirmed', $4, $4)`,
      values: [randomUUID(), linked.id, referredId, createdAt],
    });
    await h.owner.execute({
      text: `INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state)
        VALUES ($1, $2, 'manual', '{}', 'open')`,
      values: [randomUUID(), referredId],
    });
  }

  const shown = await runCli(h, ['partners', 'show', partner.id], `${code}\n`);
  assert.equal(shown.status, 0, shown.stderr);
  const flagged = shown.stdout
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('flagged: '));
  assert.deepEqual(flagged, [
    `flagged: ${friend.steamId64} confirmed (manual)`,
    'flagged: no SteamID64 confirmed (manual)',
  ]);
  assert.equal(shown.stdout.includes(friend.id), false);

  const response = await adminFetch(
    h,
    'GET',
    `/api/admin/partners/${partner.id}`,
  );
  const body = (await response.json()) as {
    flagged_referrals: { referred_id: string; referred_steam_id64: unknown }[];
  };
  assert.deepEqual(
    body.flagged_referrals.map((entry) => [
      entry.referred_id,
      entry.referred_steam_id64,
    ]),
    [
      [friend.id, friend.steamId64],
      [emailOnly.id, null],
    ],
  );
});

test('every E8-01 surface answers 401 unauthorized to an admin-client call without a valid credential and code', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const { referredSteamId64, edgeId } = await referral(h.owner);
  const partner = await insertPartner(partnerFixture(h), { status: 'applied' });
  const surfaces = [
    ['POST', '/api/admin/members/lookup', { steam_id64: referredSteamId64 }],
    [
      'POST',
      '/api/admin/referrals/void',
      { steam_id64: referredSteamId64, reason: 'Bulk signups' },
    ],
    [
      'POST',
      '/api/admin/referrals/unvoid',
      { steam_id64: referredSteamId64, reason: 'Bulk signups' },
    ],
    ['GET', '/api/admin/export.csv', undefined],
    ['GET', `/api/admin/partners/${partner.id}`, undefined],
  ] as const;
  const wrongCode = code === '000000' ? '111111' : '000000';
  for (const [method, path, body] of surfaces) {
    for (const attempt of [
      { credential: null, totp: null },
      { credential: null, totp: code },
      { credential, totp: null },
      { credential, totp: wrongCode },
      { credential: 'wrong-credential-with-32-characters!', totp: code },
    ]) {
      const response = await adminFetch(h, method, path, {
        ...(body === undefined ? {} : { body }),
        ...attempt,
      });
      const label = `${method} ${path} ${JSON.stringify(attempt)}`;
      assert.equal(response.status, 401, label);
      assert.equal(
        response.headers.get('www-authenticate'),
        'Bearer realm="Velskins admin"',
        label,
      );
      assert.deepEqual(await response.json(), {
        error: { code: 'unauthorized', message: 'Authentication required.' },
      });
    }
  }
  // The command line reports the same refusal for a lookup with a wrong code.
  const refused = await runCli(
    h,
    ['members', 'lookup', referredSteamId64],
    `${wrongCode}\n`,
  );
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /unauthorized: Authentication required\./u);
  // Nothing was read, changed or audited.
  const audits = await h.owner.readOne<{ count: number }>({
    text: 'SELECT count(*)::int AS count FROM audit_log',
  });
  assert.equal(audits?.count, 0);
  const edge = await h.owner.readOne<{ voided_at: Date | null }>({
    text: 'SELECT voided_at FROM referral_edge WHERE id = $1',
    values: [edgeId],
  });
  assert.equal(edge?.voided_at, null);
});

test('admin writes are limited to 60 per 15 minutes per hashed IP prefix, before authentication', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const member = await seedSteamMember(h.app, instant);
  assert.equal(adminWriteLimit, 60);

  // Unauthenticated writes consume the bucket too: the limit runs first.
  for (let index = 0; index < adminWriteLimit; index += 1) {
    const response = await adminFetch(h, 'POST', '/api/admin/members/lookup', {
      body: { steam_id64: member.steam_id64 },
      credential: null,
      totp: null,
    });
    assert.equal(response.status, 401, `write ${index + 1}`);
    await response.arrayBuffer();
  }
  // The 61st answers 429 whatever its credential, and runs nothing.
  const limited = await adminFetch(h, 'POST', '/api/admin/members/lookup', {
    body: { steam_id64: member.steam_id64 },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '900');
  assert.equal(limited.headers.get('cache-control'), 'no-store');
  assert.equal((await limited.json()).error.code, 'rate_limited');
  const viaCli = await runCli(
    h,
    ['members', 'lookup', member.steam_id64],
    `${code}\n`,
  );
  assert.equal(viaCli.status, 1);
  assert.match(
    viaCli.stderr,
    /rate_limited: Too many admin requests from this network\./u,
  );
  const audited = await h.owner.readOne<{ count: number }>({
    text: "SELECT count(*)::int AS count FROM audit_log WHERE action = 'subscriber.looked_up'",
  });
  assert.equal(audited?.count, 0);

  // GET admin requests use no bucket.
  const read = await adminFetch(h, 'GET', '/api/admin/export.csv');
  assert.equal(read.status, 200);
  await read.arrayBuffer();

  // One bucket, keyed by the hashed prefix: never the address itself.
  const buckets = await h.owner.list<{ key: string; count: number }>(
    { text: 'SELECT key, count FROM rate_limit_bucket' },
    10,
  );
  assert.equal(buckets.length, 1);
  assert.match(buckets[0]?.key ?? '', /^admin:write:ip:[0-9a-f]{64}$/u);
  assert.equal(buckets[0]?.key.includes('127.0.0'), false);
  assert.equal(buckets[0]?.count, adminWriteLimit + 2);
});

test('a failing bucket store answers 503 unavailable and nothing runs', async (t) => {
  // A pool that cannot connect stands in for a failed bucket store.
  const brokenStore = createPool(
    'postgresql://nobody:nothing@127.0.0.1:1/no_database',
  );
  const h = await harness({
    limiter: createAdminWriteLimiter(brokenStore, pepper, () => instant),
  });
  t.after(async () => {
    await h.close();
    await brokenStore.close();
  });
  const { referredSteamId64, edgeId } = await referral(h.owner);

  const response = await adminFetch(h, 'POST', '/api/admin/referrals/void', {
    body: { steam_id64: referredSteamId64, reason: 'Bulk signups' },
  });
  assert.equal(response.status, 503);
  const text = await response.text();
  assert.equal(JSON.parse(text).error.code, 'unavailable');
  assert.equal(text.includes('127.0.0.1'), false);
  assert.equal(text.includes('ECONNREFUSED'), false);
  const viaCli = await runCli(
    h,
    ['members', 'lookup', referredSteamId64],
    `${code}\n`,
  );
  assert.equal(viaCli.status, 1);
  assert.match(
    viaCli.stderr,
    /unavailable: Admin requests that change or look up data are temporarily unavailable\./u,
  );
  const edge = await h.owner.readOne<{ voided_at: Date | null }>({
    text: 'SELECT voided_at FROM referral_edge WHERE id = $1',
    values: [edgeId],
  });
  assert.equal(edge?.voided_at, null);
  const audits = await h.owner.readOne<{ count: number }>({
    text: 'SELECT count(*)::int AS count FROM audit_log',
  });
  assert.equal(audits?.count, 0);
  // Reads still work without the store.
  const read = await adminFetch(h, 'GET', '/api/admin/export.csv');
  assert.equal(read.status, 200);
  await read.arrayBuffer();
});

test('the write limit fails closed when its wiring or the client address is missing', async () => {
  let authenticated = 0;
  const authenticate = createAdminAuthenticator(
    { credential, totpSecret },
    () => instant,
  );
  const counted = (request: Request) => {
    authenticated += 1;
    return authenticate(request);
  };
  const admitting: AdminWriteLimiter = async () => ({ kind: 'admitted' });
  const write = () =>
    new Request('https://velskins.test/api/admin/members/lookup', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${credential}`,
        'X-Velskins-TOTP': code,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
  const call = async (
    guard: Parameters<typeof createAdminAuthMiddleware>[1],
    request = write(),
  ) => {
    let reached = false;
    const response = await createAdminAuthMiddleware(counted, guard)(
      { locals: {}, request, url: new URL(request.url) },
      async () => {
        reached = true;
        return new Response('ok');
      },
    );
    return { response, reached };
  };

  for (const [label, guard] of [
    ['no guard', undefined],
    ['no limiter', { clientAddress: () => '127.0.0.1' }],
    ['no address reader', { limiter: admitting }],
    ['empty address', { limiter: admitting, clientAddress: () => '' }],
    [
      'address throws',
      {
        limiter: admitting,
        clientAddress: () => {
          throw new Error('clientAddress is not available');
        },
      },
    ],
    [
      'address is not an IP',
      {
        limiter: createAdminWriteLimiter(
          {} as DatabasePool,
          pepper,
          () => instant,
          async () => assert.fail('an unparseable address reached the store'),
        ),
        clientAddress: () => 'not-an-ip',
      },
    ],
    [
      'limiter throws',
      {
        limiter: async () => {
          throw new Error('connect ECONNREFUSED 10.0.0.5');
        },
        clientAddress: () => '127.0.0.1',
      },
    ],
    [
      'limiter answers unavailable',
      {
        limiter: async () => ({ kind: 'unavailable' }) as const,
        clientAddress: () => '127.0.0.1',
      },
    ],
  ] as const) {
    const { response, reached } = await call(guard);
    assert.equal(response.status, 503, label);
    const text = await response.text();
    assert.equal(JSON.parse(text).error.code, 'unavailable', label);
    assert.equal(text.includes('10.0.0.5'), false, label);
    assert.equal(reached, false, label);
  }
  // Authentication never ran for a refused write.
  assert.equal(authenticated, 0);

  // An admitted write goes on to authentication; a GET needs no limiter.
  const admitted = await call({
    limiter: admitting,
    clientAddress: () => '127.0.0.1',
  });
  assert.equal(admitted.reached, true);
  assert.equal(authenticated, 1);
  const read = await call(
    undefined,
    new Request('https://velskins.test/api/admin/export.csv', {
      headers: {
        Authorization: `Bearer ${credential}`,
        'X-Velskins-TOTP': code,
      },
    }),
  );
  assert.equal(read.reached, true);
  // A public path is never limited.
  const outside = await call(
    undefined,
    new Request('https://velskins.test/api/signup', { method: 'POST' }),
  );
  assert.equal(outside.reached, true);
});
