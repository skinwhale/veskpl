import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

import type { DatabasePool } from '../src/server/db/pool.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import {
  createSteamSignInFixture,
  freshSteamId64,
  verifiedReferrer,
} from './helpers/steam-sign-in.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';

// E4-05, first acceptance criterion: two concurrent first sign-ins with
// different codes for one SteamID64 produce exactly one edge. Both run
// against the real database, and the test holds them at the database until
// each is inside its own transaction, so the unique constraints decide.

const now = new Date('2026-12-25T09:00:00Z');

async function waitingBackends(database: DatabasePool) {
  const row = await database.readOne<{ count: number }>({
    text: `SELECT count(*)::int AS count FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`,
  });
  return row?.count ?? 0;
}

async function until(condition: () => Promise<boolean>, label: string) {
  const deadline = Date.now() + 15_000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function edgesOf(database: DatabasePool, steamId64: string) {
  return database.list<{
    referrer_id: string;
    referred_by_id: string | null;
    attribution_method: string;
    state: string;
  }>(
    {
      text: `SELECT e.referrer_id, s.referred_by_id, e.attribution_method, e.state
        FROM referral_edge e JOIN subscriber s ON s.id = e.referred_id
        WHERE s.steam_id64 = $1`,
      values: [steamId64],
    },
    10,
  );
}

test('two concurrent first sign-ins with different codes for one SteamID64 write exactly one edge', async (t) => {
  const db = await migratedDatabase('E4-05-concurrency');
  t.after(db.dispose);
  const secret = randomBytes(32).toString('hex');
  const clock = () => now;
  const steam = createSteamSignInFixture({
    database: db.app,
    secret,
    clock,
    isEnabled: async (key) => {
      assert.equal(key, 'referral.enabled');
      return true;
    },
  });
  const capture = createReferralCaptureService(secret, { clock });
  const first = await verifiedReferrer(db.app, now);
  const second = await verifiedReferrer(db.app, now);
  assert.notEqual(first.code, second.code);

  for (const [label, fieldsFor] of [
    [
      'two signed links',
      (code: string) => ({
        referral_capture: capture.signRef({ ref: code, utm: null }),
      }),
    ],
    [
      'two typed codes',
      (code: string) => ({ referral_prefill: '', referral_code: code }),
    ],
  ] as const) {
    const friend = freshSteamId64();
    const starts = await Promise.all([
      steam.start(fieldsFor(first.code)),
      steam.start(fieldsFor(second.code)),
    ]);

    // Hold every edge write. The first callback then waits inside its
    // transaction on the edge insert, and the second waits on the first's
    // uncommitted member row: both are in flight at once.
    const holder = await db.owner.connect();
    let released = false;
    try {
      await holder.execute({ text: 'BEGIN' });
      await holder.execute({
        text: 'LOCK TABLE referral_edge IN SHARE ROW EXCLUSIVE MODE',
      });
      const callbacks = Promise.all(
        starts.map((started) => steam.callback(started, friend)),
      );
      await until(
        async () => (await waitingBackends(db.owner)) === 2,
        `${label}: both sign-ins wait at the database`,
      );
      await holder.execute({ text: 'COMMIT' });
      released = true;
      assert.deepEqual(await callbacks, ['/', '/'], label);
    } finally {
      if (!released) await holder.execute({ text: 'ROLLBACK' });
      holder.release();
    }

    const edges = await edgesOf(db.owner, friend);
    assert.equal(edges.length, 1, label);
    const [edge] = edges;
    assert.ok(edge);
    assert.ok([first.id, second.id].includes(edge.referrer_id), label);
    assert.equal(edge.referred_by_id, edge.referrer_id, label);
    assert.equal(edge.state, 'attributed', label);
    const members = await db.owner.readOne<{ count: number }>({
      text: 'SELECT count(*)::int AS count FROM subscriber WHERE steam_id64 = $1',
      values: [friend],
    });
    assert.equal(members?.count, 1, label);
  }
});

test('concurrent edge writes for one referred member with different codes keep only the first', async (t) => {
  const db = await migratedDatabase('E4-05-concurrency-write');
  t.after(db.dispose);
  const first = await verifiedReferrer(db.app, now);
  const second = await verifiedReferrer(db.app, now);
  const steam = createSteamSignInFixture({
    database: db.app,
    secret: randomBytes(32).toString('hex'),
    clock: () => now,
    isEnabled: async () => false,
  });
  // Signed in with referral off, so the member exists with no edge yet.
  const friend = freshSteamId64();
  assert.equal(await steam.signIn(friend), '/');
  const member = await db.owner.readOne<{ id: string }>({
    text: 'SELECT id FROM subscriber WHERE steam_id64 = $1',
    values: [friend],
  });
  assert.ok(member);

  const results = await Promise.all(
    [first.code, second.code, first.code.toLowerCase()].map((code) =>
      createReferralService(db.app).attribute(member.id, code, true, 'code'),
    ),
  );
  assert.equal(
    results.filter(({ kind }) => kind === 'attributed').length,
    1,
    JSON.stringify(results),
  );
  const edges = await edgesOf(db.owner, friend);
  assert.equal(edges.length, 1);
  assert.equal(edges[0]?.referred_by_id, edges[0]?.referrer_id);

  // A later code never changes the edge.
  const later = edges[0]?.referrer_id === first.id ? second : first;
  assert.deepEqual(
    await createReferralService(db.app).attribute(member.id, later.code),
    { kind: 'unattributed' },
  );
  assert.deepEqual(await edgesOf(db.owner, friend), edges);
});
