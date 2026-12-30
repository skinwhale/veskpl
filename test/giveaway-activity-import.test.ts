import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type { APIContext } from 'astro';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { adminCopy } from '../src/copy/admin.ts';
import { createEntryReviewRoute } from '../src/pages/api/admin/giveaway/entries/[id]/review.ts';
import {
  createActivityCheckService,
  entryExclusionGrounds,
} from '../src/server/giveaway/activity-check.ts';
import {
  activityFileHeader,
  activityFileMaxBytes,
  activityFileMaxRows,
  activityListPageSize,
  createActivityImportHandler,
  createActivityImportService,
  createActivityListHandler,
  createAwardReviewHandler,
  createXPostCheckHandler,
  parseActivityFile,
} from '../src/server/giveaway/activity-import.ts';
import { seedGiveawayEntryRows } from './helpers/giveaway-entry-rows.ts';
import { seedSteamMember } from './helpers/steam-member-fixture.ts';
import { freshSteamId } from './helpers/steam-profile-fixture.ts';

// E8-03 (OQ-18, D-263): the activity-check import. A valid file lists the
// referral entries whose friend is missing from it or never traded; a person
// then decides each one through E4-09's record. Any break refuses the whole
// file and changes nothing.

const baseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const rulesVersion = 'VS-GW1-20270115-r1';
const freeze = new Date('2027-03-01T12:00:00.000Z');
const afterFreeze = new Date('2027-03-02T09:00:00.000Z');
const actor = 'admin:founder';
const encoder = new TextEncoder();

