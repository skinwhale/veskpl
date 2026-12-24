import assert from 'node:assert/strict';
import test from 'node:test';

import { marketingOptInWordingByVersion } from '../src/copy/marketing.ts';
import { signupCopy } from '../src/copy/join.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import type { AgePolicy } from '../src/server/giveaway/age-policy.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import {
  createUnverifiedExpiryJob,
  unverifiedExpiryHorizonMs,
} from '../src/server/subscriber/expiry.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';

import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';
import {
  ageFixture,
  insertMember,
  insertToken,
  signupTime,
  verifyTime,
  type AgeFixture,
} from './helpers/waitlist-age-fixture.ts';

// E11.8-06: the signup route and service with the 13+ form. The form's age
// policy is checked against the current one after Turnstile and the rate
// limit and before any signup effect (D-083); the 16+ marketing wording is a
// new version; the 18+ giveaway box is separate, unticked and not needed to
// join; and after rollback an 18+ form changes no pending consent on a row
// admitted at 13 (D-084 Q2).

function route(
  f: AgeFixture,
  policy?: () => AgePolicy,
  clock = () => signupTime,
) {
  const sessions = new Map<
    string,
    Awaited<ReturnType<typeof seedSteamSession>>
  >();
  const signup = createSignupService(f.app, {
    clock,
    raiseFraudFlag: async () => undefined,
    screenEmailDomain: async () => ({ flags: [] }),
    sendVerificationMail: async () => undefined,
  });
  const handler = createSignupRoute({
    resolveSession: async (cookies) =>
      sessions.get(cookies.get('__Host-velskins_session')?.value ?? '') ?? null,
    findMember: createSubscriberRepository(f.app).findSteamMember,
    isSignupEnabled: async () => true,
    ...(policy && { currentAgePolicy: async () => policy() }),
    verifyTurnstile: async () => 'verified',
    consumeIpRateLimit: async () => 'ok',
    signup,
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'e11-8-06-pepper',
    monotonicClock: () => 0,
    sleep: async () => undefined,
  });
  async function signIn(existingSteamId64?: string) {
    const steamId64 =
      existingSteamId64 ?? (await seedSteamMember(f.app, clock())).steam_id64;
    const session = await seedSteamSession(f.app, steamId64, clock);
    sessions.set(session.token, session);
    return session;
  }
  const members = new Map<string, Awaited<ReturnType<typeof signIn>>>();
  async function post(
    fields: Record<string, string>,
    separateMember?: Awaited<ReturnType<typeof signIn>>,
  ) {
    const email = fields.email ?? '';
    const session = separateMember ?? members.get(email) ?? (await signIn());
    if (separateMember === undefined) members.set(email, session);
    const response = await handler({
      clientAddress: '203.0.113.10',
      cookies: session.cookies,
      request: new Request('https://velskins.test/api/signup', {
        method: 'POST',
        body: new URLSearchParams({
          turnstile_token: 'ok',
          csrf: session.csrf,
          ...fields,
        }),
      }),
    } as never);
    return { status: response.status, body: await response.json() };
  }
  return { post, signIn };
}

async function row(owner: DatabasePool, email: string) {
  return owner.readOne<{
    id: string;
    status: string;
    admission_age_policy: string;
    giveaway_opt_in_source: string | null;
    marketing_opt_in_pending_version: string | null;
    marketing_consent_version: string | null;
    marketing_consent_source: string | null;
  }>({
    text: `SELECT id::text, status, admission_age_policy, giveaway_opt_in_source,
                  marketing_opt_in_pending_version, marketing_consent_version,
                  marketing_consent_source
           FROM subscriber WHERE email_normalised = $1`,
    values: [email],
  });
}

async function counts(owner: DatabasePool) {
  return owner.readOne<{ subscribers: string; sends: string; buckets: string }>(
    {
      text: `SELECT (SELECT count(*) FROM subscriber)::text AS subscribers,
                    (SELECT count(*) FROM email_send)::text AS sends,
                    (SELECT count(*) FROM rate_limit_bucket
                     WHERE key LIKE 'signup:verify:%')::text AS buckets`,
    },
  );
}

const accepted = (maskedEmail: string) => ({
  status: 200,
  body: { status: 'pending', message: signupCopy.pending, maskedEmail },
});
const freshForm = {
  status: 400,
  body: { error: { code: 'invalid_input', message: signupCopy.formChanged } },
};
const invalidInput = {
  status: 400,
  body: { error: { code: 'invalid_input', message: signupCopy.invalidInput } },
};

