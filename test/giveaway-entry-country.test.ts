import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { createGiveawayRoute } from '../src/pages/api/me/giveaway.ts';
import { exportSubjectPage } from '../src/server/db/dsr-export.ts';
import { createGiveawayDrawRepository } from '../src/server/db/giveaway-draw.ts';
import { createGiveawayEntryRepository } from '../src/server/db/giveaway-entry.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import { createTopTwentyReviewRepository } from '../src/server/db/top-twenty-review.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import { createFlagService } from '../src/server/flags/service.ts';
import type { FlagKey } from '../src/server/flags/registry.ts';
import {
  accrueForRecheck,
  createGiveawayAccrualService,
} from '../src/server/giveaway/accrue.ts';
import {
  countryOptions,
  createEntryStepService,
  entryAnswerState,
  entryStepLimit,
  type EntryStepDependencies,
} from '../src/server/giveaway/member-entry.ts';
import { createGiveawayEntryReconciliationJob } from '../src/server/giveaway/reconcile.ts';
import { createSocialEntryService } from '../src/server/giveaway/social-entry.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import {
  campaignSettingsSchema,
  isoCountryCodes,
} from '../src/server/settings/schema.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import {
  enterWithSampleCountry,
  sampleClosedCountry,
  sampleOpenCountries,
  sampleOpenCountry,
} from './helpers/giveaway-entry-country.ts';
import {
  migratedDatabase,
  type MigratedDatabase,
} from './helpers/migrated-database.ts';
import { submitMemberEmail } from './helpers/steam-member-fixture.ts';

// E4-14 (D-273): a member enters Giveaway 1 by stating their country of
// residence; only residents of an open country hold entries.

const entriesFrom = '2026-10-01T00:00:00.000Z';
const periodStart = new Date(entriesFrom);
const verifiedAt = new Date('2026-10-02T12:00:00.000Z');
const now = new Date('2026-10-05T12:00:00.000Z');
const rules = {
  rulesVersion: 'VS-GW1-20260925-r1',
  sha256: 'ab'.repeat(32),
  placeholder: false,
  entriesFrom,
};
const shippedEntries = getCampaignSettings().campaign.giveaway1.entries;
const entryLimits = { ...shippedEntries, referralMax: 3, cap: 10 };

const flagsWith = (...keys: FlagKey[]) => ({
  isEnabled: async (key: FlagKey) => keys.includes(key),
});
const openFlags = flagsWith('giveaway.open', 'giveaway.social_entries');

function step(
  f: MigratedDatabase,
  overrides: Partial<EntryStepDependencies> = {},
) {
  return createEntryStepService(f.app, {
    flags: openFlags,
    currentRules: () => rules,
    openCountries: sampleOpenCountries,
    entries: entryLimits,
    clock: () => now,
    periodStart,
    periodEnd: null,
    receipt: async () => true,
    ...overrides,
  });
}

let nextSteamId = 76561198014140000n;

/** A verified Steam member, seeded directly (as E4-08's tests do). */
async function verifiedMember(
  f: MigratedDatabase,
  options: { readonly limited?: boolean | null } = {},
): Promise<{ id: string; steamId64: string }> {
  const id = randomUUID();
  const steamId64 = String(nextSteamId++);
  await f.owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
             email_domain, verified_at, steam_limited)
           VALUES ($1, $2, 'verified', $3, $3, 'example.test', $4, $5)`,
    values: [
      id,
      steamId64,
      `${id}@example.test`,
      verifiedAt,
      options.limited ?? false,
    ],
  });
  return { id, steamId64 };
}

async function confirmEdge(
  f: MigratedDatabase,
  referrerId: string,
  referredId: string,
  confirmedAt: Date,
): Promise<string> {
  const id = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, confirmed_at)
           VALUES ($1, $2, $3, 'confirmed', $4)`,
    values: [id, referrerId, referredId, confirmedAt],
  });
  return id;
}

