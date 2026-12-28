import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

import { adminCopy } from '../src/copy/admin.ts';
import { createPartnerRepository } from '../src/server/db/partner.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { createPartnerCommandHandler } from '../src/server/partner/review-http.ts';
import { createPartnerReviewService } from '../src/server/partner/review.ts';
import { partnerShortLink } from '../src/server/partner/short-link.ts';
import { seedSteamMember } from './helpers/steam-member-fixture.ts';
import {
  createPartnerFixture,
  insertPartner,
  linkVerifiedPartner,
} from './helpers/partner-review-fixture.ts';

const clock = () => new Date('2026-12-27T10:00:00Z');
const actor = 'founder:test';

test('the code command rejects a malformed route ID before calling the service', async (t) => {
  const { review } = await setup(t);
  const changeCode = t.mock.method(review, 'changeCode');
  const handler = createPartnerCommandHandler(review, 'code');
  const refused = await handler({
    actor,
    id: 'not-a-uuid',
    request: new Request('https://velskins.example', {
      method: 'POST',
      body: JSON.stringify({ code: 'XYZ234' }),
    }),
  });
  assert.equal(refused.status, 400);
  assert.deepEqual(await refused.json(), {
    error: { code: 'invalid_input', message: adminCopy.partnerInput.partnerId },
  });
  assert.equal(changeCode.mock.callCount(), 0);
});

async function setup(t: TestContext) {
  const f = await createPartnerFixture('E4-06-code-admin');
  t.after(f.dispose);
  const review = createPartnerReviewService(f.app, clock);
  async function command(
    id: string,
    name: 'approve' | 'code',
    body: Record<string, unknown>,
  ) {
    return createPartnerCommandHandler(
      review,
      name,
    )({
      actor,
      id,
      request: new Request('https://velskins.example', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    });
  }
  async function registry() {
    return f.owner.list(
      {
        text: "SELECT code, owner_id, active FROM referral_code WHERE owner_kind = 'partner' ORDER BY code",
      },
      20,
    );
  }
  return { ...f, review, command, registry };
}

test('approval requires both values and enforces code format and case-insensitive uniqueness', async (t) => {
  const f = await setup(t);
  const first = await insertPartner(f);
  const second = await insertPartner(f);
  assert.equal(
    (await f.command(first.id, 'approve', { type: 'creator' })).status,
    400,
  );
  assert.equal(
    (await f.command(first.id, 'approve', { code: 'XYZ234' })).status,
    400,
  );
  const malformed = await f.command(first.id, 'approve', {
    code: 'XYZ123',
    type: 'creator',
  });
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json()).error.message, /6 to 16/u);
  assert.deepEqual(await f.registry(), []);
  assert.equal(
    (await f.command(first.id, 'approve', { code: 'XYZ234', type: 'creator' }))
      .status,
    200,
  );
  for (const code of ['xyz234', 'XyZ234']) {
    const refused = await f.command(second.id, 'approve', {
      code,
      type: 'vendor',
    });
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error.message, /already registered/u);
  }
  assert.deepEqual(await f.registry(), [
    { code: 'XYZ234', owner_id: first.id, active: false },
  ]);
});

test('changing a code before linking retires the former code forever and activates only after verification', async (t) => {
  const f = await setup(t);
  const partner = await insertPartner(f, { status: 'active', code: 'XYZ234' });
  const changed = await f.command(partner.id, 'code', { code: 'XYZ235' });
  assert.equal(changed.status, 200);
  assert.deepEqual(await f.registry(), [
    { code: 'XYZ234', owner_id: null, active: false },
    { code: 'XYZ235', owner_id: partner.id, active: false },
  ]);
  assert.equal(
    (await partnerShortLink(f.app, 'XYZ234')).headers.get('location'),
    '/',
  );
  const later = await insertPartner(f);
  assert.equal(
    (
      await f.command(later.id, 'approve', {
        code: 'xyz234',
        type: 'community',
      })
    ).status,
    400,
  );
  await linkVerifiedPartner(f, partner.id, clock());
  assert.equal(
    (await partnerShortLink(f.app, 'XYZ235')).headers.get('location'),
    '/?ref=XYZ235',
  );
});

test('a code change without a current code writes neither a registry row nor an audit row', async (t) => {
  const f = await setup(t);
  const partner = await insertPartner(f);
  assert.equal(
    (await f.command(partner.id, 'code', { code: 'XYZ234' })).status,
    400,
  );
  assert.deepEqual(await f.registry(), []);

  const approved = await insertPartner(f, {
    status: 'approved',
    code: 'XYZ234',
  });
  await f.review.reject(approved.id, false, actor);
  assert.equal(
    await createPartnerRepository(f.app).purgeRetired(
      new Date('2026-12-28T00:00:00Z'),
      new Date('2027-04-01T00:00:00Z'),
      1,
    ),
    1,
  );
  const refused = await f.command(approved.id, 'code', { code: 'XYZ235' });
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).error.code, 'invalid_input');
  assert.deepEqual(await f.registry(), [
    { code: 'XYZ234', owner_id: null, active: false },
  ]);
  assert.equal(
    await f.owner.readOne({
      text: "SELECT action FROM audit_log WHERE action = 'partner.code_changed'",
    }),
    null,
  );
});

test('changing a live code keeps each existing partner attribution and writes the audit once', async (t) => {
  const f = await setup(t);
  const partner = await insertPartner(f, { status: 'active', code: 'XYZ234' });
  const referrer = await linkVerifiedPartner(f, partner.id, clock());
  const friend = await seedSteamMember(f.app, clock());
  await createReferralService(f.app, { clock }).attribute(
    friend.id,
    'XYZ234',
    true,
    'code',
  );
  const edge = () =>
    f.owner.readOne({
      text: 'SELECT id, referrer_id, referred_id, partner_id FROM referral_edge WHERE referred_id = $1',
      values: [friend.id],
    });
  const before = await edge();
  assert.equal(before?.referrer_id, referrer.id);
  assert.equal(before?.partner_id, partner.id);
  const registry = await f.registry();
  for (const code of ['XyZ234', 'XYZ123', 'PARTNER']) {
    const refused = await f.command(partner.id, 'code', { code });
    assert.equal(refused.status, 400);
    assert.equal((await refused.json()).error.code, 'invalid_input');
    assert.deepEqual(await f.registry(), registry);
    assert.deepEqual(await edge(), before);
  }
  assert.equal(
    (await f.command(partner.id, 'code', { code: 'XYZ235' })).status,
    200,
  );
  assert.deepEqual(await edge(), before);
  assert.equal(
    (await partnerShortLink(f.app, 'XYZ234')).headers.get('location'),
    '/',
  );
  assert.equal(
    (await partnerShortLink(f.app, 'XYZ235')).headers.get('location'),
    '/?ref=XYZ235',
  );
  const audits = await f.owner.list(
    {
      text: "SELECT detail FROM audit_log WHERE action = 'partner.code_changed' AND subject_id = $1",
      values: [partner.id],
    },
    10,
  );
  assert.equal(audits.length, 1);
  assert.deepEqual(audits[0]?.detail, {
    old_code: 'XYZ234',
    new_code: 'XYZ235',
  });
});
