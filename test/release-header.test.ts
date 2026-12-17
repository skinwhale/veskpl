import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { ConfigurationError, getRelease } from '../src/server/config.ts';
import {
  releaseHeaderName,
  withReleaseHeader,
} from '../src/server/release-header.ts';
import { startAppServer } from './helpers/listen-port.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const release = 'd9c87d12ad518eacbd6d7e1588911018fcde2e36';

test('VELSKINS_RELEASE is optional and must be a full lowercase commit SHA', () => {
  assert.equal(getRelease({}), null);
  assert.equal(getRelease({ VELSKINS_RELEASE: '' }), null);
  assert.equal(getRelease({ VELSKINS_RELEASE: release }), release);
  for (const value of [
    'd9c87d1',
    release.toUpperCase(),
    `${release}0`,
    'latest',
    `${release.slice(0, 39)}g`,
  ]) {
    assert.throws(
      () => getRelease({ VELSKINS_RELEASE: value }),
      (error) =>
        error instanceof ConfigurationError &&
        error.variableName === 'VELSKINS_RELEASE',
      value,
    );
  }
});

test('the release header is added to mutable and immutable responses alike', async () => {
  const page = withReleaseHeader(new Response('ok', { status: 200 }), release);
  assert.equal(page.headers.get(releaseHeaderName), release);
  assert.equal(page.status, 200);
  assert.equal(await page.text(), 'ok');

  const redirect = Response.redirect('https://valstara.com/', 302);
  assert.throws(() => redirect.headers.set('x-probe', '1'), TypeError);
  const named = withReleaseHeader(redirect, release);
  assert.equal(named.headers.get(releaseHeaderName), release);
  assert.equal(named.status, 302);
  assert.equal(named.headers.get('location'), 'https://valstara.com/');
});

test('without a release, responses are returned untouched', () => {
  const response = new Response('ok');
  assert.equal(withReleaseHeader(response, null), response);
  assert.equal(response.headers.has(releaseHeaderName), false);
});

test(
  'the built app names its release on server responses, including early middleware refusals',
  { timeout: 150_000 },
  async () => {
    await ensureAppBuild();
    const app = await startAppServer({
      label: 'Release-header',
      readyPath: '/privacy',
      cwd: root,
      entry: join(root, 'dist/server/entry.mjs'),
      env: (port) => ({
        ADMIN_CREDENTIAL: 'release-header-admin-credential-32-chars',
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        DATABASE_URL:
          'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres',
        EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
        EMAIL_TOKEN_SECRET: 'release-header-email-token-secret-32-chars',
        RESEND_WEBHOOK_SECRET: 'whsec_bG9jYWwtb25seS1yZXNlbmQtd2ViaG9vay1rZXk=',
        BREVO_WEBHOOK_TOKEN: 'release-header-brevo-webhook-token-32-chars',
        IP_PREFIX_PEPPER: 'release-header-prefix-pepper',
        REFERRAL_SIGNING_SECRET: 'release-header-referral-secret',
        RESEND_API_KEY: 'release-header-resend-key',
        RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
        RESEND_KEY_MODE: 'test',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        RESEND_SENDING_DOMAIN: 'send.valstara.com',
        TURNSTILE_SECRET_KEY: 'release-header-turnstile-secret',
        HOST: '127.0.0.1',
        VELSKINS_RELEASE: release,
      }),
    });
    const origin = `http://127.0.0.1:${app.port}`;
    try {
      // Reaches the signup route, which refuses the missing challenge.
      const route = await globalThis.fetch(`${origin}/api/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: origin,
        },
        body: new globalThis.URLSearchParams({ email: 'release@example.test' }),
      });
      await route.arrayBuffer();
      assert.ok(
        route.status >= 400 && route.status < 500,
        String(route.status),
      );
      assert.equal(route.headers.get(releaseHeaderName), release);

      // Refused by the middleware's same-origin check before any route runs.
      const refused = await globalThis.fetch(`${origin}/api/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://elsewhere.example',
        },
        body: 'email=release%40example.test',
      });
      await refused.arrayBuffer();
      assert.equal(refused.status, 403);
      assert.equal(refused.headers.get(releaseHeaderName), release);
    } finally {
      await app.stop();
    }
  },
);
