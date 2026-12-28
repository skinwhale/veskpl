import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { giveawaySocialCopy } from '../src/copy/giveaway.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { securityCopy } from '../src/copy/security.ts';
import { createMemberSessionService } from '../src/server/session/index.ts';
import { sourcePagePaths } from './helpers/page-inventory.mjs';
import { startAppServer } from './helpers/listen-port.mjs';
import {
  fixtureSessionSettings,
  fixtureSteamId,
  seedMemberSession,
} from './helpers/member-session-fixture.ts';
import { migratedDatabase } from './helpers/migrated-database.ts';

const steamEndpoint = 'https://steamcommunity.com/openid/login';
const name = '__Host-velskins_session';

function sessionCookie(response, { maxAge, cleared = false } = {}) {
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 1);
  const [pair, ...parts] = cookies[0].split(/;\s*/u);
  const attributes = Object.fromEntries(
    parts.map((part) => {
      const [key, value] = part.split('=');
      return [key.toLowerCase(), value ?? true];
    }),
  );
  const expiry = cleared
    ? { expires: 'Thu, 01 Jan 1970 00:00:00 GMT' }
    : { 'max-age': String(maxAge) };
  assert.deepEqual(attributes, {
    ...expiry,
    httponly: true,
    secure: true,
    samesite: 'Lax',
    path: '/',
  });
  const [cookieName, value] = pair.split('=');
  assert.equal(cookieName, name);
  if (cleared) assert.equal(value, 'deleted');
  else assert.equal(globalThis.Buffer.from(value, 'base64url').length, 32);
  return pair;
}

function csrfFrom(body) {
  const token = /name="csrf" value="([A-Za-z0-9_-]+)"/u.exec(body)?.[1];
  assert.ok(token);
  return token;
}

