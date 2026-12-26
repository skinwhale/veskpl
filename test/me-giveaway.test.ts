import assert from 'node:assert/strict';
import test from 'node:test';

import { memberStatusCopy } from '../src/copy/member-status.ts';
import { createGiveawayEntryRoute } from '../src/server/giveaway/member-entry-http.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import type { FlagService } from '../src/server/flags/types.ts';
import {
  createGiveawayMemberEntryService,
  createMemberEntryAnalytics,
  giveawayEntryIpLimit,
  giveawayEntryStrictIpLimit,
  giveawayEntrySubscriberLimit,
  memberEntryCollectorConcurrency,
  memberEntryReferralLimit,
  type GiveawayMemberEntryInput,
} from '../src/server/giveaway/member-entry.ts';
import { createGiveawayEntryReconciliationJob } from '../src/server/giveaway/reconcile.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';

import {
  ageFixture,
  boxRules,
  entriesClosed,
  entriesOf,
  insertEdge,
  insertToken,
  laterTime,
  legacyRules,
  signupTime,
  testSettings,
  verifyTime,
  type AgeFixture,
  type MemberInput,
} from './helpers/waitlist-age-fixture.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

// E11.8-06: entering the giveaway later from /me (POST /api/me/giveaway).
// Turnstile first, audited, exactly the entries a tick at signup would have
// earned, nothing else changed, idempotent, and refused after entries close.

/**
 * E4-02: a Steam member who sent the e-mail step with the given age facts.
 * A 'verified' member then confirms it, with no giveaway accrual, as the
 * inherited fixture's verified row had no entry.
 */
async function insertMember(
  f: AgeFixture,
  input: MemberInput = {},
): Promise<{ id: string; token: string }> {
  const agePolicy = input.admission ?? '18_plus';
  const member = await submitMemberEmail(f.app, input.createdAt ?? signupTime, {
    agePolicy,
    giveawayOptIn: input.optIn === 'signup',
  });
  if (
    input.optIn !== undefined &&
    !(input.optIn === 'signup' && agePolicy === '13_plus')
  ) {
    await f.owner.execute({
      text: 'UPDATE subscriber SET giveaway_opt_in_at=$2, giveaway_opt_in_source=$3 WHERE id=$1',
      values: [
        member.id,
        input.optInAt ?? input.createdAt ?? signupTime,
        input.optIn,
      ],
    });
  }
  if ((input.status ?? 'verified') === 'verified') {
    const complete = createVerificationCompletionService(f.app, {
      clock: () => input.verifiedAt ?? verifyTime,
    });
    assert.equal((await complete(member.token)).outcome, 'verified');
  }
  return { id: member.id, token: member.token };
}

async function flagsOn(f: AgeFixture): Promise<FlagService> {
  const flags = f.flags();
  await flags.set('giveaway.open', true, 'e11-8-06-test');
  await flags.set('waitlist.age_13', true, 'e11-8-06-test');
  // E5-14: member.dashboard defaults to off; these members use the dashboard.
  await flags.set('member.dashboard', true, 'e11-8-06-test');
  return flags;
}

function service(f: AgeFixture, flags: FlagService, now: Date = laterTime) {
  return createGiveawayMemberEntryService(f.app, {
    flags,
    currentRules: () => legacyRules,
    clock: () => now,
    settings: testSettings(false),
  });
}

const input = (
  token: string,
  ipPrefixHash = 'prefix-me',
): GiveawayMemberEntryInput => ({
  challengeTimedOut: false,
  ipPrefixHash,
  token,
});

/** Every column /me entry must leave alone, and the member's edges. */
async function snapshot(owner: DatabasePool, id: string) {
  return {
    subscriber: await owner.readOne({
      text: `SELECT status, admission_age_policy, marketing_consent_at,
                    marketing_consent_version, marketing_consent_source,
                    marketing_opt_in_pending, referred_by_id::text,
                    confirmed_referrals, referral_code
             FROM subscriber WHERE id = $1`,
      values: [id],
    }),
    edges: await owner.list(
      {
        text: `SELECT id::text, state, confirmed_at, voided_at
               FROM referral_edge WHERE referrer_id = $1 OR referred_id = $1
               ORDER BY id`,
        values: [id],
      },
      100,
    ),
  };
}

