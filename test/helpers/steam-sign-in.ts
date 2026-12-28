import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import type { AstroCookies } from 'astro';

import type { DatabasePool } from '../../src/server/db/pool.ts';
import { createReferralService } from '../../src/server/referral/service.ts';
import {
  createSteamSignIn,
  type SteamReferralAttribution,
} from '../../src/server/steam/index.ts';
import {
  createSteamOpenIdProvider,
  type SteamId64,
} from '../../src/server/steam/openid.ts';
import { createSignupService } from '../../src/server/subscriber/signup.ts';
import { fixtureSessionSettings } from './member-session-fixture.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './steam-member-fixture.ts';

const origin = 'https://velskins.example';
const steam = 'https://steamcommunity.com/openid/login';
const ns = 'http://specs.openid.net/auth/2.0';

export function steamCookieJar(initial?: string) {
  let token = initial;
  return {
    jar: {
      get: () => (token === undefined ? undefined : { value: token }),
      set: (name: string, value: string) => {
        assert.equal(name, '__Host-velskins_session');
        token = value;
      },
      delete: () => {
        token = undefined;
      },
    } as unknown as AstroCookies,
    token: () => token,
  };
}

/** Steam's positive id_res for `steamId64`, on the return URL start issued. */
function assertion(target: URL, steamId64: string, nonceTime: number) {
  const url = new URL(target);
  const id = `https://steamcommunity.com/openid/id/${steamId64}`;
  const timestamp = new Date(nonceTime)
    .toISOString()
    .replace(/\.\d{3}Z$/u, 'Z');
  const values = {
    'openid.ns': ns,
    'openid.mode': 'id_res',
    'openid.op_endpoint': steam,
    'openid.claimed_id': id,
    'openid.identity': id,
    'openid.return_to': target.href,
    'openid.response_nonce': timestamp + randomBytes(20).toString('base64'),
    'openid.assoc_handle': '1234567890',
    'openid.signed':
      'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': Buffer.from('fixture-signature').toString('base64'),
  };
  for (const [key, value] of Object.entries(values))
    url.searchParams.set(key, value);
  return url;
}

let nextAddress = 1;
/** One client per sign-in, so the per-prefix rate limit never interferes. */
function clientAddress() {
  const n = nextAddress++;
  return `10.${(n >> 8) & 255}.${n & 255}.1`;
}

export interface SteamSignInFixtureOptions {
  readonly database: DatabasePool;
  readonly secret: string;
  readonly clock: () => Date;
  /** The freeze (E6-03); absent, the shipped settings'. */
  readonly freezeAt?: Date | null;
  /** `auth.steam` is on; every other key is answered here. */
  readonly isEnabled: (key: string) => Promise<boolean>;
  readonly attributeReferral?: SteamReferralAttribution;
}

/**
 * Drives the real `POST /auth/steam/start` and `GET /auth/steam/callback`
 * flow, with Steam's `check_authentication` answered positively.
 */
export function createSteamSignInFixture(options: SteamSignInFixtureOptions) {
  const provider = createSteamOpenIdProvider(origin, {
    clock: options.clock,
    fetch: async () => new Response(`ns:${ns}\nis_valid:true\n`),
  });
  const signIn = createSteamSignIn({
    database: options.database,
    flags: {
      isEnabled: async (key) =>
        key === 'auth.steam' ? true : options.isEnabled(key),
    },
    provider,
    referralSecret: options.secret,
    ipPrefixPepper: 'steam-sign-in-fixture-prefix-pepper',
    settings: fixtureSessionSettings,
    alerts: { send: async () => undefined },
    clock: options.clock,
    ...(options.freezeAt === undefined ? {} : { freezeAt: options.freezeAt }),
    ...(options.attributeReferral === undefined
      ? {}
      : { attributeReferral: options.attributeReferral }),
  });

  async function start(fields: Record<string, string> = {}) {
    const cookie = steamCookieJar();
    const url = new URL('/auth/steam/start', origin);
    const request = new Request(url, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: { Origin: origin },
    });
    const location = await signIn.start({
      request,
      url,
      cookies: cookie.jar,
      clientAddress: clientAddress(),
    });
    const started = new URL(location, origin);
    assert.equal(started.origin + started.pathname, steam, location);
    const returnTo = started.searchParams.get('openid.return_to');
    assert.ok(returnTo);
    return { cookie, target: new URL(returnTo) };
  }

  async function callback(
    started: Awaited<ReturnType<typeof start>>,
    steamId64: string,
  ) {
    const url = assertion(started.target, steamId64, options.clock().getTime());
    return signIn.callback({
      request: new Request(url),
      url,
      cookies: started.cookie.jar,
      clientAddress: clientAddress(),
    });
  }

  return {
    start,
    callback,
    /** Start with `fields`, then return from Steam as `steamId64`. */
    async signIn(steamId64: string, fields: Record<string, string> = {}) {
      return callback(await start(fields), steamId64);
    },
  };
}

let nextSteamId = 76561198000405000n;
/** A fresh 17-digit SteamID64, as text. */
export function freshSteamId64(): string {
  return String(nextSteamId++);
}

/** Gives a signed-in member an e-mail and verifies it, making a verified member. */
export async function verifySteamMember(
  database: DatabasePool,
  steamId64: string,
  now: Date,
  email = `member-${steamId64}@example.test`,
) {
  const delivered: { token?: string } = {};
  const result = await createSignupService(database, {
    clock: () => now,
    screenEmailDomain: async () => ({ flags: [] }),
    raiseFraudFlag: async () => undefined,
    sendVerificationMail: async ({ verificationUrl }) => {
      delivered.token =
        new URL(verificationUrl).searchParams.get('token') ?? undefined;
    },
  })({
    steamId64: steamId64 as SteamId64,
    email,
    verificationUrl: (value) => `https://velskins.test/verify?token=${value}`,
  });
  assert.equal(result.kind, 'created');
  assert.ok(delivered.token, 'the e-mail step must issue a verification link');
  await verifyFixtureMember(database, now, delivered.token);
}

/** A verified Steam member and the referral code verification gave it. */
export async function verifiedReferrer(database: DatabasePool, now: Date) {
  const member = await submitMemberEmail(database, now);
  await verifyFixtureMember(database, now, member.token);
  const code = await createReferralService(database).getReferralCode(member.id);
  assert.ok(code, 'a verified member has a referral code');
  return { id: member.id, steamId64: member.steamId64, code };
}
