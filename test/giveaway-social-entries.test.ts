import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { giveawaySocialCopy } from '../src/copy/giveaway.ts';
import { createGiveawayRoute } from '../src/pages/api/me/giveaway.ts';
import { exportSubjectPage } from '../src/server/db/dsr-export.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import {
  canonicalXPostUrl,
  createSocialEntryService as createSocialEntryServiceBase,
  socialEntryLimit,
  type SocialEntryDependencies,
} from '../src/server/giveaway/social-entry.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import {
  migratedDatabase,
  type MigratedDatabase,
} from './helpers/migrated-database.ts';
import {
  enterWithSampleCountry,
  sampleOpenCountries,
} from './helpers/giveaway-entry-country.ts';

// E4-14 (D-273 item 5): the X entry reads a sample open-country list.
const createSocialEntryService = (
  ...[database, dependencies]: Parameters<typeof createSocialEntryServiceBase>
) =>
  createSocialEntryServiceBase(database, {
    openCountries: sampleOpenCountries,
    ...dependencies,
  });

// E4-08: the Giveaway 1 entry for sharing on X. E4-13 removed the Discord
// entry; its migration's refusals are tested at the end of this file.

const now = new Date('2026-12-28T12:00:00.000Z');
const periodStart = new Date('2026-12-01T00:00:00.000Z');
const rules = { rulesVersion: 'VEL-GW-TEST-r1', sha256: 'ab'.repeat(32) };
const shippedEntries = getCampaignSettings().campaign.giveaway1.entries;

function flagSet(...enabled: FlagKey[]) {
  const on = new Set<FlagKey>(enabled);
  return { isEnabled: async (key: FlagKey) => on.has(key) };
}

const openFlags = () => flagSet('giveaway.open', 'giveaway.social_entries');

function service(
  f: MigratedDatabase,
  overrides: Partial<SocialEntryDependencies> = {},
) {
  return createSocialEntryService(f.app, {
    flags: openFlags(),
    currentRules: () => rules,
    entries: shippedEntries,
    clock: () => now,
    periodStart,
    ...overrides,
  });
}

let nextSteamId = 76561198000808000n;

async function seedMember(
  f: Pick<MigratedDatabase, 'owner'>,
  options: {
    status?: string;
    limited?: boolean | null;
    /**
     * E4-14 (D-273 item 5): the member has entered with a sample open
     * country; `false` before migration 0101 exists.
     */
    entered?: boolean;
  } = {},
) {
  const id = randomUUID();
  const steamId64 = String(nextSteamId++);
  const verified = (options.status ?? 'verified') === 'verified';
  await f.owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
             email_domain, verified_at, steam_limited)
           VALUES ($1, $2, $3, $4, $4, $5, $6, $7)`,
    values: [
      id,
      steamId64,
      options.status ?? 'verified',
      verified ? `${id}@example.test` : null,
      verified ? 'example.test' : null,
      verified ? new Date('2026-12-20T10:00:00.000Z') : null,
      options.limited ?? false,
    ],
  });
  if (options.entered ?? true) await enterWithSampleCountry(f.owner, id);
  return { id, steamId64 };
}

async function entriesOf(
  f: Pick<MigratedDatabase, 'owner'>,
  subscriberId: string,
) {
  return f.owner.list<{
    method: string;
    rules_version: string;
    source_edge_id: string | null;
  }>(
    {
      text: `SELECT method, rules_version, source_edge_id FROM giveaway_entry
             WHERE subscriber_id = $1 ORDER BY method`,
      values: [subscriberId],
    },
    20,
  );
}

async function recordsOf(
  f: Pick<MigratedDatabase, 'owner'>,
  subscriberId: string,
) {
  return f.owner.list<{ kind: string; x_post_url: string | null }>(
    {
      text: `SELECT kind, x_post_url
             FROM giveaway_social_entry WHERE subscriber_id = $1 ORDER BY kind`,
      values: [subscriberId],
    },
    5,
  );
}

async function bucketCount(f: MigratedDatabase) {
  const row = await f.owner.readOne<{ count: number }>({
    text: 'SELECT count(*)::int AS count FROM rate_limit_bucket',
  });
  return row?.count ?? 0;
}

test('E4-08 item 13: an X post link is stored canonical, and every other form is refused', () => {
  const accepted: [string, string][] = [
    [
      'https://x.com/velskins_fan/status/1234567890123456789',
      'https://x.com/velskins_fan/status/1234567890123456789',
    ],
    [
      '  https://twitter.com/Trader_01/status/42/  ',
      'https://twitter.com/Trader_01/status/42',
    ],
    [
      'https://x.com/someone/status/1876543210?s=46&t=AbCdEfGh_123',
      'https://x.com/someone/status/1876543210',
    ],
    [
      'https://x.com/someone/status/1876543210#reply',
      'https://x.com/someone/status/1876543210',
    ],
    [
      'https://X.COM/someone/status/1876543210',
      'https://x.com/someone/status/1876543210',
    ],
    ['HTTPS://TWITTER.com/A/status/1?s=20', 'https://twitter.com/A/status/1'],
  ];
  for (const [input, canonical] of accepted)
    assert.equal(canonicalXPostUrl(input), canonical, input);

  for (const refused of [
    'http://x.com/someone/status/1876543210',
    'https://www.x.com/someone/status/1876543210',
    'https://mobile.twitter.com/someone/status/1876543210',
    'https://x.com:443/someone/status/1876543210',
    'https://x.com:8443/someone/status/1876543210',
    'https://user@x.com/someone/status/1876543210',
    'https://user:pass@x.com/someone/status/1876543210',
    'https://x.com/someone/status/1876543210/photo/1',
    'https://x.com/extra/someone/status/1876543210',
    'https://x.com/someone/status/12a4',
    'https://x.com/someone/status/',
    'https://x.com/someone/statuses/1876543210',
    'https://x.com/someone/Status/1876543210',
    'https://x.com/sixteen_chars_xx/status/1',
    'https://x.com/someone/status/123456789012345678901',
    'https://x.com/some.one/status/1',
    'https://x.com/some%20one/status/1',
    'https://x.com/someone/status/1\n2',
    'https://x.com/some\tone/status/1',
    'https://x.com./someone/status/1',
    'https://x.co/someone/status/1',
    'https://x.com.evil.test/someone/status/1',
    'https:\\\\x.com/someone/status/1',
    'x.com/someone/status/1',
    '//x.com/someone/status/1',
    'https://x.com',
    'not a link at all',
    '',
    '   ',
  ])
    assert.equal(canonicalXPostUrl(refused), null, refused);
  assert.equal(canonicalXPostUrl(null), null);
  assert.equal(canonicalXPostUrl(42), null);
  assert.equal(
    canonicalXPostUrl(`https://x.com/a/status/1?${'q'.repeat(2_100)}`),
    null,
  );
});

