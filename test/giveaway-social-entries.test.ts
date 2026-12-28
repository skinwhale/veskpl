import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import { giveawaySocialCopy } from '../src/copy/giveaway.ts';
import { createGiveawayRoute } from '../src/pages/api/me/giveaway.ts';
import { exportSubjectPage } from '../src/server/db/dsr-export.ts';
import { expiredDiscordCodeBatch } from '../src/server/db/giveaway-social-entry.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import {
  createDiscordProvider,
  type DiscordProvider,
} from '../src/server/discord/provider.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import {
  canonicalXPostUrl,
  createSocialEntryService,
  newDiscordCode,
  normaliseDiscordCode,
  socialEntryLimit,
  type SocialEntryDependencies,
} from '../src/server/giveaway/social-entry.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import {
  migratedDatabase,
  type MigratedDatabase,
} from './helpers/migrated-database.ts';

// E4-08: the Giveaway 1 entries for sharing on X and joining Discord.

const now = new Date('2026-12-28T12:00:00.000Z');
const periodStart = new Date('2026-12-01T00:00:00.000Z');
const rules = { rulesVersion: 'VEL-GW-TEST-r1', sha256: 'ab'.repeat(32) };
const shippedEntries = getCampaignSettings().campaign.giveaway1.entries;

function flagSet(...enabled: FlagKey[]) {
  const on = new Set<FlagKey>(enabled);
  return { isEnabled: async (key: FlagKey) => on.has(key) };
}

const openFlags = () => flagSet('giveaway.open', 'giveaway.social_entries');

const neverCalled: DiscordProvider = {
  guildMembership: async () => {
    throw new Error('The draw check must not be called here.');
  },
};

function service(
  f: MigratedDatabase,
  overrides: Partial<SocialEntryDependencies> = {},
) {
  return createSocialEntryService(f.app, {
    flags: openFlags(),
    currentRules: () => rules,
    entries: shippedEntries,
    discordCodeTtlMinutes: 30,
    pepper: 'e4-08-test-pepper',
    discord: neverCalled,
    clock: () => now,
    periodStart,
    ...overrides,
  });
}

let nextSteamId = 76561198000808000n;

async function seedMember(
  f: MigratedDatabase,
  options: { status?: string; limited?: boolean | null } = {},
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
  return { id, steamId64 };
}

