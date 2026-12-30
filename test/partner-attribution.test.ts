import assert from 'node:assert/strict';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from '../src/server/db/migration.ts';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { createPartnerShortLinkRoute } from '../src/pages/r/[code].ts';
import { createCampaignFlagRepository } from '../src/server/db/campaign-flags.ts';
import { createPartnerAttributionRepository } from '../src/server/db/partner-attribution.ts';
import type { DatabaseConnection } from '../src/server/db/pool.ts';
import { createReferralRepository } from '../src/server/db/referral.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { exportSubject } from '../src/server/dsr/export.ts';
import { createFraudReviewService } from '../src/server/fraud/review.ts';
import { createPartnerActivationJob } from '../src/server/partner/activation.ts';
import { createPartnerReviewService } from '../src/server/partner/review.ts';
import { partnerShortLink } from '../src/server/partner/short-link.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { createReferralVoidService } from '../src/server/referral/void.ts';
import { createVerificationMaintenanceScheduler } from '../src/server/subscriber/maintenance.ts';

import {
  applicationRolePassword,
  bindVerifiedPartner,
  createPartnerFixture,
  linkVerifiedPartner,
  insertConfirmedPartner,
  insertPartner as insertPartnerRow,
  partnerErasure,
  type PartnerFixture,
} from './helpers/partner-review-fixture.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const actor = 'founder:test';
const clock = () => new Date('2026-11-22T10:00:00.000Z');
const contract = {
  date: '2026-11-22',
  version: 'partner-v1',
  reference: 'signfree-123',
};
const historyDay = '2026-11-10';
const membershipInstant = new Date('2026-11-01T10:00:00.000Z');

// E4-02 2026-12-24 item 114: owners and friends are Steam members who sent
// the e-mail step (item 82's way in). A pending member stays at the e-mail
// step; a verified one is verified through the completion service.
async function insertMember(
  f: PartnerFixture,
  options: {
    readonly status?: 'pending' | 'verified';
    readonly at?: Date;
  } = {},
) {
  const at = options.at ?? membershipInstant;
  const member = await submitMemberEmail(f.app, at);
  if (options.status !== 'pending')
    await verifyFixtureMember(f.app, at, member.token);
  return { id: member.id, email: member.email, steamId64: member.steamId64 };
}

async function insertPartner(
  f: PartnerFixture,
  options: Parameters<typeof insertPartnerRow>[1],
) {
  const partner = await insertPartnerRow(f, options);
  const member = await insertMember(f);
  if (options?.status === 'active' || options?.status === 'paused')
    await bindVerifiedPartner(f, partner.id, member);
  return { ...partner, member };
}

interface Edge {
  id: string;
  partner_id: string | null;
  referrer_id: string | null;
  referred_id: string | null;
  attribution_method: string;
  signup_confirmed_count: number | null;
}

async function edge(f: PartnerFixture, friendId: string): Promise<Edge> {
  const found = await f.app.readOne<Edge>({
    text: 'SELECT * FROM referral_edge WHERE referred_id=$1',
    values: [friendId],
  });
  assert.ok(found);
  return found;
}

async function setFlag(f: PartnerFixture, enabled: boolean) {
  await createCampaignFlagRepository(f.app).set(
    'partners.enabled',
    enabled,
    actor,
  );
}

async function memberCode(f: PartnerFixture, id: string) {
  const result = await createReferralService(f.app).getReferralCode(id);
  assert.ok(result);
  return result;
}

async function verified(f: PartnerFixture, id: string) {
  await f.owner.execute({
    text: "UPDATE subscriber SET status='verified', verified_at=$2 WHERE id=$1",
    values: [id, clock()],
  });
  await createReferralService(f.app).generateCode(id);
}