test('a form rendered under the other age policy, in either direction, asks for the current form and changes nothing, whatever the address', async () => {
  const f = await ageFixture('e11-8-06-stale-form');
  try {
    let policy: AgePolicy = '18_plus';
    const handler = route(f, () => policy);
    // A pending row with a pending 18+ opt-in, and a verified member.
    assert.deepEqual(
      await handler.post({
        email: 'pending@example.test',
        marketing_opt_in: 'v1',
      }),
      accepted('p***@example.test'),
    );
    await insertMember(f.owner, { status: 'verified' });
    const verified = await f.owner.readOne<{ email: string }>({
      text: `SELECT email FROM subscriber WHERE status = 'verified'`,
    });
    const staleFormMember = await handler.signIn();
    const before = await counts(f.owner);
    const pendingBefore = await row(f.owner, 'pending@example.test');

    // Rollout: the 18+ form, with both boxes unticked, after the flag is on.
    policy = '13_plus';
    for (const email of [
      'new@example.test',
      'pending@example.test',
      verified!.email,
    ]) {
      assert.deepEqual(
        await handler.post({ email }, staleFormMember),
        freshForm,
        email,
      );
    }
    // Rollback: the 13+ form, with both boxes unticked, after the flag is off.
    policy = '18_plus';
    for (const email of [
      'new@example.test',
      'pending@example.test',
      verified!.email,
    ]) {
      assert.deepEqual(
        await handler.post({ email, age_policy: '13_plus' }, staleFormMember),
        freshForm,
        email,
      );
    }
    // No signup effect: no row, no mail, no send-window spend, no change.
    assert.deepEqual(await counts(f.owner), before);
    assert.equal(await row(f.owner, 'new@example.test'), null);
    assert.deepEqual(await row(f.owner, 'pending@example.test'), pendingBefore);
  } finally {
    await f.dispose();
  }
});

test('retained marketing versions stay accepted within their own age policy, and a version from the other policy is refused', async () => {
  const f = await ageFixture('e11-8-06-versions');
  try {
    let policy: AgePolicy = '18_plus';
    const handler = route(f, () => policy);
    assert.deepEqual(
      await handler.post({ email: 'v1@example.test', marketing_opt_in: 'v1' }),
      accepted('v***@example.test'),
    );
    assert.deepEqual(
      await handler.post({
        email: 'v2-on-18@example.test',
        marketing_opt_in: 'v2',
      }),
      invalidInput,
    );
    assert.deepEqual(
      await handler.post({
        email: 'box-on-18@example.test',
        giveaway_opt_in: 'yes',
      }),
      invalidInput,
    );
    policy = '13_plus';
    assert.deepEqual(
      await handler.post({
        email: 'v2@example.test',
        marketing_opt_in: 'v2',
        age_policy: '13_plus',
      }),
      accepted('v***@example.test'),
    );
    assert.deepEqual(
      await handler.post({
        email: 'v1-on-13@example.test',
        marketing_opt_in: 'v1',
        age_policy: '13_plus',
      }),
      invalidInput,
    );
    for (const [field, value] of [
      ['age_policy', '16_plus'],
      ['giveaway_opt_in', 'on'],
    ]) {
      assert.deepEqual(
        await handler.post({
          email: 'malformed@example.test',
          age_policy: '13_plus',
          [field]: value,
        }),
        invalidInput,
        field,
      );
    }
    assert.equal(
      (await row(f.owner, 'v1@example.test'))?.marketing_opt_in_pending_version,
      'v1',
    );
    assert.equal(
      (await row(f.owner, 'v2@example.test'))?.marketing_opt_in_pending_version,
      'v2',
    );
    for (const email of [
      'v2-on-18@example.test',
      'box-on-18@example.test',
      'v1-on-13@example.test',
      'malformed@example.test',
    ])
      assert.equal(await row(f.owner, email), null, email);
    // The 16+ version is a recorded wording of its own.
    assert.match(marketingOptInWordingByVersion.v2, /16 or over/u);
    assert.notEqual(
      marketingOptInWordingByVersion.v2,
      marketingOptInWordingByVersion.v1,
    );
  } finally {
    await f.dispose();
  }
});