async function optInAudits(owner: DatabasePool, id: string) {
  return owner.list<{ actor: string; detail: unknown }>(
    {
      text: `SELECT actor, detail FROM audit_log
             WHERE action = 'giveaway.opted_in' AND subject_id = $1`,
      values: [id],
    },
    10,
  );
}

const shape = (rows: readonly { method: string }[]) =>
  rows.map((row) => row.method).sort();

test('Turnstile is verified before anything else, and a rejected or missing challenge changes nothing', async () => {
  const calls: string[] = [];
  const route = createGiveawayEntryRoute({
    async verifyTurnstile() {
      calls.push('turnstile');
      return 'rejected';
    },
    async enter() {
      calls.push('enter');
      return 'accepted';
    },
    ipPrefixPepper: 'pepper',
  });
  const send = async (fields: Record<string, string>) => {
    const response = await route({
      clientAddress: '203.0.113.20',
      request: new Request('https://valstara.test/api/me/giveaway', {
        method: 'POST',
        body: new URLSearchParams(fields),
      }),
    } as never);
    return { status: response.status, body: await response.json() };
  };
  const refused = {
    status: 400,
    body: {
      error: {
        code: 'challenge_failed',
        message: memberStatusCopy.giveaway.challengeFailed,
      },
    },
  };
  assert.deepEqual(await send({ t: 'token', giveaway_opt_in: 'yes' }), refused);
  assert.deepEqual(calls, []);
  assert.deepEqual(
    await send({ t: 'token', giveaway_opt_in: 'yes', turnstile_token: 'bad' }),
    refused,
  );
  // An invalid body is refused only after the challenge, and never reaches
  // the service.
  assert.deepEqual(await send({ turnstile_token: 'bad' }), refused);
  assert.deepEqual(calls, ['turnstile', 'turnstile']);
});