test('E4-08 an X link grants one entry at once, stamped with the rules; a second is refused', async (t) => {
  const f = await migratedDatabase('e4-08-x');
  t.after(f.dispose);
  const social = service(f);
  const member = await seedMember(f);

  // Item 12: a granted entry tracks no analytics event; nothing is fetched.
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input));
    throw new Error('No request is expected.');
  }) as typeof globalThis.fetch;
  try {
    assert.deepEqual(
      await social.submit({
        steamId64: member.steamId64,
        entry: 'x_share',
        value: 'https://x.com/someone/status/1876543210?s=46&t=abc',
      }),
      { kind: 'granted', entry: 'x_share' },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(await entriesOf(f, member.id), [
    {
      method: 'x_share',
      rules_version: rules.rulesVersion,
      source_edge_id: null,
    },
  ]);
  assert.deepEqual(await recordsOf(f, member.id), [
    {
      kind: 'x_share',
      x_post_url: 'https://x.com/someone/status/1876543210',
    },
  ]);
  const stamp = await f.owner.readOne<{ giveaway_rules_version: string }>({
    text: 'SELECT giveaway_rules_version FROM subscriber WHERE id = $1',
    values: [member.id],
  });
  assert.equal(stamp?.giveaway_rules_version, rules.rulesVersion);

  assert.deepEqual(
    await social.submit({
      steamId64: member.steamId64,
      entry: 'x_share',
      value: 'https://twitter.com/other/status/99',
    }),
    { kind: 'refused', reason: 'already_entered' },
  );
  assert.equal((await entriesOf(f, member.id)).length, 1);
  assert.deepEqual(await social.entryKinds(member.steamId64), ['x_share']);

  // Any other text is refused and stores nothing.
  const other = await seedMember(f);
  for (const value of ['https://www.x.com/someone/status/1', 'hello', null])
    assert.deepEqual(
      await social.submit({
        steamId64: other.steamId64,
        entry: 'x_share',
        value,
      }),
      { kind: 'refused', reason: 'invalid_link' },
    );
  assert.deepEqual(await entriesOf(f, other.id), []);
  assert.deepEqual(await recordsOf(f, other.id), []);
});

