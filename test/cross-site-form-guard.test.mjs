import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { request } from 'node:http';
import test, { after, before } from 'node:test';

import campaign from '../config/campaign.json' with { type: 'json' };
import { securityCopy } from '../src/copy/security.ts';
import { productionResendSendingDomain } from '../src/server/config.ts';
import { startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';

// The middleware's cross-site form guard compares Origin with the request's
// scheme plus its own Host header (founder decision D-010, 2026-11-17). Each
// case posts a form to /api/signup with no Turnstile token: a request the guard
// lets through reaches the route and is rejected there with 400
// challenge_failed before any database or provider work; a request the guard
// stops never reaches the route and gets 403 with the cross-site copy.
const canonicalHost = campaign.site.canonicalHost;
let app;

before(async () => {
  await ensureAppBuild();
  app = await startAppServer({
    label: 'Cross-site form guard test',
    env: () => ({
      ADMIN_CREDENTIAL: 'cross-site-guard-admin-credential-32',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL:
        'postgresql://unused:unused@127.0.0.1:55432/unused-cross-site-guard',
      EMAIL_BASE_URL: 'http://localhost:4321',
      EMAIL_TOKEN_SECRET: 'cross-site-guard-email-token-secret-32-chars',
      HOST: '127.0.0.1',
      IP_PREFIX_PEPPER: 'cross-site-guard-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'cross-site-guard-referral-secret',
      RESEND_API_KEY: 'cross-site-guard-resend-key',
      RESEND_WEBHOOK_SECRET: 'whsec_bG9jYWwtb25seS1yZXNlbmQtd2ViaG9vay1rZXk=',
      BREVO_WEBHOOK_TOKEN: 'cross-site-guard-brevo-webhook-token',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: productionResendSendingDomain,
      TURNSTILE_SECRET_KEY: 'cross-site-guard-turnstile-secret',
    }),
  });
});

after(async () => {
  await app?.stop();
});

function postForm(headers, path = '/api/signup') {
  const body = new globalThis.URLSearchParams({
    email: 'guard@example.test',
  }).toString();
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port: app.port,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          ...headers,
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          text += chunk;
        });
        response.on('end', () =>
          resolve({ status: response.statusCode, text }),
        );
        response.on('error', reject);
      },
    );
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

function assertPassedGuard(response) {
  assert.equal(response.status, 400, response.text);
  assert.equal(JSON.parse(response.text).error.code, 'challenge_failed');
}

function assertBlocked(response) {
  assert.equal(response.status, 403, response.text);
  assert.equal(response.text, securityCopy.crossSiteForm);
}

test('a same-origin form post on 127.0.0.1:<port> passes the guard', async () => {
  assertPassedGuard(await postForm({ Origin: `http://127.0.0.1:${app.port}` }));
});

test('a form post from a foreign Origin gets 403', async () => {
  assertBlocked(await postForm({ Origin: 'https://attacker.example' }));
});

test('a same-host Origin with a different scheme gets 403', async () => {
  assertBlocked(await postForm({ Origin: `https://127.0.0.1:${app.port}` }));
});

test('behind Caddy, the canonical HTTPS Origin passes for the canonical Host over X-Forwarded-Proto https', async () => {
  assertPassedGuard(
    await postForm({
      Host: canonicalHost,
      'X-Forwarded-Proto': 'https',
      Origin: `https://${canonicalHost}`,
    }),
  );
});

test('behind Caddy, a foreign Origin gets 403 for the canonical Host', async () => {
  assertBlocked(
    await postForm({
      Host: canonicalHost,
      'X-Forwarded-Proto': 'https',
      Origin: 'https://attacker.example',
    }),
  );
});

// G8-1-B1 and B2: under no-referrer a native form sends a literal null Origin.
// The guard lets that through only as a same-origin top-level document
// navigation, and only to the three no-referrer native forms.
const nullOriginNavigation = {
  Origin: 'null',
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Dest': 'document',
};

for (const path of ['/partners/apply', '/dsr', '/giveaway/award']) {
  test(`a null-Origin post to ${path} gets 403 unless it is a same-origin document navigation`, async () => {
    for (const headers of [
      { Origin: 'null' },
      { ...nullOriginNavigation, 'Sec-Fetch-Site': 'cross-site' },
      { ...nullOriginNavigation, 'Sec-Fetch-Site': 'same-site' },
      { ...nullOriginNavigation, 'Sec-Fetch-Site': 'none' },
      { ...nullOriginNavigation, 'Sec-Fetch-Mode': 'cors' },
      { ...nullOriginNavigation, 'Sec-Fetch-Mode': 'no-cors' },
      { ...nullOriginNavigation, 'Sec-Fetch-Dest': 'iframe' },
      { ...nullOriginNavigation, 'Sec-Fetch-Dest': 'empty' },
    ]) {
      assertBlocked(await postForm(headers, path));
    }
    // The same headers with all three Fetch Metadata values reach the route.
    const passed = await postForm(nullOriginNavigation, path);
    assert.notEqual(passed.text, securityCopy.crossSiteForm, path);
  });
}

// Every other native-form POST route. /partners/dashboard keeps its own
// D-064 exception and is not one of them.
for (const path of ['/api/signup', '/verify', '/me', '/unsubscribe']) {
  test(`a null-Origin same-origin document navigation to ${path} gets 403`, async () => {
    assertBlocked(await postForm(nullOriginNavigation, path));
  });
}