test('entering grants exactly the entries a tick at signup earns, is audited, changes nothing else, and repeats change nothing', async () => {
  const f = await ageFixture('e11-8-06-me-entry');
  try {
    const flags = await flagsOn(f);
    // Two members with the same referrals: one ticked the box at signup and
    // was verified with it, one skipped it and enters from /me.
    const complete = createVerificationCompletionService(f.app, {
      clock: () => verifyTime,
      giveaway: {
        flags,
        currentRules: () => legacyRules,
        settings: testSettings(false),
      },
    });
    const build = async (tickedAtSignup: boolean) => {
      const pending = await insertMember(f, {
        status: 'pending',
        admission: '13_plus',
        ...(tickedAtSignup ? { optIn: 'signup' as const } : {}),
      });
      const member = pending.id;
      assert.equal((await complete(pending.token)).outcome, 'verified');
      const ticked = await insertMember(f, {
        status: 'pending',
        admission: '13_plus',
        optIn: 'signup',
      });
      const skipped = await insertMember(f, {
        status: 'pending',
        admission: '13_plus',
      });
      await insertEdge(f.owner, member, ticked.id);
      await insertEdge(f.owner, member, skipped.id);
      for (const referred of [ticked, skipped])
        assert.equal((await complete(referred.token)).outcome, 'verified');
      return member;
    };
    const atSignup = await build(true);
    const fromMe = await build(false);
    assert.deepEqual(shape(await entriesOf(f.owner, atSignup)), [
      'base',
      'referral',
    ]);
    assert.deepEqual(await entriesOf(f.owner, fromMe), []);

    const before = await snapshot(f.owner, fromMe);
    const token = await insertToken(f.owner, fromMe, 'status');
    const entry = service(f, flags);
    assert.deepEqual(await entry.view(fromMe), {
      notEntered: true,
      offerBox: true,
    });
    assert.equal(await entry.enter(input(token)), 'accepted');

    const granted = await entriesOf(f.owner, fromMe);
    assert.deepEqual(shape(granted), shape(await entriesOf(f.owner, atSignup)));
    assert.ok(
      granted.every((row) => row.rules_version === legacyRules.rulesVersion),
    );
    assert.deepEqual(await snapshot(f.owner, fromMe), before);
    assert.deepEqual(await optInAudits(f.owner, fromMe), [
      { actor: 'subscriber', detail: { source: 'member_status' } },
    ]);
    const recorded = await f.owner.readOne<{
      giveaway_opt_in_at: Date;
      giveaway_opt_in_source: string;
    }>({
      text: `SELECT giveaway_opt_in_at, giveaway_opt_in_source FROM subscriber WHERE id = $1`,
      values: [fromMe],
    });
    assert.deepEqual(recorded, {
      giveaway_opt_in_at: laterTime,
      giveaway_opt_in_source: 'member_status',
    });
    assert.deepEqual(await entry.view(fromMe), {
      notEntered: false,
      offerBox: false,
    });

    // A repeat, sequential and concurrent, is the same success and changes
    // nothing: no second audit, no new entry, the same recorded time.
    const later = service(f, flags, new Date('2026-11-01T00:00:00.000Z'));
    const results = await Promise.all([
      later.enter(input(token, 'prefix-a')),
      later.enter(input(token, 'prefix-b')),
      later.enter(input(token, 'prefix-c')),
    ]);
    assert.deepEqual(results, ['accepted', 'accepted', 'accepted']);
    assert.deepEqual(await entriesOf(f.owner, fromMe), granted);
    assert.equal((await optInAudits(f.owner, fromMe)).length, 1);
    assert.deepEqual(
      await f.owner.readOne({
        text: `SELECT giveaway_opt_in_at, giveaway_opt_in_source FROM subscriber WHERE id = $1`,
        values: [fromMe],
      }),
      recorded,
    );
    // The member who ticked at signup is offered nothing, and entering
    // changes nothing for them.
    assert.deepEqual(await entry.view(atSignup), {
      notEntered: false,
      offerBox: false,
    });
    const signupToken = await insertToken(f.owner, atSignup, 'status');
    const atSignupEntries = await entriesOf(f.owner, atSignup);
    assert.equal(await entry.enter(input(signupToken, 'prefix-d')), 'accepted');
    assert.deepEqual(await entriesOf(f.owner, atSignup), atSignupEntries);
    assert.deepEqual(await optInAudits(f.owner, atSignup), []);
  } finally {
    await f.dispose();
  }
});

test('concurrent first submissions record the box once and grant each entry once', async () => {
  const f = await ageFixture('e11-8-06-me-concurrent');
  try {
    const flags = await flagsOn(f);
    const { id: member } = await insertMember(f, { admission: '13_plus' });
    const token = await insertToken(f.owner, member, 'status');
    const entry = service(f, flags);
    assert.equal(await flags.isEnabled('waitlist.age_13'), true);
    const results = await Promise.all(
      ['a', 'b', 'c', 'd'].map((prefix) => entry.enter(input(token, prefix))),
    );
    assert.deepEqual(results, ['accepted', 'accepted', 'accepted', 'accepted']);
    assert.deepEqual(shape(await entriesOf(f.owner, member)), ['base']);
    assert.equal((await optInAudits(f.owner, member)).length, 1);
  } finally {
    await f.dispose();
  }
});