test('E4-08 a limited or unverified member gets no X entry', async (t) => {
  const f = await migratedDatabase('e4-08-limited');
  t.after(f.dispose);
  const social = service(f);
  const limited = await seedMember(f, { limited: true });
  const unchecked = await seedMember(f, { limited: null });
  const signedIn = await seedMember(f, { status: 'signed_in' });

  for (const member of [limited, signedIn]) {
    assert.deepEqual(
      await social.submit({
        steamId64: member.steamId64,
        entry: 'x_share',
        value: 'https://x.com/someone/status/1',
      }),
      { kind: 'refused', reason: 'not_eligible' },
    );
    assert.deepEqual(await entriesOf(f, member.id), []);
    assert.deepEqual(await recordsOf(f, member.id), []);
  }
  // `steam_limited = null` (the check could not run) is eligible.
  assert.deepEqual(
    await social.submit({
      steamId64: unchecked.steamId64,
      entry: 'x_share',
      value: 'https://x.com/someone/status/1',
    }),
    { kind: 'granted', entry: 'x_share' },
  );

  // Giveaway 1 closed, or the kind set to 0, refuses as accrual would.
  const member = await seedMember(f);
  for (const closed of [
    service(f, { flags: flagSet('giveaway.social_entries') }),
    service(f, { entries: { ...shippedEntries, xShare: 0 } }),
    service(f, { periodStart: null }),
    service(f, {
      clock: () => new Date('2027-09-01T00:00:00.000Z'),
      periodEnd: new Date('2027-09-01T00:00:00.000Z'),
    }),
  ])
    assert.deepEqual(
      await closed.submit({
        steamId64: member.steamId64,
        entry: 'x_share',
        value: 'https://x.com/someone/status/1',
      }),
      { kind: 'refused', reason: 'not_eligible' },
    );
  assert.deepEqual(await entriesOf(f, member.id), []);
});

test('E4-08 the total never exceeds the cap, also under concurrency', async (t) => {
  const f = await migratedDatabase('e4-08-cap');
  t.after(f.dispose);
  const social = service(f, { entries: { ...shippedEntries, cap: 1 } });
  const member = await seedMember(f);
  await f.owner.execute({
    text: `INSERT INTO giveaway_entry (id, subscriber_id, method, entries,
             rules_version, rules_sha256, source_edge_id)
           VALUES ($1, $2, 'base', 1, $3, $4, NULL)`,
    values: [
      randomUUID(),
      member.id,
      rules.rulesVersion,
      Buffer.from(rules.sha256, 'hex'),
    ],
  });
  // The joining entry fills the cap of 1, so no concurrent X post adds one.
  const outcomes = await Promise.all(
    [1, 2, 3].map((index) =>
      social.submit({
        steamId64: member.steamId64,
        entry: 'x_share',
        value: `https://x.com/someone/status/${String(index)}`,
      }),
    ),
  );
  assert.deepEqual(
    outcomes,
    outcomes.map(() => ({ kind: 'refused', reason: 'cap_reached' })),
  );
  assert.equal((await entriesOf(f, member.id)).length, 1);
  assert.deepEqual(await recordsOf(f, member.id), []);

  // Under a cap of 2, the X entry is the second entry.
  const roomy = service(f, { entries: { ...shippedEntries, cap: 2 } });
  assert.deepEqual(
    await roomy.submit({
      steamId64: member.steamId64,
      entry: 'x_share',
      value: 'https://x.com/someone/status/4',
    }),
    { kind: 'granted', entry: 'x_share' },
  );
  assert.equal((await entriesOf(f, member.id)).length, 2);
});

test('E4-08 concurrent submissions grant one X entry', async (t) => {
  const f = await migratedDatabase('e4-08-concurrency');
  t.after(f.dispose);
  const social = service(f);
  const member = await seedMember(f);
  const outcomes = await Promise.all(
    [1, 2, 3, 4].map((index) =>
      social.submit({
        steamId64: member.steamId64,
        entry: 'x_share',
        value: `https://x.com/someone/status/${String(index)}`,
      }),
    ),
  );
  assert.equal(
    outcomes.filter((outcome) => outcome.kind === 'granted').length,
    1,
  );
  assert.equal(
    outcomes.filter(
      (outcome) =>
        outcome.kind === 'refused' && outcome.reason === 'already_entered',
    ).length,
    3,
  );
  assert.equal((await entriesOf(f, member.id)).length, 1);
});

