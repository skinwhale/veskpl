import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import test from 'node:test';

import { giveawaySocialCopy } from '../src/copy/giveaway.ts';
import { createInteractionsRoute } from '../src/pages/api/discord/interactions.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import {
  createDiscordInteractionHandler,
  giveawayCommandName,
  maxInteractionAgeSeconds,
} from '../src/server/discord/index.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import {
  createSocialEntryService,
  discordCodeLimit,
} from '../src/server/giveaway/social-entry.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import {
  migratedDatabase,
  type MigratedDatabase,
} from './helpers/migrated-database.ts';

// E4-08: POST /api/discord/interactions, with fixtures this test signs itself
// (founder decision 1: no Discord credential is needed, VF-03).

const now = new Date('2026-12-28T12:00:00.000Z');
const nowSeconds = Math.floor(now.getTime() / 1000);
const guildId = '900000000000000002';
const runner = '900000000000000102';
const target = '900000000000000101';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyHex = rawPublicKeyHex(publicKey);
const otherKey = generateKeyPairSync('ed25519').privateKey;

function rawPublicKeyHex(key: KeyObject): string {
  const jwk = key.export({ format: 'jwk' });
  return Buffer.from(jwk.x ?? '', 'base64url').toString('hex');
}

function flagSet(...enabled: FlagKey[]) {
  const on = new Set<FlagKey>(enabled);
  return { isEnabled: async (key: FlagKey) => on.has(key) };
}

/** The VF-03 command shape: B ran it on A's name (finding 5). */
function commandBody(overrides: Record<string, unknown> = {}) {
  return {
    type: 2,
    id: '900000000000000003',
    token: 'interaction-token-fixture',
    version: 1,
    application_id: '900000000000000001',
    guild_id: guildId,
    data: {
      type: 2,
      name: giveawayCommandName,
      target_id: target,
      resolved: { users: { [target]: { id: target } } },
    },
    member: {
      joined_at: '2026-01-01T00:00:00.000000+00:00',
      user: { id: runner, username: 'example' },
    },
    ...overrides,
  };
}

const pingBody = {
  type: 1,
  id: '900000000000000004',
  application_id: '900000000000000001',
  token: 'interaction-token-fixture',
  version: 1,
  user: { id: runner },
};

function signedRequest(
  body: unknown,
  options: {
    timestamp?: string | null;
    key?: KeyObject;
    signature?: string | null;
    rawBody?: string;
  } = {},
): Request {
  const raw = options.rawBody ?? JSON.stringify(body);
  const timestamp =
    options.timestamp === undefined ? String(nowSeconds) : options.timestamp;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (timestamp !== null) headers.set('X-Signature-Timestamp', timestamp);
  const signature =
    options.signature === undefined
      ? sign(
          null,
          Buffer.from(`${timestamp ?? ''}${raw}`, 'utf8'),
          options.key ?? privateKey,
        ).toString('hex')
      : options.signature;
  if (signature !== null) headers.set('X-Signature-Ed25519', signature);
  return new Request('https://velskins.test/api/discord/interactions', {
    method: 'POST',
    headers,
    body: raw,
  });
}

function route(
  f: MigratedDatabase,
  options: {
    flags?: ReturnType<typeof flagSet>;
    publicKey?: string | null;
    guildId?: string | null;
    database?: DatabasePool;
  } = {},
) {
  const social = createSocialEntryService(options.database ?? f.app, {
    flags: options.flags ?? flagSet('giveaway.social_entries'),
    currentRules: () => ({
      rulesVersion: 'VEL-GW-TEST-r1',
      sha256: 'ab'.repeat(32),
    }),
    entries: getCampaignSettings().campaign.giveaway1.entries,
    discordCodeTtlMinutes: 30,
    pepper: 'e4-08-test-pepper',
    discord: {
      guildMembership: async () => {
        throw new Error('not called');
      },
    },
    clock: () => now,
    periodStart: new Date('2026-12-01T00:00:00.000Z'),
  });
  const handler = createInteractionsRoute(
    createDiscordInteractionHandler({
      publicKey:
        options.publicKey === undefined ? publicKeyHex : options.publicKey,
      guildId: options.guildId === undefined ? guildId : options.guildId,
      flags: options.flags ?? flagSet('giveaway.social_entries'),
      issueCode: (input) => social.issueDiscordCode(input),
      clock: () => now,
    }),
    30,
  );
  return async (request: Request) =>
    (await handler({ request } as never)) as Response;
}