async function entriesOf(f: MigratedDatabase, subscriberId: string) {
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

async function recordsOf(f: MigratedDatabase, subscriberId: string) {
  return f.owner.list<{
    kind: string;
    x_post_url: string | null;
    discord_user_id: string | null;
    discord_joined_at: Date | null;
  }>(
    {
      text: `SELECT kind, x_post_url, discord_user_id, discord_joined_at
             FROM giveaway_social_entry WHERE subscriber_id = $1 ORDER BY kind`,
      values: [subscriberId],
    },
    5,
  );
}

async function codeRows(f: MigratedDatabase) {
  return f.owner.list<{
    code_hash: Buffer;
    discord_user_id: string;
    expires_at: Date;
  }>(
    {
      text: 'SELECT code_hash, discord_user_id, expires_at FROM giveaway_discord_code ORDER BY discord_user_id',
    },
    500,
  );
}

async function bucketCount(f: MigratedDatabase) {
  const row = await f.owner.readOne<{ count: number }>({
    text: 'SELECT count(*)::int AS count FROM rate_limit_bucket',
  });
  return row?.count ?? 0;
}

const joinedAt = new Date('2026-12-27T08:30:00.000Z');

async function issue(
  social: ReturnType<typeof service>,
  discordUserId: string,
): Promise<string> {
  const issued = await social.issueDiscordCode({ discordUserId, joinedAt });
  assert.equal(issued.kind, 'issued');
  return issued.kind === 'issued' ? issued.code : '';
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

test('E4-08: codes are ten symbols of the referral alphabet, shown in two groups', () => {
  const seen = new Set<string>();
  for (let index = 0; index < 200; index += 1) {
    const code = newDiscordCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/u);
    seen.add(code);
  }
  assert.equal(seen.size, 200);
  assert.equal(normaliseDiscordCode('abcde-fgh23'), 'ABCDEFGH23');
  assert.equal(normaliseDiscordCode(' ABCDE FGH23 '), 'ABCDEFGH23');
  for (const refused of [
    'ABCDE-FGH2',
    'ABCDE-FGH234',
    'ABCD0-FGH23',
    'ABCDI-FGH23',
    12,
    null,
  ])
    assert.equal(normaliseDiscordCode(refused), null, String(refused));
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
      discord_user_id: null,
      discord_joined_at: null,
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

test('E4-08 a valid code grants one entry and links the Discord user; unknown, used and expired codes are refused', async (t) => {
  const f = await migratedDatabase('e4-08-discord');
  t.after(f.dispose);
  const social = service(f);
  const alpha = await seedMember(f);
  const bravo = await seedMember(f);
  const charlie = await seedMember(f);

  const code = await issue(social, '900000000000000102');
  const stored = await codeRows(f);
  assert.equal(stored.length, 1);
  // Only the hash is kept, never the code.
  assert.deepEqual(
    stored[0]?.code_hash,
    createHash('sha256').update(code.replace('-', '')).digest(),
  );
  assert.equal(stored[0]?.expires_at.getTime(), now.getTime() + 30 * 60_000);

  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input));
    throw new Error('No request is expected.');
  }) as typeof globalThis.fetch;
  try {
    assert.deepEqual(
      await social.submit({
        steamId64: alpha.steamId64,
        entry: 'discord_join',
        value: code.toLowerCase(),
      }),
      { kind: 'granted', entry: 'discord_join' },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(calls, [], 'a granted Discord entry tracks no event');
  assert.deepEqual(await entriesOf(f, alpha.id), [
    {
      method: 'discord_join',
      rules_version: rules.rulesVersion,
      source_edge_id: null,
    },
  ]);
  assert.deepEqual(await recordsOf(f, alpha.id), [
    {
      kind: 'discord_join',
      x_post_url: null,
      discord_user_id: '900000000000000102',
      discord_joined_at: joinedAt,
    },
  ]);
  // A used code is deleted, so it is refused as unknown.
  assert.deepEqual(await codeRows(f), []);
  assert.deepEqual(
    await social.submit({
      steamId64: bravo.steamId64,
      entry: 'discord_join',
      value: code,
    }),
    { kind: 'refused', reason: 'invalid_code' },
  );
  assert.deepEqual(
    await social.submit({
      steamId64: bravo.steamId64,
      entry: 'discord_join',
      value: 'ABCDE-FGHJK',
    }),
    { kind: 'refused', reason: 'invalid_code' },
  );
  assert.deepEqual(
    await social.submit({
      steamId64: bravo.steamId64,
      entry: 'discord_join',
      value: 'not a code',
    }),
    { kind: 'refused', reason: 'invalid_code' },
  );

  // An expired code is refused and is not used up.
  const expiring = await issue(social, '900000000000000201');
  const later = service(f, {
    clock: () => new Date(now.getTime() + 30 * 60_000),
  });
  assert.deepEqual(
    await later.submit({
      steamId64: bravo.steamId64,
      entry: 'discord_join',
      value: expiring,
    }),
    { kind: 'refused', reason: 'invalid_code' },
  );
  assert.equal((await codeRows(f)).length, 1);
  // One minute before it expires, the same code still works.
  const justInTime = service(f, {
    clock: () => new Date(now.getTime() + 29 * 60_000),
  });
  assert.deepEqual(
    await justInTime.submit({
      steamId64: bravo.steamId64,
      entry: 'discord_join',
      value: expiring,
    }),
    { kind: 'granted', entry: 'discord_join' },
  );

  // One Discord user cannot give entries to two members; the code stays.
  const again = await issue(social, '900000000000000102');
  assert.deepEqual(
    await social.submit({
      steamId64: charlie.steamId64,
      entry: 'discord_join',
      value: again,
    }),
    { kind: 'refused', reason: 'discord_taken' },
  );
  assert.deepEqual(await entriesOf(f, charlie.id), []);
  assert.deepEqual(await recordsOf(f, charlie.id), []);
  assert.equal(
    (await codeRows(f)).filter(
      (row) => row.discord_user_id === '900000000000000102',
    ).length,
    1,
  );

  // A member who already has the entry is refused before the code lookup,
  // so the code is not used up.
  const spare = await issue(social, '900000000000000301');
  assert.deepEqual(
    await social.submit({
      steamId64: alpha.steamId64,
      entry: 'discord_join',
      value: spare,
    }),
    { kind: 'refused', reason: 'already_entered' },
  );
  assert.equal(
    (await codeRows(f)).filter(
      (row) => row.discord_user_id === '900000000000000301',
    ).length,
    1,
  );
});

test('E4-08 a new code replaces the earlier one; used codes and expired codes are deleted, at most 100 a time', async (t) => {
  const f = await migratedDatabase('e4-08-codes');
  t.after(f.dispose);
  const social = service(f);
  const member = await seedMember(f);

  const first = await issue(social, '900000000000000501');
  const second = await issue(social, '900000000000000501');
  assert.notEqual(first, second);
  assert.equal((await codeRows(f)).length, 1);
  assert.deepEqual(
    await social.submit({
      steamId64: member.steamId64,
      entry: 'discord_join',
      value: first,
    }),
    { kind: 'refused', reason: 'invalid_code' },
  );

  const expiredAt = new Date(now.getTime() - 1);
  for (let index = 0; index < expiredDiscordCodeBatch + 5; index += 1)
    await f.owner.execute({
      text: `INSERT INTO giveaway_discord_code
               (code_hash, discord_user_id, discord_joined_at, expires_at)
             VALUES ($1, $2, $3, $4)`,
      values: [
        createHash('sha256')
          .update(`expired-${String(index)}`)
          .digest(),
        String(800000000000000000n + BigInt(index)),
        joinedAt,
        new Date(expiredAt.getTime() - index * 1_000),
      ],
    });
  await issue(social, '900000000000000502');
  const remaining = await codeRows(f);
  // The 100 oldest expired codes went; 5 expired, the replaced user's
  // live code and the new one stay.
  assert.equal(remaining.length, 5 + 2);
  assert.equal(remaining.filter((row) => row.expires_at <= now).length, 5);
  assert.deepEqual(
    remaining
      .filter((row) => row.expires_at <= now)
      .map((row) => row.expires_at.getTime())
      .sort((a, b) => a - b),
    [0, 1, 2, 3, 4]
      .map((index) => expiredAt.getTime() - index * 1_000)
      .sort((a, b) => a - b),
  );

  assert.deepEqual(
    await social.submit({
      steamId64: member.steamId64,
      entry: 'discord_join',
      value: second,
    }),
    { kind: 'granted', entry: 'discord_join' },
  );
  assert.equal(
    (await codeRows(f)).some(
      (row) => row.discord_user_id === '900000000000000501',
    ),
    false,
    'a used code is deleted',
  );
});

test('E4-08 a limited or unverified member gets neither entry, and a valid code is not used up', async (t) => {
  const f = await migratedDatabase('e4-08-limited');
  t.after(f.dispose);
  const social = service(f);
  const limited = await seedMember(f, { limited: true });
  const unchecked = await seedMember(f, { limited: null });
  const signedIn = await seedMember(f, { status: 'signed_in' });
  const code = await issue(social, '900000000000000601');

  for (const member of [limited, signedIn]) {
    for (const [entry, value] of [
      ['x_share', 'https://x.com/someone/status/1'],
      ['discord_join', code],
    ] as const)
      assert.deepEqual(
        await social.submit({ steamId64: member.steamId64, entry, value }),
        { kind: 'refused', reason: 'not_eligible' },
      );
    assert.deepEqual(await entriesOf(f, member.id), []);
    assert.deepEqual(await recordsOf(f, member.id), []);
  }
  assert.equal((await codeRows(f)).length, 1);
  // `steam_limited = null` (the check could not run) is eligible.
  assert.deepEqual(
    await social.submit({
      steamId64: unchecked.steamId64,
      entry: 'discord_join',
      value: code,
    }),
    { kind: 'granted', entry: 'discord_join' },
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
  const social = service(f, { entries: { ...shippedEntries, cap: 2 } });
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
  const code = await issue(social, '900000000000000701');
  const outcomes = await Promise.all([
    social.submit({
      steamId64: member.steamId64,
      entry: 'x_share',
      value: 'https://x.com/someone/status/1',
    }),
    social.submit({
      steamId64: member.steamId64,
      entry: 'discord_join',
      value: code,
    }),
  ]);
  assert.equal(
    outcomes.filter((outcome) => outcome.kind === 'granted').length,
    1,
  );
  assert.deepEqual(
    outcomes.filter((outcome) => outcome.kind === 'refused'),
    [{ kind: 'refused', reason: 'cap_reached' }],
  );
  assert.equal((await entriesOf(f, member.id)).length, 2);
  assert.equal((await recordsOf(f, member.id)).length, 1);
});

test('E4-08 concurrent submissions grant one entry per kind and one member per code', async (t) => {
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

  const racers = await Promise.all([
    seedMember(f),
    seedMember(f),
    seedMember(f),
  ]);
  const code = await issue(social, '900000000000000801');
  const raced = await Promise.all(
    racers.map((racer) =>
      social.submit({
        steamId64: racer.steamId64,
        entry: 'discord_join',
        value: code,
      }),
    ),
  );
  assert.equal(raced.filter((outcome) => outcome.kind === 'granted').length, 1);
  assert.equal(
    raced.filter(
      (outcome) =>
        outcome.kind === 'refused' && outcome.reason === 'invalid_code',
    ).length,
    2,
  );
  const linked = await f.owner.list<{ count: number }>(
    {
      text: `SELECT count(*)::int AS count FROM giveaway_social_entry
             WHERE discord_user_id = '900000000000000801'`,
    },
    1,
  );
  assert.equal(linked[0]?.count, 1);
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
  const discord = await post(
    eligible.steamId64,
    { csrf, entry: 'discord', code: 'ABCDE-FGHJK' },
    true,
  );
  assert.equal(discord.headers.get('Location'), '/me?giveaway=invalid-code');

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
    steamId64: member.steamId64,
    entry: 'discord_join',
    value: await issue(social, '900000000000000901'),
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
    exported.map(({ data }) => [
      data.kind,
      data.x_post_url,
      data.discord_user_id,
    ]),
    [
      ['discord_join', null, '900000000000000901'],
      ['x_share', 'https://x.com/someone/status/5', null],
    ],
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

test('E4-08 the draw check: the stored X link and member, not a member or unknown for the linked Discord user', async (t) => {
  const f = await migratedDatabase('e4-08-draw-check');
  t.after(f.dispose);
  const linked = await seedMember(f);
  const xOnly = await seedMember(f);
  const setup = service(f);
  await setup.submit({
    steamId64: linked.steamId64,
    entry: 'x_share',
    value: 'https://twitter.com/Someone/status/11?s=1',
  });
  await setup.submit({
    steamId64: linked.steamId64,
    entry: 'discord_join',
    value: await issue(setup, '900000000000001001'),
  });
  await setup.submit({
    steamId64: xOnly.steamId64,
    entry: 'x_share',
    value: 'https://x.com/b/status/12',
  });

  const asked: string[] = [];
  const answering = (answer: 'member' | 'not_member' | 'unknown') =>
    service(f, {
      discord: {
        guildMembership: async (id) => {
          asked.push(id);
          return answer;
        },
      },
    });
  for (const answer of ['member', 'not_member', 'unknown'] as const)
    assert.deepEqual(await answering(answer).drawCheck(linked.id), {
      xPostUrl: 'https://twitter.com/Someone/status/11',
      discord: answer,
    });
  assert.deepEqual(asked, [
    '900000000000001001',
    '900000000000001001',
    '900000000000001001',
  ]);

  // A provider that throws, and the bot token or server ID unset: unknown,
  // with no request made.
  const throwing = service(f, {
    discord: {
      guildMembership: async () => {
        throw new Error('Discord unreachable');
      },
    },
  });
  assert.deepEqual(await throwing.drawCheck(linked.id), {
    xPostUrl: 'https://twitter.com/Someone/status/11',
    discord: 'unknown',
  });
  const requests: string[] = [];
  const recordingFetch = (async (input: string | URL | Request) => {
    requests.push(String(input));
    return new Response('{}', { status: 200 });
  }) as typeof globalThis.fetch;
  for (const unset of [
    { botToken: null, guildId: '900000000000000002' },
    { botToken: 'bot-token-fixture', guildId: null },
  ]) {
    const unconfigured = service(f, {
      discord: createDiscordProvider({ ...unset, fetch: recordingFetch }),
    });
    assert.deepEqual(await unconfigured.drawCheck(linked.id), {
      xPostUrl: 'https://twitter.com/Someone/status/11',
      discord: 'unknown',
    });
  }
  assert.deepEqual(requests, []);

  assert.deepEqual(await answering('member').drawCheck(xOnly.id), {
    xPostUrl: 'https://x.com/b/status/12',
    discord: 'not_linked',
  });
  assert.deepEqual(await answering('member').drawCheck(randomUUID()), {
    xPostUrl: null,
    discord: 'not_linked',
  });
});

test('E4-08 DiscordProvider reads 200 as a member, 404 Unknown Member as not a member, and anything else as unknown', async () => {
  const seen: { url: string; authorization: string | null }[] = [];
  const answering = (response: () => Response | Promise<Response>) =>
    createDiscordProvider({
      botToken: 'bot-token-fixture',
      guildId: '900000000000000002',
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        seen.push({
          url: String(input),
          authorization: new Headers(init?.headers).get('Authorization'),
        });
        return response();
      }) as typeof globalThis.fetch,
    });
  const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status });
  const user = '900000000000000102';

  assert.equal(
    await answering(() =>
      json(
        { user: { id: user }, joined_at: '2026-01-01T00:00:00.000000+00:00' },
        200,
      ),
    ).guildMembership(user),
    'member',
  );
  assert.deepEqual(seen[0], {
    url: `https://discord.com/api/v10/guilds/900000000000000002/members/${user}`,
    authorization: 'Bot bot-token-fixture',
  });
  assert.equal(
    await answering(() =>
      json({ message: 'Unknown Member', code: 10007 }, 404),
    ).guildMembership(user),
    'not_member',
  );
  for (const response of [
    () => json({ message: 'Unknown Guild', code: 10004 }, 404),
    () => json({ message: 'Missing Access', code: 50001 }, 403),
    () => json({ message: '401: Unauthorized', code: 0 }, 401),
    () => json({}, 500),
    () => json({ user: { id: '1' } }, 200),
    () => json({ joined_at: 'x' }, 200),
    () => new Response('not json', { status: 200 }),
    () => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    },
  ])
    assert.equal(await answering(response).guildMembership(user), 'unknown');
  // A malformed ID never reaches Discord.
  const before = seen.length;
  assert.equal(
    await answering(() => json({}, 200)).guildMembership('12/../34'),
    'unknown',
  );
  assert.equal(seen.length, before);
});