async function entryRows(database: DatabasePool, subscriberId: string) {
  return database.list<{
    method: string;
    source_edge_id: string | null;
    rules_version: string;
    voided_at: Date | null;
  }>(
    {
      text: `SELECT method, source_edge_id::text, rules_version, voided_at
             FROM giveaway_entry WHERE subscriber_id = $1
             ORDER BY method, created_at, source_edge_id`,
      values: [subscriberId],
    },
    50,
  );
}

async function answerRows(database: DatabasePool, subscriberId: string) {
  return database.list<{
    country: string;
    rules_version: string;
    rules_sha256: Buffer;
    answered_at: Date;
  }>(
    {
      text: `SELECT country, rules_version, rules_sha256, answered_at
             FROM giveaway_entry_country WHERE subscriber_id = $1`,
      values: [subscriberId],
    },
    5,
  );
}

test('E4-14 the setting ships empty, accepts only ISO 3166-1 alpha-2 codes once each, and the select lists every country by name', () => {
  assert.deepEqual(getCampaignSettings().campaign.giveaway1.openCountries, []);
  assert.equal(isoCountryCodes.length, 249);
  assert.equal(new Set(isoCountryCodes).size, 249);
  const giveaway1 = campaignSettingsSchema.shape.campaign.shape.giveaway1;
  const parse = (openCountries: unknown) =>
    giveaway1.safeParse({
      ...getCampaignSettings().campaign.giveaway1,
      prizeValueMinor: null,
      openCountries,
    }).success;
  assert.equal(parse([]), true);
  assert.equal(parse(['DE', 'NL', 'US']), true);
  for (const refused of [['de'], ['XK'], ['EU'], ['ZZ'], ['DE', 'DE'], 'DE'])
    assert.equal(parse(refused), false, JSON.stringify(refused));

  const options = countryOptions();
  assert.equal(options.length, 249);
  assert.deepEqual(
    options.map((option) => option.code).sort(),
    [...isoCountryCodes].sort(),
  );
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  for (const option of options)
    assert.equal(option.name, names.of(option.code), option.code);
  const sorted = [...options].sort((left, right) =>
    new Intl.Collator('en').compare(left.name, right.name),
  );
  assert.deepEqual(options, sorted);
});