test(
  'all rendered pages leave cookies alone and only the three auth writes set the session cookie',
  { timeout: 180_000 },
  async (t) => {
    await ensureAppBuild();
    const fixture = await migratedDatabase('E4-01-cookie-privacy');
    t.after(fixture.dispose);
    // E5-14: member.dashboard defaults to off; this audit's /api/me routes
    // answer with it on.
    await fixture.flags().set('member.dashboard', true, 'e4-01-cookie-privacy');
    const app = await startAppServer({
      label: 'Session cookie audit',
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
        // E4-02 2026-12-24 item 118: the leave route builds its alert
        // transport before it answers a signed_in member.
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
    const { routes } = await sourcePagePaths();
    function request(path, { cookie, body, from = origin } = {}) {
      const headers = cookie ? { Cookie: cookie } : {};
      if (body !== undefined) headers.Origin = from;
      return globalThis.fetch(origin + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body,
        redirect: 'manual',
      });
    }

    async function renderAll(cookie, signedIn) {
      for (const path of routes) {
        const response = await request(path, { cookie });
        assert.deepEqual(response.headers.getSetCookie(), [], path);
        assert.match(
          response.headers.get('content-type'),
          /^text\/html\b/u,
          path,
        );
        const body = await response.text();
        if (path === '/me') {
          assert.equal(response.status, 200);
          assert.equal(
            response.headers.get('cache-control'),
            'private, no-store',
          );
          assert.ok(
            body.includes(
              signedIn ? securityCopy.signedIn : securityCopy.signedOut,
            ),
          );
          assert.equal(body.includes('/auth/sign-out'), signedIn);
          assert.equal(body.includes(fixtureSteamId), false);
          assert.equal(body.includes('challenges.cloudflare.com'), false);
        }
      }
    }

    await renderAll(undefined, false);
    const previous = await seedMemberSession(fixture.app);
    const refused = await request('/auth/steam/start', {
      cookie: previous.cookie,
      from: 'https://cross-site.example',
      body: new globalThis.URLSearchParams(),
    });
    assert.equal(refused.status, 403);
    assert.equal(await refused.text(), securityCopy.crossSiteForm);
    assert.deepEqual(refused.headers.getSetCookie(), []);
    assert.ok(
      await createMemberSessionService(
        fixture.app,
        fixtureSessionSettings,
      ).resolve(previous.token, false),
    );

    const start = await request('/auth/steam/start', {
      cookie: previous.cookie,
      body: new globalThis.URLSearchParams(),
    });
    assert.equal(start.status, 303);
    const preAuth = sessionCookie(start, { maxAge: 900 });
    assert.notEqual(preAuth, previous.cookie);
    const destination = new URL(start.headers.get('location'));
    assert.equal(destination.origin + destination.pathname, steamEndpoint);
    await renderAll(preAuth, false);

    const returned = new URL(destination.searchParams.get('openid.return_to'));
    assert.equal(returned.origin, origin);
    const id = `https://steamcommunity.com/openid/id/${fixtureSteamId}`;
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
    const forwarded = await request(returned.pathname + returned.search);
    assert.equal(forwarded.status, 303);
    assert.equal(forwarded.headers.get('location'), '/?join=error-failed');
    assert.deepEqual(forwarded.headers.getSetCookie(), []);
    const callback = await request(returned.pathname + returned.search, {
      cookie: preAuth,
    });
    assert.equal(callback.status, 303);
    // E4-02 2026-12-24 item 118: item 7 sends the new signed_in member to /.
    assert.equal(callback.headers.get('location'), '/');
    const signedIn = sessionCookie(callback, { maxAge: 30 * 86_400 });
    assert.notEqual(signedIn, preAuth);
    await renderAll(signedIn, true);

    const page = await request('/me', { cookie: signedIn });
    const csrf = csrfFrom(await page.text());
    // E4-02 2026-12-24 item 118: each route answers this signed_in member as
    // items 38 and 108 (leave, marketing) and E4-08 item 4 (giveaway) say.
    const expectedAnswers = {
      leave: [
        400,
        {
          code: 'invalid_input',
          message: memberStatusCopy.leave.needsVerifiedEmail,
        },
      ],
      marketing: [
        400,
        {
          code: 'invalid_input',
          message: memberStatusCopy.marketing.invalidInput,
        },
      ],
      giveaway: [
        503,
        {
          code: 'unavailable',
          message: giveawaySocialCopy.results.unavailable,
        },
      ],
    };
    for (const [route, [status, error]] of Object.entries(expectedAnswers)) {
      const rejected = await request(`/api/me/${route}`, {
        cookie: signedIn,
        body: new globalThis.URLSearchParams({ csrf }),
      });
      assert.equal(rejected.status, status, route);
      assert.deepEqual(await rejected.json(), { error }, route);
      assert.deepEqual(rejected.headers.getSetCookie(), []);
    }
    const missing = await request('/auth/sign-out', {
      body: new globalThis.URLSearchParams({ csrf }),
    });
    assert.equal(missing.status, 401);
    assert.deepEqual(await missing.json(), {
      error: {
        code: 'session_required',
        message: securityCopy.sessionRequired,
      },
    });
    const invalid = await request('/auth/sign-out', {
      cookie: signedIn,
      body: new globalThis.URLSearchParams(),
    });
    assert.equal(invalid.status, 403);
    assert.deepEqual(await invalid.json(), {
      error: { code: 'csrf_failed', message: securityCopy.csrfFailed },
    });
    const signedOut = await request('/auth/sign-out', {
      cookie: signedIn,
      body: new globalThis.URLSearchParams({ csrf }),
    });
    assert.equal(signedOut.status, 303);
    assert.equal(signedOut.headers.get('location'), '/me');
    sessionCookie(signedOut, { cleared: true });
    for (let index = 0; index < 7; index++) {
      const refused = await request('/auth/sign-out', {
        cookie: signedIn,
        body: new globalThis.URLSearchParams({ csrf }),
      });
      assert.equal(refused.status, 401);
      await refused.text();
    }
    const limited = await request('/auth/sign-out', {
      cookie: signedIn,
      body: new globalThis.URLSearchParams({ csrf }),
    });
    assert.equal(limited.status, 429);
    const retryAfter = Number(limited.headers.get('retry-after'));
    assert.ok(
      Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 900,
    );
    assert.deepEqual(await limited.json(), {
      error: { code: 'rate_limited', message: securityCopy.rateLimited },
    });
    assert.deepEqual(limited.headers.getSetCookie(), []);
    await renderAll(signedIn, false);
  },
);
