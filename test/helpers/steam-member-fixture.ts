import assert from 'node:assert/strict';
import type {
  DatabaseConnection,
  DatabasePool,
} from '../../src/server/db/pool.ts';
import {
  createSubscriberRepository,
  type SteamMember,
} from '../../src/server/db/subscriber.ts';
import { createMemberSessionService } from '../../src/server/session/index.ts';
import { getCampaignSettings } from '../../src/server/settings/index.ts';
import type { SteamId64 } from '../../src/server/steam/openid.ts';
import type { SignupInput } from '../../src/server/subscriber/signup.ts';
import { createSignupService } from '../../src/server/subscriber/signup.ts';
import { createVerificationCompletionService } from '../../src/server/verification/complete.ts';

export async function submitMemberEmail(
  database: DatabasePool,
  now: Date,
  fields: Partial<
    Pick<
      SignupInput,
      'email' | 'agePolicy' | 'giveawayOptIn' | 'marketingOptInVersion'
    >
  > = {},
  capture: Parameters<typeof seedSteamMember>[2] = null,
) {
  const member = await seedSteamMember(database, now, capture);
  const email = fields.email ?? `${member.id}@example.test`;
  const delivered: { token?: string } = {};
  const signUp = createSignupService(database, {
    clock: () => now,
    screenEmailDomain: async () => ({ flags: [] }),
    raiseFraudFlag: async () => undefined,
    sendVerificationMail: async ({ verificationUrl }) => {
      delivered.token =
        new URL(verificationUrl).searchParams.get('token') ?? undefined;
    },
  });
  const result = await signUp({
    ...fields,
    steamId64: member.steam_id64,
    email,
    verificationUrl: (value) => `https://velskins.test/verify?token=${value}`,
  });
  assert.equal(result.kind, 'created');
  const { token } = delivered;
  assert.ok(token, 'the e-mail step must issue a verification link');
  return { id: member.id, steamId64: member.steam_id64, email, token };
}

export async function verifyFixtureMember(
  database: DatabasePool,
  now: Date,
  token: string,
) {
  const complete = createVerificationCompletionService(database, {
    clock: () => now,
    // These fixtures start with an empty dispatch queue.
    emailProducers: {
      welcome: async () => false,
      receipt: async () => false,
    },
  });
  assert.equal((await complete(token)).outcome, 'verified');
}

export const signupFixtureSteamId = '76561198000402002' as SteamId64;

export const signedInMember: SteamMember = {
  id: '9adfc50d-7d5f-4ce2-a986-2c31021cb402',
  steam_id64: signupFixtureSteamId,
  status: 'signed_in',
  email: null,
  email_normalised: null,
  email_submitted_at: null,
  verified_at: null,
  admission_age_policy: null,
  utm: null,
  signup_had_ref: false,
};

export const signupFixtureSession = {
  id: '3e947ffb-cf8b-4120-9fa9-3e647867a402',
  steamId64: signupFixtureSteamId,
  csrf: Buffer.alloc(32, 1).toString('base64url'),
};

let nextSteamId = 76561198000403000n;

export async function seedSteamMember(
  database: DatabaseConnection,
  now: Date,
  capture: Parameters<
    ReturnType<typeof createSubscriberRepository>['createSteamMember']
  >[1] = null,
): Promise<SteamMember> {
  const steamId64 = String(nextSteamId++) as SteamId64;
  const subscribers = createSubscriberRepository(database);
  await subscribers.createSteamMember(steamId64, capture, now);
  const member = await subscribers.findSteamMember(steamId64);
  if (member === null)
    throw new Error('Could not create the Steam test member.');
  return member;
}

export async function seedSteamSession(
  database: DatabaseConnection,
  steamId64: string,
  clock?: () => Date,
) {
  const sessions = createMemberSessionService(
    database,
    getCampaignSettings().session,
    clock,
  );
  const { token } = await sessions.create(steamId64 as SteamId64);
  const session = await sessions.resolve(token, false);
  if (session === null)
    throw new Error('Could not resolve the Steam test session.');
  return {
    ...session,
    token,
    cookie: `__Host-velskins_session=${token}`,
    cookies: { get: () => ({ name: '__Host-velskins_session', value: token }) },
  };
}
