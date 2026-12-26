import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { exportSubjectPage } from '../src/server/db/dsr-export.ts';
import { createSteamAvatarRepository } from '../src/server/db/steam-avatar.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createDsrRepository } from '../src/server/db/dsr.ts';
import { createAvatarRoute } from '../src/pages/images/avatar/[id].ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import {
  createSteamProfileProvider,
  maxAvatarBytes,
  readLimitedFlag,
  steamDisplay,
  storeSteamAvatar,
} from '../src/server/steam/profile.ts';
import type { Alert } from '../src/server/verification-rate/p1-webhook.ts';
import { seedSteamSession } from './helpers/steam-member-fixture.ts';
import {
  bansBody,
  fixtureKey,
  freshSteamId,
  hanging,
  hashA,
  hashB,
  jpeg,
  jpegResponse,
  json,
  steamFetch,
  summaryBody,
  xmlPage,
} from './helpers/steam-profile-fixture.ts';
import { ageFixture } from './helpers/waitlist-age-fixture.ts';

// E4-03: SteamProfileProvider (VF-02), the avatar store and its route.

const id = '76561198000600001';

function provider(
  handlers: Parameters<typeof steamFetch>[0],
  options: { key?: string | null; alerts?: Alert[]; log?: string[] } = {},
) {
  const stub = steamFetch(handlers);
  const lines = options.log ?? [];
  return {
    ...stub,
    lines,
    provider: createSteamProfileProvider({
      key: options.key === undefined ? fixtureKey : options.key,
      fetch: stub.fetch,
      timeoutMs: 50,
      log: (line) => lines.push(line),
      alerts: {
        send: async (alert) => {
          options.alerts?.push(alert);
        },
      },
    }),
  };
}

test('GetPlayerSummaries: a set-up profile gives persona and avatar hash, public or private alike', async () => {
  for (const visibility of [3, 1] as const) {
    const { provider: steam, calls } = provider({
      summary: () =>
        json(summaryBody(id, { visibility, persona: 'Fixture', hash: hashA })),
    });
    assert.deepEqual(await steam.summary(id), {
      kind: 'profile',
      persona: 'Fixture',
      avatarRef: hashA,
    });
    assert.equal(calls[0]?.origin, 'https://api.steampowered.com');
    assert.equal(calls[0]?.searchParams.get('steamids'), id);
    assert.equal(calls[0]?.searchParams.get('key'), fixtureKey);
  }
});

test('GetPlayerSummaries: no profilestate means no community profile (VF-02 finding 4)', async () => {
  const { provider: steam } = provider({
    summary: () => json(summaryBody(id, { profile: false })),
  });
  assert.deepEqual(await steam.summary(id), { kind: 'no-profile' });
});

test('GetPlayerSummaries: each failure is "could not be checked", logged without the key or the SteamID64', async () => {
  const cases: Array<[string, Parameters<typeof steamFetch>[0]['summary']]> = [
    ['http', () => json({}, 500)],
    ['timeout', hanging],
    ['parse', () => new Response('<html>gone</html>', { status: 200 })],
    ['missing', () => json({ response: { players: [] } })],
    [
      'missing',
      () => json(summaryBody('76561198000600999', { persona: 'Other' })),
    ],
    [
      'missing',
      () =>
        json({
          response: {
            players: [{ steamid: id, profilestate: 1, avatarhash: hashA }],
          },
        }),
    ],
  ];
  for (const [reason, handler] of cases) {
    const { provider: steam, lines } = provider({ summary: handler });
    assert.equal(await steam.summary(id), null, reason);
    assert.equal(lines.length, 1);
    assert.deepEqual(JSON.parse(lines[0]!), {
      event: 'steam_profile_check_failed',
      severity: 'P3',
      check: 'summary',
      reason,
    });
    assert.doesNotMatch(lines[0]!, new RegExp(`${fixtureKey}|${id}`, 'u'));
  }
});

test('GetPlayerBans: the six flags are read for any account; a bad answer is null', async () => {
  const { provider: steam } = provider({
    bans: () =>
      json(
        bansBody(id, {
          VACBanned: true,
          NumberOfVACBans: 2,
          EconomyBan: 'probation',
        }),
      ),
  });
  assert.deepEqual(await steam.bans(id), {
    communityBanned: false,
    vacBanned: true,
    numberOfVacBans: 2,
    daysSinceLastBan: 0,
    numberOfGameBans: 0,
    economyBan: 'probation',
  });
  const { provider: broken } = provider({
    bans: () => json(bansBody(id, { NumberOfVACBans: -1 })),
  });
  assert.equal(await broken.bans(id), null);
});