interface Fixture {
  owner: DatabasePool;
  app: DatabasePool;
  close(): Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const name = `velskins_e803_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(baseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword: appPassword,
    release: 'e8-03-activity-import-test',
  });
  const app = createPool(appUrl.toString());
  return {
    owner,
    app,
    async close() {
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

function service(
  db: DatabasePool,
  options: {
    readonly enabled?: boolean;
    readonly now?: Date;
    readonly freezeAt?: Date | null;
  } = {},
) {
  return createActivityImportService(db, {
    flags: { isEnabled: async () => options.enabled ?? true },
    clock: () => options.now ?? afterFreeze,
    freezeAt: () =>
      options.freezeAt === undefined ? freeze : options.freezeAt,
    drawCheck: async () => ({ xPostUrl: null }),
  });
}

function csv(rows: readonly string[], ending = '\n'): Uint8Array<ArrayBuffer> {
  return encoder.encode(
    [activityFileHeader, ...rows].join(ending) + (rows.length ? ending : ''),
  );
}

/** A referrer with one referral entry per friend; base entry included. */
async function referrals(
  db: Fixture,
  friends: number,
): Promise<{
  readonly referrer: string;
  readonly entries: readonly { entry: string; steamId64: string }[];
}> {
  const referrer = (await seedSteamMember(db.owner, afterFreeze)).id;
  const people = [];
  for (let index = 0; index < friends; index += 1)
    people.push(await seedSteamMember(db.owner, afterFreeze));
  await seedGiveawayEntryRows(db.owner, referrer, friends + 1, {
    referredIds: people.map((person) => person.id),
    rulesVersion,
  });
  const rows = await db.owner.list<{ entry: string; steam_id64: string }>(
    {
      text: `SELECT entry.id::text AS entry, friend.steam_id64
             FROM giveaway_entry entry
             JOIN referral_edge edge ON edge.id = entry.source_edge_id
             JOIN subscriber friend ON friend.id = edge.referred_id
             WHERE entry.subscriber_id = $1 AND entry.method = 'referral'
             ORDER BY entry.id`,
      values: [referrer],
    },
    friends + 1,
  );
  return {
    referrer,
    entries: rows.map((row) => ({
      entry: row.entry,
      steamId64: row.steam_id64,
    })),
  };
}

async function listed(db: Fixture): Promise<string[]> {
  const rows = await db.owner.list<{ entry_id: string }>(
    {
      text: 'SELECT entry_id::text FROM giveaway_activity_list ORDER BY entry_id',
    },
    10_000,
  );
  return rows.map((row) => row.entry_id);
}

async function counts(db: Fixture) {
  return db.owner.readOne<{
    imports: number;
    list: number;
    reviews: number;
    audits: number;
  }>({
    text: `SELECT (SELECT count(*)::int FROM giveaway_activity_import) AS imports,
                  (SELECT count(*)::int FROM giveaway_activity_list) AS list,
                  (SELECT count(*)::int FROM giveaway_entry_review) AS reviews,
                  (SELECT count(*)::int FROM audit_log) AS audits`,
  });
}

async function commitSnapshot(owner: DatabasePool): Promise<void> {
  const drawId = randomUUID();
  await owner.execute({
    text: 'INSERT INTO giveaway_draw (id, executed_by) VALUES ($1, $2)',
    values: [drawId, 'admin:test'],
  });
  await owner.execute({
    text: `UPDATE giveaway_draw SET snapshot_committed_at = $2,
             entry_snapshot_hash = decode($3, 'hex'), snapshot_count = 0,
             prize_count = 1, rules_version = $4,
             rules_sha256 = decode($5, 'hex'),
             drand_chain_hash = decode($6, 'hex'), drand_chain_info = '{}'::jsonb,
             target_round = 1, target_round_at = $7
           WHERE id = $1`,
    values: [
      drawId,
      afterFreeze,
      'cd'.repeat(32),
      rulesVersion,
      'ab'.repeat(32),
      'ef'.repeat(32),
      new Date(afterFreeze.getTime() + 6 * 60_000),
    ],
  });
}

const steamA = '76561198000000011';
const steamB = '76561198000000012';

test('the parser accepts the strict format: BOM, CRLF or LF, optional final newline, header only', () => {
  const rows = [
    `${steamA},2027-02-03T04:05:06Z,3`,
    `${steamB},,0`,
    '76561198000000013,2027-02-03T04:05:06.123Z,1',
  ];
  for (const bytes of [
    csv(rows),
    csv(rows, '\r\n'),
    encoder.encode(`${activityFileHeader}\n${rows.join('\n')}`),
    new Uint8Array([0xef, 0xbb, 0xbf, ...csv(rows)]),
  ]) {
    const result = parseActivityFile(bytes);
    assert.ok(result.ok);
    assert.equal(result.rowCount, 3);
    assert.deepEqual([...result.active].sort(), [steamA, '76561198000000013']);
  }
  for (const header of [
    encoder.encode(activityFileHeader),
    encoder.encode(`${activityFileHeader}\n`),
    encoder.encode(`${activityFileHeader}\r\n`),
  ]) {
    const result = parseActivityFile(header);
    assert.ok(result.ok);
    assert.equal(result.rowCount, 0);
    assert.equal(result.active.size, 0);
  }
});

test('the parser refuses every break of the format with its line number only', () => {
  const good = `${steamA},2027-02-03T04:05:06Z,3`;
  const cases: [string, Uint8Array, number | null][] = [
    ['empty file', new Uint8Array(), 1],
    [
      'wrong header',
      encoder.encode(`steam_id64,completed_trades,first_trade_at\n${good}\n`),
      1,
    ],
    [
      'header with spaces',
      encoder.encode(`steam_id64, first_trade_at, completed_trades\n`),
      1,
    ],
    ['blank line', encoder.encode(`${activityFileHeader}\n${good}\n\n`), 3],
    [
      'blank line between rows',
      encoder.encode(`${activityFileHeader}\n\n${good}\n`),
      2,
    ],
    ['two fields', csv([`${steamA},3`]), 2],
    ['four fields', csv([`${good},1`]), 2],
    ['quoted field', csv([`"${steamA}",2027-02-03T04:05:06Z,3`]), 2],
    [
      'bad SteamID64',
      csv([good, '7656119800000001,2027-02-03T04:05:06Z,3']),
      3,
    ],
    ['SteamID64 with a letter', csv(['7656119800000001x,,0']), 2],
    ['duplicate SteamID64', csv([good, `${steamB},,0`, `${steamA},,0`]), 4],
    ['negative trades', csv([`${steamA},2027-02-03T04:05:06Z,-1`]), 2],
    ['decimal trades', csv([`${steamA},2027-02-03T04:05:06Z,1.5`]), 2],
    ['empty trades', csv([`${steamA},2027-02-03T04:05:06Z,`]), 2],
    ['offset timestamp', csv([`${steamA},2027-02-03T04:05:06+01:00,3`]), 2],
    ['date only', csv([`${steamA},2027-02-03,3`]), 2],
    ['impossible month', csv([`${steamA},2027-13-03T04:05:06Z,3`]), 2],
    ['date with zero trades', csv([`${steamA},2027-02-03T04:05:06Z,0`]), 2],
    ['no date with trades', csv([`${steamA},,2`]), 2],
    ['invalid UTF-8', new Uint8Array([...csv([good]), 0xff, 0x0a]), 3],
    ['oversize', new Uint8Array(activityFileMaxBytes + 1), null],
  ];
  for (const [label, bytes, line] of cases) {
    const result = parseActivityFile(bytes);
    assert.deepEqual(result, { ok: false, line }, label);
  }
});

test('the parser takes 100,000 rows and refuses the 100,001st by its line', () => {
  const rows = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `${(76561198000000000n + BigInt(index + 1)).toString()},,0`,
    );
  const atCap = parseActivityFile(csv(rows(activityFileMaxRows)));
  assert.ok(atCap.ok);
  assert.equal(atCap.rowCount, activityFileMaxRows);
  assert.deepEqual(parseActivityFile(csv(rows(activityFileMaxRows + 1))), {
    ok: false,
    line: activityFileMaxRows + 2,
  });
});

test('AC1 and AC3: a valid file lists exactly the referral entries whose friend is missing or never traded; the import excludes nothing; importing it again changes nothing', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 4);
    // A referral entry whose friend has no SteamID64 (an e-mail-only row).
    const other = (await seedSteamMember(db.owner, afterFreeze)).id;
    await seedGiveawayEntryRows(db.owner, other, 2, { rulesVersion });
    const noSteam = (await db.owner.readOne<{ id: string }>({
      text: `SELECT id::text FROM giveaway_entry
               WHERE subscriber_id = $1 AND method = 'referral'`,
      values: [other],
    }))!.id;
    const [traded, zero, missing, alsoTraded] = entries;
    const file = csv([
      `${traded!.steamId64},2027-02-03T04:05:06Z,5`,
      `${zero!.steamId64},,0`,
      `${alsoTraded!.steamId64},2027-02-10T00:00:00Z,1`,
      `${freshSteamId()},2027-02-11T00:00:00Z,7`,
    ]);
    const imports = service(db.app);
    assert.deepEqual(await imports.importFile({ actor, bytes: file }), {
      kind: 'imported',
      rows: 4,
      listed: 3,
      unchanged: false,
    });
    assert.deepEqual(
      await listed(db),
      [zero!.entry, missing!.entry, noSteam].sort(),
    );
    const audit = await db.owner.list<{
      actor: string;
      subject_type: string;
      detail: Record<string, unknown>;
    }>(
      {
        text: `SELECT actor, subject_type, detail FROM audit_log
               WHERE action = 'giveaway.activity_imported'`,
      },
      10,
    );
    assert.deepEqual(audit, [
      {
        actor,
        subject_type: 'giveaway_activity_import',
        detail: {
          file_sha256: createHash('sha256').update(file).digest('hex'),
          row_count: 4,
          listed_count: 3,
        },
      },
    ]);
    // The import excludes nothing: no decision exists until a person makes one.
    assert.equal((await counts(db))!.reviews, 0);
    const stored = await db.owner.readOne<Record<string, unknown>>({
      text: 'SELECT * FROM giveaway_activity_import',
    });
    assert.deepEqual(Object.keys(stored!).sort(), [
      'file_sha256',
      'id',
      'imported_at',
      'imported_by',
      'listed_count',
      'row_count',
    ]);
    assert.equal(stored!.imported_by, actor);

    const before = await counts(db);
    assert.deepEqual(await imports.importFile({ actor, bytes: file }), {
      kind: 'imported',
      rows: 4,
      listed: 3,
      unchanged: true,
    });
    assert.deepEqual(await counts(db), before);

    // A person decides through E4-09's record, audited with the actor.
    const checks = createActivityCheckService(db.app, {
      flags: { isEnabled: async () => true },
      clock: () => afterFreeze,
    });
    assert.equal(
      await checks.reviewEntry({
        entryId: zero!.entry,
        decision: 'excluded',
        ground: 'duplicate_identity',
        reason: 'The invited friend is the referrer’s second account.',
        actor: 'admin:reviewer',
      }),
      'recorded',
    );
    assert.deepEqual(
      await db.owner.readOne({
        text: `SELECT actor, action FROM audit_log
               WHERE action = 'giveaway.entry_excluded'`,
      }),
      { actor: 'admin:reviewer', action: 'giveaway.entry_excluded' },
    );

    // A different file replaces the list in one audited write; the recorded
    // decision is untouched.
    const second = csv([`${traded!.steamId64},,0`]);
    assert.deepEqual(await imports.importFile({ actor, bytes: second }), {
      kind: 'imported',
      rows: 1,
      listed: 5,
      unchanged: false,
    });
    assert.deepEqual(
      await listed(db),
      [...entries.map((entry) => entry.entry), noSteam].sort(),
    );
    assert.deepEqual(
      await db.owner.readOne({
        text: 'SELECT decision, reviewed_by FROM giveaway_entry_review',
      }),
      { decision: 'excluded', reviewed_by: 'admin:reviewer' },
    );
    assert.equal(
      (
        await db.owner.readOne<{ count: number }>({
          text: `SELECT count(*)::int AS count FROM audit_log
                 WHERE action = 'giveaway.activity_imported'`,
        })
      )?.count,
      2,
    );
    // The list points at the latest import only.
    assert.deepEqual(
      await db.owner.list(
        {
          text: `SELECT DISTINCT import_id::text FROM giveaway_activity_list`,
        },
        10,
      ),
      [
        await db.owner.readOne({
          text: 'SELECT max(id)::text AS import_id FROM giveaway_activity_import',
        }),
      ],
    );

    // The first file again is a different file than the latest: it applies.
    assert.equal(
      (await imports.importFile({ actor, bytes: file })).kind,
      'imported',
    );
    assert.deepEqual(
      await listed(db),
      [zero!.entry, missing!.entry, noSteam].sort(),
    );
  } finally {
    await db.close();
  }
});

test('AC2: a malformed row, a wrong header or a duplicate SteamID64 rejects the whole file and changes nothing', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 2);
    const imports = service(db.app);
    const good = csv([`${entries[0]!.steamId64},,0`]);
    assert.equal(
      (await imports.importFile({ actor, bytes: good })).kind,
      'imported',
    );
    const before = await counts(db);
    const beforeList = await listed(db);
    for (const [bytes, line] of [
      [
        csv([
          `${entries[0]!.steamId64},2027-02-03T04:05:06Z,2`,
          `${entries[1]!.steamId64},2027-02-03T04:05:06Z,x`,
        ]),
        3,
      ],
      [
        encoder.encode(
          `steam_id64,first_trade_at\n${entries[0]!.steamId64},\n`,
        ),
        1,
      ],
      [
        csv([
          `${entries[0]!.steamId64},2027-02-03T04:05:06Z,2`,
          `${entries[0]!.steamId64},2027-02-03T04:05:06Z,2`,
        ]),
        3,
      ],
    ] as const) {
      assert.deepEqual(await imports.importFile({ actor, bytes }), {
        kind: 'refused',
        line,
      });
      assert.deepEqual(await counts(db), before);
      assert.deepEqual(await listed(db), beforeList);
    }
  } finally {
    await db.close();
  }
});

test('an import is refused before the close of entries and after the activity check or a draw snapshot, by the service and by the triggers', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 1);
    const file = csv([`${entries[0]!.steamId64},,0`]);
    for (const options of [
      { freezeAt: null },
      { now: new Date(freeze.getTime() - 1) },
    ]) {
      assert.deepEqual(
        await service(db.app, options).importFile({ actor, bytes: file }),
        { kind: 'too_early' },
      );
    }
    assert.equal(
      (
        await service(db.app, { now: freeze }).importFile({
          actor,
          bytes: file,
        })
      ).kind,
      'imported',
    );
    const importId = (await db.owner.readOne<{ id: string }>({
      text: 'SELECT id::text FROM giveaway_activity_import',
    }))!.id;

    // A non-referral entry is never listed.
    const base = (await db.owner.readOne<{ id: string }>({
      text: "SELECT id::text FROM giveaway_entry WHERE method = 'base'",
    }))!.id;
    await assert.rejects(
      db.app.execute({
        text: 'INSERT INTO giveaway_activity_list (entry_id, import_id) VALUES ($1, $2)',
        values: [base, importId],
      }),
      /only a referral entry is listed/u,
    );
    // The import record is insert-only and needs a person.
    await assert.rejects(
      db.owner.execute({
        text: 'UPDATE giveaway_activity_import SET listed_count = 0',
      }),
      /insert-only/u,
    );
    await assert.rejects(
      db.app.execute({
        text: `INSERT INTO giveaway_activity_import
                 (file_sha256, row_count, listed_count, imported_by, imported_at)
               VALUES ($1, 0, 0, 'system:import', now())`,
        values: ['0'.repeat(64)],
      }),
    );
    await assert.rejects(
      service(db.app).importFile({ actor: 'system:import', bytes: file }),
      TypeError,
    );

    const checks = createActivityCheckService(db.app, {
      flags: { isEnabled: async () => true },
      clock: () => afterFreeze,
    });
    assert.equal(await checks.complete('admin:founder'), 'recorded');
    const before = await counts(db);
    assert.deepEqual(
      await service(db.app).importFile({
        actor,
        bytes: csv([`${entries[0]!.steamId64},2027-02-03T04:05:06Z,1`]),
      }),
      { kind: 'closed' },
    );
    assert.deepEqual(await counts(db), before);
    await assert.rejects(
      db.app.execute({ text: 'DELETE FROM giveaway_activity_list' }),
      /activity check is already recorded/u,
    );
  } finally {
    await db.close();
  }

  const drawn = await fixture();
  try {
    const { entries } = await referrals(drawn, 1);
    await commitSnapshot(drawn.owner);
    assert.deepEqual(
      await service(drawn.app).importFile({
        actor,
        bytes: csv([`${entries[0]!.steamId64},,0`]),
      }),
      { kind: 'closed' },
    );
    await assert.rejects(
      drawn.app.execute({
        text: `INSERT INTO giveaway_activity_import
                 (file_sha256, row_count, listed_count, imported_by, imported_at)
               VALUES ($1, 0, 0, $2, now())`,
        values: ['0'.repeat(64), actor],
      }),
      /draw snapshot is already committed/u,
    );
    assert.equal((await counts(drawn))!.imports, 0);
  } finally {
    await drawn.close();
  }
});

test('concurrent imports of one file serialise on the ledger lock: one import, one audit row', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 3);
    const file = csv([`${entries[0]!.steamId64},2027-02-03T04:05:06Z,1`]);
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        service(db.app).importFile({ actor, bytes: file }),
      ),
    );
    assert.deepEqual(
      results
        .map((result) =>
          result.kind === 'imported' ? result.unchanged : result.kind,
        )
        .sort(),
      [false, true, true, true, true, true],
    );
    const after = await counts(db);
    assert.equal(after!.imports, 1);
    assert.equal(after!.list, 2);
    assert.equal(
      (
        await db.owner.readOne<{ count: number }>({
          text: `SELECT count(*)::int AS count FROM audit_log
                 WHERE action = 'giveaway.activity_imported'`,
        })
      )?.count,
      1,
    );
  } finally {
    await db.close();
  }
});

test('the list is written in batches and read in pages of 500 with the friend SteamID64 through the referral and each decision', async () => {
  const db = await fixture();
  try {
    const referrer = (await seedSteamMember(db.owner, afterFreeze)).id;
    // 1,203 referral entries whose friends have no SteamID64: every one is
    // listed, across two write batches and three read pages.
    await seedGiveawayEntryRows(db.owner, referrer, 1_204, { rulesVersion });
    const { entries } = await referrals(db, 1);
    const imports = service(db.app);
    assert.deepEqual(await imports.importFile({ actor, bytes: csv([]) }), {
      kind: 'imported',
      rows: 0,
      listed: 1_204,
      unchanged: false,
    });
    const checks = createActivityCheckService(db.app, {
      flags: { isEnabled: async () => true },
      clock: () => afterFreeze,
    });
    assert.equal(
      await checks.reviewEntry({
        entryId: entries[0]!.entry,
        decision: 'kept',
        ground: null,
        reason: null,
        actor: 'admin:reviewer',
      }),
      'recorded',
    );
    const handle = createActivityListHandler(imports);
    const seen: {
      entry_id: string;
      referred_steam_id64: string | null;
      decision: string | null;
    }[] = [];
    let cursor: string | null = null;
    let pages = 0;
    let importedAt: unknown;
    do {
      const url = new URL(
        'https://velskins.test/api/admin/giveaway/activity-import',
      );
      if (cursor !== null) url.searchParams.set('cursor', cursor);
      const response = await handle({ url });
      assert.equal(response.status, 200);
      const body = (await response.json()) as {
        activity_list: {
          notice: string;
          imported_at: string;
          entries: typeof seen;
          next_cursor: string | null;
        };
      };
      assert.ok(body.activity_list.entries.length <= activityListPageSize);
      // E8-04: the list says that it only starts a check.
      assert.equal(
        body.activity_list.notice,
        adminCopy.giveaway.activityListNotice,
      );
      importedAt = body.activity_list.imported_at;
      seen.push(...body.activity_list.entries);
      cursor = body.activity_list.next_cursor;
      pages += 1;
    } while (cursor !== null);
    assert.equal(pages, 3);
    assert.equal(importedAt, afterFreeze.toISOString());
    assert.equal(seen.length, 1_204);
    assert.deepEqual(
      seen.map((entry) => entry.entry_id),
      [...seen.map((entry) => entry.entry_id)].sort(),
    );
    assert.deepEqual(
      seen.find((entry) => entry.entry_id === entries[0]!.entry),
      {
        entry_id: entries[0]!.entry,
        referred_steam_id64: entries[0]!.steamId64,
        decision: 'kept',
      },
    );
    assert.equal(
      seen.filter((entry) => entry.referred_steam_id64 === null).length,
      1_203,
    );

    const bad = await handle({
      url: new URL(
        'https://velskins.test/api/admin/giveaway/activity-import?cursor=x',
      ),
    });
    assert.equal(bad.status, 400);
  } finally {
    await db.close();
  }
});

test('POST activity-import answers the counts, and a refused file names its line and nothing from the file', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 2);
    const handle = createActivityImportHandler(service(db.app));
    const post = (body: BodyInit, type = 'text/csv; charset=utf-8') =>
      handle({
        actor,
        request: new Request(
          'https://velskins.test/api/admin/giveaway/activity-import',
          {
            method: 'POST',
            headers: { 'Content-Type': type },
            body,
          },
        ),
      });
    const ok = await post(
      csv([`${entries[0]!.steamId64},2027-02-03T04:05:06Z,4`]),
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), {
      activity_import: { rows: 1, listed: 1, unchanged: false },
    });
    const again = await post(
      csv([`${entries[0]!.steamId64},2027-02-03T04:05:06Z,4`]),
    );
    assert.deepEqual(await again.json(), {
      activity_import: { rows: 1, listed: 1, unchanged: true },
    });

    const secret = entries[1]!.steamId64;
    const refused = await post(
      csv([`${entries[0]!.steamId64},,0`, `${secret},2027-99-03T04:05:06Z,4`]),
    );
    assert.equal(refused.status, 400);
    const body = (await refused.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(body.error.code, 'invalid_input');
    assert.match(body.error.message, /\bline 3\b/u);
    assert.ok(!body.error.message.includes(secret));
    assert.ok(!body.error.message.includes('2027-99'));

    for (const response of [
      await post(csv([]), 'application/json'),
      await post(new Uint8Array(activityFileMaxBytes + 1)),
    ]) {
      assert.equal(response.status, 400);
      assert.equal(
        ((await response.json()) as { error: { code: string } }).error.code,
        'invalid_input',
      );
    }
    const early = createActivityImportHandler(
      service(db.app, { freezeAt: null }),
    );
    const tooEarly = await early({
      actor,
      request: new Request('https://velskins.test/x', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        body: csv([]),
      }),
    });
    assert.equal(tooEarly.status, 400);
    assert.equal((await counts(db))!.imports, 1);
  } finally {
    await db.close();
  }
});

test('flag off: all four routes answer 503 unavailable and read and write nothing', async () => {
  const untouchable = new Proxy({} as DatabasePool, {
    get() {
      throw new Error('the database was used while giveaway.open is off');
    },
  });
  let drawChecks = 0;
  const off = createActivityImportService(untouchable, {
    flags: { isEnabled: async (flag) => flag !== 'giveaway.open' },
    clock: () => afterFreeze,
    freezeAt: () => freeze,
    drawCheck: async () => {
      drawChecks += 1;
      return { xPostUrl: null };
    },
  });
  const id = randomUUID();
  const csvRequest = new Request('https://velskins.test/a', {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv' },
    body: csv([`${steamA},,0`]),
  });
  const jsonRequest = new Request('https://velskins.test/b', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outcome: 'passed' }),
  });
  const responses = [
    await createActivityImportHandler(off)({ actor, request: csvRequest }),
    await createActivityListHandler(off)({
      url: new URL('https://velskins.test/api/admin/giveaway/activity-import'),
    }),
    await createAwardReviewHandler(off)({ id }),
    await createXPostCheckHandler(off)({ actor, id, request: jsonRequest }),
  ];
  for (const response of responses) {
    assert.equal(response.status, 503);
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      'unavailable',
    );
  }
  assert.equal(csvRequest.bodyUsed, false);
  assert.equal(jsonRequest.bodyUsed, false);
  assert.equal(drawChecks, 0);
  // The service itself refuses as well, before any read.
  assert.deepEqual(await off.importFile({ actor, bytes: csv([]) }), {
    kind: 'disabled',
  });
  assert.equal(await off.list(null), 'disabled');
  assert.equal(await off.awardReview(id), 'disabled');
  assert.equal(
    await off.recordXPost({ awardId: id, outcome: 'passed', actor }),
    'disabled',
  );
});

// E8-04 (D-269): lack of trading is never a ground. An exclusion names one
// ground from the closed list (FOUNDER-INPUT P-057), a kept decision names
// none, and the route and the database refuse anything else.

function reviewContext(entryId: string, body: unknown): APIContext {
  return {
    locals: { adminActor: 'admin:reviewer' },
    params: { id: entryId },
    request: new Request(
      `https://velskins.test/api/admin/giveaway/entries/${entryId}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),
  } as unknown as APIContext;
}

