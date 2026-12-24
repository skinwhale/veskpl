import assert from 'node:assert/strict';
import test from 'node:test';

import { signupCopy } from '../src/copy/join.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { productionResendSendingDomain } from '../src/server/config.ts';
import { createCampaignFlagRepository } from '../src/server/db/campaign-flags.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { createTransactionalTemplateData } from '../src/server/email/transactional-template-data.ts';
import { createTransactionalRenderers } from '../src/server/email/transactional-templates.ts';
import {
  createReferralCaptureService,
  referralCaptureTtlMs,
} from '../src/server/referral/capture.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { startAppServer } from './helpers/listen-port.mjs';
import { createPartnerFixture } from './helpers/partner-review-fixture.ts';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';

const clock = () => new Date('2090-11-23T10:00:00Z');
const referralSecret = 'typed-referral-test-secret';
const actor = 'founder:typed-referral-test';

test('retired referral fields on the e-mail step leave attribution unchanged', async (t) => {
  const fixture = await createPartnerFixture('typed-referral-signup');
  const resources: { app?: Awaited<ReturnType<typeof startAppServer>> } = {};
  t.after(async () => {
    try {
      await resources.app?.stop();
    } finally {
      await fixture.dispose();
    }
  });
  const flags = createCampaignFlagRepository(fixture.app);
  await flags.set('partners.enabled', true, actor);
  const capture = createReferralCaptureService(referralSecret, { clock });
  const signed = (ref: string) =>
    capture.signRef({ ref, utm: { medium: 'social' } });
  const expired = createReferralCaptureService(referralSecret, {
    clock: () => new Date(clock().getTime() - referralCaptureTtlMs - 1),
  }).signRef({ ref: 'MAYASK', utm: null });
  const tampered = signed('MAYASK').replace(/\..+$/u, '.broken');
  const verificationUrls = new Map<string, string>();
  const signup = createSignupService(fixture.app, {
    clock,
    screenEmailDomain: async () => ({ flags: [] }),
    raiseFraudFlag: async () => undefined,
    sendVerificationMail: async ({ businessKey, verificationUrl }) => {
      const subscriberId = businessKey.split(':')[1];
      assert.ok(subscriberId);
      verificationUrls.set(subscriberId, verificationUrl);
    },
  });
  const sessions = new Map<
    string,
    Awaited<ReturnType<typeof seedSteamSession>>
  >();
  const subscribers = createSubscriberRepository(fixture.app);
  const route = createSignupRoute({
    resolveSession: async (cookies) =>
      sessions.get(cookies.get('__Host-velskins_session')?.value ?? '') ?? null,
    findMember: subscribers.findSteamMember,
    isSignupEnabled: async () => true,
    verifyTurnstile: async () => 'verified',
    consumeIpRateLimit: async () => 'ok',
    signup,
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'typed-referral-test-prefix',
    clock,
    monotonicClock: () => 500,
    sleep: async () => undefined,
  });

  async function submitResponse(label: string, fields: Record<string, string>) {
    let session = sessions.get(label);
    if (session === undefined) {
      const member = await seedSteamMember(fixture.app, clock());
      session = await seedSteamSession(fixture.app, member.steam_id64, clock);
      sessions.set(label, session);
      sessions.set(session.token, session);
    }
    const request = new Request('https://velskins.test/api/signup', {
      method: 'POST',
      body: new URLSearchParams({
        email: `${label}@example.test`,
        turnstile_token: 'verified-in-the-test',
        csrf: session.csrf,
        ...fields,
      }),
    });
    return route({
      request,
      cookies: session.cookies,
      clientAddress: '203.0.113.42',
    } as never);
  }

  async function submit(label: string, fields: Record<string, string>) {
    const response = await submitResponse(label, fields);
    assert.equal(response.status, 200, label);
    assert.equal(response.headers.get('set-cookie'), null, label);
    return response.json();
  }

  async function state(label: string) {
    const subscriber = await fixture.owner.readOne<{
      id: string;
      status: string;
      referred_by_id: string | null;
      signup_had_ref: boolean;
      utm: { medium: string } | null;
    }>({
      text: 'SELECT id, status, referred_by_id, signup_had_ref, utm FROM subscriber WHERE email_normalised = $1',
      values: [`${label}@example.test`],
    });
    assert.ok(subscriber, label);
    const edge = await fixture.owner.readOne<{
      state: string;
      referrer_id: string;
      attribution_method: string;
      partner_id: string | null;
    }>({
      text: `SELECT state, referrer_id, attribution_method, partner_id
             FROM referral_edge WHERE referred_id = $1`,
      values: [subscriber.id],
    });
    return { subscriber, edge };
  }

  const normal = (maskedEmail: string) => ({
    status: 'pending',
    message: signupCopy.pending,
    maskedEmail,
  });
  const signedPartner = signed('MAYASK');
  for (const [label, fields] of [
    [
      'typed-partner',
      { referral_capture: signed('MEMBER'), referral_code: ' mayask ' },
    ],
    [
      'typed-member',
      { referral_capture: signedPartner, referral_code: 'MEMBER' },
    ],
    ['unknown', { referral_capture: signedPartner, referral_code: 'UNKNOWN' }],
    ['inactive', { referral_capture: signedPartner, referral_code: 'PARKED' }],
    [
      'malformed',
      { referral_capture: signedPartner, referral_code: 'BAD\u0000CODE' },
    ],
    ['expired', { referral_capture: expired, referral_code: 'MAYASK' }],
    ['tampered', { referral_capture: tampered, referral_code: 'MAYASK' }],
    ['missing', { referral_code: 'MAYASK' }],
    ['cleared', { referral_capture: signedPartner, referral_code: '' }],
    ['untouched', { referral_capture: signedPartner, referral_code: 'MAYASK' }],
    ['standalone', { referral_code: 'MAYASK' }],
  ] as const) {
    assert.deepEqual(
      await submit(label, { referral_prefill: 'MAYASK', ...fields }),
      normal(`${label[0]}***@example.test`),
    );
    const { subscriber, edge } = await state(label);
    assert.equal(subscriber.status, 'pending');
    assert.equal(subscriber.referred_by_id, null);
    assert.equal(subscriber.signup_had_ref, false);
    assert.equal(subscriber.utm, null);
    assert.equal(edge, null);
    assert.ok(verificationUrls.has(subscriber.id), label);
  }

  const friend = await state('typed-partner');
  assert.deepEqual(
    await Promise.all([
      submit('typed-partner', { referral_code: 'MEMBER' }),
      submit('typed-partner', { referral_code: 'MAYASK' }),
    ]),
    [normal('t***@example.test'), normal('t***@example.test')],
  );
  assert.deepEqual(await state('typed-partner'), friend);
  assert.deepEqual(
    await fixture.owner.readOne({
      text: `SELECT (SELECT count(*)::int FROM referral_edge WHERE referred_id = $1) AS edges,
      (SELECT count(*)::int FROM email_send WHERE subscriber_id = $1 AND template = 'verification_test') AS emails`,
      values: [friend.subscriber.id],
    }),
    { edges: 0, emails: 1 },
  );

  await flags.set('referral.enabled', false, actor);
  assert.deepEqual(
    await submit('disabled', {
      referral_capture: signedPartner,
      referral_code: 'MAYASK',
    }),
    normal('d***@example.test'),
  );
  assert.equal((await state('disabled')).edge, null);
  await flags.set('referral.enabled', true, actor);

  await ensureAppBuild();
  const startVerification = () =>
    startAppServer({
      label: 'Partner referral verification',
      readyPath: '/verify',
      env: () => ({
        DATABASE_URL: fixture.appDatabaseUrl,
        HOST: '127.0.0.1',
        REFERRAL_SIGNING_SECRET: referralSecret,
        IP_PREFIX_PEPPER: 'typed-referral-test-prefix',
        ADMIN_CREDENTIAL: 'typed-referral-admin-credential-32',
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        RESEND_API_KEY: 'typed-referral-test-resend-key',
        RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
        RESEND_KEY_MODE: 'test',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        RESEND_SENDING_DOMAIN: productionResendSendingDomain,
        TURNSTILE_SECRET_KEY: 'typed-referral-test-turnstile-key',
      }),
    });
  resources.app = await startVerification();
  async function verify(id: string) {
    const verificationUrl = verificationUrls.get(id);
    assert.ok(verificationUrl);
    const url = new URL(verificationUrl);
    const token = url.searchParams.get('token');
    assert.ok(token);
    assert.ok(resources.app);
    const origin = `http://127.0.0.1:${resources.app.port}`;
    const response = await fetch(`${origin}/verify`, {
      method: 'POST',
      headers: { Origin: origin },
      body: new URLSearchParams({ token }),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const html = await response.text();
    return html;
  }

  async function welcome(id: string) {
    const row = await fixture.owner.readOne<{
      payload: Record<string, unknown>;
      email: string;
    }>({
      text: `SELECT payload, email FROM email_send JOIN subscriber ON subscriber.id = subscriber_id
        WHERE business_key = $1 AND template = 'welcome'`,
      values: [`welcome:${id}`],
    });
    assert.ok(row);
    const template = createTransactionalRenderers({
      baseUrl: 'https://velskins.com',
      sendingDomain: productionResendSendingDomain,
      data: createTransactionalTemplateData(fixture.app),
    }).get('welcome');
    assert.ok(template);
    const rendered = await template.render({
      email: row.email,
      payload: row.payload,
      token: async () => 'test-status-token',
      unsubscribePageUrl: 'https://velskins.com/unsubscribe?token=test',
    });
    assert.ok(rendered.html);
    return { ...rendered, html: rendered.html };
  }

  const friendId = friend.subscriber.id;
  await verify(friendId);
  await verify(friendId);
  assert.equal((await state('typed-partner')).edge, null);
  await welcome(friendId);

  for (const id of [
    (await state('typed-member')).subscriber.id,
    (await state('unknown')).subscriber.id,
    (await state('inactive')).subscriber.id,
  ]) {
    await verify(id);
    const other = await welcome(id);
    assert.doesNotMatch(other.text, /You joined through|off your first order/u);
    assert.doesNotMatch(other.html, /You joined through|off your first order/u);
  }
  assert.deepEqual(
    await submit('typed-partner', {
      referral_capture: signed('MAYASK'),
      referral_prefill: 'MAYASK',
      referral_code: 'UNKNOWN',
    }),
    { status: 'pending', message: signupCopy.pending },
    'the verified member gets the ordinary accepted answer',
  );
});
