import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { landingReferralField } from '../src/server/cache/render.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { campaignFlagRegistry } from '../src/server/flags/registry.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import type { SteamId64 } from '../src/server/steam/openid.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { seedSteamMember } from './helpers/steam-member-fixture.ts';
import {
  createSteamSignInFixture,
  freshSteamId64,
  verifiedReferrer,
  verifySteamMember,
} from './helpers/steam-sign-in.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const repositorySourceExtensions = new Set(['.astro', '.sql', '.ts']);
const referralChainTraversal = /WITH\s+RECURSIVE\b|referral[_ -]chain/iu;

interface SourceFile {
  readonly contents: string;
  readonly path: string;
}

function repositorySourceFiles(repositoryRoot: string): readonly SourceFile[] {
  const sourceDirectory = join(repositoryRoot, 'src');
  const files: SourceFile[] = [];

  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (
        entry.isFile() &&
        repositorySourceExtensions.has(extname(path))
      ) {
        files.push({
          contents: readFileSync(path, 'utf8'),
          path: relative(repositoryRoot, path),
        });
      }
    }
  }

  visit(sourceDirectory);
  return files;
}

function assertNoReferralChainTraversal(sources: readonly SourceFile[]): void {
  for (const source of sources) {
    assert.doesNotMatch(
      source.contents,
      referralChainTraversal,
      `${source.path} must not walk a referral chain`,
    );
  }
}

interface DatabaseFixture {
  readonly database: DatabasePool;
  readonly applicationDatabase: DatabasePool;
  dispose(): Promise<void>;
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e403_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'velskins_app';
  applicationUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword,
    release: 'e4-03-test',
  });

  return {
    applicationDatabase: createPool(applicationUrl.toString()),
    database,
    async dispose() {
      await database.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [databaseName],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${databaseName}"` });
      await admin.close();
    },
  };
}

async function insertSubscriber(
  database: DatabasePool,
  values: {
    readonly code?: string;
    readonly status?: 'pending' | 'verified';
  } = {},
): Promise<string> {
  const id = randomUUID();
  const status = values.status ?? 'pending';
  await database.execute({
    text: `
      INSERT INTO subscriber (
        id, email, email_normalised, email_domain, status, referral_code, verified_at, steam_id64
      )
      VALUES ($1, $2, $3, 'example.test', $4, $5, $6, $7)
    `,
    values: [
      id,
      `${id}@example.test`,
      `${id}@example.test`,
      status,
      values.code ?? null,
      status === 'verified' ? new Date('2026-09-12T12:00:00.000Z') : null,
      String(nextFixtureSteamId++),
    ],
  });
  return id;
}

let nextFixtureSteamId = 76561198000407000n;

async function edgeCount(
  database: DatabasePool,
  referredId: string,
): Promise<number> {
  const row = await database.readOne<{ count: string }>({
    text: 'SELECT COUNT(*)::text AS count FROM referral_edge WHERE referred_id = $1',
    values: [referredId],
  });
  return Number(row?.count ?? '0');
}