async function stored(f: MigratedDatabase) {
  const row = await f.owner.readOne<{ codes: number; buckets: number }>({
    text: `SELECT (SELECT count(*)::int FROM giveaway_discord_code) AS codes,
                  (SELECT count(*)::int FROM rate_limit_bucket) AS buckets`,
  });
  return row;
}

const nothing = { codes: 0, buckets: 0 };

async function privateReply(response: Response) {
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    type: number;
    data: { content: string; flags: number };
  };
  assert.equal(body.type, 4);
  assert.equal(body.data.flags, 64, 'only the person who ran it sees it');
  return body.data.content;
}

test('E4-08 a bad, missing or foreign signature is 401 and stores nothing', async (t) => {
  const f = await migratedDatabase('e4-08-interactions-signature');
  t.after(f.dispose);
  const post = route(f);
  const body = commandBody();
  for (const request of [
    signedRequest(body, { signature: null }),
    signedRequest(body, { signature: 'ab'.repeat(64) }),
    signedRequest(body, { signature: 'zz'.repeat(64) }),
    signedRequest(body, { signature: 'ab'.repeat(32) }),
    signedRequest(body, { key: otherKey }),
    // Signed, then the body changed: the signature covers the raw body.
    (() => {
      const signedForOther = signedRequest(commandBody({ guild_id: '1' }));
      return new Request(signedForOther.url, {
        method: 'POST',
        headers: signedForOther.headers,
        body: JSON.stringify(body),
      });
    })(),
    // A valid signature over a different timestamp.
    (() => {
      const original = signedRequest(body);
      const headers = new Headers(original.headers);
      headers.set('X-Signature-Timestamp', String(nowSeconds - 1));
      return new Request(original.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
    })(),
    signedRequest(pingBody, { signature: 'ab'.repeat(64) }),
  ]) {
    const response = await post(request);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'unauthorized',
        message: giveawaySocialCopy.interactions.unauthorized,
      },
    });
  }
  assert.deepEqual(await stored(f), nothing);
});

test('E4-08 item 14: the timestamp is accepted 300 s either way and refused beyond, missing or malformed', async (t) => {
  const f = await migratedDatabase('e4-08-interactions-timestamp');
  t.after(f.dispose);
  const post = route(f);
  assert.equal(maxInteractionAgeSeconds, 300);
  for (const offset of [-300, 300]) {
    const response = await post(
      signedRequest(pingBody, { timestamp: String(nowSeconds + offset) }),
    );
    assert.equal(response.status, 200, `offset ${String(offset)}`);
    assert.deepEqual(await response.json(), { type: 1 });
  }
  for (const timestamp of [
    String(nowSeconds - 301),
    String(nowSeconds + 301),
    null,
    '',
    `${String(nowSeconds)}x`,
    '1.7e9',
    `-${String(nowSeconds)}`,
    ` ${String(nowSeconds)}`,
  ]) {
    const response = await post(signedRequest(commandBody(), { timestamp }));
    assert.equal(response.status, 401, String(timestamp));
  }
  assert.deepEqual(await stored(f), nothing);
});

test('E4-08 PING is answered whatever the flag; an unset public key is 503; a malformed body or other type is 400', async (t) => {
  const f = await migratedDatabase('e4-08-interactions-ping');
  t.after(f.dispose);
  const off = route(f, { flags: flagSet() });
  const pong = await off(signedRequest(pingBody));
  assert.equal(pong.status, 200);
  assert.deepEqual(await pong.json(), { type: 1 });

  const unconfigured = route(f, { publicKey: null });
  const unavailable = await unconfigured(signedRequest(commandBody()));
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), {
    error: {
      code: 'unavailable',
      message: giveawaySocialCopy.interactions.unavailable,
    },
  });

  const post = route(f);
  for (const request of [
    signedRequest(null, { rawBody: '{not json' }),
    signedRequest({ type: 3 }),
    signedRequest(commandBody({ type: 4 })),
    signedRequest(commandBody({ data: { type: 2, name: 'Another command' } })),
    signedRequest(
      commandBody({ data: { type: 1, name: giveawayCommandName } }),
    ),
    signedRequest(commandBody({ member: { user: { id: 900000 } } })),
  ]) {
    const response = await post(request);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'invalid_input',
        message: giveawaySocialCopy.interactions.invalid,
      },
    });
  }
  assert.deepEqual(await stored(f), nothing);
});