async function createFriend(f: PartnerFixture, code: string, confirm = true) {
  const friend = await insertMember(f, { status: 'pending' });
  const referrals = createReferralService(f.app);
  assert.deepEqual(await referrals.attribute(friend.id, code), {
    kind: 'attributed',
  });
  if (confirm) {
    await verified(f, friend.id);
    assert.notEqual(await referrals.confirm(friend.id, clock()), null);
  }
  return friend.id;
}

async function startPartner(f: PartnerFixture) {
  const partner = await insertPartner(f, { status: 'applied' });
  const review = createPartnerReviewService(f.app, clock);
  const approved = await review.approve(
    partner.id,
    partner.requestedCode,
    'creator',
    actor,
  );
  assert.ok(approved.after.code);
  await review.contractSent(partner.id, actor);
  return { ...partner, code: approved.after.code };
}

async function seedCounts(
  f: PartnerFixture,
  referrerId: string,
  count: number,
  confirmedAt = new Date('2026-11-01T00:00:00Z'),
) {
  // E4-02 2026-12-24 item 114: these count-only edges have no friend row, so
  // they are seeded as retained credit (referred_id NULL with
  // referred_verified_on_detachment), the one friendless edge that still
  // counts under item 41.
  await f.owner.execute({
    text: `INSERT INTO referral_edge(id,referrer_id,state,confirmed_at,
        referred_verified_on_detachment)
      SELECT gen_random_uuid(), $1, 'confirmed', $2, true
      FROM generate_series(1,$3)`,
    values: [referrerId, confirmedAt, count],
  });
}

test('short links reach signed capture only for live partner codes', async (t) => {
  const f = await createPartnerFixture('partner-attribution-short-link');
  t.after(() => f.dispose());
  const referrals = createReferralService(f.app);
  const review = createPartnerReviewService(f.app, clock);
  const partner = await startPartner(f);
  const personalCode = await memberCode(f, partner.member.id);
  const capture = createReferralCaptureService('referral-signing-test-key', {
    clock,
  });
  const route = createPartnerShortLinkRoute(f.app);
  async function destination(code: string) {
    const response = await route({ params: { code } });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(await response.text(), '');
    return response.headers.get('location');
  }
  assert.equal(await destination('UNKNOWN1'), '/');
  assert.equal(await destination('https://other.test/'), '/');
  assert.equal(await destination(partner.code), '/');
  await review.contractSigned(partner.id, contract, actor);
  await bindVerifiedPartner(f, partner.id, partner.member);
  const location = await destination(partner.code.toLowerCase());
  assert.equal(location, '/?ref=' + partner.code);
  assert.equal(await destination(personalCode), '/');
  const signed = capture.signRef(
    capture.capture(new URL(location!, 'https://velskins.test')),
  );
  const code = capture.verifyRef(signed)?.ref;
  assert.equal(code, partner.code);
  assert.equal(await referrals.lookupCode(partner.code), partner.member.id);

  const friend = await createFriend(f, personalCode);
  assert.equal((await edge(f, friend)).partner_id, partner.id);
  assert.equal((await edge(f, friend)).attribution_method, 'link');
  await setFlag(f, false);
  assert.equal(await destination(partner.code), '/');
  assert.equal(await referrals.lookupCode(partner.code), null);
  const disabled = await insertMember(f, { status: 'pending' });
  assert.deepEqual(await referrals.attribute(disabled.id, partner.code), {
    kind: 'unattributed',
  });
  assert.equal(
    await f.app.readOne({
      text: 'SELECT id FROM referral_edge WHERE referred_id=$1',
      values: [disabled.id],
    }),
    null,
  );
  const memberFallback = await createFriend(f, personalCode, false);
  assert.equal((await edge(f, memberFallback)).partner_id, null);

  await review.pause(partner.id, actor);
  await setFlag(f, true);
  assert.equal(await destination(partner.code), '/');
  assert.equal(await referrals.lookupCode(partner.code), null);
  const plain = await createFriend(f, personalCode);
  assert.equal((await edge(f, plain)).partner_id, null);
  assert.equal((await edge(f, plain)).signup_confirmed_count, 1);

  await review.terminate(partner.id, actor);
  assert.equal(await destination(partner.code), '/');
  const afterTermination = await createFriend(f, personalCode);
  assert.equal((await edge(f, afterTermination)).partner_id, null);
  assert.equal((await edge(f, friend)).partner_id, partner.id);
});