test('the XML page: isLimitedAccount 1 and 0, public and private, each request with a unique parameter', async () => {
  for (const privacy of ['public', 'private'] as const)
    for (const [flag, expected] of [
      ['1', true],
      ['0', false],
    ] as const) {
      const { provider: steam, calls } = provider({
        xml: () => xmlPage(id, flag, privacy),
      });
      assert.equal(await steam.limited(id), expected);
      assert.equal(await steam.limited(id), expected);
      assert.equal(calls[0]?.origin, 'https://steamcommunity.com');
      assert.equal(calls[0]?.pathname, `/profiles/${id}/`);
      assert.equal(calls[0]?.searchParams.get('xml'), '1');
      // VF-02 finding 10: never the hour-cached copy.
      const unique = calls.map((url) => url.searchParams.get('nocache'));
      assert.ok(unique[0]);
      assert.notEqual(unique[0], unique[1]);
      assert.equal(calls[0]?.searchParams.has('key'), false);
    }
});

test('the XML page: each failure is null (HTTP error, timeout, unparsable, missing field, page gone)', async () => {
  const cases: Array<[string, Parameters<typeof steamFetch>[0]['xml']]> = [
    ['http', () => new Response('busy', { status: 503 })],
    ['timeout', hanging],
    [
      'parse',
      () =>
        new Response('<profile><steamID64>', {
          status: 200,
          headers: { 'Content-Type': 'text/xml' },
        }),
    ],
    ['missing', () => xmlPage(id, null)],
    // Valve removes the deprecated page: an HTML page or a redirect.
    [
      'parse',
      () =>
        new Response('<!doctype html><title>Steam</title>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    ],
    ['http', () => new Response(null, { status: 404 })],
  ];
  for (const [reason, handler] of cases) {
    const { provider: steam, lines } = provider({ xml: handler });
    assert.equal(await steam.limited(id), null, reason);
    assert.equal(JSON.parse(lines[0]!).reason, reason);
  }
});

test('the XML reader is strict, and member text in CDATA cannot pose as a field', () => {
  const page = (inner: string) =>
    `<?xml version="1.0"?>\n<profile>\n<steamID64>${id}</steamID64>${inner}</profile>`;
  assert.equal(
    readLimitedFlag(page('<isLimitedAccount>1</isLimitedAccount>'), id),
    true,
  );
  // A persona written to look like the field changes nothing.
  assert.equal(
    readLimitedFlag(
      page(
        '<steamID><![CDATA[<isLimitedAccount>0</isLimitedAccount>]]></steamID><isLimitedAccount>1</isLimitedAccount>',
      ),
      id,
    ),
    true,
  );
  for (const broken of [
    page(
      '<isLimitedAccount>1</isLimitedAccount><isLimitedAccount>0</isLimitedAccount>',
    ),
    page('<isLimitedAccount>yes</isLimitedAccount>'),
    page('<isLimitedAccount kind="x">1</isLimitedAccount>'),
    `<response><steamID64>${id}</steamID64><isLimitedAccount>0</isLimitedAccount></response>`,
    page(
      '<steamID><![CDATA[unterminated</steamID><isLimitedAccount>0</isLimitedAccount>',
    ),
    `<profile><steamID64>76561198000600999</steamID64><isLimitedAccount>0</isLimitedAccount></profile>`,
  ])
    assert.throws(() => readLimitedFlag(broken, id), broken);
});

test('without STEAM_WEB_API_KEY every check fails, with one P2 per process and no request', async () => {
  const alerts: Alert[] = [];
  const { provider: steam, calls, lines } = provider({}, { key: null, alerts });
  assert.equal(await steam.summary(id), null);
  assert.equal(await steam.bans(id), null);
  assert.equal(await steam.limited(id), null);
  assert.equal(await steam.avatar(hashA), null);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 0);
  assert.deepEqual(
    alerts.map(({ severity, event, detail }) => ({ severity, event, detail })),
    [{ severity: 'P2', event: 'steam_web_api_key_missing', detail: {} }],
  );
  assert.equal(lines.length, 4);
  for (const line of lines) assert.equal(JSON.parse(line).reason, 'key');
});

test('the avatar is fetched by hash from Steam, checked to be a JPEG within the size cap', async () => {
  const image = jpeg(512);
  const { provider: steam, calls } = provider({
    avatar: () => jpegResponse(image),
  });
  assert.deepEqual(await steam.avatar(hashA), image);
  assert.equal(
    calls[0]?.href,
    `https://avatars.steamstatic.com/${hashA}_full.jpg`,
  );
  for (const answer of [
    () =>
      new Response(new Uint8Array(Buffer.from('GIF89a')), {
        headers: { 'Content-Type': 'image/jpeg' },
      }),
    () =>
      new Response(new Uint8Array(image), {
        headers: { 'Content-Type': 'image/png' },
      }),
    () => jpegResponse(jpeg(maxAvatarBytes + 1)),
  ]) {
    const { provider: other } = provider({ avatar: answer });
    assert.equal(await other.avatar(hashA), null);
  }
  const { provider: unused, calls: none } = provider({});
  assert.equal(await unused.avatar('../../etc/passwd'), null);
  assert.equal(none.length, 0);
});

async function databaseFixture(t: {
  after: (fn: () => Promise<void>) => void;
}) {
  const database = await ageFixture('E4-03-steam-profile');
  t.after(database.dispose);
  return database;
}

async function insertSteamMember(
  database: Awaited<ReturnType<typeof ageFixture>>,
  steamId64: string,
  avatarRef: string | null,
  status: 'signed_in' | 'verified' = 'signed_in',
) {
  const memberId = randomUUID();
  const address = status === 'verified' ? `${memberId}@example.test` : null;
  await database.owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
        email_domain, verified_at, admission_age_policy, steam_avatar_ref,
        steam_persona, steam_limited, steam_checked_at)
      VALUES ($1, $2, $3, $4, $4, CASE WHEN $4::text IS NULL THEN NULL ELSE 'example.test' END,
        CASE WHEN $4::text IS NULL THEN NULL ELSE now() END,
        CASE WHEN $4::text IS NULL THEN NULL ELSE '18_plus' END,
        $5, 'Fixture', false, now())`,
    values: [memberId, steamId64, status, address, avatarRef],
  });
  return memberId;
}

test('the avatar route serves the owner only, privately, and the same 404 to everyone else', async (t) => {
  const database = await databaseFixture(t);
  const owner = freshSteamId();
  const other = freshSteamId();
  await insertSteamMember(database, owner, hashA);
  await insertSteamMember(database, other, hashB);
  const image = jpeg(300);
  assert.equal(
    await storeSteamAvatar(database.app, { avatar: async () => image }, hashA),
    true,
  );
  await storeSteamAvatar(database.app, { avatar: async () => jpeg() }, hashB);
  const ownerSession = await seedSteamSession(database.app, owner);
  const otherSession = await seedSteamSession(database.app, other);
  let enabled = true;
  const route = createAvatarRoute({
    profileEnabled: async () => enabled,
    resolveSession: (cookies, touch) =>
      resolvePageSession(cookies, touch, database.app),
    read: (hash, steamId64) =>
      createSteamAvatarRepository(database.app).findForMember(hash, steamId64),
  });
  const call = (hash: string, session?: { cookies: unknown }) =>
    route({
      params: { id: hash },
      cookies: session?.cookies ?? { get: () => undefined },
    } as never) as Promise<Response>;

  const served = await call(hashA, ownerSession);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/jpeg');
  assert.equal(served.headers.get('cache-control'), 'private, max-age=86400');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), image);

  const refusals = [
    await call(hashA),
    await call(hashA, otherSession),
    await call(hashB, ownerSession),
    await call('c'.repeat(40), ownerSession),
    await call('A'.repeat(40), ownerSession),
    await call('not-a-hash', ownerSession),
  ];
  enabled = false;
  refusals.push(await call(hashA, ownerSession));
  for (const response of refusals) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(await response.text(), '');
  }
});

test('a stored avatar lives only while a current member holds its hash', async (t) => {
  const database = await databaseFixture(t);
  const avatars = createSteamAvatarRepository(database.app);
  const store = (hash: string) =>
    storeSteamAvatar(database.app, { avatar: async () => jpeg() }, hash);

  // A changed avatar releases the old hash.
  const changing = await insertSteamMember(database, freshSteamId(), hashA);
  assert.equal(await store(hashA), true);
  await withTransaction(database.app, (connection) =>
    createSubscriberRepository(connection).refreshSteamProfile(changing, {
      summary: { persona: 'Changed', avatarRef: hashB },
      bans: null,
      checkedAt: new Date(),
    }),
  );
  assert.equal(await avatars.exists(hashA), false);

  // A hash two current members share stays until neither holds it.
  const first = await insertSteamMember(
    database,
    freshSteamId(),
    hashA,
    'verified',
  );
  await insertSteamMember(database, freshSteamId(), hashA);
  assert.equal(await store(hashA), true);
  await database.owner.execute({
    text: `UPDATE subscriber SET status = 'unsubscribed', unsubscribed_at = now() WHERE id = $1`,
    values: [first],
  });
  assert.equal(await avatars.exists(hashA), true);

  // Leaving releases it once no current member holds it.
  const leaving = await insertSteamMember(
    database,
    freshSteamId(),
    'd'.repeat(40),
    'verified',
  );
  assert.equal(await store('d'.repeat(40)), true);
  await database.owner.execute({
    text: `UPDATE subscriber SET status = 'unsubscribed', unsubscribed_at = now() WHERE id = $1`,
    values: [leaving],
  });
  assert.equal(await avatars.exists('d'.repeat(40)), false);
  // A member who left gets no stored avatar again.
  assert.equal(await store('d'.repeat(40)), false);

  // Erasure releases it at the request and clears every Steam column.
  const erased = await insertSteamMember(
    database,
    freshSteamId(),
    'e'.repeat(40),
  );
  assert.equal(await store('e'.repeat(40)), true);
  const exported = await exportSubjectPage(
    database.app,
    'steam_avatar',
    erased,
    0,
  );
  assert.equal(exported.length, 1);
  assert.equal(
    (exported[0]?.data as { avatar_hash: string }).avatar_hash,
    'e'.repeat(40),
  );
  await withTransaction(database.app, (connection) =>
    createDsrRepository(connection).begin(erased, new Date()),
  );
  assert.equal(await avatars.exists('e'.repeat(40)), false);
  assert.deepEqual(
    await exportSubjectPage(database.app, 'steam_avatar', erased, 0),
    [],
  );
  // Erasure itself (the identity function with its ledger row, in one
  // transaction as the erasure job runs them) clears every Steam column.
  await withTransaction(database.owner, async (connection) => {
    await connection.execute({
      text: 'INSERT INTO erasure_ledger (subscriber_id, erased_at) VALUES ($1, now())',
      values: [erased],
    });
    await connection.readOne({
      text: 'SELECT erase_subscriber_identity($1)',
      values: [erased],
    });
  });
  assert.deepEqual(
    await database.owner.readOne({
      text: `SELECT steam_persona, steam_avatar_ref, steam_bans, steam_limited,
        steam_limited_ack_at, steam_checked_at, steam_rechecked_at
        FROM subscriber WHERE id = $1`,
      values: [erased],
    }),
    {
      steam_persona: null,
      steam_avatar_ref: null,
      steam_bans: null,
      steam_limited: null,
      steam_limited_ack_at: null,
      steam_checked_at: null,
      steam_rechecked_at: null,
    },
  );
});

test('steam_limited changes only through the re-check; a refresh never touches it', async (t) => {
  const database = await databaseFixture(t);
  const memberId = await insertSteamMember(database, freshSteamId(), null);
  await database.owner
    .execute({
      text: `UPDATE subscriber SET steam_limited = NULL WHERE id = $1`,
      values: [memberId],
    })
    .then(
      () => assert.fail('a write outside the re-check must be refused'),
      (error: Error) =>
        assert.match(
          error.message,
          /steam_limited changes only through the re-check/u,
        ),
    );
  await withTransaction(database.app, (connection) =>
    createSubscriberRepository(connection).refreshSteamProfile(memberId, {
      summary: { persona: 'Refreshed', avatarRef: hashB },
      bans: {
        communityBanned: true,
        vacBanned: true,
        numberOfVacBans: 1,
        daysSinceLastBan: 3,
        numberOfGameBans: 0,
        economyBan: 'banned',
      },
      checkedAt: new Date(),
    }),
  );
  const row = await database.owner.readOne<{
    steam_limited: boolean;
    steam_persona: string;
    steam_bans: { vacBanned: boolean };
  }>({
    text: 'SELECT steam_limited, steam_persona, steam_bans FROM subscriber WHERE id = $1',
    values: [memberId],
  });
  assert.equal(row?.steam_limited, false);
  assert.equal(row?.steam_persona, 'Refreshed');
  assert.equal(row?.steam_bans.vacBanned, true);
});

test('the display shows persona and a stored avatar only with steam.profile on', async (t) => {
  const database = await databaseFixture(t);
  const steamId64 = freshSteamId();
  await insertSteamMember(database, steamId64, hashA);
  const member = await createSubscriberRepository(database.app).findSteamMember(
    steamId64,
  );
  assert.deepEqual(await steamDisplay(database.app, member, true), {
    persona: 'Fixture',
    avatarPath: null,
  });
  await storeSteamAvatar(database.app, { avatar: async () => jpeg() }, hashA);
  assert.deepEqual(await steamDisplay(database.app, member, true), {
    persona: 'Fixture',
    avatarPath: `/images/avatar/${hashA}`,
  });
  assert.deepEqual(await steamDisplay(database.app, member, false), {
    persona: null,
    avatarPath: null,
  });
});