test('the two boxes are independent and neither is needed to join; the 16+ version becomes consent at verification', async () => {
  const f = await ageFixture('e11-8-06-boxes');
  try {
    const handler = route(f, () => '13_plus');
    const cases = [
      ['neither@example.test', {}],
      ['marketing@example.test', { marketing_opt_in: 'v2' }],
      ['giveaway@example.test', { giveaway_opt_in: 'yes' }],
      ['both@example.test', { marketing_opt_in: 'v2', giveaway_opt_in: 'yes' }],
    ] as const;
    for (const [email, boxes] of cases) {
      assert.deepEqual(
        await handler.post({ email, age_policy: '13_plus', ...boxes }),
        accepted(`${email[0]}***@example.test`),
        email,
      );
    }
    const rows = await Promise.all(
      cases.map(async ([email]) => [email, await row(f.owner, email)] as const),
    );
    for (const [email, record] of rows) {
      assert.equal(record?.status, 'pending', email);
      assert.equal(record?.admission_age_policy, '13_plus', email);
      assert.equal(
        record?.giveaway_opt_in_source,
        email.startsWith('giveaway') || email.startsWith('both')
          ? 'signup'
          : null,
        email,
      );
      assert.equal(
        record?.marketing_opt_in_pending_version,
        email.startsWith('marketing') || email.startsWith('both') ? 'v2' : null,
        email,
      );
    }
    // A pending repeat keeps both original choices.
    const neitherBefore = await row(f.owner, 'neither@example.test');
    assert.deepEqual(
      await handler.post({
        email: 'neither@example.test',
        age_policy: '13_plus',
        giveaway_opt_in: 'yes',
      }),
      accepted('n***@example.test'),
    );
    assert.equal(
      (await row(f.owner, 'neither@example.test'))?.giveaway_opt_in_source,
      neitherBefore?.giveaway_opt_in_source,
    );
    assert.equal(
      (await row(f.owner, 'neither@example.test'))
        ?.marketing_opt_in_pending_version,
      neitherBefore?.marketing_opt_in_pending_version,
    );

    // Verification turns the 16+ opt-in into consent under version v2.
    const marketing = await row(f.owner, 'marketing@example.test');
    const token = await insertToken(f.owner, marketing!.id);
    const complete = createVerificationCompletionService(f.app, {
      clock: () => verifyTime,
    });
    assert.equal((await complete(token)).outcome, 'verified');
    const consented = await row(f.owner, 'marketing@example.test');
    assert.equal(consented?.marketing_consent_version, 'v2');
    assert.equal(consented?.marketing_consent_source, 'signup');
    const audit = await f.owner.readOne<{ detail: unknown }>({
      text: `SELECT detail FROM audit_log
             WHERE action = 'consent.marketing_granted' AND subject_id = $1`,
      values: [marketing!.id],
    });
    assert.deepEqual(audit?.detail, { source: 'signup', version: 'v2' });
  } finally {
    await f.dispose();
  }
});

test('expiry clears pending marketing consent and the next address preserves first admission and giveaway opt-in', async (t) => {
  const f = await ageFixture('e4-02-age-expiry');
  t.after(f.dispose);
  let now = signupTime;
  let policy: AgePolicy = '13_plus';
  const clock = () => now;
  const handler = route(f, () => policy, clock);
  const session = await handler.signIn();
  const state = () =>
    f.owner.readOne({
      text: `SELECT status,email,email_normalised,email_domain,email_submitted_at,
      admission_age_policy,giveaway_opt_in_at,giveaway_opt_in_source,
      marketing_opt_in_pending,marketing_opt_in_pending_version,marketing_consent_at
      FROM subscriber WHERE steam_id64=$1`,
      values: [session.steamId64],
    });
  const initial = await state();
  assert.equal(initial?.status, 'signed_in');
  assert.equal(initial.admission_age_policy, null);
  assert.deepEqual(
    await handler.post(
      {
        email: 'first@example.test',
        age_policy: '13_plus',
        giveaway_opt_in: 'yes',
        marketing_opt_in: 'v2',
      },
      session,
    ),
    accepted('f***@example.test'),
  );
  const pending = await state();
  assert.equal(pending?.admission_age_policy, '13_plus');
  assert.deepEqual(pending.giveaway_opt_in_at, signupTime);
  assert.equal(pending.giveaway_opt_in_source, 'signup');
  assert.equal(pending.marketing_opt_in_pending, true);
  assert.equal(pending.marketing_opt_in_pending_version, 'v2');

  now = new Date(signupTime.getTime() + unverifiedExpiryHorizonMs + 1);
  assert.equal(await createUnverifiedExpiryJob(f.app, { clock }).run(10), 1);
  const expired = {
    ...pending,
    status: 'signed_in',
    email: null,
    email_normalised: null,
    email_domain: null,
    email_submitted_at: null,
    marketing_opt_in_pending: false,
    marketing_opt_in_pending_version: null,
    marketing_consent_at: null,
  };
  assert.deepEqual(await state(), expired);

  policy = '18_plus';
  const signedBackIn = await handler.signIn(session.steamId64);
  assert.deepEqual(
    await handler.post(
      {
        email: 'second@example.test',
        age_policy: '18_plus',
      },
      signedBackIn,
    ),
    accepted('s***@example.test'),
  );
  assert.deepEqual(await state(), {
    ...expired,
    status: 'pending',
    email: 'second@example.test',
    email_normalised: 'second@example.test',
    email_domain: 'example.test',
    email_submitted_at: now,
  });
});