test('a referral preserves its signup count after assignment', async (t) => {
  const f = await createPartnerFixture('partner-attribution-fixed');
  t.after(() => f.dispose());
  const partner = await startPartner(f);
  const review = createPartnerReviewService(f.app, clock);
  await review.contractSigned(partner.id, contract, actor);
  await bindVerifiedPartner(f, partner.id, partner.member);
  await seedCounts(f, partner.member.id, 20);
  const friend = await createFriend(f, partner.code);
  await assert.rejects(
    f.owner.execute({
      text: 'UPDATE referral_edge SET signup_confirmed_count=21 WHERE referred_id=$1',
      values: [friend],
    }),
    /immutable/u,
  );
});

test('flag-off lifecycle commands are audited and only current, bounded catch-up effects apply', async (t) => {
  const f = await createPartnerFixture('partner-attribution-deferred');
  t.after(() => f.dispose());
  await setFlag(f, false);
  const review = createPartnerReviewService(f.app, clock);
  const job = createPartnerActivationJob(f.app);
  const referrals = createReferralService(f.app);
  const partner = await startPartner(f);
  const paused = await insertPartner(f, { status: 'paused' });
  const staysPaused = await insertPartner(f, { status: 'paused' });
  const terminated = await insertPartner(f, { status: 'paused' });
  const erased = await insertPartner(f, { status: 'paused' });
  const personalCode = await memberCode(f, partner.member.id);
  const friend = await createFriend(f, personalCode);
  // This friend signed up before approval, captured zero even while disabled.
  assert.equal((await edge(f, friend)).signup_confirmed_count, 0);
  const signed = await review.contractSigned(partner.id, contract, actor);
  await bindVerifiedPartner(f, partner.id, partner.member);
  assert.equal(signed.after.status, 'active');
  assert.equal(signed.after.contract_signed_at, contract.date);
  assert.equal(signed.after.contract_version, contract.version);
  assert.equal(signed.after.code_active, false);
  assert.equal(
    (
      await f.app.readOne<{ contract_reference: string }>({
        text: 'SELECT contract_reference FROM partner WHERE id=$1',
        values: [partner.id],
      })
    )?.contract_reference,
    contract.reference,
  );
  for (const subject of [paused, staysPaused, terminated, erased]) {
    const reactivated = await review.reactivate(subject.id, actor);
    assert.equal(reactivated.after.status, 'active');
    assert.equal(reactivated.after.code_active, false);
  }
  for (const [subject, action] of [
    [partner, 'partner.contract_signed'],
    [paused, 'partner.reactivated'],
  ] as const) {
    assert.deepEqual(
      await f.app.readOne({
        text: `SELECT actor, detail #>> '{after,status}' AS status,
        detail #>> '{after,code_active}' AS code_active
        FROM audit_log WHERE subject_id=$1 AND action=$2`,
        values: [subject.id, action],
      }),
      { actor, status: 'active', code_active: 'false' },
    );
  }

  await review.pause(staysPaused.id, actor);
  await review.terminate(terminated.id, actor);
  const dsr = partnerErasure(f, async () => {});
  await (
    await dsr.signedConfirmation(erased.member.id)
  )();
  await dsr.fulfil();
  const late = await insertMember(f, {
    status: 'pending',
    at: new Date('2026-11-23'),
  });
  assert.deepEqual(await referrals.attribute(late.id, personalCode), {
    kind: 'attributed',
  });
  await verified(f, late.id);
  await referrals.confirm(late.id, clock());
  assert.equal((await edge(f, late.id)).partner_id, null);
  assert.equal(await job.run(100), 0);
  assert.equal((await edge(f, friend)).partner_id, null);

  await seedCounts(f, partner.member.id, 39, new Date('2026-10-01'));
  await setFlag(f, true);
  assert.equal(await job.run(1), 1);
  const codes = [partner.code, paused.code!];
  const initial = await Promise.all(
    codes.map(async (code) =>
      (await partnerShortLink(f.app, code)).headers.get('location'),
    ),
  );
  assert.equal(initial.filter((path) => path !== '/').length, 1);
  assert.equal(await job.run(1), 1);
  const noop = { run: async () => {} };
  const scheduler = createVerificationMaintenanceScheduler(
    {
      expiry: noop,
      ipPrefixRetention: noop,
      partnerActivation: job,
      rateLimitRetention: noop,
      referralCounterRepair: noop,
      reminder: noop,
      strandedReferral: noop,
      verificationRate: noop,
      verificationTokenRetention: noop,
    },
    { clock },
  );
  await scheduler.runCycle();
  assert.equal(await job.run(1), 0);
  for (const subject of [partner, paused]) {
    assert.equal(
      (await partnerShortLink(f.app, subject.code!)).headers.get('location'),
      '/?ref=' + subject.code,
    );
  }
  for (const subject of [staysPaused, terminated, erased]) {
    assert.equal(
      (await partnerShortLink(f.app, subject.code!)).headers.get('location'),
      '/',
    );
  }
  const after = await edge(f, friend);
  assert.equal(after.attribution_method, 'retroactive');
  assert.equal(after.partner_id, partner.id);
  assert.equal((await edge(f, late.id)).partner_id, null);
  await assert.rejects(job.run(101), RangeError);
});