test('E4-08 the member limit refuses the sixth try before the value is read, and the flag off uses no bucket', async (t) => {
  const f = await migratedDatabase('e4-08-rate');
  t.after(f.dispose);
  const social = service(f);
  const member = await seedMember(f);
  for (let index = 0; index < socialEntryLimit; index += 1)
    assert.deepEqual(
      await social.submit({
        steamId64: member.steamId64,
        entry: 'x_share',
        value: 'nonsense',
      }),
      { kind: 'refused', reason: 'invalid_link' },
    );
  assert.deepEqual(
    await social.submit({
      steamId64: member.steamId64,
      entry: 'x_share',
      value: 'https://x.com/someone/status/1',
    }),
    { kind: 'rate_limited', retryAfterSeconds: 15 * 60 },
  );
  assert.deepEqual(await entriesOf(f, member.id), []);
  const bucket = await f.owner.readOne<{ key: string; count: number }>({
    text: 'SELECT key, count FROM rate_limit_bucket',
  });
  assert.deepEqual(bucket, {
    key: `giveaway:social:subscriber:${member.id}`,
    count: socialEntryLimit + 1,
  });

  const paused = await migratedDatabase('e4-08-flag-off');
  t.after(paused.dispose);
  const off = service(paused, { flags: flagSet('giveaway.open') });
  const someone = await seedMember(paused);
  assert.deepEqual(
    await off.submit({
      steamId64: someone.steamId64,
      entry: 'x_share',
      value: 'https://x.com/someone/status/1',
    }),
    { kind: 'disabled' },
  );
  assert.equal(await bucketCount(paused), 0);
  assert.deepEqual(await entriesOf(paused, someone.id), []);
  assert.deepEqual(
    await off.submit({
      steamId64: '76561198000999999',
      entry: 'x_share',
      value: 'https://x.com/someone/status/1',
    }),
    { kind: 'no_member' },
  );
});

test('E4-08 POST /api/me/giveaway: session, CSRF, the flag, refusals and the native 303 to /me', async (t) => {
  const f = await migratedDatabase('e4-08-route');
  t.after(f.dispose);
  const limited = await seedMember(f, { limited: true });
  const eligible = await seedMember(f);
  const csrf = 'c'.repeat(43);
  const sessionFor = (steamId64: string) => async () => ({
    id: randomUUID(),
    steamId64,
    csrf,
  });
  let flags = openFlags();
  const post = async (
    steamId64: string | null,
    fields: Record<string, string>,
    html = false,
  ) => {
    const route = createGiveawayRoute({
      resolveSession: (steamId64 === null
        ? async () => null
        : sessionFor(steamId64)) as never,
      submit: (input) => service(f, { flags }).submit(input),
    });
    return route({
      request: new Request('https://velskins.test/api/me/giveaway', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...(html ? { Accept: 'text/html' } : {}),
        },
        body: new URLSearchParams(fields),
      }),
      cookies: {},
    } as never) as Promise<Response>;
  };
  const link = { csrf, entry: 'x', link: 'https://x.com/someone/status/7' };

  const anonymous = await post(null, link);
  assert.equal(anonymous.status, 401);
  assert.equal(
    ((await anonymous.json()) as { error: { code: string } }).error.code,
    'session_required',
  );
  const forged = await post(eligible.steamId64, { ...link, csrf: 'x' });
  assert.equal(forged.status, 403);
  const forgedNative = await post(
    eligible.steamId64,
    { ...link, csrf: 'x' },
    true,
  );
  assert.equal(forgedNative.status, 303);
  assert.equal(forgedNative.headers.get('Location'), '/me?giveaway=error');

  // A limited member is refused by the route as by the service.
  const refused = await post(limited.steamId64, link);
  assert.equal(refused.status, 400);
  assert.deepEqual(await refused.json(), {
    error: {
      code: 'invalid_input',
      message: giveawaySocialCopy.results.notEligible,
    },
  });
  const refusedNative = await post(limited.steamId64, link, true);
  assert.equal(
    refusedNative.headers.get('Location'),
    '/me?giveaway=not-eligible',
  );
  assert.deepEqual(await entriesOf(f, limited.id), []);

  const malformed = await post(
    eligible.steamId64,
    { csrf, entry: 'x', link: 'https://x.com/a/b/status/1' },
    true,
  );
  assert.equal(malformed.status, 303);
  assert.equal(malformed.headers.get('Location'), '/me?giveaway=invalid-link');

  const granted = await post(eligible.steamId64, link);
  assert.equal(granted.status, 200);
  assert.deepEqual(await granted.json(), {
    status: 'accepted',
    message: giveawaySocialCopy.results.xGranted,
  });
  const repeat = await post(eligible.steamId64, link, true);
  assert.equal(repeat.headers.get('Location'), '/me?giveaway=already-entered');
  // E4-13: a Discord code is no entry; it is refused as a missing X link.
  const discord = await post(
    eligible.steamId64,
    { csrf, entry: 'discord', code: 'ABCDE-FGHJK' },
    true,
  );
  assert.equal(discord.headers.get('Location'), '/me?giveaway=invalid-link');
  assert.deepEqual(
    (await entriesOf(f, eligible.id)).map((row) => row.method),
    ['x_share'],
  );

  // The flag off: 503 and nothing written, no bucket used.
  flags = flagSet('giveaway.open');
  const before = await bucketCount(f);
  const paused = await post(eligible.steamId64, link);
  assert.equal(paused.status, 503);
  assert.deepEqual(await paused.json(), {
    error: {
      code: 'unavailable',
      message: giveawaySocialCopy.results.unavailable,
    },
  });
  const pausedNative = await post(eligible.steamId64, link, true);
  assert.equal(
    pausedNative.headers.get('Location'),
    '/me?giveaway=unavailable',
  );
  assert.equal(await bucketCount(f), before);

  // Over the limit: 429 with Retry-After, kept on the native answer.
  flags = openFlags();
  let last: Response | undefined;
  for (let index = 0; index <= socialEntryLimit; index += 1)
    last = await post(eligible.steamId64, link, true);
  assert.equal(last?.headers.get('Location'), '/me?giveaway=rate-limited');
  assert.match(last?.headers.get('Retry-After') ?? '', /^[1-9][0-9]*$/u);
});