test('a successful entry credits referrals beyond the batch cap with the opt-in rules stamp, and a stalled collector holds only a capped number of its events', async () => {
  const f = await ageFixture('e11-8-06-me-referral-batches');
  try {
    const flags = await flagsOn(f);
    const { id: member } = await insertMember(f, { admission: '13_plus' });
    const token = await insertToken(f.owner, member, 'status');
    const referrals = memberEntryReferralLimit + 1;
    // E4-02: every referred friend is a Steam member whose e-mail, with the
    // box ticked at 13+, is verified through the e-mail step.
    const referredIds: string[] = [];
    for (let n = 1; n <= referrals; n += 1) {
      const friend = await submitMemberEmail(f.app, signupTime, {
        email: `bulk-${n}@example.test`,
        agePolicy: '13_plus',
        giveawayOptIn: true,
      });
      await verifyFixtureMember(f.app, verifyTime, friend.token);
      referredIds.push(friend.id);
    }
    const seeded = await f.owner.readOne<{ count: number }>({
      text: `WITH referred AS (
               UPDATE subscriber SET referred_by_id = $1
               WHERE id = ANY($3::uuid[])
               RETURNING id
             ), edges AS (
               INSERT INTO referral_edge (id, referrer_id, referred_id, state,
                 confirmed_at)
               SELECT gen_random_uuid(), $1, id, 'confirmed', $2 FROM referred
               RETURNING id
             ) SELECT count(*)::int AS count FROM edges`,
      values: [member, verifyTime, referredIds],
    });
    assert.equal(seeded?.count, referrals);
    const countStamps = () =>
      f.owner.list(
        {
          text: `SELECT method, rules_version, encode(rules_sha256, 'hex') AS sha256,
                    count(*)::int AS count
             FROM giveaway_entry WHERE subscriber_id = $1
             GROUP BY method, rules_version, rules_sha256 ORDER BY method, rules_version`,
          values: [member],
        },
        10,
      );
    const expected = [
      {
        method: 'base',
        rules_version: legacyRules.rulesVersion,
        sha256: legacyRules.sha256,
        count: 1,
      },
      {
        method: 'referral',
        rules_version: legacyRules.rulesVersion,
        sha256: legacyRules.sha256,
        count: referrals,
      },
    ];

    // The route's analytics wiring against a collector that answers
    // only when the test settles a call. Nothing settles until the ledger is
    // checked, so the collector is stalled while the entry commits.
    const calls: { method: unknown; settle: (ok: boolean) => void }[] = [];
    let inFlight = 0;
    let mostInFlight = 0;
    const collector = ((_url: unknown, init?: RequestInit) => {
      inFlight += 1;
      mostInFlight = Math.max(mostInFlight, inFlight);
      return new Promise<Response>((resolve, reject) => {
        calls.push({
          method: (
            JSON.parse(String(init?.body)) as {
              payload: { data: { method: unknown } };
            }
          ).payload.data.method,
          settle: (ok) => {
            inFlight -= 1;
            if (ok) resolve(new Response('{}'));
            else reject(new Error('collector timed out'));
          },
        });
      });
    }) as typeof fetch;
    const settled = () => new Promise((resolve) => setImmediate(resolve));

    let reads = 0;
    const entry = createGiveawayMemberEntryService(f.app, {
      flags,
      clock: () => laterTime,
      currentRules: () => (++reads === 1 ? legacyRules : boxRules),
      onEntry: createMemberEntryAnalytics(collector),
    });
    assert.equal(await entry.enter(input(token)), 'accepted');
    await settled();
    assert.deepEqual(await countStamps(), expected);
    assert.equal(reads, 1);
    assert.equal(calls.length, memberEntryCollectorConcurrency);
    assert.equal(inFlight, memberEntryCollectorConcurrency);
    // Each answered call frees one slot for the next event, base first.
    const answered = 600;
    for (let index = 0; calls.length < answered; index += 1) {
      calls[index].settle(true);
      await settled();
    }
    assert.equal(mostInFlight, memberEntryCollectorConcurrency);
    assert.deepEqual(
      [calls[0].method, ...new Set(calls.slice(1).map((call) => call.method))],
      ['base', 'referral'],
    );
    // A failed call drops the events not yet sent; the open calls end alone.
    const open = calls.filter((_, index) => index >= answered - inFlight);
    open[0].settle(false);
    for (const call of open.slice(1)) call.settle(true);
    await settled();
    assert.equal(calls.length, answered);
    assert.equal(inFlight, 0);
    const job = createGiveawayEntryReconciliationJob(
      f.app,
      flags,
      async () => boxRules,
      undefined,
      () => laterTime,
    );
    await job.run(1_000);
    await job.run(1_000);
    assert.deepEqual(await countStamps(), expected);
  } finally {
    await f.dispose();
  }
});