test('legacy catch-up links confirmed edges and is idempotent', async (t) => {
  const f = await createPartnerFixture('partner-attribution-legacy-history');
  t.after(() => f.dispose());
  const partner = await startPartner(f);
  const review = createPartnerReviewService(f.app, clock);
  await seedCounts(f, partner.member.id, 20);
  const special = randomUUID();
  const at = (time: string) => new Date(historyDay + 'T' + time + 'Z');
  await f.owner.execute({
    text: `INSERT INTO referral_edge(id,referrer_id,state,confirmed_at,voided_at,void_reason,voided_by)
      VALUES($1,$2,'confirmed',$3,$4,'Open test void',$5)`,
    values: [special, partner.member.id, at('09:00:00'), at('13:00:00'), actor],
  });
  async function record(
    action: 'voided' | 'unvoided',
    start: string,
    auditTime: string,
  ) {
    await f.owner.execute({
      text: `INSERT INTO audit_log(id,actor,action,subject_type,subject_id,detail,at)
        VALUES(gen_random_uuid(),$1,$2,'referral_edge',$3,$4,$5)`,
      values: [
        actor,
        'referral.' + action,
        special,
        {
          [action === 'voided' ? 'after' : 'before']: {
            voided_at: at(start).toISOString(),
          },
        },
        at(auditTime),
      ],
    });
  }
  await record('voided', '10:00:00', '10:00:00');
  await record('unvoided', '10:00:00', '11:00:00');
  await record('voided', '12:00:00', '12:00:00');
  await record('unvoided', '12:00:00', '11:59:00');
  await record('voided', '13:00:00', '13:00:00');
  const expected = [
    '09:00:00',
    '09:00:01',
    '10:00:00',
    '10:30:00',
    '11:00:00',
    '11:00:01',
    '12:00:00',
    '12:00:01',
    '13:00:00',
    '14:00:00',
  ] as const;
  const targets: { id: string }[] = [];
  for (const time of expected) {
    const friend = await insertMember(f, { at: at(time) });
    await f.owner.execute({
      text: `INSERT INTO referral_edge(id,referrer_id,referred_id,state,confirmed_at)
        VALUES(gen_random_uuid(),$1,$2,'confirmed',$3)`,
      values: [partner.member.id, friend.id, new Date('2026-11-11')],
    });
    targets.push({ id: friend.id });
  }
  await review.contractSigned(partner.id, contract, actor);
  await bindVerifiedPartner(f, partner.id, partner.member);
  const job = createPartnerActivationJob(f.app);
  assert.equal(await job.run(3), 3);
  assert.equal(await job.run(100), targets.length - 3);
  const snapshot = await Promise.all(
    targets.map(async ({ id }) => {
      const actual = await edge(f, id);
      assert.equal(actual.attribution_method, 'retroactive');
      assert.equal(actual.signup_confirmed_count, null);
      return actual;
    }),
  );
  assert.equal(await job.run(100), 0);
  assert.deepEqual(
    await Promise.all(targets.map(({ id }) => edge(f, id))),
    snapshot,
  );
});