async function reviews(db: Fixture) {
  return db.owner.list<{
    entry_id: string;
    decision: string;
    ground: string | null;
    reviewed_by: string;
    reason: string | null;
  }>(
    {
      text: `SELECT entry_id::text, decision, ground, reviewed_by, reason
             FROM giveaway_entry_review ORDER BY entry_id`,
    },
    100,
  );
}

test('E8-04 the grounds are exactly the P-057 list, and lack of trading is not one', () => {
  assert.deepEqual(
    [...entryExclusionGrounds],
    ['self_referral', 'duplicate_identity', 'fake_account'],
  );
  for (const text of [
    adminCopy.giveaway.entryReviewInvalid,
    adminCopy.giveaway.activityListNotice,
  ]) {
    for (const ground of entryExclusionGrounds)
      assert.ok(text.includes(ground));
    assert.match(text, /never a ground/u);
  }
});

test('E8-04 the review route: each ground excludes; a missing, unknown or blank ground, or a ground on kept, is refused and changes nothing', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 5);
    const ids = entries.map((entry) => entry.entry);
    const route = createEntryReviewRoute(
      createActivityCheckService(db.app, {
        flags: { isEnabled: async () => true },
        clock: () => afterFreeze,
      }),
    );
    const post = async (entryId: string, body: unknown) => {
      const response = await route(reviewContext(entryId, body));
      return {
        status: response.status,
        body: (await response.json()) as Record<string, unknown>,
      };
    };
    const refused = {
      status: 400,
      body: {
        error: {
          code: 'invalid_input',
          message: adminCopy.giveaway.entryReviewInvalid,
        },
      },
    };
    const reason = 'Seen by the reviewer.';

    const before = await counts(db);
    for (const [label, body] of [
      ['no ground', { decision: 'excluded', reason }],
      ['null ground', { decision: 'excluded', ground: null, reason }],
      ['blank ground', { decision: 'excluded', ground: '', reason }],
      ['spaces', { decision: 'excluded', ground: ' ', reason }],
      ['unknown', { decision: 'excluded', ground: 'no_trade', reason }],
      ['inactive', { decision: 'excluded', ground: 'inactive', reason }],
      ['case', { decision: 'excluded', ground: 'Fake_Account', reason }],
      ['kept, valid ground', { decision: 'kept', ground: 'fake_account' }],
      ['kept, unknown ground', { decision: 'kept', ground: 'no_trade' }],
      ['kept, blank ground', { decision: 'kept', ground: '' }],
      ['kept, null ground', { decision: 'kept', ground: null }],
    ] as const)
      assert.deepEqual(await post(ids[0]!, body), refused, label);
    assert.deepEqual(await counts(db), before);
    assert.deepEqual(await reviews(db), []);

    for (const [index, ground] of entryExclusionGrounds.entries())
      assert.deepEqual(
        await post(ids[index]!, { decision: 'excluded', ground, reason }),
        {
          status: 200,
          body: {
            entry_review: { entry_id: ids[index], decision: 'excluded' },
          },
        },
        ground,
      );
    assert.deepEqual(await post(ids[3]!, { decision: 'kept' }), {
      status: 200,
      body: { entry_review: { entry_id: ids[3], decision: 'kept' } },
    });
    // A kept entry may still carry its typed reason.
    assert.deepEqual(await post(ids[4]!, { decision: 'kept', reason }), {
      status: 200,
      body: { entry_review: { entry_id: ids[4], decision: 'kept' } },
    });

    const expected = new Map<string, string | null>([
      [ids[0]!, 'self_referral'],
      [ids[1]!, 'duplicate_identity'],
      [ids[2]!, 'fake_account'],
      [ids[3]!, null],
      [ids[4]!, null],
    ]);
    assert.deepEqual(
      await reviews(db),
      [...expected]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([entryId, ground]) => ({
          entry_id: entryId,
          decision: ground === null ? 'kept' : 'excluded',
          ground,
          reviewed_by: 'admin:reviewer',
          reason: entryId === ids[3] ? null : reason,
        })),
    );
    // The audit row carries the ground as it carries the decision.
    const audits = await db.owner.list<{
      subject_id: string;
      action: string;
      detail: Record<string, unknown>;
    }>(
      {
        text: `SELECT subject_id, action, detail FROM audit_log
               WHERE action LIKE 'giveaway.entry_%' ORDER BY subject_id`,
      },
      10,
    );
    assert.deepEqual(
      audits,
      [...expected]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([entryId, ground]) =>
          ground === null
            ? {
                subject_id: entryId,
                action: 'giveaway.entry_kept',
                detail: { decision: 'kept' },
              }
            : {
                subject_id: entryId,
                action: 'giveaway.entry_excluded',
                detail: { decision: 'excluded', ground },
              },
        ),
    );
  } finally {
    await db.close();
  }
});