test("E4-08 erasure deletes the member's social-entry records, and the member's export includes them", async (t) => {
  const f = await migratedDatabase('e4-08-erasure');
  t.after(f.dispose);
  const social = service(f);
  const member = await seedMember(f);
  const other = await seedMember(f);
  await social.submit({
    steamId64: member.steamId64,
    entry: 'x_share',
    value: 'https://x.com/someone/status/5',
  });
  await social.submit({
    steamId64: other.steamId64,
    entry: 'x_share',
    value: 'https://x.com/other/status/6',
  });

  const exported = await exportSubjectPage(
    f.app,
    'giveaway_social_entry',
    member.id,
    0,
  );
  assert.deepEqual(
    exported.map(({ data }) => [data.kind, data.x_post_url]),
    [['x_share', 'https://x.com/someone/status/5']],
  );

  const erasure = createErasureService(f.app, {
    clock: () => now,
    deleteContact: async () => undefined,
    alerts: { send: async () => undefined },
  });
  await withTransaction(f.app, (connection) =>
    erasure.request(connection, member.id),
  );
  assert.equal(await erasure.run(), 1);
  const status = await f.owner.readOne<{ status: string }>({
    text: 'SELECT status FROM subscriber WHERE id = $1',
    values: [member.id],
  });
  assert.equal(status?.status, 'erased');
  assert.deepEqual(await recordsOf(f, member.id), []);
  assert.deepEqual(
    await exportSubjectPage(f.app, 'giveaway_social_entry', member.id, 0),
    [],
  );
  // Another member's records stay.
  assert.equal((await recordsOf(f, other.id)).length, 1);
  // The erased subject cannot accrue a social entry again.
  await assert.rejects(
    f.owner.execute({
      text: `INSERT INTO giveaway_social_entry (subscriber_id, kind, x_post_url, created_at)
             VALUES ($1, 'x_share', 'https://x.com/a/status/1', $2)`,
      values: [member.id, now],
    }),
    /erasure subject cannot accrue entries/u,
  );
});

test('E4-08 the draw check: the stored X link, and nothing else is looked up', async (t) => {
  const f = await migratedDatabase('e4-08-draw-check');
  t.after(f.dispose);
  const linked = await seedMember(f);
  const none = await seedMember(f);
  const social = service(f);
  await social.submit({
    steamId64: linked.steamId64,
    entry: 'x_share',
    value: 'https://twitter.com/Someone/status/11?s=1',
  });

  const requests: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    requests.push(String(input));
    throw new Error('No request is expected.');
  }) as typeof globalThis.fetch;
  try {
    assert.deepEqual(await social.drawCheck(linked.id), {
      xPostUrl: 'https://twitter.com/Someone/status/11',
    });
    assert.deepEqual(await social.drawCheck(none.id), { xPostUrl: null });
    assert.deepEqual(await social.drawCheck(randomUUID()), { xPostUrl: null });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(requests, []);
});

// E4-13 (D-268 item 4): the migration that removes the Discord entry refuses,
// changing nothing, while a Discord entry, recorded draw snapshot row or award
// record exists, and otherwise drops the codes and the Discord columns.

const discordRemoval = '0098-remove-discord-entry.sql';
const migrationsDirectory = fileURLToPath(
  new URL('../src/server/db/migrations/', import.meta.url),
);
const scratchBaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const sha = (byte: string) => Buffer.from(byte.repeat(32), 'hex');