test('a real concurrent confirmation and signup snapshot agree on both sides of the serial order', async (t) => {
  const f = await createPartnerFixture('partner-attribution-concurrency');
  t.after(() => f.dispose());
  const partner = await startPartner(f);
  await createPartnerReviewService(f.app, clock).contractSigned(
    partner.id,
    contract,
    actor,
  );
  await bindVerifiedPartner(f, partner.id, partner.member);
  await seedCounts(f, partner.member.id, 20);

  async function serialOrder(confirmationFirst: boolean, expected: number) {
    const counted = await createFriend(f, partner.code, false);
    await verified(f, counted);
    const target = await insertMember(f, { status: 'pending' });
    const confirm = (db: DatabaseConnection) =>
      createReferralService(db).confirm(counted, clock());
    const attribute = (db: DatabaseConnection) =>
      createReferralService(db).attribute(target.id, partner.code);
    const [first, second] = confirmationFirst
      ? [confirm, attribute]
      : [attribute, confirm];
    const waiter = await f.app.connect();
    try {
      const backend = await waiter.readOne<{ pid: number }>({
        text: 'SELECT pg_backend_pid() AS pid',
      });
      assert.ok(backend);
      await waiter.execute({ text: 'BEGIN' });
      let pending: Promise<unknown> | undefined;
      try {
        await withTransaction(f.app, async (blocker) => {
          await first(blocker);
          pending = second(waiter);
          // Attach a handler immediately, then await the result after commit.
          void pending.catch(() => {});
          let waiting = false;
          for (let attempt = 0; attempt < 100 && !waiting; attempt += 1) {
            waiting =
              (
                await f.owner.readOne<{ blocked: boolean }>({
                  text: 'SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked',
                  values: [backend.pid],
                })
              )?.blocked ?? false;
            if (!waiting) await setTimeout(10);
          }
          assert.ok(
            waiting,
            'the second operation must wait on the first transaction',
          );
        });
      } finally {
        await pending;
      }
      await waiter.execute({ text: 'COMMIT' });
    } catch (error) {
      await waiter.execute({ text: 'ROLLBACK' });
      throw error;
    } finally {
      waiter.release();
    }
    const actual = await edge(f, target.id);
    assert.equal(actual.signup_confirmed_count, expected);
    await createReferralVoidService(f.app, clock).voidReferral(
      counted,
      'Reset count',
      actor,
    );
  }

  await serialOrder(true, 21);
  await serialOrder(false, 20);
});

