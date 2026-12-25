// GATE-2 run 1, finding G2-1-T1. docs/architecture/fallbacks.md, "Referral
// attribution silently stops": CI asserts `/r/{CODE}` → signed state → edge
// after OpenID. This drives the built app as a browser would: the partner
// short link, the rendered landing's signed capture, the Steam start form,
// Steam's answer and the callback, then reads the edge it wrote. A member's
// own link (`/?ref=`) takes the same path from the landing page on.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import { startAppServer } from './helpers/listen-port.mjs';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { freshSteamId64 } from './helpers/steam-sign-in.ts';
import { ageFixture } from './helpers/waitlist-age-fixture.ts';

const steamEndpoint = 'https://steamcommunity.com/openid/login';
const partnerCode = 'RENDEREDREF2';

/** The name and value of every input in the rendered Steam start form. */
function startForm(html) {
  const form =
    /<form action="\/auth\/steam\/start" method="post">([\s\S]*?)<\/form>/u.exec(
      html,
    )?.[1];
  assert.ok(form, 'the landing page renders the Steam start form');
  const fields = new globalThis.URLSearchParams();
  for (const [input] of form.matchAll(/<input\b[^>]*>/gu)) {
    const name = /\bname="([^"]*)"/u.exec(input)?.[1];
    if (name !== undefined)
      fields.append(name, /\bvalue="([^"]*)"/u.exec(input)?.[1] ?? '');
  }
  return fields;
}

test(
  'a partner short link and a member link each reach an edge through the rendered landing, Steam start and callback',
  { timeout: 180_000 },
  async (t) => {
    await ensureAppBuild();
    const fixture = await ageFixture('GATE-2-rendered-attribution');
    t.after(fixture.dispose);
    const now = new Date();
    const memberReferrer = await submitMemberEmail(fixture.app, now);
    await verifyFixtureMember(fixture.app, now, memberReferrer.token);
    const memberCode = (
      await fixture.owner.readOne({
        text: 'SELECT referral_code FROM subscriber WHERE id = $1',
        values: [memberReferrer.id],
      })
    )?.referral_code;
    assert.match(memberCode ?? '', /^[A-Z0-9]{12}$/u);
    const partnerReferrer = await submitMemberEmail(fixture.app, now);
    await verifyFixtureMember(fixture.app, now, partnerReferrer.token);
    const { partnerId } = await seedPartnerDashboard(
      {
        query: (text, values) =>
          text.startsWith('SELECT')
            ? fixture.owner.list({ text, values }, 1)
            : fixture.owner.execute({ text, values }),
      },
      partnerReferrer.id,
      randomBytes(32).toString('hex'),
      partnerCode,
    );
    // `referral.enabled` defaults off; `partners.enabled` defaults on.
    await fixture.owner.execute({
      text: `INSERT INTO campaign_flag (key, enabled, updated_by)
        VALUES ('referral.enabled', true, 'gate-2-rendered-attribution')`,
    });

    const app = await startAppServer({
      label: 'Rendered referral attribution',
      readyPath: '/privacy',
      nodeArguments: [
        '--import',
        'data:text/javascript,' +
          encodeURIComponent(`
        const fetchNetwork = globalThis.fetch;
        globalThis.fetch = (url, options) =>
          url === '${steamEndpoint}'
            ? Promise.resolve(new Response('ns:http://specs.openid.net/auth/2.0\\nis_valid:true\\n'))
            : fetchNetwork(url, options);
      `),
      ],
      env: (port) => ({
        ADMIN_CREDENTIAL: randomBytes(32).toString('hex'),
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        DATABASE_URL: fixture.databaseUrl,
        EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
        HOST: '127.0.0.1',
        IP_PREFIX_PEPPER: randomBytes(32).toString('hex'),
        NODE_ENV: 'test',
        P1_ALERT_WEBHOOK_TOKEN: 'local-only-alert-token',
        P1_ALERT_WEBHOOK_URL: 'http://127.0.0.1:9/local-only-alert-sink',
        REFERRAL_SIGNING_SECRET: randomBytes(32).toString('hex'),
        RESEND_API_KEY: 'fixture-key',
        RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
        RESEND_KEY_MODE: 'test',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
      }),
    });
    t.after(app.stop);
    const origin = `http://127.0.0.1:${app.port}`;
    const request = (path, { cookie, body } = {}) =>
      globalThis.fetch(origin + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          ...(cookie === undefined ? {} : { Cookie: cookie }),
          ...(body === undefined ? {} : { Origin: origin }),
        },
        body,
        redirect: 'manual',
      });

    /** Land on `path`, press "Sign in with Steam", and return from Steam. */
    async function signInFrom(path, steamId64) {
      const landing = await request(path);
      assert.equal(landing.status, 200, path);
      const fields = startForm(await landing.text());
      const start = await request('/auth/steam/start', { body: fields });
      assert.equal(start.status, 303);
      const cookie = start.headers.getSetCookie()[0]?.split(';')[0];
      assert.ok(cookie);
      const steam = new URL(start.headers.get('location'));
      assert.equal(steam.origin + steam.pathname, steamEndpoint);
      const returned = new URL(steam.searchParams.get('openid.return_to'));
      const id = `https://steamcommunity.com/openid/id/${steamId64}`;
      const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z');
      for (const [key, value] of Object.entries({
        ns: 'http://specs.openid.net/auth/2.0',
        mode: 'id_res',
        op_endpoint: steamEndpoint,
        claimed_id: id,
        identity: id,
        return_to: returned.href,
        response_nonce: timestamp + randomBytes(20).toString('base64'),
        assoc_handle: '1234567890',
        signed:
          'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
        sig: globalThis.Buffer.from('fixture-signature').toString('base64'),
      }))
        returned.searchParams.set(`openid.${key}`, value);
      const callback = await request(returned.pathname + returned.search, {
        cookie,
      });
      assert.equal(callback.status, 303);
      assert.equal(callback.headers.get('location'), '/');
      return fields;
    }
    const edgeOf = (steamId64) =>
      fixture.owner.readOne({
        text: `SELECT e.referrer_id::text, e.partner_id::text, e.state,
            e.attribution_method
          FROM referral_edge e JOIN subscriber s ON s.id = e.referred_id
          WHERE s.steam_id64 = $1`,
        values: [steamId64],
      });

    const short = await request(`/r/${partnerCode.toLowerCase()}`);
    assert.equal(short.status, 302);
    const shortLanding = short.headers.get('location');
    assert.equal(shortLanding, `/?ref=${partnerCode}`);
    const partnerFriend = freshSteamId64();
    const partnerFields = await signInFrom(shortLanding, partnerFriend);
    assert.match(
      partnerFields.get('referral_capture') ?? '',
      /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u,
      'the landing signs the capture the short link carries',
    );
    assert.deepEqual(await edgeOf(partnerFriend), {
      referrer_id: partnerReferrer.id,
      partner_id: partnerId,
      state: 'attributed',
      attribution_method: 'link',
    });

    const memberFriend = freshSteamId64();
    await signInFrom(`/?ref=${memberCode}`, memberFriend);
    assert.deepEqual(await edgeOf(memberFriend), {
      referrer_id: memberReferrer.id,
      partner_id: null,
      state: 'attributed',
      attribution_method: 'link',
    });

    // Control: the same round trip from an unknown short code lands on `/`
    // and writes no edge, so the edges above came from the capture.
    const unknown = await request('/r/NOSUCHCODE2');
    assert.equal(unknown.headers.get('location'), '/');
    const unattributed = freshSteamId64();
    await signInFrom('/', unattributed);
    assert.equal(await edgeOf(unattributed), null);
  },
);