test('after rollback, a fresh 18+ form leaves the pending consent of a row admitted at 13 unchanged, and its earlier 16+ opt-in is promoted as usual (D-084 Q2)', async () => {
  const f = await ageFixture('e11-8-06-pending-after-rollback');
  try {
    let policy: AgePolicy = '13_plus';
    const handler = route(f, () => policy);
    assert.deepEqual(
      await handler.post({
        email: 'with@example.test',
        age_policy: '13_plus',
        marketing_opt_in: 'v2',
      }),
      accepted('w***@example.test'),
    );
    assert.deepEqual(
      await handler.post({
        email: 'without@example.test',
        age_policy: '13_plus',
      }),
      accepted('w***@example.test'),
    );
    policy = '18_plus';
    const before = await counts(f.owner);
    for (const email of ['with@example.test', 'without@example.test']) {
      // A repeat from the current form keeps the address and pending choices.
      assert.deepEqual(
        await handler.post({ email, marketing_opt_in: 'v1' }),
        accepted('w***@example.test'),
        email,
      );
    }
    const after = await counts(f.owner);
    assert.equal(after?.subscribers, before?.subscribers);
    const withRow = await row(f.owner, 'with@example.test');
    const withoutRow = await row(f.owner, 'without@example.test');
    assert.equal(withRow?.marketing_opt_in_pending_version, 'v2');
    assert.equal(withoutRow?.marketing_opt_in_pending_version, null);
    assert.equal(withRow?.admission_age_policy, '13_plus');

    // A pending 18+ member keeps the choices from their initial submission.
    assert.deepEqual(
      await handler.post({ email: 'legacy@example.test' }),
      accepted('l***@example.test'),
    );
    const legacyBefore = await row(f.owner, 'legacy@example.test');
    assert.deepEqual(
      await handler.post({
        email: 'legacy@example.test',
        marketing_opt_in: 'v1',
      }),
      accepted('l***@example.test'),
    );
    assert.equal(
      (await row(f.owner, 'legacy@example.test'))
        ?.marketing_opt_in_pending_version,
      legacyBefore?.marketing_opt_in_pending_version,
    );
    assert.equal(
      (await row(f.owner, 'legacy@example.test'))?.giveaway_opt_in_source,
      legacyBefore?.giveaway_opt_in_source,
    );
    assert.equal(
      (await row(f.owner, 'legacy@example.test'))?.admission_age_policy,
      '18_plus',
    );

    // Verification promotes the preserved 16+ opt-in; the other row has none.
    const complete = createVerificationCompletionService(f.app, {
      clock: () => verifyTime,
    });
    for (const record of [withRow, withoutRow]) {
      const token = await insertToken(f.owner, record!.id);
      assert.equal((await complete(token)).outcome, 'verified');
    }
    assert.equal(
      (await row(f.owner, 'with@example.test'))?.marketing_consent_version,
      'v2',
    );
    assert.equal(
      (await row(f.owner, 'without@example.test'))?.marketing_consent_version,
      null,
    );
  } finally {
    await f.dispose();
  }
});

test('flag off: a form without the age field joins under the 18+ policy exactly as before', async () => {
  const f = await ageFixture('e11-8-06-signup-flag-off');
  try {
    // No age-policy dependency: the flag's fail-safe default.
    const handler = route(f);
    assert.deepEqual(
      await handler.post({
        email: 'plain@example.test',
        marketing_opt_in: 'v1',
      }),
      accepted('p***@example.test'),
    );
    const record = await row(f.owner, 'plain@example.test');
    assert.equal(record?.admission_age_policy, '18_plus');
    assert.equal(record?.giveaway_opt_in_source, null);
    assert.equal(record?.marketing_opt_in_pending_version, 'v1');
    assert.deepEqual(
      await handler.post({
        email: 'thirteen@example.test',
        age_policy: '13_plus',
      }),
      freshForm,
    );
  } finally {
    await f.dispose();
  }
});