test('E8-04 the service refuses a ground on kept and an exclusion without one from the list', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 1);
    const checks = createActivityCheckService(db.app, {
      flags: { isEnabled: async () => true },
      clock: () => afterFreeze,
    });
    for (const [decision, ground] of [
      ['kept', 'fake_account'],
      ['excluded', null],
      ['excluded', ''],
      ['excluded', 'no_trade'],
    ] as const)
      await assert.rejects(
        checks.reviewEntry({
          entryId: entries[0]!.entry,
          decision,
          ground,
          reason: 'Seen by the reviewer.',
          actor: 'admin:reviewer',
        }),
        TypeError,
        `${decision} ${String(ground)}`,
      );
    assert.equal((await counts(db))!.reviews, 0);
  } finally {
    await db.close();
  }
});

test('E8-04 the database: each ground on an exclusion is accepted; a missing, unknown or blank ground, or a ground on kept, is refused', async () => {
  const db = await fixture();
  try {
    const { entries } = await referrals(db, 5);
    const ids = entries.map((entry) => entry.entry);
    const insert = (
      entryId: string,
      decision: string,
      ground: string | null,
      reason: string | null = 'Seen by the reviewer.',
    ) =>
      db.app.execute({
        text: `INSERT INTO giveaway_entry_review
                 (entry_id, decision, ground, reviewed_by, reason, reviewed_at)
               VALUES ($1, $2, $3, 'admin:reviewer', $4, $5)`,
        values: [entryId, decision, ground, reason, afterFreeze],
      });
    const checkViolation = { code: '23514' };
    for (const [decision, ground] of [
      ['excluded', null],
      ['excluded', ''],
      ['excluded', ' '],
      ['excluded', 'no_trade'],
      ['excluded', 'FAKE_ACCOUNT'],
      ['kept', 'fake_account'],
      ['kept', 'no_trade'],
      ['kept', ''],
    ] as const)
      await assert.rejects(
        insert(ids[0]!, decision, ground),
        checkViolation,
        `${decision} ${String(ground)}`,
      );
    assert.deepEqual(await reviews(db), []);

    for (const [index, ground] of entryExclusionGrounds.entries())
      assert.equal(await insert(ids[index]!, 'excluded', ground), 1, ground);
    assert.equal(await insert(ids[3]!, 'kept', null, null), 1);
    // The exclusion-reason check stays: a ground does not replace the reason.
    await assert.rejects(
      insert(ids[4]!, 'excluded', 'fake_account', null),
      checkViolation,
    );
    assert.deepEqual(
      (await reviews(db)).map((row) => [row.decision, row.ground]).sort(),
      [
        ['excluded', 'duplicate_identity'],
        ['excluded', 'fake_account'],
        ['excluded', 'self_referral'],
        ['kept', null],
      ],
    );
  } finally {
    await db.close();
  }
});