test('a challenge-timeout replay leaves member state alone and still consumes both rate limits', async () => {
  const f = await ageFixture('e11-8-06-me-timeout-replay');
  try {
    const flags = await flagsOn(f);
    const { id: member } = await insertMember(f, { admission: '13_plus' });
    const token = await insertToken(f.owner, member, 'status');
    const entry = service(f, flags);
    assert.equal(await entry.enter(input(token)), 'accepted');
    const before = await entriesOf(f.owner, member);
    const timeout = (prefix: string) =>
      entry.enter({
        ...input(token, prefix),
        challengeTimedOut: true,
      });
    for (let attempt = 0; attempt < giveawayEntryStrictIpLimit; attempt += 1)
      assert.equal(await timeout('strict'), 'accepted');
    assert.equal(await timeout('strict'), 'rate_limited');
    for (
      let attempt = 1 + giveawayEntryStrictIpLimit;
      attempt < giveawayEntrySubscriberLimit;
      attempt += 1
    )
      assert.equal(await timeout(`strict-${attempt}`), 'accepted');
    assert.equal(await timeout('strict-new-prefix'), 'rate_limited');
    assert.deepEqual(await entriesOf(f.owner, member), before);
    assert.equal((await optInAudits(f.owner, member)).length, 1);
    const fraudFlag = (subscriberId: string) =>
      f.owner.readOne({
        text: `SELECT kind FROM fraud_flag WHERE subscriber_id = $1 AND kind = 'challenge_timeout'`,
        values: [subscriberId],
      });
    assert.equal(await fraudFlag(member), null);

    const { id: newMember } = await insertMember(f, { admission: '13_plus' });
    const newToken = await insertToken(f.owner, newMember, 'status');
    assert.equal(
      await entry.enter({
        ...input(newToken, 'first-timeout'),
        challengeTimedOut: true,
      }),
      'accepted',
    );
    assert.deepEqual(await fraudFlag(newMember), { kind: 'challenge_timeout' });
  } finally {
    await f.dispose();
  }
});

test('after entries close the box is not offered and the route refuses with the closed state', async () => {
  const f = await ageFixture('e11-8-06-me-closed');
  try {
    const flags = await flagsOn(f);
    const { id: member } = await insertMember(f, { admission: '13_plus' });
    const token = await insertToken(f.owner, member, 'status');
    const closed = service(f, flags, entriesClosed);
    assert.deepEqual(await closed.view(member), {
      notEntered: true,
      offerBox: false,
    });
    const route = createGiveawayEntryRoute({
      verifyTurnstile: async () => 'verified',
      enter: (body) => closed.enter(body),
      ipPrefixPepper: 'pepper',
    });
    const response = await route({
      clientAddress: '203.0.113.21',
      request: new Request('https://valstara.test/api/me/giveaway', {
        method: 'POST',
        body: new URLSearchParams({
          t: token,
          giveaway_opt_in: 'yes',
          turnstile_token: 'ok',
        }),
      }),
    } as never);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: { code: 'unavailable', message: memberStatusCopy.giveaway.closed },
    });
    // One instant before the close it is still open.
    const lastInstant = service(
      f,
      flags,
      new Date(entriesClosed.getTime() - 1),
    );
    assert.equal((await lastInstant.view(member)).offerBox, true);
    assert.deepEqual(await entriesOf(f.owner, member), []);
    assert.deepEqual(await optInAudits(f.owner, member), []);
  } finally {
    await f.dispose();
  }
});

