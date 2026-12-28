import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createActivityCheckService } from '../src/server/giveaway/activity-check.ts';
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
    drawCheck: async () => ({ xPostUrl: null, discord: 'not_linked' }),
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
        reason: 'The invited friend never traded.',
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
          imported_at: string;
          entries: typeof seen;
          next_cursor: string | null;
        };
      };
      assert.ok(body.activity_list.entries.length <= activityListPageSize);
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
      return { xPostUrl: null, discord: 'unknown' };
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