// D-269 item 3: the migration refuses, changing nothing, while any
// exclusion exists, as 0098 refuses (E4-13 item 4).

const exclusionGround = '0099-giveaway-exclusion-ground.sql';
const migrationsDirectory = fileURLToPath(
  new URL('../src/server/db/migrations/', import.meta.url),
);

/** A scratch database migrated up to the E8-04 migration, not including it. */
async function beforeExclusionGround(): Promise<
  Fixture & { migrate(): Promise<readonly string[]> }
> {
  const name = `velskins_e804_${randomUUID().replaceAll('-', '')}`;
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
  const legacy = await mkdtemp(join(tmpdir(), 'velskins-before-e8-04-'));
  try {
    await cp(migrationsDirectory, legacy, {
      recursive: true,
      filter: (path) =>
        path === migrationsDirectory || basename(path) < '0099-',
    });
    await runMigrations(owner, {
      applicationRolePassword: appPassword,
      directory: legacy,
      release: 'before-E8-04',
    });
  } catch (error) {
    await close();
    throw error;
  } finally {
    await rm(legacy, { recursive: true, force: true });
  }
  return {
    owner,
    app,
    close,
    migrate: () =>
      runMigrations(owner, {
        applicationRolePassword: appPassword,
        release: 'E8-04',
      }),
  };
}