/** A scratch database migrated up to the E4-13 migration, not including it. */
async function beforeDiscordRemoval() {
  const name = `velskins_e413_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(scratchBaseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  const dispose = async () => {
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
  const legacy = await mkdtemp(join(tmpdir(), 'velskins-before-e4-13-'));
  try {
    await cp(migrationsDirectory, legacy, {
      recursive: true,
      filter: (path) =>
        path === migrationsDirectory || basename(path) < '0098-',
    });
    await runMigrations(owner, {
      applicationRolePassword,
      directory: legacy,
      release: 'before-E4-13',
    });
  } catch (error) {
    await dispose();
    throw error;
  } finally {
    await rm(legacy, { recursive: true, force: true });
  }
  return {
    owner,
    migrate: () =>
      runMigrations(owner, { applicationRolePassword, release: 'E4-13' }),
    dispose,
  };
}

async function insertEntry(
  owner: DatabasePool,
  subscriberId: string,
  method: string,
  sourceEdgeId: string | null = null,
) {
  const id = randomUUID();
  await owner.execute({
    text: `INSERT INTO giveaway_entry (id, subscriber_id, method, entries,
             rules_version, rules_sha256, source_edge_id)
           VALUES ($1, $2, $3, 1, $4, $5, $6)`,
    values: [
      id,
      subscriberId,
      method,
      rules.rulesVersion,
      sha('ab'),
      sourceEdgeId,
    ],
  });
  return id;
}

/**
 * An uncommitted draw holding one snapshot row of the given method; after a
 * published draw, it is that draw's replacement.
 */
async function pendingSnapshot(
  owner: DatabasePool,
  subscriberId: string,
  method: string,
  replaces: string | null = null,
) {
  const drawId = randomUUID();
  await owner.execute({
    text: `INSERT INTO giveaway_draw (id, executed_by, replaces_draw_id)
           VALUES ($1, $2, $3)`,
    values: [drawId, 'admin:test', replaces],
  });
  await owner.execute({
    text: `INSERT INTO giveaway_draw_snapshot_row
             (draw_id, entry_id, subscriber_id, method, rules_version,
              rules_sha256)
           VALUES ($1, $2, $3, $4, $5, $6)`,
    values: [
      drawId,
      randomUUID(),
      subscriberId,
      method,
      rules.rulesVersion,
      sha('ab'),
    ],
  });
  return drawId;
}

/**
 * A published draw with one winner and their award, written directly as in
 * test/giveaway-winner.test.ts, whose candidate was replaced for `reason`.
 */
async function replacedAward(
  owner: DatabasePool,
  subscriberId: string,
  reason: string,
) {
  const drawId = randomUUID();
  const committed = new Date(now.getTime() - 10 * 60_000);
  await owner.execute({
    text: 'INSERT INTO giveaway_draw (id, executed_by) VALUES ($1, $2)',
    values: [drawId, 'admin:test'],
  });
  const entryId = await insertEntry(owner, subscriberId, 'base');
  await owner.execute({
    text: `INSERT INTO giveaway_draw_snapshot_row
             (draw_id, entry_id, subscriber_id, method, rules_version,
              rules_sha256)
           VALUES ($1, $2, $3, 'base', $4, $5)`,
    values: [drawId, entryId, subscriberId, rules.rulesVersion, sha('ab')],
  });
  await owner.execute({
    text: `INSERT INTO giveaway_draw_selection
             (draw_id, position, subscriber_id, entry_id, is_winner)
           VALUES ($1, 1, $2, $3, true)`,
    values: [drawId, subscriberId, entryId],
  });
  await owner.execute({
    text: `UPDATE giveaway_draw SET snapshot_committed_at = $2,
             entry_snapshot_hash = $3, snapshot_count = 1, prize_count = 1,
             rules_version = $4, rules_sha256 = $5, drand_chain_hash = $6,
             drand_chain_info = '{}'::jsonb, target_round = 1,
             target_round_at = $7
           WHERE id = $1`,
    values: [
      drawId,
      committed,
      sha('cd'),
      rules.rulesVersion,
      sha('ab'),
      sha('ef'),
      new Date(committed.getTime() + 6 * 60_000),
    ],
  });
  await owner.execute({
    text: `UPDATE giveaway_draw SET state = 'published', seed = $2,
             seed_generated_at = $3, beacon_round = 1, beacon_randomness = $4,
             beacon_signature = $5, beacon_relay_used = 'test',
             beacon_verified_relays = '["one", "two"]'::jsonb,
             winners = $6::jsonb, reproduced_at = $7, published_at = $7
           WHERE id = $1`,
    values: [
      drawId,
      'ab'.repeat(32),
      new Date(committed.getTime() + 60_000),
      Buffer.from('12'.repeat(32), 'hex'),
      Buffer.from('34'.repeat(48), 'hex'),
      JSON.stringify([subscriberId]),
      now,
    ],
  });
  const awardId = randomUUID();
  await owner.execute({
    text: `INSERT INTO giveaway_award
             (id, draw_id, prize_slot, entry_snapshot_hash, selection_position,
              entry_id, subscriber_id, notified_at, response_deadline_at)
           VALUES ($1, $2, 1, $3, 1, $4, $5, $6, $7)`,
    values: [
      awardId,
      drawId,
      sha('cd'),
      entryId,
      subscriberId,
      now,
      new Date(now.getTime() + 7 * 86_400_000),
    ],
  });
  await owner.execute({
    text: `INSERT INTO giveaway_award_candidate
             (draw_id, selection_position, award_id, subscriber_id, outcome,
              reason, checked_at, replaced_by)
           VALUES ($1, 1, $2, $3, 'replaced', $4, $5, 'founder:test')`,
    values: [drawId, awardId, subscriberId, reason, now],
  });
  return drawId;
}

async function insertDiscordCode(owner: DatabasePool) {
  await owner.execute({
    text: `INSERT INTO giveaway_discord_code
             (code_hash, discord_user_id, discord_joined_at, expires_at)
           VALUES ($1, '900000000000001101', $2, $3)`,
    values: [sha('9a'), now, new Date(now.getTime() + 30 * 60_000)],
  });
}

const refusals: readonly {
  readonly found: string;
  /** Seeds the leftover; `published` is a published draw seeded before it. */
  readonly seed: (
    owner: DatabasePool,
    subscriberId: string,
    published: string | null,
  ) => Promise<string | null>;
  readonly read: (owner: DatabasePool) => Promise<unknown>;
}[] = [
  {
    found: 'giveaway_entry holds a discord_join entry',
    seed: async (owner, subscriberId) => {
      await insertEntry(owner, subscriberId, 'discord_join');
      return null;
    },
    read: (owner) =>
      owner.list({ text: 'SELECT * FROM giveaway_entry ORDER BY id' }, 10),
  },
  {
    found: 'giveaway_social_entry holds a discord_join record',
    seed: async (owner, subscriberId) => {
      await owner.execute({
        text: `INSERT INTO giveaway_social_entry
                 (subscriber_id, kind, discord_user_id, discord_joined_at,
                  created_at)
               VALUES ($1, 'discord_join', '900000000000001201', $2, $2)`,
        values: [subscriberId, now],
      });
      return null;
    },
    read: (owner) =>
      owner.list(
        { text: 'SELECT * FROM giveaway_social_entry ORDER BY subscriber_id' },
        10,
      ),
  },
  {
    found: 'giveaway_draw_snapshot_row holds a discord_join snapshot row',
    seed: async (owner, subscriberId, published) => {
      await pendingSnapshot(owner, subscriberId, 'discord_join', published);
      return null;
    },
    read: (owner) =>
      owner.list(
        {
          text: 'SELECT * FROM giveaway_draw_snapshot_row ORDER BY draw_id, entry_id',
        },
        10,
      ),
  },
  {
    found: 'giveaway_award_candidate holds a discord_entry replacement',
    seed: (owner, subscriberId) =>
      replacedAward(owner, subscriberId, 'discord_entry'),
    read: (owner) =>
      owner.list(
        {
          text: 'SELECT * FROM giveaway_award_candidate ORDER BY draw_id, selection_position',
        },
        10,
      ),
  },
];

async function socialEntryColumns(owner: DatabasePool) {
  return (
    await owner.list<{ column_name: string }>(
      {
        text: `SELECT column_name FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'giveaway_social_entry'
               ORDER BY column_name`,
      },
      20,
    )
  ).map((row) => row.column_name);
}

async function relationExists(owner: DatabasePool, relation: string) {
  const row = await owner.readOne<{ present: boolean }>({
    text: 'SELECT to_regclass($1) IS NOT NULL AS present',
    values: [`public.${relation}`],
  });
  return row?.present ?? false;
}

for (const refusal of refusals)
  test(`E4-13 the migration refuses and changes nothing while ${refusal.found}`, async (t) => {
    const f = await beforeDiscordRemoval();
    t.after(f.dispose);
    const member = await seedMember(f, { entered: false });
    await insertDiscordCode(f.owner);
    await refusal.seed(f.owner, member.id, null);
    const before = await refusal.read(f.owner);
    assert.notDeepEqual(before, []);
    const columnsBefore = await socialEntryColumns(f.owner);

    await assert.rejects(f.migrate(), {
      message: `E4-13 does not remove the Discord entry while ${refusal.found}`,
    });
    assert.deepEqual(await refusal.read(f.owner), before);
    assert.deepEqual(await socialEntryColumns(f.owner), columnsBefore);
    assert.ok(columnsBefore.includes('discord_user_id'));
    assert.equal(await relationExists(f.owner, 'giveaway_discord_code'), true);
    const codes = await f.owner.readOne<{ count: number }>({
      text: 'SELECT count(*)::int AS count FROM giveaway_discord_code',
    });
    assert.equal(codes?.count, 1);
    assert.equal(
      await f.owner.readOne({
        text: 'SELECT filename FROM migration_ledger WHERE filename = $1',
        values: [discordRemoval],
      }),
      null,
    );
  });

test('E4-13 the migration names every Discord leftover it finds at once', async (t) => {
  const f = await beforeDiscordRemoval();
  t.after(f.dispose);
  const member = await seedMember(f, { entered: false });
  // In this order: no entry is written after a committed draw, and the
  // pending draw replaces the published one.
  const [entry, record, snapshot, award] = refusals;
  assert.ok(entry && record && snapshot && award);
  await entry.seed(f.owner, member.id, null);
  await record.seed(f.owner, member.id, null);
  const published = await award.seed(f.owner, member.id, null);
  await snapshot.seed(f.owner, member.id, published);
  await assert.rejects(f.migrate(), {
    message: `E4-13 does not remove the Discord entry while ${refusals
      .map((refusal) => refusal.found)
      .join('; ')}`,
  });
});

test('E4-13 the migration drops the Discord codes and columns, keeps the X records and narrows every check', async (t) => {
  const f = await beforeDiscordRemoval();
  t.after(f.dispose);
  const member = await seedMember(f, { entered: false });
  await insertEntry(f.owner, member.id, 'x_share');
  await f.owner.execute({
    text: `INSERT INTO giveaway_social_entry
             (subscriber_id, kind, x_post_url, created_at)
           VALUES ($1, 'x_share', 'https://x.com/someone/status/21', $2)`,
    values: [member.id, now],
  });
  await insertDiscordCode(f.owner);

  assert.deepEqual(await f.migrate(), [
    discordRemoval,
    '0099-giveaway-exclusion-ground.sql',
    '0100-giveaway-draw-public-list.sql',
    '0101-giveaway-entry-country.sql',
  ]);
  assert.equal(await relationExists(f.owner, 'giveaway_discord_code'), false);
  assert.equal(
    await relationExists(f.owner, 'uq_giveaway_social_entry_discord_user'),
    false,
  );
  assert.deepEqual(await socialEntryColumns(f.owner), [
    'created_at',
    'kind',
    'subscriber_id',
    'x_post_url',
  ]);
  assert.deepEqual(await recordsOf(f, member.id), [
    { kind: 'x_share', x_post_url: 'https://x.com/someone/status/21' },
  ]);
  assert.deepEqual(
    (await entriesOf(f, member.id)).map((row) => row.method),
    ['x_share'],
  );

  const third = await seedMember(f);
  await assert.rejects(insertEntry(f.owner, third.id, 'discord_join'), {
    code: '23514',
    constraint: 'giveaway_entry_method_check',
  });
  await assert.rejects(
    insertEntry(f.owner, third.id, 'x_share', randomUUID()),
    {
      code: '23514',
      constraint: 'giveaway_entry_social_without_edge',
    },
  );
  await assert.rejects(
    f.owner.execute({
      text: `INSERT INTO giveaway_social_entry
               (subscriber_id, kind, x_post_url, created_at)
             VALUES ($1, 'discord_join', 'https://x.com/a/status/1', $2)`,
      values: [third.id, now],
    }),
    { code: '23514', constraint: 'giveaway_social_entry_kind_check' },
  );
  await assert.rejects(
    f.owner.execute({
      text: `INSERT INTO giveaway_social_entry (subscriber_id, kind, created_at)
             VALUES ($1, 'x_share', $2)`,
      values: [third.id, now],
    }),
    { code: '23514', constraint: 'giveaway_social_entry_shape' },
  );
  // The award candidate's reason check: test/giveaway-winner.test.ts.
  await assert.rejects(pendingSnapshot(f.owner, third.id, 'discord_join'), {
    code: '23514',
    constraint: 'giveaway_draw_snapshot_row_method_check',
  });
});
