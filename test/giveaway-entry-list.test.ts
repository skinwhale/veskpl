import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type { APIContext } from 'astro';
import type { ChainInfo, RandomnessBeacon } from 'drand-client';

import { giveawayDrawCopy } from '../src/copy/giveaway-draw.ts';
import { createEntryListRoute } from '../src/pages/giveaway/draw/[id]/entries.csv.ts';
import type { DrandConfiguration } from '../src/server/config.ts';
import { drawBatchLimit } from '../src/server/db/giveaway-draw.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import {
  createPool,
  type DatabaseConnection,
  type DatabasePool,
} from '../src/server/db/pool.ts';
import { createTopTwentyReviewRepository } from '../src/server/db/top-twenty-review.ts';
import { exportSubject } from '../src/server/dsr/export.ts';
import { createTopTwentyReviewGate as createTopTwentyReviewGateBase } from '../src/server/fraud/top-twenty-review.ts';
import { createActivityCheckService } from '../src/server/giveaway/activity-check.ts';
import { createAwardService } from '../src/server/giveaway/award.ts';
import {
  publishedDrawProofs,
  publishedEntryList,
  type DrawProof,
} from '../src/server/giveaway/draw-proof.ts';
import { createDrawService as createDrawServiceBase } from '../src/server/giveaway/draw.ts';
import { freshSteamId } from './helpers/steam-profile-fixture.ts';
import {
  enterWithSampleCountry,
  sampleOpenCountries,
} from './helpers/giveaway-entry-country.ts';

// E4-14 (D-273 item 5): the ranking reads a sample open-country list.
const createTopTwentyReviewGate = (
  database: Parameters<typeof createTopTwentyReviewGateBase>[0],
  openCountries: readonly string[] = sampleOpenCountries,
) => createTopTwentyReviewGateBase(database, openCountries);

// E4-14 (D-273 item 5): the draw reads a sample open-country list.
const createDrawService = (
  ...[database, flags, alerts, dependencies]: Parameters<
    typeof createDrawServiceBase
  >
) =>
  createDrawServiceBase(database, flags, alerts, {
    openCountries: sampleOpenCountries,
    ...dependencies,
  });

// E8-05 (D-271, D-272): the anonymous entry list beside the draw proof.
// Anyone can recompute the winning entries of a published draw from the
// downloaded file and the evidence on `/giveaway/draw`, and the file's
// SHA-256 is the draw's snapshot hash.

const baseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const rulesVersion = 'VS-GW1-20270115-r1';
const publicList = '0100-giveaway-draw-public-list.sql';
const migrationsDirectory = fileURLToPath(
  new URL('../src/server/db/migrations/', import.meta.url),
);

const chainInfo: ChainInfo = {
  public_key:
    '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  period: 3,
  genesis_time: 1692803367,
  hash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  groupHash: 'f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e',
  schemeID: 'bls-unchained-g1-rfc9380',
  metadata: { beaconID: 'quicknet' },
};
// A recorded quicknet beacon: round 101 follows the chain's genesis.
const beacon: RandomnessBeacon = {
  round: 101,
  randomness:
    '966d0eee13f38469fa8a5f8d06f1d9c4cc65c96d18730510109b681f4c0296f0',
  signature:
    '8e4812d08192220e1f7822bae97d7a2f196c73c421927c28d39257b3792b986674e4395323c78dc2a93041e3fc1eaa22',
};
const drand: DrandConfiguration = {
  chainHash: chainInfo.hash,
  publicKey: chainInfo.public_key,
  relays: ['https://relay-one.test', 'https://relay-two.test'],
};
const commitAt = new Date(chainInfo.genesis_time * 1000);
const day = 86_400_000;
const relay: typeof fetch = async (input) => {
  const url = String(input);
  if (url.endsWith('/info')) return Response.json(chainInfo);
  if (url.endsWith('/public/latest'))
    return Response.json({ ...beacon, round: 100 });
  return Response.json(beacon);
};

interface Fixture {
  readonly owner: DatabasePool;
  readonly app: DatabasePool;
  close(): Promise<void>;
}

