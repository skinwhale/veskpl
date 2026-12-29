import assert from 'node:assert/strict';
import test from 'node:test';

import type { APIContext } from 'astro';

import { createDrawRoute } from '../src/pages/api/admin/draw.ts';
import { createEntryListRoute } from '../src/pages/giveaway/draw/[id]/entries.csv.ts';
import {
  DrawRefusedError,
  DrawUnavailableError,
} from '../src/server/giveaway/draw.ts';

const context = { locals: { adminActor: 'operator' } } as Parameters<
  ReturnType<typeof createDrawRoute>
>[0];

test('the admin draw route passes the recorded actor and returns the pending commitment', async () => {
  const route = createDrawRoute({
    executeDraw: async (actor) => {
      assert.equal(actor, 'operator');
      return {
        id: 'draw-id',
        targetRound: 101,
        targetRoundAt: new Date('2026-09-26T18:00:00.000Z'),
      };
    },
  });
  const response = await route(context);
  assert.equal(response.status, 202);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), {
    draw: {
      id: 'draw-id',
      state: 'pending',
      target_round: 101,
      target_round_at: '2026-09-26T18:00:00.000Z',
    },
  });
});

test('the admin draw route distinguishes a closed draw from an unavailable draw', async () => {
  const closed = await createDrawRoute({
    executeDraw: async () => {
      throw new DrawRefusedError('already committed');
    },
  })(context);
  assert.equal(closed.status, 400);
  assert.equal((await closed.json()).error.code, 'invalid_input');

  const unavailable = await createDrawRoute({
    executeDraw: async () => {
      throw new DrawUnavailableError('flag off');
    },
  })(context);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error.code, 'unavailable');
});

// E8-05 (D-271 item 4, D-272 item 2): the public download of a published
// draw's anonymous entry list.
const drawId = '2f1c7a3e-8b4d-4c6a-9e2f-5a7b3c9d1e04';

function entryListRoute(
  flags: Record<'giveaway.visible' | 'giveaway.open', boolean>,
  lists: Record<string, string>,
  calls: string[] = [],
) {
  const route = createEntryListRoute({
    isEnabled: async (key) => {
      calls.push(key);
      return flags[key];
    },
    entryList: async (id) => {
      calls.push(`list:${id}`);
      const body = lists[id];
      return body === undefined ? null : new Response(body).body!;
    },
  });
  return (id: string | undefined) =>
    route({ params: { id } } as unknown as APIContext) as Promise<Response>;
}

test('the entry list route answers the published list as a CSV attachment, byte for byte', async () => {
  const body = `entry_id,pseudonym\n${drawId},${'a'.repeat(32)}\n`;
  const calls: string[] = [];
  const get = entryListRoute(
    { 'giveaway.visible': true, 'giveaway.open': true },
    { [drawId]: body },
    calls,
  );
  const response = await get(drawId.toUpperCase());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
  assert.equal(
    response.headers.get('Content-Disposition'),
    `attachment; filename="velskins-draw-${drawId}-entries.csv"`,
  );
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(
    new Uint8Array(await response.arrayBuffer()),
    new TextEncoder().encode(body),
  );
  // The ID is looked up in its stored, lower-case form.
  assert.deepEqual(calls, [
    'giveaway.visible',
    'giveaway.open',
    `list:${drawId}`,
  ]);
});

test('the entry list route gives an empty 404 for a bad ID, an unknown draw or either flag off, reading no list', async () => {
  const body = `entry_id,pseudonym\n`;
  const expectEmpty404 = async (response: Response, label: string) => {
    assert.equal(response.status, 404, label);
    assert.equal(await response.text(), '', label);
    assert.equal(response.headers.get('Content-Disposition'), null, label);
  };
  for (const id of [undefined, '', 'latest', `${drawId}0`, `../${drawId}`]) {
    const calls: string[] = [];
    await expectEmpty404(
      await entryListRoute(
        { 'giveaway.visible': true, 'giveaway.open': true },
        { [drawId]: body },
        calls,
      )(id),
      `id ${String(id)}`,
    );
    assert.deepEqual(calls, [], `id ${String(id)}`);
  }
  await expectEmpty404(
    await entryListRoute(
      { 'giveaway.visible': true, 'giveaway.open': true },
      {},
    )(drawId),
    'unknown or unpublished',
  );
  for (const flags of [
    { 'giveaway.visible': false, 'giveaway.open': true },
    { 'giveaway.visible': true, 'giveaway.open': false },
    { 'giveaway.visible': false, 'giveaway.open': false },
  ]) {
    const calls: string[] = [];
    await expectEmpty404(
      await entryListRoute(flags, { [drawId]: body }, calls)(drawId),
      JSON.stringify(flags),
    );
    assert.ok(!calls.includes(`list:${drawId}`), JSON.stringify(flags));
  }
});