test('application mailbox erasure leaves the linked member and edges intact', async (t) => {
  const f = await createPartnerFixture('partner-attribution-erasure');
  t.after(() => f.dispose());
  const partner = await startPartner(f);
  await createPartnerReviewService(f.app, clock).contractSigned(
    partner.id,
    contract,
    actor,
  );
  await bindVerifiedPartner(f, partner.id, partner.member);
  const friend = await createFriend(f, partner.code);
  const voided = await createFriend(f, partner.code);
  const pending = await createFriend(f, partner.code, false);
  await createReferralVoidService(f.app, clock).voidReferral(
    voided,
    'Not eligible',
    actor,
  );
  const edges = await Promise.all(
    [friend, voided, pending].map((id) => edge(f, id)),
  );
  const before = (await Array.fromAsync(exportSubject(f.app, friend))).join('');
  assert.equal(before.includes(partner.id), false);
  const linked = before
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .find((row) => row.table === 'referral_edge').data;
  assert.equal(linked.partner_id, null);
  assert.equal(linked.signup_confirmed_count, null);

  const deletions: string[] = [];
  const dsr = partnerErasure(f, async (email) => {
    deletions.push(email);
  });
  const erasePartner = await dsr.mailboxConfirmation(partner.email);
  await erasePartner();
  await dsr.fulfil();
  await erasePartner();
  await dsr.fulfil();
  assert.deepEqual(deletions, [partner.email]);
  for (const row of edges) {
    assert.deepEqual(
      await f.app.readOne({
        text: 'SELECT referrer_id,referred_id,partner_id FROM referral_edge WHERE id=$1',
        values: [row.id],
      }),
      {
        referrer_id: row.referrer_id,
        referred_id: row.referred_id,
        partner_id: row.partner_id,
      },
    );
  }
  const exported = (await Array.fromAsync(exportSubject(f.app, friend))).join(
    '',
  );
  assert.equal(exported.includes(partner.id), false);
  assert.equal(exported.includes(partner.code), false);
  assert.equal(exported.includes(edges[0]!.id), true);
  assert.deepEqual(
    await f.owner.readOne({
      text: 'SELECT steam_id64, status FROM subscriber WHERE id = $1',
      values: [partner.member.id],
    }),
    { steam_id64: partner.member.steamId64, status: 'verified' },
  );
  assert.deepEqual(
    await f.owner.readOne({
      text: 'SELECT subscriber_id, social_handles, steam_id64 FROM partner WHERE id = $1',
      values: [partner.id],
    }),
    {
      subscriber_id: null,
      social_handles: null,
      steam_id64: partner.member.steamId64,
    },
  );
  await (
    await dsr.signedConfirmation(friend)
  )();
  await dsr.fulfil();
});