test('the route answers saved, invalid input, rate limited and paused from the copy layer; an invalid link gets the saved answer and changes nothing', async () => {
  const f = await ageFixture('e11-8-06-me-route');
  try {
    const flags = await flagsOn(f);
    const { id: member } = await insertMember(f, { admission: '13_plus' });
    const token = await insertToken(f.owner, member, 'status');
    const entry = service(f, flags);
    const route = createGiveawayEntryRoute({
      verifyTurnstile: async () => 'verified',
      enter: (body) => entry.enter(body),
      ipPrefixPepper: 'pepper',
    });
    const send = async (fields: Record<string, string>, address: string) => {
      const response = await route({
        clientAddress: address,
        request: new Request('https://valstara.test/api/me/giveaway', {
          method: 'POST',
          body: new URLSearchParams({ turnstile_token: 'ok', ...fields }),
        }),
      } as never);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      return { status: response.status, body: await response.json() };
    };
    const saved = {
      status: 200,
      body: { status: 'accepted', message: memberStatusCopy.giveaway.saved },
    };
    assert.deepEqual(await send({ t: token }, '203.0.113.30'), {
      status: 400,
      body: {
        error: {
          code: 'invalid_input',
          message: memberStatusCopy.giveaway.invalidInput,
        },
      },
    });
    assert.deepEqual(
      await send({ t: 'not-a-token', giveaway_opt_in: 'yes' }, '203.0.113.31'),
      saved,
    );
    assert.deepEqual(await entriesOf(f.owner, member), []);
    assert.deepEqual(
      await send({ t: token, giveaway_opt_in: 'yes' }, '203.0.113.31'),
      saved,
    );
    assert.deepEqual(shape(await entriesOf(f.owner, member)), ['base']);
    // The hashed IP prefix (all three addresses share one /24) is limited:
    // two attempts so far, three more pass, and the sixth is refused.
    for (let attempt = 3; attempt <= giveawayEntryIpLimit; attempt += 1)
      assert.deepEqual(
        await send({ t: token, giveaway_opt_in: 'yes' }, '203.0.113.32'),
        saved,
      );
    assert.deepEqual(
      await send({ t: token, giveaway_opt_in: 'yes' }, '203.0.113.32'),
      {
        status: 429,
        body: {
          error: {
            code: 'rate_limited',
            message: memberStatusCopy.giveaway.rateLimited,
          },
        },
      },
    );
  } finally {
    await f.dispose();
  }
});

test('flag off: the route reports paused and writes nothing, with waitlist.age_13, giveaway.open or member.dashboard off', async () => {
  const f = await ageFixture('e11-8-06-me-flag-off');
  try {
    const { id: member } = await insertMember(f, { admission: '13_plus' });
    const token = await insertToken(f.owner, member, 'status');
    for (const off of [
      'waitlist.age_13',
      'giveaway.open',
      'member.dashboard',
    ] as const) {
      const flags = await flagsOn(f);
      await flags.set(off, false, 'e11-8-06-test');
      const entry = service(f, flags);
      assert.equal(
        await entry.enter(input(token, `prefix-${off}`)),
        'disabled',
        off,
      );
      assert.equal((await entry.view(member)).offerBox, false, off);
      const route = createGiveawayEntryRoute({
        verifyTurnstile: async () => 'verified',
        enter: (body) => entry.enter(body),
        ipPrefixPepper: 'pepper',
      });
      const response = await route({
        clientAddress: '203.0.113.40',
        request: new Request('https://valstara.test/api/me/giveaway', {
          method: 'POST',
          body: new URLSearchParams({
            t: token,
            giveaway_opt_in: 'yes',
            turnstile_token: 'ok',
          }),
        }),
      } as never);
      assert.equal(response.status, 503, off);
      assert.deepEqual(await response.json(), {
        error: {
          code: 'unavailable',
          message: memberStatusCopy.giveaway.paused,
        },
      });
    }
    assert.deepEqual(await entriesOf(f.owner, member), []);
    assert.deepEqual(await optInAudits(f.owner, member), []);
    const row = await f.owner.readOne<{ giveaway_opt_in_at: Date | null }>({
      text: 'SELECT giveaway_opt_in_at FROM subscriber WHERE id = $1',
      values: [member],
    });
    assert.equal(row?.giveaway_opt_in_at, null);
  } finally {
    await f.dispose();
  }
});