async function reviewColumns(owner: DatabasePool): Promise<string[]> {
  return (
    await owner.list<{ column_name: string }>(
      {
        text: `SELECT column_name FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'giveaway_entry_review'
               ORDER BY column_name`,
      },
      20,
    )
  ).map((row) => row.column_name);
}

async function reviewConstraints(owner: DatabasePool): Promise<string[]> {
  return (
    await owner.list<{ conname: string }>(
      {
        text: `SELECT conname FROM pg_constraint
               WHERE conrelid = 'giveaway_entry_review'::regclass
               ORDER BY conname`,
      },
      20,
    )
  ).map((row) => row.conname);
}

test('E8-04 the migration refuses and changes nothing while an exclusion exists', async () => {
  const db = await beforeExclusionGround();
  try {
    const { entries } = await referrals(db, 2);
    await db.owner.execute({
      text: `INSERT INTO giveaway_entry_review
               (entry_id, decision, reviewed_by, reason, reviewed_at)
             VALUES ($1, 'excluded', 'admin:reviewer', 'Seen.', $3),
                    ($2, 'kept', 'admin:reviewer', NULL, $3)`,
      values: [entries[0]!.entry, entries[1]!.entry, afterFreeze],
    });
    const rows = await db.owner.list(
      { text: 'SELECT * FROM giveaway_entry_review ORDER BY entry_id' },
      10,
    );
    const columns = await reviewColumns(db.owner);
    const constraints = await reviewConstraints(db.owner);
    assert.ok(!columns.includes('ground'));

    await assert.rejects(db.migrate(), {
      message:
        'E8-04 does not add the exclusion ground while giveaway_entry_review holds an excluded decision',
    });
    assert.deepEqual(
      await db.owner.list(
        { text: 'SELECT * FROM giveaway_entry_review ORDER BY entry_id' },
        10,
      ),
      rows,
    );
    assert.deepEqual(await reviewColumns(db.owner), columns);
    assert.deepEqual(await reviewConstraints(db.owner), constraints);
    assert.equal(
      await db.owner.readOne({
        text: 'SELECT filename FROM migration_ledger WHERE filename = $1',
        values: [exclusionGround],
      }),
      null,
    );
  } finally {
    await db.close();
  }
});