test('E4-14 the answer table: one row per member, written once, refused for an erasure subject, deleted at erasure, in the data copy', async () => {
  const f = await migratedDatabase('e4-14-table');
  try {
    const member = await verifiedMember(f);
    await enterWithSampleCountry(f.app, member.id);
    // The app role may not change a stored answer, and the trigger refuses
    // it for every role.
    await assert.rejects(
      f.app.execute({
        text: `UPDATE giveaway_entry_country SET country = 'NL' WHERE subscriber_id = $1`,
        values: [member.id],
      }),
      /permission denied/u,
    );
    await assert.rejects(
      f.owner.execute({
        text: `UPDATE giveaway_entry_country SET country = 'NL' WHERE subscriber_id = $1`,
        values: [member.id],
      }),
      /written once/u,
    );
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO giveaway_entry_country
                 (subscriber_id, country, rules_version, rules_sha256, answered_at)
               VALUES ($1, 'NL', 'v', decode(repeat('ab', 32), 'hex'), now())`,
        values: [member.id],
      }),
      /duplicate key/u,
    );
    for (const [country, sha] of [
      ['de', 'ab'.repeat(32)],
      ['DEU', 'ab'.repeat(32)],
      ['DE', 'ab'.repeat(31)],
    ] as const) {
      const other = await verifiedMember(f);
      await assert.rejects(
        f.owner.execute({
          text: `INSERT INTO giveaway_entry_country
                   (subscriber_id, country, rules_version, rules_sha256, answered_at)
                 VALUES ($1, $2, 'v', decode($3, 'hex'), now())`,
          values: [other.id, country, sha],
        }),
        /check constraint/u,
        country,
      );
    }

    // The member's data copy carries the answer.
    const copy = await exportSubjectPage(
      f.app,
      'giveaway_entry_country',
      member.id,
      0,
    );
    assert.deepEqual(
      copy.map((row) => row.data.country),
      [sampleOpenCountry],
    );

    // An erasure subject cannot answer, and erasure deletes the answer;
    // another member's answer stays.
    const other = await verifiedMember(f);
    await enterWithSampleCountry(f.app, other.id);
    const erasure = createErasureService(f.app, {
      clock: () => now,
      deleteContact: async () => undefined,
      alerts: { send: async () => undefined },
    });
    await withTransaction(f.app, (connection) =>
      erasure.request(connection, member.id),
    );
    await assert.rejects(
      f.owner.execute({
        text: `INSERT INTO giveaway_entry_country
                 (subscriber_id, country, rules_version, rules_sha256, answered_at)
               VALUES ($1, 'NL', 'v', decode(repeat('ab', 32), 'hex'), now())`,
        values: [member.id],
      }),
      /erasure subject cannot accrue entries/u,
    );
    assert.equal(await erasure.run(), 1);
    assert.deepEqual(await answerRows(f.owner, member.id), []);
    assert.deepEqual(
      await exportSubjectPage(f.app, 'giveaway_entry_country', member.id, 0),
      [],
    );
    assert.equal((await answerRows(f.owner, other.id)).length, 1);
  } finally {
    await f.dispose();
  }
});

test('E4-14 AC1: a verified member who has not entered has no entry, and neither accrual, verification nor a reconciliation run creates one', async () => {
  const f = await migratedDatabase('e4-14-ac1');
  try {
    const inviter = await verifiedMember(f);
    const friend = await submitMemberEmail(f.app, verifiedAt);
    // The friend verifies with the giveaway open: they have not entered, so
    // the verification credits nothing.
    const verify = createVerificationCompletionService(f.app, {
      clock: () => verifiedAt,
      emailProducers: {
        welcome: async () => false,
        receipt: async () => false,
      },
      giveaway: {
        flags: openFlags,
        currentRules: () => rules,
        periodStart,
        periodEnd: null,
        openCountries: sampleOpenCountries,
      },
    });
    assert.equal((await verify(friend.token)).outcome, 'verified');
    const edge = await confirmEdge(f, inviter.id, friend.id, verifiedAt);
    const accrual = createGiveawayAccrualService(
      f.app,
      openFlags,
      () => rules,
      periodStart,
      () => now,
      async () => true,
      undefined,
      entryLimits,
      null,
      sampleOpenCountries,
    );
    assert.equal(await accrual.accrue(inviter.id, 'base'), false);
    assert.equal(await accrual.accrue(friend.id, 'base'), false);
    assert.equal(await accrual.accrue(inviter.id, 'referral', edge), false);
    const repository = createGiveawayEntryRepository(f.app);
    assert.deepEqual(
      await repository.missingEntitlements(
        periodStart,
        null,
        100,
        entryLimits,
        sampleOpenCountries,
      ),
      [],
    );
    const reconciliation = createGiveawayEntryReconciliationJob(
      f.app,
      openFlags,
      async () => rules,
      periodStart,
      () => now,
      undefined,
      null,
      sampleOpenCountries,
    );
    assert.deepEqual(await reconciliation.run(100), {
      checked: 0,
      accrued: 0,
    });
    assert.deepEqual(await entryRows(f.owner, inviter.id), []);
    assert.deepEqual(await entryRows(f.owner, friend.id), []);
    assert.equal(await entryAnswerState(f.app, inviter.id), 'none');

    // A lifted Steam limit credits nothing either before the member enters.
    const fire = await withTransaction(f.app, (connection) =>
      accrueForRecheck({
        flags: openFlags,
        currentRules: () => rules,
        periodStart,
        periodEnd: null,
        entries: entryLimits,
        openCountries: sampleOpenCountries,
      })(connection, inviter.id),
    );
    fire();
    assert.deepEqual(await entryRows(f.owner, inviter.id), []);

    // The X entry is refused before the member has entered.
    const social = createSocialEntryService(f.app, {
      flags: openFlags,
      currentRules: () => rules,
      entries: { ...entryLimits, xShare: 1 },
      clock: () => now,
      periodStart,
      periodEnd: null,
      openCountries: sampleOpenCountries,
    });
    assert.deepEqual(
      await social.submit({
        steamId64: inviter.steamId64,
        entry: 'x_share',
        value: 'https://x.com/someone/status/1',
      }),
      { kind: 'refused', reason: 'not_eligible' },
    );
    assert.deepEqual(await entryRows(f.owner, inviter.id), []);
  } finally {
    await f.dispose();
  }
});

test('E4-14 entering with an open country stores the answer once and credits the joining entry and the friends who already count, oldest first, within referralMax', async () => {
  const f = await migratedDatabase('e4-14-enter');
  try {
    const member = await verifiedMember(f);
    const friends: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const friend = await verifiedMember(f);
      friends.push(friend.id);
    }
    const edges: string[] = [];
    for (const [index, friend] of friends.entries())
      edges.push(
        await confirmEdge(
          f,
          member.id,
          friend,
          new Date(verifiedAt.getTime() + (5 - index) * 60_000),
        ),
      );
    const receipts: string[] = [];
    const events: string[] = [];
    const outcome = await step(f, {
      receipt: async (_connection, subscriberId) => {
        receipts.push(subscriberId);
        return true;
      },
      onEntry: (method) => events.push(method),
    }).enter({ steamId64: member.steamId64, country: sampleOpenCountry });
    assert.deepEqual(outcome, {
      kind: 'entered',
      credited: ['base', 'referral', 'referral', 'referral'],
    });
    assert.deepEqual(events, ['base', 'referral', 'referral', 'referral']);
    assert.deepEqual(receipts, [member.id]);
    const answers = await answerRows(f.owner, member.id);
    assert.equal(answers.length, 1);
    assert.equal(answers[0].country, sampleOpenCountry);
    assert.equal(answers[0].rules_version, rules.rulesVersion);
    assert.equal(answers[0].rules_sha256.toString('hex'), rules.sha256);
    assert.equal(answers[0].answered_at.getTime(), now.getTime());
    const rows = await entryRows(f.owner, member.id);
    assert.equal(rows.filter((row) => row.method === 'base').length, 1);
    // The three oldest confirmations: the last three edges inserted.
    assert.deepEqual(
      rows
        .filter((row) => row.method === 'referral')
        .map((row) => row.source_edge_id)
        .sort(),
      edges.slice(2).sort(),
    );
    assert.ok(rows.every((row) => row.rules_version === rules.rulesVersion));
    assert.equal(
      await entryAnswerState(f.app, member.id, sampleOpenCountries),
      'open',
    );

    // A second answer changes nothing.
    assert.deepEqual(
      await step(f).enter({ steamId64: member.steamId64, country: 'NL' }),
      { kind: 'already_answered' },
    );
    assert.equal((await answerRows(f.owner, member.id))[0].country, 'DE');
    assert.equal((await entryRows(f.owner, member.id)).length, 4);

    // Having entered with an open country, the member gets the X entry.
    const social = createSocialEntryService(f.app, {
      flags: openFlags,
      currentRules: () => rules,
      entries: { ...entryLimits, xShare: 1 },
      clock: () => now,
      periodStart,
      periodEnd: null,
      openCountries: sampleOpenCountries,
    });
    assert.deepEqual(
      await social.submit({
        steamId64: member.steamId64,
        entry: 'x_share',
        value: 'https://x.com/someone/status/1',
      }),
      { kind: 'granted', entry: 'x_share' },
    );
  } finally {
    await f.dispose();
  }
});

test('E4-14 a member whose country is not open is told so, keeps the stored answer and holds no entry; a country added later is credited at the next reconciliation', async () => {
  const f = await migratedDatabase('e4-14-closed');
  try {
    const member = await verifiedMember(f);
    const friend = await verifiedMember(f);
    await confirmEdge(f, member.id, friend.id, verifiedAt);
    assert.deepEqual(
      await step(f).enter({
        steamId64: member.steamId64,
        country: sampleClosedCountry,
      }),
      { kind: 'country_not_open' },
    );
    assert.equal(
      (await answerRows(f.owner, member.id))[0].country,
      sampleClosedCountry,
    );
    assert.deepEqual(await entryRows(f.owner, member.id), []);
    assert.equal(
      await entryAnswerState(f.app, member.id, sampleOpenCountries),
      'closed',
    );
    const reconcile = (openCountries: readonly string[]) =>
      createGiveawayEntryReconciliationJob(
        f.app,
        openFlags,
        async () => rules,
        periodStart,
        () => now,
        undefined,
        null,
        openCountries,
      ).run(100);
    assert.deepEqual(await reconcile(sampleOpenCountries), {
      checked: 0,
      accrued: 0,
    });
    assert.deepEqual(await entryRows(f.owner, member.id), []);

    // The founder adds the country: the next run credits the member without
    // a new answer.
    const widened = [...sampleOpenCountries, sampleClosedCountry];
    assert.deepEqual(await reconcile(widened), { checked: 2, accrued: 2 });
    assert.deepEqual(
      (await entryRows(f.owner, member.id)).map((row) => row.method),
      ['base', 'referral'],
    );
    assert.equal(await entryAnswerState(f.app, member.id, widened), 'open');
  } finally {
    await f.dispose();
  }
});

test('E4-14 a removed country takes its members out of the draw population and the top-twenty ranking; their rows stay', async () => {
  const f = await migratedDatabase('e4-14-removed');
  try {
    const open = await verifiedMember(f);
    const removed = await verifiedMember(f);
    await enterWithSampleCountry(f.app, open.id, { country: 'DE' });
    await enterWithSampleCountry(f.app, removed.id, { country: 'NL' });
    const accrual = createGiveawayAccrualService(
      f.app,
      openFlags,
      () => rules,
      periodStart,
      () => now,
      async () => true,
      undefined,
      entryLimits,
      null,
      ['DE', 'NL'],
    );
    assert.equal(await accrual.accrue(open.id, 'base'), true);
    assert.equal(await accrual.accrue(removed.id, 'base'), true);
    const draws = createGiveawayDrawRepository(f.app);
    const review = createTopTwentyReviewRepository(f.app);
    assert.equal(await draws.eligiblePersonCount(['DE', 'NL']), 2);
    assert.equal(await draws.eligiblePersonCount(['DE']), 1);
    assert.deepEqual(
      (await draws.ledgerPage(null, ['DE'])).map((row) => row.subscriber_id),
      [open.id],
    );
    assert.deepEqual(
      (await review.listCurrentMembers(20, ['DE'])).map(
        (row) => row.subscriber_id,
      ),
      [open.id],
    );
    assert.equal((await review.listCurrentMembers(20, ['DE', 'NL'])).length, 2);
    assert.equal(await draws.eligiblePersonCount([]), 0);
    // The rows stay, not voided.
    const rows = await entryRows(f.owner, removed.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].voided_at, null);
    // Accrual and reconciliation refuse the removed country from now on.
    const friend = await verifiedMember(f);
    const edge = await confirmEdge(f, removed.id, friend.id, verifiedAt);
    const narrowed = createGiveawayAccrualService(
      f.app,
      openFlags,
      () => rules,
      periodStart,
      () => now,
      async () => true,
      undefined,
      entryLimits,
      null,
      ['DE'],
    );
    assert.equal(await narrowed.accrue(removed.id, 'referral', edge), false);
    assert.deepEqual(
      await createGiveawayEntryRepository(f.app).missingEntitlements(
        periodStart,
        null,
        100,
        entryLimits,
        ['DE'],
      ),
      [],
    );
  } finally {
    await f.dispose();
  }
});

test('E4-14 AC2: simultaneous submissions store one answer and one joining entry', async () => {
  const f = await migratedDatabase('e4-14-ac2');
  try {
    for (const countries of [
      [sampleOpenCountry, sampleOpenCountry],
      [sampleOpenCountry, 'NL', sampleClosedCountry, sampleOpenCountry],
    ]) {
      const member = await verifiedMember(f);
      const friend = await verifiedMember(f);
      await confirmEdge(f, member.id, friend.id, verifiedAt);
      const outcomes = await Promise.all(
        countries.map((country) =>
          step(f).enter({ steamId64: member.steamId64, country }),
        ),
      );
      const stored = outcomes.filter(
        (outcome) =>
          outcome.kind === 'entered' || outcome.kind === 'country_not_open',
      );
      assert.equal(stored.length, 1, JSON.stringify(outcomes));
      assert.equal(
        outcomes.filter((outcome) => outcome.kind === 'already_answered')
          .length,
        countries.length - 1,
      );
      assert.equal((await answerRows(f.owner, member.id)).length, 1);
      const rows = await entryRows(f.owner, member.id);
      if (stored[0].kind === 'entered') {
        assert.equal(rows.filter((row) => row.method === 'base').length, 1);
        assert.equal(rows.filter((row) => row.method === 'referral').length, 1);
      } else {
        assert.deepEqual(rows, []);
      }
    }
  } finally {
    await f.dispose();
  }
});

test('E4-14 refusals store nothing: giveaway.open off, an unknown country, a limited or unverified member, entries closed, and the rate limit', async () => {
  const f = await migratedDatabase('e4-14-refusals');
  try {
    const member = await verifiedMember(f);
    // The flag-off path: nothing stored, no rate-limit hit.
    assert.deepEqual(
      await step(f, { flags: flagsWith() }).enter({
        steamId64: member.steamId64,
        country: sampleOpenCountry,
      }),
      { kind: 'disabled' },
    );
    // Five hits: the limit.
    for (const country of [null, 'de', 'XK', 'EU', 7]) {
      assert.deepEqual(
        await step(f).enter({ steamId64: member.steamId64, country }),
        { kind: 'refused', reason: 'invalid_country' },
        String(country),
      );
    }
    assert.deepEqual(await answerRows(f.owner, member.id), []);
    // Past the limit, refused before the country is read.
    assert.equal(
      (
        await step(f).enter({
          steamId64: member.steamId64,
          country: sampleOpenCountry,
        })
      ).kind,
      'rate_limited',
    );
    const hits = await f.owner.readOne<{ count: number }>({
      text: `SELECT count::int FROM rate_limit_bucket WHERE key = $1`,
      values: [`giveaway:enter:subscriber:${member.id}`],
    });
    assert.equal(hits?.count, entryStepLimit + 1);
    assert.deepEqual(await answerRows(f.owner, member.id), []);

    const limited = await verifiedMember(f, { limited: true });
    const unverified = await submitMemberEmail(f.app, verifiedAt);
    const late = await verifiedMember(f);
    for (const [who, overrides] of [
      [limited, {}],
      [unverified, {}],
      [late, { periodEnd: now }],
      [late, { periodStart: new Date(now.getTime() + 1) }],
    ] as const) {
      assert.deepEqual(
        await step(f, overrides).enter({
          steamId64: who.steamId64,
          country: sampleOpenCountry,
        }),
        { kind: 'refused', reason: 'not_eligible' },
      );
      assert.deepEqual(await answerRows(f.owner, who.id), []);
    }
    assert.deepEqual(
      await step(f).enter({
        steamId64: '76561198999999999',
        country: sampleOpenCountry,
      }),
      { kind: 'no_member' },
    );
  } finally {
    await f.dispose();
  }
});

test('E4-14 AC3: with an empty list giveaway.open cannot be switched on, and the refusal is audited', async () => {
  const f = await migratedDatabase('e4-14-ac3');
  try {
    const flags = (openCountries: readonly string[]) =>
      createFlagService(f.app, {
        emailQuota: {
          resend: { tier: 'paid', cap: 101 },
          brevo: { tier: 'paid', cap: 301 },
        },
        currentRules: async () => rules,
        periodStart,
        openCountries,
      });
    await assert.rejects(
      flags([]).set('giveaway.open', true, 'admin:e4-14'),
      /giveaway_open_requires_open_countries/u,
    );
    assert.equal(await flags([]).isEnabled('giveaway.open'), false);
    const audit = await f.owner.list<{
      action: string;
      actor: string;
      detail: Record<string, unknown>;
    }>(
      {
        text: `SELECT action, actor, detail FROM audit_log
               WHERE subject_id = 'giveaway.open' ORDER BY at`,
      },
      10,
    );
    assert.deepEqual(audit, [
      {
        action: 'flag.enable_refused',
        actor: 'admin:e4-14',
        detail: { reason: 'open_countries_empty' },
      },
    ]);
    // The shipped list is empty: the default refuses too.
    await assert.rejects(
      createFlagService(f.app, {
        emailQuota: {
          resend: { tier: 'paid', cap: 101 },
          brevo: { tier: 'paid', cap: 301 },
        },
        currentRules: async () => rules,
        periodStart,
      }).set('giveaway.open', true, 'admin:e4-14'),
      /giveaway_open_requires_open_countries/u,
    );
    // Switching it off is never refused.
    await flags([]).set('giveaway.open', false, 'admin:e4-14');

    // With a list it switches on, and the enable reconciliation credits a
    // member who had entered with an open country.
    const member = await verifiedMember(f);
    await enterWithSampleCountry(f.app, member.id);
    await flags(sampleOpenCountries).set('giveaway.open', true, 'admin:e4-14');
    assert.equal(
      await flags(sampleOpenCountries).isEnabled('giveaway.open'),
      true,
    );
    assert.deepEqual(
      (await entryRows(f.owner, member.id)).map((row) => row.method),
      ['base'],
    );
  } finally {
    await f.dispose();
  }
});

test('E4-14 the route: entry=country answers in JSON or with a native 303 to /me, checks the CSRF token first and never echoes the country', async () => {
  const csrf = 'c'.repeat(43);
  const steamId64 = '76561198000000123';
  const seen: unknown[] = [];
  const answer = async (
    outcome: Awaited<
      ReturnType<ReturnType<typeof createEntryStepService>['enter']>
    >,
    fields: Record<string, string>,
    html: boolean,
  ) => {
    const route = createGiveawayRoute({
      resolveSession: (async () => ({
        id: randomUUID(),
        steamId64,
        csrf,
      })) as never,
      submit: async () => {
        throw new Error('the X entry is not called');
      },
      enter: async (input) => {
        seen.push(input);
        return outcome;
      },
    });
    return (await route({
      request: new Request('https://velskins.test/api/me/giveaway', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...(html ? { Accept: 'text/html' } : {}),
        },
        body: new URLSearchParams(fields),
      }),
      cookies: {},
    } as never)) as Response;
  };
  const fields = { csrf, entry: 'country', country: sampleOpenCountry };

  const forged = await answer(
    { kind: 'entered', credited: [] },
    { ...fields, csrf: 'x'.repeat(43) },
    true,
  );
  assert.equal(forged.status, 303);
  assert.equal(forged.headers.get('Location'), '/me?giveaway=enter-error');
  assert.deepEqual(seen, []);

  const cases = [
    [{ kind: 'entered', credited: ['base'] }, 200, 'entered'],
    [{ kind: 'country_not_open' }, 200, 'country-not-open'],
    [{ kind: 'already_answered' }, 400, 'already-answered'],
    [{ kind: 'refused', reason: 'not_eligible' }, 400, 'enter-not-eligible'],
    [{ kind: 'refused', reason: 'invalid_country' }, 400, 'invalid-country'],
    [{ kind: 'disabled' }, 503, 'enter-unavailable'],
    [{ kind: 'rate_limited', retryAfterSeconds: 9 }, 429, 'enter-rate-limited'],
  ] as const;
  for (const [outcome, status, state] of cases) {
    const json = await answer(outcome, fields, false);
    assert.equal(json.status, status, state);
    const body = await json.text();
    assert.doesNotMatch(body, new RegExp(sampleOpenCountry, 'u'));
    const native = await answer(outcome, fields, true);
    assert.equal(native.status, 303);
    assert.equal(native.headers.get('Location'), `/me?giveaway=${state}`);
    if (outcome.kind === 'rate_limited')
      assert.equal(native.headers.get('Retry-After'), '9');
  }
  assert.deepEqual(seen.at(-1), { steamId64, country: sampleOpenCountry });
  const noMember = await answer({ kind: 'no_member' }, fields, true);
  assert.equal(noMember.headers.get('Location'), '/me');
  // A missing country reaches the service as null, which refuses it.
  await answer(
    { kind: 'refused', reason: 'invalid_country' },
    { csrf, entry: 'country' },
    false,
  );
  assert.deepEqual(seen.at(-1), { steamId64, country: null });
});