test('concurrent attribution writes exactly one database-backed edge and stamps its referrer once', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const referrerId = await insertSubscriber(fixture.database, {
      code: 'ABCDEFGHJKMN',
      status: 'verified',
    });
    const referredId = await insertSubscriber(fixture.database);
    const service = createReferralService(fixture.applicationDatabase);

    const results = await Promise.all([
      service.attribute(referredId, 'abcdefghjkmn'),
      service.attribute(referredId, 'ABCDEFGHJKMN'),
    ]);

    assert.equal(
      results.filter((result) => result.kind === 'attributed').length,
      1,
    );
    assert.equal(await edgeCount(fixture.database, referredId), 1);
    assert.deepEqual(
      await fixture.database.readOne<{ referred_by_id: string | null }>({
        text: 'SELECT referred_by_id FROM subscriber WHERE id = $1',
        values: [referredId],
      }),
      { referred_by_id: referrerId },
    );

    const directReferredId = await insertSubscriber(fixture.database);
    const writes = await Promise.allSettled([
      fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state) VALUES ($1, $2, $3, 'attributed')
        `,
        values: [randomUUID(), referrerId, directReferredId],
      }),
      fixture.database.execute({
        text: `
          INSERT INTO referral_edge (
            id, referrer_id, referred_id, state) VALUES ($1, $2, $3, 'attributed')
        `,
        values: [randomUUID(), referrerId, directReferredId],
      }),
    ]);
    assert.equal(
      writes.filter((write) => write.status === 'fulfilled').length,
      1,
    );
    assert.equal(
      writes.some(
        (write) =>
          write.status === 'rejected' &&
          typeof write.reason === 'object' &&
          write.reason !== null &&
          'code' in write.reason &&
          write.reason.code === '23505',
      ),
      true,
    );
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('self-referral is flagged while the repeat signup remains accepted and has no edge', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const subscriberId = await insertSubscriber(fixture.database, {
      code: 'ABCDEFGHJKMN',
      status: 'verified',
    });
    const member = await fixture.database.readOne<{ steam_id64: string }>({
      text: 'SELECT steam_id64 FROM subscriber WHERE id=$1',
      values: [subscriberId],
    });
    assert.ok(member);
    await createReferralService(fixture.applicationDatabase).attribute(
      subscriberId,
      'ABCDEFGHJKMN',
    );
    const signup = createSignupService(fixture.applicationDatabase, {
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      async sendVerificationMail() {
        return undefined;
      },
    });

    const result = await signup({
      steamId64: member.steam_id64,
      email: `${subscriberId}@example.test`,
      verificationUrl: (token) => `https://velskins.test/verify?token=${token}`,
    });

    assert.equal(result.kind, 'already_verified');
    assert.equal(await edgeCount(fixture.database, subscriberId), 0);
    assert.deepEqual(
      await fixture.database.readOne<{
        kind: string;
        detail: unknown;
        state: string;
        status: string;
      }>({
        text: `
          SELECT f.kind, f.detail, f.state, s.status
          FROM fraud_flag f
          JOIN subscriber s ON s.id = f.subscriber_id
          WHERE f.subscriber_id = $1 AND f.kind = 'self_referral'
        `,
        values: [subscriberId],
      }),
      {
        kind: 'self_referral',
        detail: { reason: 'self_referral' },
        state: 'open',
        status: 'verified',
      },
    );
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('unknown codes and disabled attribution leave a signup unattributed', async () => {
  const fixture = await createDatabaseFixture();
  try {
    const member = await seedSteamMember(
      fixture.applicationDatabase,
      new Date('2026-09-12T12:00:00Z'),
      { ref: 'UNKNWN234567', utm: null },
    );
    const referrals = createReferralService(fixture.applicationDatabase);
    assert.deepEqual(
      await referrals.attribute(member.id, 'UNKNWN234567', false),
      { kind: 'unattributed' },
    );
    const signup = createSignupService(fixture.applicationDatabase, {
      raiseFraudFlag: async () => undefined,
      screenEmailDomain: async () => ({ flags: [] }),
      async sendVerificationMail() {
        return undefined;
      },
    });
    const result = await signup({
      steamId64: member.steam_id64,
      email: 'flag-off@example.test',
      verificationUrl: (token) => `https://velskins.test/verify?token=${token}`,
    });
    assert.equal(result.kind, 'created');
    assert.equal(await edgeCount(fixture.database, member.id), 0);
    const capture = await fixture.database.readOne<{
      id: string;
      signup_had_ref: boolean;
      referred_by_id: string | null;
    }>({
      text: `SELECT id, signup_had_ref, referred_by_id
             FROM subscriber WHERE email_normalised = 'flag-off@example.test'`,
    });
    assert.equal(capture?.signup_had_ref, true);
    assert.equal(capture?.referred_by_id, null);
    await assert.rejects(
      fixture.database.execute({
        text: 'UPDATE subscriber SET signup_had_ref = false WHERE id = $1',
        values: [capture?.id],
      }),
      /write-once/u,
    );

    const referredId = await insertSubscriber(fixture.database);
    const unknown = await createReferralService(
      fixture.applicationDatabase,
    ).attribute(referredId, 'UNKNOWNCODE1');
    assert.deepEqual(unknown, { kind: 'unattributed' });
    assert.equal(await edgeCount(fixture.database, referredId), 0);
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('the edge remains single-level and referred_by_id is database write-once', async () => {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const sources = repositorySourceFiles(repositoryRoot);
  assert.equal(
    sources.some((source) => source.path === 'src/server/db/referral.ts'),
    true,
  );
  assertNoReferralChainTraversal(sources);
  assert.throws(
    () =>
      assertNoReferralChainTraversal([
        {
          contents: 'WITH RECURSIVE referral_chain AS (SELECT 1)',
          path: 'src/server/db/referral.ts',
        },
      ]),
    /src\/server\/db\/referral\.ts must not walk a referral chain/u,
  );

  const fixture = await createDatabaseFixture();
  try {
    const firstReferrer = await insertSubscriber(fixture.database, {
      code: 'ABCDEFGHJKMN',
      status: 'verified',
    });
    const secondReferrer = await insertSubscriber(fixture.database, {
      code: 'PQRSTUVWXY234',
      status: 'verified',
    });
    const referredId = await insertSubscriber(fixture.database);
    const service = createReferralService(fixture.applicationDatabase);
    await service.attribute(referredId, 'ABCDEFGHJKMN');
    await assert.rejects(
      fixture.database.execute({
        text: 'UPDATE subscriber SET referred_by_id = $2 WHERE id = $1',
        values: [referredId, secondReferrer],
      }),
      /referred_by_id is write-once/u,
    );
    assert.notEqual(firstReferrer, secondReferrer);
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

// E4-05: attribution through the Steam sign-in. The edge is written once, on
// the member the first sign-in creates, from the referral the start form
// carried in the signed OpenID state; it confirms when the friend becomes a
// verified member, and counts derive from the confirmed edges.

const signedInAt = new Date('2026-12-25T09:00:00Z');

async function steamFixture(t: { after: (fn: () => Promise<void>) => void }) {
  const fixture = await createDatabaseFixture();
  t.after(async () => {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  });
  const secret = 'referral-attribution-steam-secret';
  const clock = () => signedInAt;
  const flags = { referral: true };
  const steam = createSteamSignInFixture({
    database: fixture.applicationDatabase,
    secret,
    clock,
    isEnabled: async (key) => {
      assert.equal(key, 'referral.enabled');
      return flags.referral;
    },
  });
  const capture = createReferralCaptureService(secret, { clock });
  async function member(steamId64: string) {
    return fixture.database.readOne<{
      id: string;
      status: string;
      referred_by_id: string | null;
      signup_had_ref: boolean;
    }>({
      text: `SELECT id, status, referred_by_id, signup_had_ref FROM subscriber
        WHERE steam_id64 = $1`,
      values: [steamId64],
    });
  }
  async function edge(steamId64: string) {
    return fixture.database.readOne<{
      referrer_id: string;
      state: string;
      attribution_method: string;
      confirmed_at: Date | null;
    }>({
      text: `SELECT e.referrer_id, e.state, e.attribution_method, e.confirmed_at
        FROM referral_edge e JOIN subscriber s ON s.id = e.referred_id
        WHERE s.steam_id64 = $1`,
      values: [steamId64],
    });
  }
  async function counts(referrerId: string) {
    return fixture.database.readOne<{ stored: number; edges: number }>({
      text: `SELECT confirmed_referrals AS stored,
          (SELECT count(*)::int FROM referral_edge
            WHERE referrer_id = $1 AND state = 'confirmed'
              AND voided_at IS NULL) AS edges
        FROM subscriber WHERE id = $1`,
      values: [referrerId],
    });
  }
  return {
    ...fixture,
    steam,
    flags,
    signed: (ref: string) => capture.signRef({ ref, utm: null }),
    capture,
    member,
    edge,
    counts,
  };
}

function captureStderr(t: { after: (fn: () => void) => void }) {
  const lines: string[] = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array, ...rest: never[]) => {
    lines.push(String(chunk));
    return write(chunk, ...rest);
  }) as typeof process.stderr.write;
  t.after(() => {
    process.stderr.write = write;
  });
  return lines;
}

test('the code default of referral.enabled is off', () => {
  assert.equal(campaignFlagRegistry['referral.enabled'], false);
});

test('the first Steam sign-in writes one first-touch edge; a later code on a later sign-in is ignored and logged without personal data', async (t) => {
  const f = await steamFixture(t);
  const first = await verifiedReferrer(f.applicationDatabase, signedInAt);
  const second = await verifiedReferrer(f.applicationDatabase, signedInAt);
  const friend = freshSteamId64();

  assert.equal(
    await f.steam.signIn(friend, { referral_capture: f.signed(first.code) }),
    '/',
  );
  const attributed = await f.edge(friend);
  assert.deepEqual(attributed, {
    referrer_id: first.id,
    state: 'attributed',
    attribution_method: 'link',
    confirmed_at: null,
  });
  assert.equal((await f.member(friend))?.referred_by_id, first.id);

  const log = captureStderr(t);
  for (const fields of [
    { referral_capture: f.signed(second.code) } as Record<string, string>,
    { referral_prefill: '', referral_code: second.code },
  ]) {
    assert.equal(await f.steam.signIn(friend, fields), '/');
    assert.deepEqual(await f.edge(friend), attributed);
    assert.equal((await f.member(friend))?.referred_by_id, first.id);
  }
  const ignored = log.filter((line) => line.includes('referral_ignored'));
  assert.equal(ignored.length, 2);
  for (const line of ignored) {
    assert.deepEqual(JSON.parse(line), {
      event: 'referral_ignored',
      reason: 'existing_member',
    });
    for (const value of [friend, first.code, second.code, first.id])
      assert.equal(line.includes(value), false);
  }
  const edges = await f.database.readOne<{ count: number }>({
    text: 'SELECT count(*)::int AS count FROM referral_edge',
  });
  assert.equal(edges?.count, 1);
});

test('a self-referral by SteamID64 produces no edge', async (t) => {
  const f = await steamFixture(t);
  const referrer = await verifiedReferrer(f.applicationDatabase, signedInAt);

  // The member signs in again through their own link and their own code.
  for (const fields of [
    { referral_capture: f.signed(referrer.code) } as Record<string, string>,
    { referral_prefill: '', referral_code: referrer.code },
  ])
    assert.equal(await f.steam.signIn(referrer.steamId64, fields), '/me');

  // The edge write itself refuses the member's own code.
  assert.deepEqual(
    await createReferralService(f.applicationDatabase).attribute(
      referrer.id,
      referrer.code,
      true,
      'code',
    ),
    { kind: 'self_referral' },
  );
  assert.equal(await edgeCount(f.database, referrer.id), 0);
  assert.equal((await f.member(referrer.steamId64))?.referred_by_id, null);
  assert.deepEqual(
    await f.database.readOne({
      text: `SELECT kind, state FROM fraud_flag
        WHERE subscriber_id = $1 AND kind = 'self_referral'`,
      values: [referrer.id],
    }),
    { kind: 'self_referral', state: 'open' },
  );
});

test('an edge confirms only when the friend is a verified member, and the count derives from confirmed edges', async (t) => {
  const f = await steamFixture(t);
  const referrer = await verifiedReferrer(f.applicationDatabase, signedInAt);
  const friend = freshSteamId64();
  await f.steam.signIn(friend, {
    referral_prefill: '',
    referral_code: referrer.code.toLowerCase(),
  });
  assert.equal((await f.edge(friend))?.attribution_method, 'code');
  const friendId = (await f.member(friend))!.id;
  const referrals = createReferralService(f.applicationDatabase);

  // Signed in only, then with an unverified e-mail: the edge waits.
  assert.equal(await referrals.confirm(friendId, signedInAt), null);
  await createSignupService(f.applicationDatabase, {
    clock: () => signedInAt,
    screenEmailDomain: async () => ({ flags: [] }),
    raiseFraudFlag: async () => undefined,
    sendVerificationMail: async () => undefined,
  })({
    steamId64: friend as SteamId64,
    email: 'waiting-friend@example.test',
    verificationUrl: (token) => `https://velskins.test/verify?token=${token}`,
  });
  assert.equal((await f.member(friend))?.status, 'pending');
  assert.equal(await referrals.confirm(friendId, signedInAt), null);
  assert.equal((await f.edge(friend))?.state, 'attributed');
  assert.deepEqual(await f.counts(referrer.id), { stored: 0, edges: 0 });

  // A row marked verified without a SteamID64 is not a verified member.
  const noSteam = randomUUID();
  await f.database.execute({
    text: `INSERT INTO subscriber (id, email, email_normalised, email_domain, status)
      VALUES ($1, $2, $2, 'example.test', 'pending')`,
    values: [noSteam, `${noSteam}@example.test`],
  });
  assert.deepEqual(await referrals.attribute(noSteam, referrer.code), {
    kind: 'attributed',
  });
  await f.database.execute({
    text: "UPDATE subscriber SET status = 'verified', verified_at = $2 WHERE id = $1",
    values: [noSteam, signedInAt],
  });
  assert.equal(await referrals.confirm(noSteam, signedInAt), null);
  assert.equal(
    (
      await f.database.readOne<{ state: string }>({
        text: 'SELECT state FROM referral_edge WHERE referred_id = $1',
        values: [noSteam],
      })
    )?.state,
    'attributed',
  );

  // Verification of the Steam friend confirms the edge and the count.
  await f.database.execute({
    text: `UPDATE subscriber SET status = 'signed_in', email = NULL,
      email_normalised = NULL, email_domain = NULL, email_submitted_at = NULL
      WHERE id = $1`,
    values: [friendId],
  });
  await verifySteamMember(f.applicationDatabase, friend, signedInAt);
  const confirmed = await f.edge(friend);
  assert.equal(confirmed?.state, 'confirmed');
  assert.deepEqual(confirmed?.confirmed_at, signedInAt);
  assert.deepEqual(await f.counts(referrer.id), { stored: 1, edges: 1 });
  assert.equal((await referrals.status(referrer.id)).confirmedReferrals, 1);
});

test('with referral off, a ?ref= arrival or a capture signed while on writes no edge through sign-in and verification', async (t) => {
  const f = await steamFixture(t);
  const referrer = await verifiedReferrer(f.applicationDatabase, signedInAt);
  f.flags.referral = false;

  // The landing signs no capture for a ?ref= arrival while the flag is off.
  const off = [{ key: 'referral.enabled', enabled: false }] as never;
  const url = new URL(`https://velskins.test/?ref=${referrer.code}`);
  assert.equal(landingReferralField(f.capture, url, off), null);
  assert.notEqual(
    landingReferralField(f.capture, url, [
      { key: 'referral.enabled', enabled: true },
    ] as never),
    null,
  );

  // Start carries nothing, even a capture signed while the flag was on.
  const offFriend = freshSteamId64();
  await f.steam.signIn(offFriend, {
    referral_capture: f.signed(referrer.code),
    referral_prefill: '',
    referral_code: referrer.code,
  });
  // A sign-in started while on returns after the flag went off.
  f.flags.referral = true;
  const started = await f.steam.start({
    referral_capture: f.signed(referrer.code),
  });
  f.flags.referral = false;
  const lateFriend = freshSteamId64();
  assert.equal(await f.steam.callback(started, lateFriend), '/');

  for (const friend of [offFriend, lateFriend]) {
    assert.equal(await f.edge(friend), null);
    const row = await f.member(friend);
    assert.equal(row?.referred_by_id, null);
    assert.equal(row?.signup_had_ref, friend === lateFriend);
    await verifySteamMember(f.applicationDatabase, friend, signedInAt);
    assert.equal(await f.edge(friend), null);
  }
  assert.deepEqual(await f.counts(referrer.id), { stored: 0, edges: 0 });
});

test('an edge written while referral is on still confirms while it is off, and the count equals the confirmed edges', async (t) => {
  const f = await steamFixture(t);
  const referrer = await verifiedReferrer(f.applicationDatabase, signedInAt);
  const friends = [freshSteamId64(), freshSteamId64(), freshSteamId64()];
  for (const friend of friends)
    await f.steam.signIn(friend, { referral_capture: f.signed(referrer.code) });
  f.flags.referral = false;
  for (const friend of friends.slice(0, 2))
    await verifySteamMember(f.applicationDatabase, friend, signedInAt);
  assert.deepEqual(
    await Promise.all(
      friends.map(async (friend) => (await f.edge(friend))?.state),
    ),
    ['confirmed', 'confirmed', 'attributed'],
  );
  assert.deepEqual(await f.counts(referrer.id), { stored: 2, edges: 2 });
  const referrals = createReferralService(f.applicationDatabase);
  assert.equal((await referrals.status(referrer.id)).confirmedReferrals, 2);
  // The referrer and the two verified friends.
  assert.deepEqual(await referrals.recomputeCounters(10), {
    checked: 3,
    corrected: 0,
  });
});

test('an edge’s referrer and referred member are database write-once; erasure may only detach them', async (t) => {
  const f = await steamFixture(t);
  const first = await verifiedReferrer(f.applicationDatabase, signedInAt);
  const second = await verifiedReferrer(f.applicationDatabase, signedInAt);
  const friend = freshSteamId64();
  await f.steam.signIn(friend, { referral_capture: f.signed(first.code) });
  const friendId = (await f.member(friend))!.id;
  const other = await insertSubscriber(f.database);
  for (const database of [f.database, f.applicationDatabase]) {
    await assert.rejects(
      database.execute({
        text: 'UPDATE referral_edge SET referrer_id = $2 WHERE referred_id = $1',
        values: [friendId, second.id],
      }),
      /referral_edge endpoints are write-once/u,
    );
    await assert.rejects(
      database.execute({
        text: 'UPDATE referral_edge SET referred_id = $2 WHERE referred_id = $1',
        values: [friendId, other],
      }),
      /referral_edge endpoints are write-once/u,
    );
  }
  assert.equal((await f.edge(friend))?.referrer_id, first.id);
  assert.equal(
    await f.applicationDatabase.execute({
      text: 'UPDATE referral_edge SET referred_id = NULL WHERE referred_id = $1',
      values: [friendId],
    }),
    1,
  );
  await assert.rejects(
    f.database.execute({
      text: 'UPDATE referral_edge SET referred_id = $2 WHERE referrer_id = $1',
      values: [first.id, friendId],
    }),
    /referral_edge endpoints are write-once/u,
  );
});