test('E8-04 the migration adds the ground and validated checks, keeping a kept decision without a ground', async () => {
  const db = await beforeExclusionGround();
  try {
    const { entries } = await referrals(db, 1);
    await db.owner.execute({
      text: `INSERT INTO giveaway_entry_review
               (entry_id, decision, reviewed_by, reason, reviewed_at)
             VALUES ($1, 'kept', 'admin:reviewer', NULL, $2)`,
      values: [entries[0]!.entry, afterFreeze],
    });
    assert.deepEqual(await db.migrate(), [
      exclusionGround,
      '0100-giveaway-draw-public-list.sql',
      '0101-giveaway-entry-country.sql',
    ]);
    assert.deepEqual(await reviewColumns(db.owner), [
      'decision',
      'entry_id',
      'ground',
      'reason',
      'reviewed_at',
      'reviewed_by',
    ]);
    assert.deepEqual(
      await db.owner.list(
        {
          text: `SELECT conname, convalidated FROM pg_constraint
                 WHERE conrelid = 'giveaway_entry_review'::regclass
                   AND conname IN ('giveaway_entry_review_ground',
                                   'giveaway_entry_review_exclusion_ground',
                                   'giveaway_entry_review_exclusion_reason')
                 ORDER BY conname`,
        },
        10,
      ),
      [
        {
          conname: 'giveaway_entry_review_exclusion_ground',
          convalidated: true,
        },
        {
          conname: 'giveaway_entry_review_exclusion_reason',
          convalidated: true,
        },
        { conname: 'giveaway_entry_review_ground', convalidated: true },
      ],
    );
    assert.deepEqual(await reviews(db), [
      {
        entry_id: entries[0]!.entry,
        decision: 'kept',
        ground: null,
        reviewed_by: 'admin:reviewer',
        reason: null,
      },
    ]);
  } finally {
    await db.close();
  }
});