test('a disqualified partner loses its confirmed referrals and its eligibility, and erasure clears the linked edge', async (t) => {
  const f = await createPartnerFixture('partner-attribution-disqualification');
  t.after(() => f.dispose());
  const partner = await startPartner(f);
  await createPartnerReviewService(f.app, clock).contractSigned(
    partner.id,
    contract,
    actor,
  );
  await bindVerifiedPartner(f, partner.id, partner.member);
  const friend = await createFriend(f, partner.code);
  const voided = await createFriend(f, partner.code);
  await createFriend(f, partner.code, false);
  const perks = createPartnerAttributionRepository(f.app);
  await createReferralVoidService(f.app, clock).voidReferral(
    voided,
    'Not eligible',
    actor,
  );
  const flagId = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state, created_at)
      VALUES ($1, $2, 'duplicate_identity', '{}', 'open', $3)`,
    values: [flagId, partner.member.id, clock()],
  });
  await createFraudReviewService(f.app).review(flagId, 'upheld', actor);
  const linked = await f.app.readOne<{ id: string }>({
    text: `SELECT id FROM referral_edge WHERE referred_id=$1 AND state='rejected'
      AND rejected_reason='referrer_disqualified' AND state_before_rejection='confirmed'
      AND voided_at IS NULL`,
    values: [friend],
  });
  assert.ok(linked);
  assert.equal(
    await createReferralRepository(f.app).countConfirmedEdges(
      partner.member.id,
    ),
    0,
  );
  assert.equal(await perks.findLivePartner(partner.member.id, null), null);

  const dsr = partnerErasure(f, async () => {});
  const eraseLinkedMember = await dsr.mailboxConfirmation(partner.member.email);
  await eraseLinkedMember();
  await dsr.fulfil();
  await eraseLinkedMember();
  await dsr.fulfil();
  assert.deepEqual(
    await f.app.readOne({
      text: 'SELECT referrer_id,referred_id,partner_id FROM referral_edge WHERE id=$1',
      values: [linked.id],
    }),
    {
      referrer_id: null,
      referred_id: null,
      partner_id: null,
    },
  );
});

test('independent confirmations at a shared inbox erase both subjects and detach the linked member’s edges', async (t) => {
  const f = await createPartnerFixture('E4-06-shared-inbox-attribution');
  t.after(f.dispose);
  const address = 'shared-partner-inbox@example.test';
  const partner = await insertConfirmedPartner(f, address, membershipInstant);
  const linked = await linkVerifiedPartner(f, partner.id, membershipInstant, {
    email: address,
  });
  const friend = await createFriend(f, partner.code);
  const prior = await edge(f, friend);
  const dsr = partnerErasure(f, async () => {});
  const erase = await dsr.mailboxConfirmation(address);
  await erase();
  for (const id of [partner.subscriberId, linked.id]) {
    assert.deepEqual(
      await f.owner.readOne({
        text: 'SELECT status FROM subscriber WHERE id = $1',
        values: [id],
      }),
      { status: 'erasure_pending' },
    );
  }
  await dsr.fulfil();
  const detached = () =>
    f.owner.readOne({
      text: 'SELECT referrer_id, referred_id, partner_id FROM referral_edge WHERE id = $1',
      values: [prior.id],
    });
  assert.deepEqual(await detached(), {
    referrer_id: null,
    referred_id: null,
    partner_id: null,
  });
  await erase();
  assert.equal(await dsr.fulfil(), 0);
  assert.deepEqual(await detached(), {
    referrer_id: null,
    referred_id: null,
    partner_id: null,
  });
});

test('mailbox erasure detaches a historical contact edge and preserves a linked-member edge of the same partner', async (t) => {
  const migrations = fileURLToPath(
    new URL('../src/server/db/migrations/', import.meta.url),
  );
  const legacy = await mkdtemp(join(tmpdir(), 'velskins-legacy-attribution-'));
  t.after(() => rm(legacy, { recursive: true, force: true }));
  await cp(migrations, legacy, {
    recursive: true,
    filter: (path) => path === migrations || basename(path) < '0091-',
  });
  const f = await createPartnerFixture('pre-E4-06-attribution', legacy);
  t.after(f.dispose);
  const partner = await insertPartnerRow(f, {
    status: 'active',
    legacyBeforeSteamLink: true,
  });
  const historicalFriend = await insertMember(f);
  const oldEdge = randomUUID();
  await f.owner.execute({
    text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, created_at,
      confirmed_at, partner_id, signup_confirmed_count)
      VALUES ($1, $2, $3, 'confirmed', $4, $4, $5, 0)`,
    values: [
      oldEdge,
      partner.subscriberId,
      historicalFriend.id,
      membershipInstant,
      partner.id,
    ],
  });
  await runMigrations(f.owner, { applicationRolePassword, release: 'E4-06' });
  await linkVerifiedPartner(f, partner.id, membershipInstant);
  assert.ok(partner.code);
  const newFriend = await createFriend(f, partner.code);
  const newEdge = await edge(f, newFriend);
  assert.equal(newEdge.partner_id, partner.id);

  const dsr = partnerErasure(f, async () => {});
  await (
    await dsr.mailboxConfirmation(partner.email)
  )();
  assert.equal(await dsr.fulfil(), 1);
  assert.deepEqual(
    await f.owner.readOne({
      text: 'SELECT referrer_id, referred_id, partner_id FROM referral_edge WHERE id = $1',
      values: [oldEdge],
    }),
    { referrer_id: null, referred_id: null, partner_id: null },
  );
  assert.deepEqual(await edge(f, newFriend), newEdge);
});