test('E4-08 the command issues a one-time code to the person who ran it, privately, stored as a hash', async (t) => {
  const f = await migratedDatabase('e4-08-interactions-code');
  t.after(f.dispose);
  const post = route(f);
  const content = await privateReply(await post(signedRequest(commandBody())));
  const code = /([A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5})/u.exec(content)?.[1];
  assert.ok(code, content);
  assert.equal(content, giveawaySocialCopy.bot.code(code, 30));
  const rows = await f.owner.list<{
    code_hash: Buffer;
    discord_user_id: string;
    discord_joined_at: Date;
    expires_at: Date;
  }>(
    {
      text: 'SELECT code_hash, discord_user_id, discord_joined_at, expires_at FROM giveaway_discord_code',
    },
    5,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.discord_user_id, runner, 'never data.target_id');
  assert.deepEqual(
    rows[0]?.discord_joined_at,
    new Date('2026-01-01T00:00:00.000Z'),
  );
  assert.deepEqual(rows[0]?.expires_at, new Date(now.getTime() + 30 * 60_000));
  assert.ok(!rows[0]?.code_hash.toString('latin1').includes(code.slice(0, 5)));
  // The rate-limit key holds no Discord user ID.
  const bucket = await f.owner.readOne<{ key: string }>({
    text: 'SELECT key FROM rate_limit_bucket',
  });
  assert.match(bucket?.key ?? '', /^giveaway:discord:user:[0-9a-f]{64}$/u);
  assert.ok(!(bucket?.key ?? '').includes(runner));
});

test('E4-08 the flag off, another server, no join time and the per-user limit each get a private reply and no code', async (t) => {
  const f = await migratedDatabase('e4-08-interactions-refusals');
  t.after(f.dispose);
  const paused = route(f, { flags: flagSet() });
  assert.equal(
    await privateReply(await paused(signedRequest(commandBody()))),
    giveawaySocialCopy.bot.paused,
  );
  const post = route(f);
  for (const body of [
    commandBody({ guild_id: '900000000000000999' }),
    commandBody({ guild_id: undefined }),
    commandBody({ member: undefined, user: { id: runner } }),
  ])
    assert.equal(
      await privateReply(await post(signedRequest(body))),
      giveawaySocialCopy.bot.wrongServer,
    );
  const noServer = route(f, { guildId: null });
  assert.equal(
    await privateReply(await noServer(signedRequest(commandBody()))),
    giveawaySocialCopy.bot.wrongServer,
  );
  assert.equal(
    await privateReply(
      await post(
        signedRequest(commandBody({ member: { user: { id: runner } } })),
      ),
    ),
    giveawaySocialCopy.bot.noJoinTime,
  );
  assert.deepEqual(await stored(f), nothing);

  for (let index = 0; index < discordCodeLimit; index += 1)
    assert.match(
      await privateReply(await post(signedRequest(commandBody()))),
      /one-time code is/u,
    );
  assert.equal(
    await privateReply(await post(signedRequest(commandBody()))),
    giveawaySocialCopy.bot.rateLimited,
  );
  // Each code replaced the earlier one: one live code for the user.
  assert.deepEqual(await stored(f), { codes: 1, buckets: 1 });
});

test('E4-08 item 15: a database failure while issuing gets the private failure reply and stores nothing', async (t) => {
  const f = await migratedDatabase('e4-08-interactions-db-failure');
  t.after(f.dispose);
  // The code insert fails after the limit hit and the expiry sweep ran in
  // the same transaction, so a rollback must leave nothing behind.
  const failing: DatabasePool = {
    ...f.app,
    execute: (statement) => f.app.execute(statement),
    readOne: (statement) => f.app.readOne(statement),
    list: (statement, limit) => f.app.list(statement, limit),
    close: () => f.app.close(),
    async connect() {
      const client = await f.app.connect();
      return {
        execute: (statement) =>
          'text' in statement &&
          statement.text.includes('INSERT INTO giveaway_discord_code')
            ? Promise.reject(new Error('connection terminated'))
            : client.execute(statement),
        readOne: (statement) => client.readOne(statement),
        list: (statement, limit) => client.list(statement, limit),
        release: (destroy) => client.release(destroy),
      };
    },
  };
  const post = route(f, { database: failing });
  assert.equal(
    await privateReply(await post(signedRequest(commandBody()))),
    giveawaySocialCopy.bot.failed,
  );
  assert.deepEqual(await stored(f), nothing);
});