async function scratchDatabase(
  label: string,
  migrate: (owner: DatabasePool) => Promise<unknown>,
): Promise<Fixture> {
  const name = `velskins_e805${label}_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(baseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  const app = createPool(appUrl.toString());
  const close = async () => {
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
  };
  try {
    await migrate(owner);
  } catch (error) {
    await close();
    throw error;
  }
  return { owner, app, close };
}

const fixture = () =>
  scratchDatabase('', (owner) =>
    runMigrations(owner, {
      applicationRolePassword: appPassword,
      release: 'e8-05-test',
    }),
  );

interface Member {
  readonly id: string;
  readonly steamId64: string;
  readonly email: string;
  readonly persona: string;
}

/** Verified Steam members, each with 1 or 2 entries. */
async function members(
  owner: DatabasePool,
  entries: readonly number[],
): Promise<Member[]> {
  const created: Member[] = [];
  for (const count of entries) {
    const id = randomUUID();
    const member = {
      id,
      steamId64: freshSteamId(),
      email: `${id}@entry-list.test`,
      persona: `Entrant ${id.slice(0, 8)}`,
    };
    await owner.execute({
      text: `INSERT INTO subscriber
               (id, email, email_normalised, email_domain, status, steam_id64,
                steam_persona, verified_at)
             VALUES ($1, $2, $2, 'entry-list.test', 'verified', $3, $4, $5)`,
      values: [
        id,
        member.email,
        member.steamId64,
        member.persona,
        new Date(commitAt.getTime() - day),
      ],
    });
    await enterWithSampleCountry(owner, id);
    // The joining entry, and for a count of 2 also the X entry.
    await owner.execute({
      text: `INSERT INTO giveaway_entry
               (id, subscriber_id, method, entries, rules_version, rules_sha256)
             SELECT gen_random_uuid(), $1,
                    CASE WHEN n = 1 THEN 'base' ELSE 'x_share' END, 1, $3,
                    decode(repeat('ab', 32), 'hex')
             FROM generate_series(1, $2::integer) AS series(n)`,
      values: [id, Math.min(count, 2), rulesVersion],
    });
    created.push(member);
  }
  return created;
}

async function reviewTopTwenty(f: Fixture): Promise<void> {
  const ranked = await createTopTwentyReviewRepository(
    f.app,
  ).listCurrentMembers(20, sampleOpenCountries);
  await createTopTwentyReviewGate(f.app).reviewCurrentTopTwenty(
    ranked.map(({ subscriber_id }) => ({
      subscriberId: subscriber_id,
      outcome: 'cleared',
    })),
    'operator',
  );
}

function draws(f: Fixture, now: { value: Date }, prizeCount: number) {
  return createDrawService(
    f.app,
    { isEnabled: async () => true },
    { send: async () => undefined },
    {
      clock: () => now.value,
      config: drand,
      fetch: relay,
      currentRules: async () => ({
        prizeCount,
        rulesVersion,
        rulesSha256: 'ab'.repeat(32),
      }),
      periodStart: new Date(commitAt.getTime() - 30 * day),
      drawOpensAt: commitAt,
      winnerResponseDays: 7,
      reconcile: async () => undefined,
    },
  );
}

/** Reviews, records the activity check, then commits a draw. */
async function commitDraw(
  f: Fixture,
  now: { value: Date },
  prizeCount: number,
  activityCheck = true,
) {
  await reviewTopTwenty(f);
  if (activityCheck)
    assert.equal(
      await createActivityCheckService(f.app, {
        flags: { isEnabled: async () => true },
      }).complete('founder:test'),
      'recorded',
    );
  now.value = commitAt;
  const service = draws(f, now, prizeCount);
  return { service, commitment: await service.executeDraw('founder:test') };
}

/** Commits and publishes a draw; returns its ID. */
async function publishDraw(
  f: Fixture,
  now: { value: Date },
  prizeCount: number,
  activityCheck = true,
): Promise<string> {
  const { service, commitment } = await commitDraw(
    f,
    now,
    prizeCount,
    activityCheck,
  );
  now.value = new Date(commitment.targetRoundAt.getTime() + 1_000);
  assert.equal(await service.advancePending(), true);
  return commitment.id;
}

type Flags = { 'giveaway.visible': boolean; 'giveaway.open': boolean };

function route(
  database: DatabaseConnection,
  flags: Flags = { 'giveaway.visible': true, 'giveaway.open': true },
) {
  const handler = createEntryListRoute({
    isEnabled: async (key) => flags[key],
    entryList: (drawId) => publishedEntryList(database, drawId),
  });
  return (id: string) =>
    handler({ params: { id } } as unknown as APIContext) as Promise<Response>;
}

/** The value of each labelled field of a draw's evidence, as the page shows it. */
function evidence(proof: DrawProof, label: string): string[] {
  return proof.fields
    .filter((field) => field.label === label)
    .map((field) => field.value);
}

/**
 * The documented recomputation, written from the page's steps and not from
 * the draw service: score each entry from the seed, keep each pseudonym's
 * lowest-scoring entry, order those by score, take as many as there are
 * winning entries.
 */
function recomputeWinners(
  file: string,
  seed: string,
  prizeCount: number,
): string[] {
  const lines = file.split('\n');
  assert.equal(lines[0], 'entry_id,pseudonym');
  assert.equal(lines.at(-1), '');
  const best = new Map<string, { entry: string; score: number }>();
  for (const line of lines.slice(1, -1)) {
    const [entry, pseudonym, ...rest] = line.split(',');
    assert.equal(rest.length, 0);
    const digest = createHmac('sha256', Buffer.from(seed, 'hex'))
      .update(`velskins-giveaway-entry-v1:${entry!}`)
      .digest('hex');
    const n = Number.parseInt(digest.slice(0, 13), 16);
    const score = -Math.log((n + 0.5) / 2 ** 52);
    const kept = best.get(pseudonym!);
    if (
      kept === undefined ||
      score < kept.score ||
      (score === kept.score && entry! < kept.entry)
    )
      best.set(pseudonym!, { entry: entry!, score });
  }
  return [...best.values()]
    .sort((a, b) =>
      a.score === b.score ? (a.entry < b.entry ? -1 : 1) : a.score - b.score,
    )
    .slice(0, prizeCount)
    .map((item) => item.entry);
}

const sha256 = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');

test('E8-05 AC1: the winners of a published draw are recomputed from the downloaded file and the page evidence alone, and the file proves itself against the snapshot hash', async () => {
  const f = await fixture();
  try {
    // More entries than one batch, so the file is read across pages.
    const people = await members(
      f.owner,
      Array.from({ length: drawBatchLimit - 10 }, (_, index) =>
        index % 3 === 0 ? 2 : 1,
      ),
    );
    const now = { value: commitAt };
    const drawId = await publishDraw(f, now, 3);

    const [proof] = await publishedDrawProofs(f.app);
    assert.ok(proof);
    assert.equal(proof.entryList.href, `/giveaway/draw/${drawId}/entries.csv`);
    assert.equal(proof.entryList.label, giveawayDrawCopy.download(1));

    // The batches: every read is capped at drawBatchLimit, and there is
    // more than one.
    const limits: number[] = [];
    const counting: DatabaseConnection = {
      execute: (statement) => f.app.execute(statement),
      readOne: (statement) => f.app.readOne(statement),
      list: (statement, limit) => {
        limits.push(limit);
        return f.app.list(statement, limit);
      },
    };
    const response = await route(counting)(proof.entryList.href.split('/')[3]!);
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get('Content-Type'),
      'text/csv; charset=utf-8',
    );
    assert.equal(
      response.headers.get('Content-Disposition'),
      `attachment; filename="velskins-draw-${drawId}-entries.csv"`,
    );
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.ok(limits.length >= 2, `${limits.length} batches`);
    assert.ok(limits.every((limit) => limit <= drawBatchLimit));

    // The page's evidence, as `/giveaway/draw` renders it.
    const labels = giveawayDrawCopy.labels;
    const [snapshotHash] = evidence(proof, labels.snapshotHash);
    const [seed] = evidence(proof, labels.seed);
    const [entryCount] = evidence(proof, labels.entryCount);
    const winning = evidence(proof, labels.winningEntries);
    assert.equal(winning.length, 3);

    // Step 1: the file's SHA-256 is the snapshot hash.
    assert.equal(sha256(bytes), snapshotHash);
    const file = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    assert.notEqual(bytes[0], 0xef, 'no BOM');
    assert.ok(!file.includes('\r'));
    assert.ok(!file.includes('"'));
    assert.equal(file.split('\n').length - 2, Number(entryCount));
    assert.equal(
      Number(entryCount),
      people.length + Math.ceil(people.length / 3),
    );

    // The lines are in entry-ID order, one pseudonym per person.
    const rows = file
      .split('\n')
      .slice(1, -1)
      .map((line) => line.split(','));
    const ids = rows.map(([id]) => id!);
    assert.deepEqual(ids, [...ids].sort());
    assert.equal(new Set(ids).size, ids.length);
    for (const [, pseudonym] of rows)
      assert.match(pseudonym!, /^[0-9a-f]{32}$/u);
    assert.equal(new Set(rows.map(([, p]) => p)).size, people.length);

    // Steps 2 to 4: the recomputed winning entries are the published ones.
    assert.deepEqual(recomputeWinners(file, seed!, winning.length), winning);

    // A line added, removed or changed no longer matches the hash.
    const lines = file.split('\n');
    const added = `${file}${randomUUID()},${'0'.repeat(32)}\n`;
    const removed = [...lines.slice(0, 2), ...lines.slice(3)].join('\n');
    const changed = [
      lines[0],
      `${lines[1]!.slice(0, -1)}${lines[1]!.endsWith('0') ? '1' : '0'}`,
      ...lines.slice(2),
    ].join('\n');
    for (const tampered of [added, removed, changed]) {
      assert.notEqual(tampered, file);
      assert.notEqual(sha256(tampered), snapshotHash);
    }

    // Security: no stored member ID, SteamID64, e-mail or name is in it.
    for (const person of people)
      for (const value of [
        person.id,
        person.steamId64,
        person.email,
        person.persona,
      ])
        assert.ok(!file.includes(value), value);
  } finally {
    await f.close();
  }
});

test('E8-05 AC2: the same member has different pseudonyms in two draws, and the entry IDs are shared', async () => {
  const f = await fixture();
  try {
    const people = await members(f.owner, [2, 2, 1, 1, 1]);
    const now = { value: commitAt };
    const first = await publishDraw(f, now, 2);

    // A replaced winner is drawn again by a replacement draw.
    const awards = createAwardService(f.app, {
      flags: { isEnabled: async () => true },
      clock: () => now.value,
      winnerResponseDays: 7,
      prizeHoldDays: 37,
      reportP3: () => {},
    });
    assert.equal(await awards.initialize(), 2);
    const award = await f.owner.readOne<{ id: string }>({
      text: `SELECT id::text FROM giveaway_award WHERE draw_id = $1
             ORDER BY prize_slot`,
      values: [first],
    });
    assert.equal(
      await awards.replaceWinner({
        awardId: award!.id,
        reason: 'x_entry',
        actor: 'founder:test',
      }),
      'recorded',
    );
    const second = await publishDraw(f, now, 1, false);

    const download = route(f.app);
    const file = async (drawId: string) => {
      const response = await download(drawId);
      assert.equal(response.status, 200);
      return new Map(
        (await response.text())
          .split('\n')
          .slice(1, -1)
          .map((line) => line.split(',') as [string, string]),
      );
    };
    const firstList = await file(first);
    const secondList = await file(second);
    const pseudonymOf = async (drawId: string, subscriberId: string) =>
      (
        await f.owner.readOne<{ pseudonym: string }>({
          text: `SELECT pseudonym FROM giveaway_draw_pseudonym
                 WHERE draw_id = $1 AND subscriber_id = $2`,
          values: [drawId, subscriberId],
        })
      )?.pseudonym;

    let inBoth = 0;
    for (const person of people) {
      const one = await pseudonymOf(first, person.id);
      const two = await pseudonymOf(second, person.id);
      assert.ok(one, 'everyone is in the first draw');
      if (two === undefined) continue;
      inBoth += 1;
      assert.notEqual(one, two);
      // The person's entries carry each draw's own pseudonym, under the
      // same stored entry IDs.
      const entries = await f.owner.list<{ id: string }>(
        {
          text: 'SELECT id::text FROM giveaway_entry WHERE subscriber_id = $1',
          values: [person.id],
        },
        10,
      );
      for (const { id } of entries) {
        assert.equal(firstList.get(id), one);
        assert.equal(secondList.get(id), two);
      }
    }
    assert.equal(inBoth, 3);

    // The member's copy of their data carries both pseudonyms.
    const member = people[0]!;
    const exported: { table: string; data: Record<string, unknown> }[] = [];
    for await (const line of exportSubject(f.app, member.id))
      exported.push(JSON.parse(line));
    const own = exported
      .filter((row) => row.table === 'giveaway_draw_pseudonym')
      .map((row) => row.data.pseudonym);
    assert.ok(own.includes(await pseudonymOf(first, member.id)));
  } finally {
    await f.close();
  }
});

test('E8-05: the download gives an empty 404 for an ID that is not a UUID, an unknown or unpublished draw, or a flag off, and checks giveaway.visible itself', async () => {
  const f = await fixture();
  try {
    await members(f.owner, [2, 1, 1]);
    const now = { value: commitAt };
    const { commitment } = await commitDraw(f, now, 2);
    const pending = commitment.id;
    const shown = route(f.app);

    const empty404 = async (response: Response, label: string) => {
      assert.equal(response.status, 404, label);
      assert.equal(await response.text(), '', label);
      assert.equal(response.headers.get('Cache-Control'), 'no-store', label);
      assert.equal(response.headers.get('Content-Disposition'), null, label);
    };
    for (const id of ['draw', `${pending}x`, pending.slice(0, 35), ''])
      await empty404(await shown(id), `not a UUID: ${id}`);
    await empty404(await shown(randomUUID()), 'unknown');
    await empty404(await shown(pending), 'committed, not published');

    // Published, the same ID answers; with either flag off it does not.
    now.value = new Date(commitment.targetRoundAt.getTime() + 1_000);
    assert.equal(await draws(f, now, 2).advancePending(), true);
    assert.equal((await shown(pending)).status, 200);
    assert.equal((await shown(pending.toUpperCase())).status, 200);
    await empty404(
      await route(f.app, {
        'giveaway.visible': true,
        'giveaway.open': false,
      })(pending),
      'giveaway.open off',
    );
    // Where the middleware does not run, the route still hides the list.
    await empty404(
      await route(f.app, {
        'giveaway.visible': false,
        'giveaway.open': true,
      })(pending),
      'giveaway.visible off',
    );
  } finally {
    await f.close();
  }
});

// D-271 item 1: the migration refuses, changing nothing, while any draw
// exists, as 0099 refuses while an exclusion exists (E8-04).

/** A scratch database migrated up to the E8-05 migration, not including it. */
async function beforePublicList(): Promise<
  Fixture & { migrate(): Promise<readonly string[]> }
> {
  const legacy = await mkdtemp(join(tmpdir(), 'velskins-before-e8-05-'));
  try {
    await cp(migrationsDirectory, legacy, {
      recursive: true,
      filter: (path) =>
        path === migrationsDirectory || basename(path) < '0100-',
    });
    const f = await scratchDatabase('m', (owner) =>
      runMigrations(owner, {
        applicationRolePassword: appPassword,
        directory: legacy,
        release: 'before-E8-05',
      }),
    );
    return {
      ...f,
      migrate: () =>
        runMigrations(f.owner, {
          applicationRolePassword: appPassword,
          release: 'E8-05',
        }),
    };
  } finally {
    await rm(legacy, { recursive: true, force: true });
  }
}

async function tableExists(owner: DatabasePool): Promise<boolean> {
  return (
    (
      await owner.readOne<{ found: boolean }>({
        text: "SELECT to_regclass('public.giveaway_draw_pseudonym') IS NOT NULL AS found",
      })
    )?.found === true
  );
}

test('E8-05 the migration refuses and changes nothing while any draw exists', async () => {
  const db = await beforePublicList();
  try {
    await db.owner.execute({
      text: `INSERT INTO giveaway_draw (id, executed_by) VALUES ($1, 'founder:test')`,
      values: [randomUUID()],
    });
    const draws = await db.owner.list(
      { text: 'SELECT * FROM giveaway_draw ORDER BY id' },
      10,
    );
    await assert.rejects(db.migrate(), {
      message:
        'E8-05 does not change the snapshot hash while giveaway_draw holds a draw',
    });
    assert.deepEqual(
      await db.owner.list(
        { text: 'SELECT * FROM giveaway_draw ORDER BY id' },
        10,
      ),
      draws,
    );
    assert.equal(await tableExists(db.owner), false);
    assert.equal(
      await db.owner.readOne({
        text: 'SELECT filename FROM migration_ledger WHERE filename = $1',
        values: [publicList],
      }),
      null,
    );
  } finally {
    await db.close();
  }
});

test('E8-05 the migration adds the insert-only pseudonym table with its checks when no draw exists', async () => {
  const db = await beforePublicList();
  try {
    assert.equal(await tableExists(db.owner), false);
    assert.deepEqual(await db.migrate(), [
      publicList,
      '0101-giveaway-entry-country.sql',
    ]);
    assert.equal(await tableExists(db.owner), true);
    assert.deepEqual(
      await db.owner.readOne<Record<string, boolean>>({
        text: `SELECT
                 has_table_privilege('velskins_app', 'giveaway_draw_pseudonym', 'SELECT') AS select,
                 has_table_privilege('velskins_app', 'giveaway_draw_pseudonym', 'INSERT') AS insert,
                 has_table_privilege('velskins_app', 'giveaway_draw_pseudonym', 'UPDATE') AS update,
                 has_table_privilege('velskins_app', 'giveaway_draw_pseudonym', 'DELETE') AS delete,
                 has_table_privilege('velskins_app', 'giveaway_draw_pseudonym', 'TRUNCATE') AS truncate`,
      }),
      {
        select: true,
        insert: true,
        update: false,
        delete: false,
        truncate: false,
      },
    );
    // No foreign key to subscriber: the pseudonym survives erasure.
    assert.deepEqual(
      (
        await db.owner.list<{ target: string }>(
          {
            text: `SELECT confrelid::regclass::text AS target FROM pg_constraint
                   WHERE conrelid = 'giveaway_draw_pseudonym'::regclass
                     AND contype = 'f'`,
          },
          10,
        )
      ).map((row) => row.target),
      ['giveaway_draw'],
    );
    const drawId = randomUUID();
    await db.owner.execute({
      text: `INSERT INTO giveaway_draw (id, executed_by) VALUES ($1, 'founder:test')`,
      values: [drawId],
    });
    const insert = (subscriberId: string, pseudonym: string) =>
      db.app.execute({
        text: `INSERT INTO giveaway_draw_pseudonym (draw_id, subscriber_id, pseudonym)
               VALUES ($1, $2, $3)`,
        values: [drawId, subscriberId, pseudonym],
      });
    const person = randomUUID();
    assert.equal(await insert(person, 'a'.repeat(32)), 1);
    await assert.rejects(insert(randomUUID(), 'A'.repeat(32)), {
      code: '23514',
    });
    await assert.rejects(insert(randomUUID(), 'a'.repeat(31)), {
      code: '23514',
    });
    await assert.rejects(insert(person, 'b'.repeat(32)), { code: '23505' });
    await assert.rejects(insert(randomUUID(), 'a'.repeat(32)), {
      code: '23505',
    });
  } finally {
    await db.close();
  }
});
