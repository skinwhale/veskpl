import assert from 'node:assert/strict';
import test from 'node:test';

import { signupCopy } from '../src/copy/join.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import {
  createUnverifiedExpiryJob,
  unverifiedExpiryHorizonMs,
} from '../src/server/subscriber/expiry.ts';

import {
  migratedDatabase,
  type MigratedDatabase,
} from './helpers/migrated-database.ts';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';

// E2-05 (PL-OQ-13): the site asks no age question. The signup route accepts a
// submission with no age field and refuses one that sends an age field or the
// copied giveaway box, before any signup effect; the copied 16+ marketing
// version is no longer accepted. Expiry still clears the address and the
// pending marketing consent (founder decision 2026-12-29, P-016).

const signupTime = new Date('2026-10-05T09:00:00.000Z');

function route(f: MigratedDatabase, clock = () => signupTime) {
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
    verifyTurnstile: async () => 'verified',
    consumeIpRateLimit: async () => 'ok',
    signup,
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'e2-05-pepper',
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
  async function post(
    fields: Record<string, string>,
    session: Awaited<ReturnType<typeof signIn>>,
  ) {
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

async function member(owner: DatabasePool, steamId64: string) {
  return owner.readOne<{
    status: string;
    email: string | null;
    marketing_opt_in_pending: boolean;
    marketing_opt_in_pending_version: string | null;
  }>({
    text: `SELECT status, email, marketing_opt_in_pending,
                  marketing_opt_in_pending_version
           FROM subscriber WHERE steam_id64 = $1`,
    values: [steamId64],
  });
}

async function counts(owner: DatabasePool) {
  return owner.readOne<{ sends: string; buckets: string }>({
    text: `SELECT (SELECT count(*) FROM email_send)::text AS sends,
                  (SELECT count(*) FROM rate_limit_bucket
                   WHERE key LIKE 'signup:verify:%')::text AS buckets`,
  });
}

const accepted = (maskedEmail: string) => ({
  status: 200,
  body: { status: 'pending', message: signupCopy.pending, maskedEmail },
});
const invalidInput = {
  status: 400,
  body: { error: { code: 'invalid_input', message: signupCopy.invalidInput } },
};

test('signup accepts a submission with no age field and refuses one that sends it', async (t) => {
  const f = await migratedDatabase('e2-05-signup-age-fields');
  t.after(f.dispose);
  const handler = route(f);

  const plain = await handler.signIn();
  assert.deepEqual(
    await handler.post(
      { email: 'plain@example.test', marketing_opt_in: 'v4' },
      plain,
    ),
    accepted('p***@example.test'),
  );
  assert.deepEqual(await member(f.owner, plain.steamId64), {
    status: 'pending',
    email: 'plain@example.test',
    marketing_opt_in_pending: true,
    marketing_opt_in_pending_version: 'v4',
  });
  const before = await counts(f.owner);

  const ageSubmissions: readonly Record<string, string>[] = [
    { age_policy: '18_plus' },
    { age_policy: '13_plus' },
    { age_policy: '' },
    { giveaway_opt_in: 'yes' },
    { age_policy: '13_plus', giveaway_opt_in: 'yes' },
  ];
  const pending = await member(f.owner, plain.steamId64);
  for (const fields of ageSubmissions) {
    assert.deepEqual(
      await handler.post({ email: 'aged@example.test', ...fields }, plain),
      invalidInput,
      JSON.stringify(fields),
    );
  }
  assert.deepEqual(await member(f.owner, plain.steamId64), pending);

  for (const fields of [
    ...ageSubmissions,
    // The copied 16+ marketing wording is no longer offered or accepted.
    { marketing_opt_in: 'v2' },
  ]) {
    const session = await handler.signIn();
    assert.deepEqual(
      await handler.post({ email: 'aged@example.test', ...fields }, session),
      invalidInput,
      JSON.stringify(fields),
    );
    assert.deepEqual(
      await member(f.owner, session.steamId64),
      {
        status: 'signed_in',
        email: null,
        marketing_opt_in_pending: false,
        marketing_opt_in_pending_version: null,
      },
      JSON.stringify(fields),
    );
  }
  assert.deepEqual(await counts(f.owner), before);
});

test('expiry clears the address and pending marketing consent, and the next address starts afresh', async (t) => {
  const f = await migratedDatabase('e2-05-expiry');
  t.after(f.dispose);
  let now = signupTime;
  const clock = () => now;
  const handler = route(f, clock);
  const session = await handler.signIn();
  const state = () =>
    f.owner.readOne({
      text: `SELECT status,email,email_normalised,email_domain,email_submitted_at,
      marketing_opt_in_pending,marketing_opt_in_pending_version,marketing_consent_at
      FROM subscriber WHERE steam_id64=$1`,
      values: [session.steamId64],
    });
  const initial = await state();
  assert.equal(initial?.status, 'signed_in');
  assert.deepEqual(
    await handler.post(
      {
        email: 'first@example.test',
        marketing_opt_in: 'v4',
      },
      session,
    ),
    accepted('f***@example.test'),
  );
  const pending = await state();
  assert.equal(pending?.marketing_opt_in_pending, true);
  assert.equal(pending.marketing_opt_in_pending_version, 'v4');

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

  const signedBackIn = await handler.signIn(session.steamId64);
  assert.deepEqual(
    await handler.post(
      {
        email: 'second@example.test',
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
