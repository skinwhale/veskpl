import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request as proxyRequest } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { testPool } from './helpers/pg-pool.ts';

import {
  giveaway1Copy,
  giveawayEntryStepCopy,
  giveawaySocialCopy,
} from '../src/copy/giveaway.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import {
  STEAM_API_KEY_WARNING,
  VERIFY_EXACT_URL,
} from '../src/copy/security.ts';
import { createPool } from '../src/server/db/pool.ts';
import { flagCacheTtlMilliseconds } from '../src/server/flags/service.ts';
import {
  memberPageQuery,
  memberPageState,
} from '../src/server/referral/status-presentation.ts';
import { meAnswer } from '../src/server/subscriber/me-answer.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort, reserveListenPort } from './helpers/listen-port.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import { enterWithSampleCountry } from './helpers/giveaway-entry-country.ts';
import { seedSteamSession } from './helpers/steam-member-fixture.ts';
import { startRenderedSiteServer } from './helpers/rendered-site.mjs';

// E5-14: the member page /me and the native answers of its two writes
// (founder decisions 1 to 6 of 2026-12-26).

const html = { Accept: 'text/html,application/xhtml+xml' };

const execFileAsync = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';

// The browser runs in the pinned Playwright image, as in the other rendered
// suites: CI installs no browser on the runner.
async function startContainerBrowser() {
  await removeOrphanedContainers();
  const name = `velskins-member-page-playwright-${process.pid}`;
  const server = spawn(
    'docker',
    [
      'run',
      ...containerOwnerArguments(),
      '--rm',
      '--name',
      name,
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      `${projectRoot}:/work:ro`,
      '--workdir',
      '/work',
      playwrightImage,
      '/work/node_modules/.bin/playwright',
      'run-server',
      '--host',
      '0.0.0.0',
      '--port',
      '3000',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  let spawnError;
  server.stdout.setEncoding('utf8');
  server.stderr.setEncoding('utf8');
  server.stdout.on('data', (chunk) => (output += chunk));
  server.stderr.on('data', (chunk) => (output += chunk));
  server.once('error', (error) => (spawnError = error));
  const stop = async () => {
    if (spawnError === undefined)
      await execFileAsync('docker', ['rm', '--force', name]).catch((error) => {
        if (!String(error.stderr).includes('No such container')) throw error;
      });
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      await exited;
    }
  };
  try {
    for (let attempt = 0; attempt < 720; attempt += 1) {
      if (output.includes('Listening on')) {
        const port = await publishedPort(name, 3000);
        return {
          browser: await connectBrowser(`ws://127.0.0.1:${port}/`),
          stop,
        };
      }
      if (spawnError !== undefined)
        throw new Error(
          `Could not start the containerized Playwright server: ${spawnError.message}`,
          { cause: spawnError },
        );
      if (server.exitCode !== null)
        throw new Error(
          `Containerized Playwright server exited before startup.\n${output}`,
        );
      await delay(250);
    }
    throw new Error(
      `Containerized Playwright server did not start within three minutes.\n${output}`,
    );
  } catch (error) {
    await stop();
    throw error;
  }
}

test('E5-14 the native answer maps each outcome to its closed /me location and keeps JSON as it is', async () => {
  const json = (status, headers = {}) =>
    new globalThis.Response(JSON.stringify({ status: 'x' }), {
      status,
      headers,
    });
  const native = new globalThis.Request('http://me.test/api/me/marketing', {
    method: 'POST',
    headers: html,
  });
  const expectations = [
    ['marketing', undefined, '/me?marketing=saved'],
    ['marketing', 'invalid_input', '/me?marketing=error'],
    ['marketing', 'csrf_failed', '/me?marketing=error'],
    ['marketing', 'unavailable', '/me?marketing=error'],
    ['marketing', 'internal', '/me?marketing=error'],
    ['marketing', 'rate_limited', '/me?marketing=error'],
    ['marketing', 'session_required', '/me'],
    ['leave', undefined, '/me'],
    ['leave', 'invalid_input', '/me?leave=error'],
    ['leave', 'csrf_failed', '/me?leave=error'],
    ['leave', 'unavailable', '/me?leave=error'],
    ['leave', 'rate_limited', '/me?leave=error'],
    ['leave', 'session_required', '/me'],
  ];
  for (const [action, code, location] of expectations) {
    const answer = meAnswer(action, native, json(200), code);
    assert.equal(answer.status, 303, `${action} ${code}`);
    assert.equal(answer.headers.get('Location'), location, `${action} ${code}`);
    assert.equal(answer.headers.get('Cache-Control'), 'no-store');
    assert.equal(await answer.text(), '');
  }
  const limited = meAnswer(
    'leave',
    native,
    json(429, { 'Retry-After': '900' }),
    'rate_limited',
  );
  assert.equal(limited.headers.get('Retry-After'), '900');
  assert.equal(
    meAnswer(
      'leave',
      native,
      json(503, { 'Retry-After': '900' }),
      'unavailable',
    ).headers.get('Retry-After'),
    null,
  );
  const original = json(400);
  const fetchRequest = new globalThis.Request('http://me.test/api/me/leave', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  assert.equal(
    meAnswer('leave', fetchRequest, original, 'invalid_input'),
    original,
  );
});

test('E5-14 /me reads only its four exact query values, and its state follows the session member', () => {
  const read = (search) =>
    memberPageQuery(new globalThis.URLSearchParams(search));
  assert.deepEqual(read('marketing=saved'), {
    marketing: 'saved',
    leave: null,
  });
  assert.deepEqual(read('marketing=error&leave=confirm'), {
    marketing: 'error',
    leave: 'confirm',
  });
  assert.deepEqual(read('leave=error'), { marketing: null, leave: 'error' });
  for (const ignored of [
    '',
    'marketing=Saved',
    'marketing=on',
    'leave=yes',
    'leave=confirm%20',
    'status=verified',
    't=token',
  ])
    assert.deepEqual(read(ignored), { marketing: null, leave: null }, ignored);

  const state = (signedIn, dashboardEnabled, member) =>
    memberPageState({ signedIn, dashboardEnabled, member });
  assert.equal(state(false, true, null), 'signed-out');
  assert.equal(state(false, false, null), 'signed-out');
  assert.equal(
    state(true, false, { status: 'verified', verified: true }),
    'unavailable',
  );
  assert.equal(state(true, true, null), 'signed-in-no-email');
  assert.equal(
    state(true, true, { status: 'signed_in', verified: false }),
    'signed-in-no-email',
  );
  assert.equal(
    state(true, true, { status: 'expired', verified: false }),
    'signed-in-no-email',
  );
  assert.equal(
    state(true, true, { status: 'pending', verified: false }),
    'email-pending',
  );
  assert.equal(
    state(true, true, { status: 'verified', verified: true }),
    'verified',
  );
  // A verified status without the verification facts is not a verified member.
  assert.equal(
    state(true, true, { status: 'verified', verified: false }),
    'signed-in-no-email',
  );
  assert.equal(
    state(true, true, { status: 'unsubscribed', verified: false }),
    'left',
  );
  assert.equal(
    state(true, true, { status: 'disqualified', verified: false }),
    'disqualified',
  );
});

const steam = {
  alpha: '76561198000514001',
  bravo: '76561198000514002',
  pending: '76561198000514003',
  signedIn: '76561198000514004',
  left: '76561198000514005',
  disqualified: '76561198000514006',
};

async function seedMembers(owner) {
  const ids = Object.fromEntries(
    Object.keys(steam).map((key) => [key, randomUUID()]),
  );
  const verifiedAt = new Date('2026-12-20T10:00:00Z');
  const verified = (key, email, code, marketing) =>
    owner.query(
      `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain,
        verified_at, referral_code, marketing_consent_at, marketing_consent_version, marketing_consent_source)
      VALUES ($1, $2, 'verified', $3, $3, 'example.test', $4, $5, $6, $7, $8)`,
      [
        ids[key],
        steam[key],
        email,
        verifiedAt,
        code,
        marketing ? verifiedAt : null,
        marketing ? 'v1' : null,
        marketing ? 'member_status' : null,
      ],
    );
  await verified('alpha', 'alpha-member@example.test', 'ALPHA2345678', false);
  await verified('bravo', 'bravo-member@example.test', 'BRAVX2345678', true);
  // Bravo has two completed referrals; Alpha has none.
  for (const index of [1, 2]) {
    const friend = randomUUID();
    await owner.query(
      `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain, verified_at)
      VALUES ($1, $2, 'verified', $3, $3, 'example.test', $4)`,
      [
        friend,
        `7656119800051410${index}`,
        `friend-${index}@example.test`,
        verifiedAt,
      ],
    );
    await owner.query(
      `INSERT INTO referral_edge (id, referrer_id, referred_id, state, created_at, confirmed_at, signup_confirmed_count)
      VALUES ($1, $2, $3, 'confirmed', $4, $4, 0)`,
      [randomUUID(), ids.bravo, friend, verifiedAt],
    );
  }
  await owner.query(
    `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain, email_submitted_at)
    VALUES ($1, $2, 'pending', 'pending-member@example.test', 'pending-member@example.test', 'example.test', $3)`,
    [ids.pending, steam.pending, verifiedAt],
  );
  await owner.query(
    `INSERT INTO subscriber (id, steam_id64, status) VALUES ($1, $2, 'signed_in')`,
    [ids.signedIn, steam.signedIn],
  );
  await owner.query(
    `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain, verified_at, unsubscribed_at, referral_code)
    VALUES ($1, $2, 'unsubscribed', 'left-member@example.test', 'left-member@example.test', 'example.test', $3, $3, 'LEFTM2345678')`,
    [ids.left, steam.left, verifiedAt],
  );
  // A disqualification carries a recorded human actor: the upheld flag's reviewer.
  await owner.query(
    `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain, verified_at, referral_code)
    VALUES ($1, $2, 'verified', 'disq-member@example.test', 'disq-member@example.test', 'example.test', $3, 'DSQMB2345678')`,
    [ids.disqualified, steam.disqualified, verifiedAt],
  );
  const flag = randomUUID();
  await owner.query(
    `INSERT INTO fraud_flag (id, subscriber_id, kind, detail, state, reviewed_by, reviewed_at)
    VALUES ($1, $2, 'manual', '{}'::jsonb, 'upheld', 'operator:e5-14-test', $3)`,
    [flag, ids.disqualified, verifiedAt],
  );
  await owner.query(
    `UPDATE subscriber SET status = 'disqualified', disqualification_previous_status = 'verified',
      disqualified_by_flag_id = $2, disqualified_at = $3 WHERE id = $1`,
    [ids.disqualified, flag, verifiedAt],
  );
  return ids;
}

test(
  'E5-14 the member page: every state, its actions, the audit and the flag-off path',
  { timeout: 300_000 },
  async (t) => {
    // The leave route reports an apply failure to the operator webhook, so
    // the app needs its configuration; nothing is sent while leave succeeds.
    const alertEnvironment = {
      P1_ALERT_WEBHOOK_URL: process.env.P1_ALERT_WEBHOOK_URL,
      P1_ALERT_WEBHOOK_TOKEN: process.env.P1_ALERT_WEBHOOK_TOKEN,
    };
    process.env.P1_ALERT_WEBHOOK_URL = 'http://127.0.0.1:9/e5-14-alerts';
    process.env.P1_ALERT_WEBHOOK_TOKEN = 'e5-14-local-alert-token';
    t.after(() => {
      for (const [key, value] of Object.entries(alertEnvironment))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    });
    const app = await startRenderedSiteServer({
      label: 'E5-14 member page',
      flags: {
        'giveaway.visible': true,
        'member.dashboard': true,
        'referral.enabled': true,
      },
    });
    const owner = testPool({ connectionString: app.ownerDatabaseUrl });
    const database = createPool(app.databaseUrl);
    t.after(async () => {
      await database.close();
      await owner.end();
      await app.dispose();
    });
    const ids = await seedMembers(owner);
    const sessions = {};
    for (const [key, steamId64] of Object.entries(steam))
      sessions[key] = await seedSteamSession(database, steamId64);
    const origin = `http://127.0.0.1:${app.port}`;

    const page = async (path, session, headers = {}) => {
      const response = await globalThis.fetch(origin + path, {
        redirect: 'manual',
        headers: {
          ...headers,
          ...(session ? { Cookie: session.cookie } : {}),
        },
      });
      return { status: response.status, body: await response.text() };
    };
    const post = (path, fields, session, headers = {}) =>
      globalThis.fetch(origin + path, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          Origin: origin,
          'Content-Type': 'application/x-www-form-urlencoded',
          ...headers,
          ...(session ? { Cookie: session.cookie } : {}),
        },
        body: new globalThis.URLSearchParams(fields),
      });
    const stateOf = (body) => /data-me-state="([a-z-]+)"/u.exec(body)?.[1];
    const auditRows = async (subscriberId) =>
      (
        await owner.query(
          'SELECT id, action, actor, detail FROM audit_log WHERE subject_id = $1 ORDER BY at, id',
          [subscriberId],
        )
      ).rows;
    const subscriberRow = async (subscriberId) =>
      (
        await owner.query('SELECT * FROM subscriber WHERE id = $1', [
          subscriberId,
        ])
      ).rows[0];
    const allAudit = async () =>
      (
        await owner.query(
          'SELECT id, action, subject_id FROM audit_log ORDER BY id',
        )
      ).rows;
    const buckets = async () =>
      (
        await owner.query(
          'SELECT key, count FROM rate_limit_bucket ORDER BY key',
        )
      ).rows;

    await t.test(
      'signed out: the Steam sign-in, no member data and no Turnstile',
      async () => {
        const { status, body } = await page('/me');
        assert.equal(status, 200);
        assert.equal(stateOf(body), 'signed-out');
        assert.match(
          body,
          /<form[^>]*action="\/auth\/steam\/start"[^>]*method="post"/u,
        );
        assert.ok(body.includes(memberStatusCopy.page.signIn));
        assert.ok(body.includes(STEAM_API_KEY_WARNING));
        assert.ok(body.includes(VERIFY_EXACT_URL));
        assert.doesNotMatch(body, /challenges\.cloudflare\.com|turnstile/iu);
        assert.doesNotMatch(body, /name="csrf"|api\/me\//u);
      },
    );

    await t.test('each member sees only their own state and data', async () => {
      const alpha = (await page('/me', sessions.alpha)).body;
      assert.equal(stateOf(alpha), 'verified');
      for (const own of ['a***@example.test', 'alpha-member@example.test'])
        assert.ok(!alpha.includes(own), own);
      assert.ok(alpha.includes('ref=ALPHA2345678'));
      assert.match(alpha, /data-me-completed-referrals[^>]*>\s*0\s*</u);
      assert.match(alpha, /data-me-marketing-state="off"/u);
      assert.match(alpha, /readonly/u);
      assert.ok(alpha.includes(`value="${sessions.alpha.csrf}"`));
      for (const other of [
        'b***@example.test',
        'BRAVX2345678',
        sessions.bravo.csrf,
      ])
        assert.ok(!alpha.includes(other), other);
      // E5-08 named rewrite (founder-authorised 2026-12-28): the CopyLink
      // island wraps the read-only, labelled, selectable field, which stays
      // its fallback without JavaScript.
      const copyLink =
        /<velskins-copy-link\b[^>]*>([\s\S]*?)<\/velskins-copy-link>/u.exec(
          alpha,
        )?.[1];
      assert.ok(copyLink, 'the CopyLink island renders on /me');
      assert.match(copyLink, /<label\b[^>]*for="me-referral-link"/u);
      const field = /<input\b[^>]*id="me-referral-link"[^>]*>/u.exec(
        copyLink,
      )?.[0];
      assert.ok(field, 'the island wraps the referral field');
      assert.match(field, /\sreadonly\b/u);
      assert.doesNotMatch(field, /\sdisabled\b/u);
      assert.match(field, /value="[^"]*ref=ALPHA2345678"/u);
      assert.match(copyLink, /data-copy-link-action[^>]*\shidden\b/u);
      assert.match(alpha, /href="\/me\?leave=confirm"/u);
      assert.match(alpha, /href="\/dsr\?operation=export"/u);
      assert.match(alpha, /href="\/dsr\?operation=delete"/u);
      assert.match(alpha, /action="\/auth\/sign-out"/u);
      assert.doesNotMatch(alpha, /challenges\.cloudflare\.com|turnstile/iu);

      const bravo = (await page('/me', sessions.bravo)).body;
      assert.equal(stateOf(bravo), 'verified');
      for (const own of ['b***@example.test', 'bravo-member@example.test'])
        assert.ok(!bravo.includes(own), own);
      assert.ok(bravo.includes('ref=BRAVX2345678'));
      assert.match(bravo, /data-me-completed-referrals[^>]*>\s*2\s*</u);
      assert.match(bravo, /data-me-marketing-state="on"/u);
      for (const other of [
        'a***@example.test',
        'ALPHA2345678',
        sessions.alpha.csrf,
      ])
        assert.ok(!bravo.includes(other), other);

      const pending = (await page('/me', sessions.pending)).body;
      assert.equal(stateOf(pending), 'email-pending');
      for (const own of ['p***@example.test', 'pending-member@example.test'])
        assert.ok(!pending.includes(own), own);
      assert.ok(pending.includes(memberStatusCopy.emailStatus.pending));
      assert.match(pending, /href="\/#join"/u);
      assert.doesNotMatch(
        pending,
        /api\/me\/marketing|leave=confirm|data-me-referral/u,
      );

      const signedIn = (await page('/me', sessions.signedIn)).body;
      assert.equal(stateOf(signedIn), 'signed-in-no-email');
      assert.ok(signedIn.includes(memberStatusCopy.emailStatus.none));
      assert.match(signedIn, /href="\/#join"/u);
      assert.doesNotMatch(
        signedIn,
        /api\/me\/marketing|leave=confirm|data-me-referral/u,
      );

      const left = (await page('/me', sessions.left)).body;
      assert.equal(stateOf(left), 'left');
      assert.ok(left.includes(memberStatusCopy.left.heading));
      assert.doesNotMatch(
        left,
        /LEFTM2345678|api\/me\/marketing|leave=confirm/u,
      );

      const disqualified = (await page('/me', sessions.disqualified)).body;
      assert.equal(stateOf(disqualified), 'disqualified');
      assert.ok(disqualified.includes(memberStatusCopy.disqualified.heading));
      assert.doesNotMatch(
        disqualified,
        /DSQMB2345678|api\/me\/marketing|leave=confirm/u,
      );
    });

    await t.test(
      'the four query values show their step, and every other value is ignored',
      async () => {
        const confirm = (await page('/me?leave=confirm', sessions.alpha)).body;
        assert.equal(stateOf(confirm), 'leave-confirm');
        assert.match(
          confirm,
          /<form[^>]*action="\/api\/me\/leave"[^>]*method="post"/u,
        );
        assert.ok(confirm.includes(`value="${sessions.alpha.csrf}"`));
        assert.ok(confirm.includes(memberStatusCopy.leave.submit));
        assert.match(confirm, /href="\/me"/u);
        const saved = (await page('/me?marketing=saved', sessions.alpha)).body;
        assert.ok(saved.includes(memberStatusCopy.marketing.saved));
        const marketingError = (
          await page('/me?marketing=error', sessions.alpha)
        ).body;
        assert.ok(marketingError.includes(memberStatusCopy.marketing.error));
        const leaveError = (await page('/me?leave=error', sessions.alpha)).body;
        assert.ok(leaveError.includes(memberStatusCopy.leave.error));
        for (const search of [
          '?marketing=bogus',
          '?leave=now',
          '?status=left',
          '?leave=Error',
        ]) {
          const body = (await page(`/me${search}`, sessions.alpha)).body;
          assert.equal(stateOf(body), 'verified', search);
          for (const notice of [
            memberStatusCopy.marketing.error,
            memberStatusCopy.leave.error,
          ])
            assert.ok(!body.includes(notice), search);
          assert.doesNotMatch(body, /data-task-outcome/u, search);
        }
        // The confirmation step needs a verified member; others see their page.
        assert.equal(
          stateOf((await page('/me?leave=confirm', sessions.pending)).body),
          'email-pending',
        );
      },
    );

    await t.test(
      'the native answers return 303 to their exact location; JSON answers stay as they were',
      async () => {
        // No session: back to /me (signed-out), JSON stays 401.
        const noSession = await post(
          '/api/me/marketing',
          { marketing: 'on' },
          null,
          html,
        );
        assert.equal(noSession.status, 303);
        assert.equal(noSession.headers.get('Location'), '/me');
        assert.equal(noSession.headers.get('Cache-Control'), 'no-store');
        const noSessionLeave = await post('/api/me/leave', {}, null, html);
        assert.equal(noSessionLeave.headers.get('Location'), '/me');
        const noSessionJson = await post('/api/me/marketing', {
          marketing: 'on',
        });
        assert.equal(noSessionJson.status, 401);
        assert.equal(
          (await noSessionJson.json()).error.code,
          'session_required',
        );

        // Another session's CSRF token is refused for both writes.
        const crossed = await post(
          '/api/me/marketing',
          { csrf: sessions.alpha.csrf, marketing: 'off' },
          sessions.bravo,
          html,
        );
        assert.equal(crossed.status, 303);
        assert.equal(crossed.headers.get('Location'), '/me?marketing=error');
        const crossedLeave = await post(
          '/api/me/leave',
          { csrf: sessions.alpha.csrf },
          sessions.bravo,
        );
        assert.equal(crossedLeave.status, 403);
        assert.deepEqual((await crossedLeave.json()).error.code, 'csrf_failed');

        // An invalid value: error key natively, 400 invalid_input as JSON.
        const invalid = await post(
          '/api/me/marketing',
          { csrf: sessions.alpha.csrf, marketing: 'maybe' },
          sessions.alpha,
          html,
        );
        assert.equal(invalid.headers.get('Location'), '/me?marketing=error');
        const invalidJson = await post(
          '/api/me/marketing',
          { csrf: sessions.alpha.csrf, marketing: 'maybe' },
          sessions.alpha,
        );
        assert.equal(invalidJson.status, 400);
        assert.deepEqual(await invalidJson.json(), {
          error: {
            code: 'invalid_input',
            message: memberStatusCopy.marketing.invalidInput,
          },
        });

        // Leave needs a confirmed e-mail: the pending member's leave error.
        const unconfirmed = await post(
          '/api/me/leave',
          { csrf: sessions.pending.csrf },
          sessions.pending,
          html,
        );
        assert.equal(unconfirmed.status, 303);
        assert.equal(unconfirmed.headers.get('Location'), '/me?leave=error');
        const unconfirmedJson = await post(
          '/api/me/leave',
          { csrf: sessions.pending.csrf },
          sessions.pending,
        );
        assert.equal(unconfirmedJson.status, 400);
        assert.deepEqual(await unconfirmedJson.json(), {
          error: {
            code: 'invalid_input',
            message: memberStatusCopy.leave.needsVerifiedEmail,
          },
        });
        assert.deepEqual(await auditRows(ids.pending), []);
      },
    );

    await t.test(
      'with JavaScript disabled, two members act through the page; each action is audited for its own member only',
      async () => {
        const bravoBefore = await subscriberRow(ids.bravo);
        const bravoAuditBefore = await auditRows(ids.bravo);
        const { browser, stop } = await startContainerBrowser();
        t.after(async () => {
          await browser.close();
          await stop();
        });
        const context = await browser.newContext({
          javaScriptEnabled: false,
          viewport: { width: 1280, height: 2000 },
          reducedMotion: 'reduce',
        });
        // The session reaches the app on every hop of a native redirect; the
        // browser itself stores no cookie.
        const proxy = createServer((incoming, outgoing) => {
          const upstream = proxyRequest(
            {
              hostname: '127.0.0.1',
              port: app.port,
              path: incoming.url,
              method: incoming.method,
              headers: {
                ...incoming.headers,
                host: `127.0.0.1:${app.port}`,
                ...(incoming.headers.origin === undefined ? {} : { origin }),
                cookie: sessions.alpha.cookie,
              },
            },
            (response) => {
              outgoing.writeHead(response.statusCode, response.headers);
              response.pipe(outgoing);
            },
          );
          upstream.on('error', () => outgoing.writeHead(502).end());
          incoming.pipe(upstream);
        });
        // A reserved port, so that on WSL the container can reach it too.
        proxy.listen(await reserveListenPort(), '0.0.0.0');
        await once(proxy, 'listening');
        t.after(() => new Promise((resolve) => proxy.close(resolve)));
        const browserOrigin = `http://host.docker.internal:${proxy.address().port}`;
        const tab = await context.newPage();
        // On WSL a new listener reaches the browser container only once WSL
        // relays it, a few seconds later; the first GET waits for that.
        for (let attempt = 1; ; attempt += 1) {
          try {
            await tab.goto(`${browserOrigin}/me`);
            break;
          } catch (error) {
            if (
              !String(error).includes('ERR_CONNECTION_REFUSED') ||
              attempt >= 60
            )
              throw error;
            await delay(500);
          }
        }
        await tab.locator('[data-me-state="verified"]').waitFor();
        await tab
          .getByRole('button', { name: memberStatusCopy.marketing.turnOn })
          .click();
        await tab.waitForURL(`${browserOrigin}/me?marketing=saved`);
        await tab.getByText(memberStatusCopy.marketing.saved).waitFor();
        assert.equal(
          await tab
            .locator('[data-me-marketing-state]')
            .getAttribute('data-me-marketing-state'),
          'on',
        );
        await tab
          .getByRole('link', { name: memberStatusCopy.leave.start })
          .click();
        await tab.waitForURL(`${browserOrigin}/me?leave=confirm`);
        await tab
          .getByRole('button', { name: memberStatusCopy.leave.submit })
          .click();
        await tab.waitForURL(`${browserOrigin}/me`);
        await tab.locator('[data-me-state="left"]').waitFor();

        // Only changes to the member's own record are audited (marketing and
        // leave); sign-out and resend write no row (founder decision
        // 2026-12-29, P-024).
        const alphaAudit = await auditRows(ids.alpha);
        assert.deepEqual(
          alphaAudit.map(({ action, actor }) => [action, actor]),
          [
            ['consent.marketing_granted', 'subscriber'],
            ['subscriber.unsubscribed', 'subscriber'],
          ],
        );
        // Alpha's actions wrote no row for Bravo and changed none of Bravo's.
        assert.deepEqual(await subscriberRow(ids.bravo), bravoBefore);
        assert.deepEqual(await auditRows(ids.bravo), bravoAuditBefore);
        assert.deepEqual(bravoAuditBefore, []);

        // Sign-out writes no audit row (P-024).
        const auditBeforeSignOut = await allAudit();
        await tab.getByRole('button', { name: 'Sign out' }).click();
        await tab.waitForURL(`${browserOrigin}/me`);
        assert.deepEqual(await allAudit(), auditBeforeSignOut);

        // Bravo acts in their own session; Alpha's rows stay as they were.
        const alphaAfter = await subscriberRow(ids.alpha);
        const off = await post(
          '/api/me/marketing',
          { csrf: sessions.bravo.csrf, marketing: 'off' },
          sessions.bravo,
        );
        assert.equal(off.status, 200);
        assert.deepEqual(await off.json(), {
          status: 'accepted',
          message: memberStatusCopy.marketing.saved,
        });
        assert.deepEqual(
          (await auditRows(ids.bravo)).map(({ action, actor }) => [
            action,
            actor,
          ]),
          [['consent.marketing_withdrawn', 'subscriber']],
        );
        assert.deepEqual(await auditRows(ids.alpha), alphaAudit);
        assert.deepEqual(await subscriberRow(ids.alpha), alphaAfter);
        assert.equal(
          (await subscriberRow(ids.bravo)).marketing_consent_at,
          null,
        );
        assert.equal(alphaAfter.status, 'unsubscribed');
      },
    );

    // E5-08: CopyLink renders on /me only where the link renders.
    await t.test(
      'referral.enabled off: /me shows no referral link and no CopyLink island',
      async () => {
        await owner.query(
          "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('referral.enabled', false, 'e5-08-test') ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled",
        );
        await delay(flagCacheTtlMilliseconds + 250);
        const bravo = (await page('/me', sessions.bravo)).body;
        assert.equal(stateOf(bravo), 'verified');
        assert.match(bravo, /data-me-completed-referrals[^>]*>\s*2\s*</u);
        // The island's stylesheet may ship with the page's CSS; its markup
        // and its script do not.
        assert.doesNotMatch(
          bravo,
          /<velskins-copy-link\b|data-copy-link|me-referral-link|BRAVX2345678/u,
        );
        for (const [, attributes, content] of bravo.matchAll(
          /<script\b([^>]*)>([\s\S]*?)<\/script>/gu,
        )) {
          assert.doesNotMatch(attributes, /CopyLink\.astro/u);
          assert.ok(!content.includes('velskins-copy-link'));
        }
      },
    );

    await t.test(
      'member.dashboard off: unavailable, no member data, and both writes answer unavailable and write nothing',
      async () => {
        await owner.query(
          "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('member.dashboard', false, 'e5-14-test') ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled",
        );
        await delay(flagCacheTtlMilliseconds + 250);
        // The page must not read the member's row: while another transaction
        // holds the subscriber table exclusively, any read of it would wait,
        // so /me still answering promptly proves it reads no member data.
        const locker = await owner.connect();
        let unavailable;
        try {
          await locker.query('BEGIN');
          await locker.query('LOCK TABLE subscriber IN ACCESS EXCLUSIVE MODE');
          const response = await globalThis.fetch(origin + '/me', {
            redirect: 'manual',
            headers: { Cookie: sessions.bravo.cookie },
            signal: globalThis.AbortSignal.timeout(10_000),
          });
          unavailable = {
            status: response.status,
            body: await response.text(),
          };
        } finally {
          await locker.query('ROLLBACK');
          locker.release();
        }
        assert.equal(unavailable.status, 200);
        const body = unavailable.body;
        assert.equal(stateOf(body), 'unavailable');
        assert.ok(body.includes(memberStatusCopy.disabled.heading));
        for (const data of [
          'b***@example.test',
          'BRAVX2345678',
          'data-me-marketing',
          'data-me-referral',
          'data-me-email',
        ])
          assert.ok(!body.includes(data), data);
        assert.match(body, /action="\/auth\/sign-out"/u);
        // The confirmation step is not offered either.
        assert.equal(
          stateOf((await page('/me?leave=confirm', sessions.bravo)).body),
          'unavailable',
        );

        const before = {
          row: await subscriberRow(ids.bravo),
          audit: await allAudit(),
          buckets: await buckets(),
        };
        const marketing = await post(
          '/api/me/marketing',
          { csrf: sessions.bravo.csrf, marketing: 'on' },
          sessions.bravo,
        );
        assert.equal(marketing.status, 503);
        assert.deepEqual(await marketing.json(), {
          error: {
            code: 'unavailable',
            message: memberStatusCopy.marketing.paused,
          },
        });
        const marketingNative = await post(
          '/api/me/marketing',
          { csrf: sessions.bravo.csrf, marketing: 'on' },
          sessions.bravo,
          html,
        );
        assert.equal(marketingNative.status, 303);
        assert.equal(
          marketingNative.headers.get('Location'),
          '/me?marketing=error',
        );
        const leave = await post(
          '/api/me/leave',
          { csrf: sessions.bravo.csrf },
          sessions.bravo,
        );
        assert.equal(leave.status, 503);
        assert.deepEqual(await leave.json(), {
          error: {
            code: 'unavailable',
            message: memberStatusCopy.leave.unavailable,
          },
        });
        const leaveNative = await post(
          '/api/me/leave',
          { csrf: sessions.bravo.csrf },
          sessions.bravo,
          html,
        );
        assert.equal(leaveNative.status, 303);
        assert.equal(leaveNative.headers.get('Location'), '/me?leave=error');
        assert.deepEqual(await subscriberRow(ids.bravo), before.row);
        assert.deepEqual(await allAudit(), before.audit);
        assert.deepEqual(await buckets(), before.buckets);
      },
    );
  },
);

test(
  'E4-08 /me: the X entry action for an eligible member, greyed out for a limited one, and none with the flag off',
  { timeout: 300_000 },
  async (t) => {
    const app = await startRenderedSiteServer({
      label: 'E4-08 member page',
      flags: {
        'member.dashboard': true,
        'giveaway.visible': true,
        'giveaway.open': true,
        'giveaway.social_entries': true,
      },
      // The shipped rules are the placeholder, which opens no entry period:
      // a sample version and its derived start (E4-09 item 26 rule (e)).
      sampleRules: true,
    });
    const owner = testPool({ connectionString: app.ownerDatabaseUrl });
    const database = createPool(app.databaseUrl);
    t.after(async () => {
      await database.close();
      await owner.end();
      await app.dispose();
    });
    const members = {
      eligible: { id: randomUUID(), steamId64: '76561198000514101' },
      limited: { id: randomUUID(), steamId64: '76561198000514102' },
    };
    for (const [key, member] of Object.entries(members))
      await owner.query(
        `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain,
          verified_at, steam_limited)
        VALUES ($1, $2, 'verified', $3, $3, 'example.test', $4, $5)`,
        [
          member.id,
          member.steamId64,
          `${key}-social@example.test`,
          new Date('2026-12-20T10:00:00Z'),
          key === 'limited',
        ],
      );
    // E4-14 (D-273 item 5): both have entered with a sample open country.
    await enterWithSampleCountry(
      owner,
      Object.values(members).map((member) => member.id),
    );
    const sessions = {
      eligible: await seedSteamSession(database, members.eligible.steamId64),
      limited: await seedSteamSession(database, members.limited.steamId64),
    };
    const origin = `http://127.0.0.1:${app.port}`;
    const page = async (path, session) =>
      (
        await globalThis.fetch(origin + path, {
          redirect: 'manual',
          headers: { Cookie: session.cookie },
        })
      ).text();
    const post = (fields, session) =>
      globalThis.fetch(origin + '/api/me/giveaway', {
        method: 'POST',
        redirect: 'manual',
        headers: {
          Origin: origin,
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: session.cookie,
          ...html,
        },
        body: new globalThis.URLSearchParams(fields),
      });
    const actionOf = (body, entry) =>
      new RegExp(
        `<button\\b[^>]*data-me-social-action="${entry}"[^>]*>`,
        'u',
      ).exec(body)?.[0];
    const entryRows = async (id) =>
      (
        await owner.query(
          'SELECT method FROM giveaway_entry WHERE subscriber_id = $1 ORDER BY method',
          [id],
        )
      ).rows.map((row) => row.method);

    await t.test(
      'an eligible member sees the X action and its dialog, and no Discord action',
      async () => {
        const body = await page('/me', sessions.eligible);
        assert.match(body, /data-me-social="eligible"/u);
        assert.match(body, /data-entries="open"/u);
        assert.match(body, /data-entries-row="x"/u);
        // E4-13: joining the Discord earns no entry.
        assert.doesNotMatch(
          body,
          /data-entries-row="discord"|data-me-social-action="discord"|me-social-discord-dialog/u,
        );
        for (const entry of ['x']) {
          const action = actionOf(body, entry);
          assert.ok(action, entry);
          assert.doesNotMatch(action, /\sdisabled\b/u);
          assert.match(
            action,
            new RegExp(`commandfor="me-social-${entry}-dialog"`, 'u'),
          );
          assert.match(action, /command="show-modal"/u);
          assert.match(
            action,
            new RegExp(`popovertarget="me-social-${entry}-dialog"`, 'u'),
          );
          const dialog = new RegExp(
            `<dialog\\b[^>]*id="me-social-${entry}-dialog"[^>]*>([\\s\\S]*?)</dialog>`,
            'u',
          ).exec(body)?.[0];
          assert.ok(dialog, `${entry} dialog`);
          assert.match(dialog, /\spopover\b/u);
          assert.match(
            dialog,
            /<form[^>]*action="\/api\/me\/giveaway"[^>]*method="post"/u,
          );
          assert.ok(dialog.includes(`value="${sessions.eligible.csrf}"`));
          assert.match(
            dialog,
            new RegExp(`name="entry" value="${entry}"`, 'u'),
          );
        }
        assert.ok(body.includes(giveawaySocialCopy.x.action));
        // No island and no third-party script: the dialogs run without one.
        assert.doesNotMatch(body, /discord\.com|x\.com|twitter\.com/u);
      },
    );

    await t.test(
      'a limited member sees the X action greyed out and no dialog',
      async () => {
        const body = await page('/me', sessions.limited);
        assert.match(body, /data-me-social="limited"/u);
        assert.ok(body.includes(memberStatusCopy.steam.heading));
        const action = actionOf(body, 'x');
        assert.ok(action);
        assert.match(action, /\sdisabled\b/u);
        assert.doesNotMatch(action, /commandfor|popovertarget/u);
        assert.equal(actionOf(body, 'discord'), undefined);
        assert.doesNotMatch(body, /<dialog\b[^>]*id="me-social-/u);
        // The server refuses the limited member by every route.
        const refused = await post(
          {
            csrf: sessions.limited.csrf,
            entry: 'x',
            link: 'https://x.com/someone/status/1',
          },
          sessions.limited,
        );
        assert.equal(refused.status, 303);
        assert.equal(
          refused.headers.get('Location'),
          '/me?giveaway=not-eligible',
        );
        assert.deepEqual(await entryRows(members.limited.id), []);
        const notice = await page(
          '/me?giveaway=not-eligible',
          sessions.limited,
        );
        assert.ok(notice.includes(giveawaySocialCopy.results.notEligible));
      },
    );

    await t.test(
      'a granted X entry comes back to /me and the action shows Complete',
      async () => {
        const granted = await post(
          {
            csrf: sessions.eligible.csrf,
            entry: 'x',
            link: 'https://x.com/someone/status/1876543210?s=46',
          },
          sessions.eligible,
        );
        assert.equal(granted.status, 303);
        assert.equal(granted.headers.get('Location'), '/me?giveaway=x-granted');
        assert.deepEqual(await entryRows(members.eligible.id), ['x_share']);
        const body = await page('/me?giveaway=x-granted', sessions.eligible);
        assert.ok(body.includes(giveawaySocialCopy.results.xGranted));
        assert.equal(actionOf(body, 'x'), undefined);
        assert.match(
          body,
          /data-me-social-entry="x"[\s\S]*?data-me-social-done/u,
        );
        assert.doesNotMatch(body, /<dialog\b[^>]*id="me-social-x-dialog"/u);
        // No other action is left to take.
        assert.doesNotMatch(body, /data-me-social-action=/u);
        // Every other value is ignored.
        const bogus = await page('/me?giveaway=granted', sessions.eligible);
        for (const message of Object.values(giveawaySocialCopy.results))
          assert.ok(!bogus.includes(message), message);
      },
    );

    await t.test(
      'with the flag off, /me renders as it did before E4-08',
      async () => {
        await owner.query(
          "UPDATE campaign_flag SET enabled = false WHERE key = 'giveaway.social_entries'",
        );
        await delay(flagCacheTtlMilliseconds + 250);
        for (const session of [sessions.eligible, sessions.limited]) {
          const body = await page('/me?giveaway=x-granted', session);
          assert.equal(
            /data-me-state="([a-z-]+)"/u.exec(body)?.[1],
            'verified',
          );
          assert.doesNotMatch(
            body,
            /data-me-social|me-social-|<dialog\b[^>]*id="me-social/u,
          );
          for (const text of [
            giveawaySocialCopy.x.action,
            giveawaySocialCopy.results.xGranted,
          ])
            assert.ok(!body.includes(text), text);
        }
        const paused = await post(
          {
            csrf: sessions.eligible.csrf,
            entry: 'x',
            link: 'https://x.com/someone/status/2',
          },
          sessions.eligible,
        );
        assert.equal(
          paused.headers.get('Location'),
          '/me?giveaway=unavailable',
        );
      },
    );
  },
);

test(
  'E4-14 /me: the "Enter the giveaway" step for a verified member, its answers, the landing line, and none of it with giveaway.visible off',
  { timeout: 300_000 },
  async (t) => {
    const app = await startRenderedSiteServer({
      label: 'E4-14 member page',
      flags: {
        'member.dashboard': true,
        'giveaway.visible': true,
        'giveaway.open': true,
      },
      // The sample rules version, its entry period and the sample
      // open-country list (E4-09 item 26 rule (e); D-273 item 5).
      sampleRules: true,
    });
    const owner = testPool({ connectionString: app.ownerDatabaseUrl });
    const database = createPool(app.databaseUrl);
    t.after(async () => {
      await database.close();
      await owner.end();
      await app.dispose();
    });
    const members = {
      open: { id: randomUUID(), steamId64: '76561198000514201' },
      closed: { id: randomUUID(), steamId64: '76561198000514202' },
      limited: { id: randomUUID(), steamId64: '76561198000514203' },
    };
    for (const [key, member] of Object.entries(members))
      await owner.query(
        `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain,
          verified_at, steam_limited)
        VALUES ($1, $2, 'verified', $3, $3, 'example.test', $4, $5)`,
        [
          member.id,
          member.steamId64,
          `${key}-enter@example.test`,
          new Date('2026-12-20T10:00:00Z'),
          key === 'limited',
        ],
      );
    const sessions = {};
    for (const [key, member] of Object.entries(members))
      sessions[key] = await seedSteamSession(database, member.steamId64);
    const origin = `http://127.0.0.1:${app.port}`;
    const page = async (path, session) =>
      (
        await globalThis.fetch(origin + path, {
          redirect: 'manual',
          headers: { Cookie: session.cookie },
        })
      ).text();
    const enter = (country, session) =>
      globalThis.fetch(origin + '/api/me/giveaway', {
        method: 'POST',
        redirect: 'manual',
        headers: {
          Origin: origin,
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: session.cookie,
          ...html,
        },
        body: new globalThis.URLSearchParams({
          csrf: session.csrf,
          entry: 'country',
          country,
        }),
      });
    const entryRows = async (id) =>
      (
        await owner.query(
          'SELECT method FROM giveaway_entry WHERE subscriber_id = $1 ORDER BY method',
          [id],
        )
      ).rows.map((row) => row.method);
    const answerOf = async (id) =>
      (
        await owner.query(
          'SELECT country FROM giveaway_entry_country WHERE subscriber_id = $1',
          [id],
        )
      ).rows.map((row) => row.country);
    const stepOf = (body) =>
      /<form\b[^>]*data-me-enter\b[^>]*>[\s\S]*?<\/form>/u.exec(body)?.[0];
    const stepTexts = [
      giveawayEntryStepCopy.step.body,
      giveawayEntryStepCopy.step.fieldLabel,
      giveawayEntryStepCopy.step.submit,
      giveawayEntryStepCopy.notOpenThere,
      giveaway1Copy.entries.enterOnMe,
      ...Object.values(giveawayEntryStepCopy.results),
    ];

    await t.test(
      'a verified member who has not entered sees the step: one select with every country, a link to the rules and one button',
      async () => {
        const body = await page('/me', sessions.open);
        const step = stepOf(body);
        assert.ok(step, 'the step');
        assert.match(step, /action="\/api\/me\/giveaway"/u);
        assert.match(step, /method="post"/u);
        assert.match(step, /name="entry" value="country"/u);
        assert.ok(step.includes(`value="${sessions.open.csrf}"`));
        const select = /<select\b[^>]*>/u.exec(step)?.[0];
        assert.ok(select);
        assert.match(select, /id="me-enter-country"/u);
        assert.match(select, /name="country"/u);
        assert.match(select, /\brequired\b/u);
        assert.equal((step.match(/<select\b/gu) ?? []).length, 1);
        const codes = [...step.matchAll(/<option value="([A-Z]{2})"/gu)].map(
          (match) => match[1],
        );
        assert.equal(codes.length, 249);
        assert.equal(new Set(codes).size, 249);
        assert.match(step, /<option value="DE"[^>]*>Germany<\/option>/u);
        assert.match(step, /<option value="US"[^>]*>United States<\/option>/u);
        const rules = /<a\b[^>]*data-me-enter-rules[^>]*>/u.exec(step)?.[0];
        assert.ok(rules, 'the rules link');
        assert.match(rules, /href="\/giveaway\/rules"/u);
        assert.equal((step.match(/<button\b/gu) ?? []).length, 1);
        assert.match(step, /<button\b[^>]*type="submit"/u);
        for (const text of [
          giveawayEntryStepCopy.step.body,
          giveawayEntryStepCopy.step.fieldLabel,
          giveawayEntryStepCopy.step.choose,
          giveawayEntryStepCopy.step.submit,
          giveawayEntryStepCopy.step.rulesLink,
        ])
          assert.ok(step.includes(text), text);
        assert.ok(body.includes(giveaway1Copy.entries.rows.join));
        // On /me the step takes the line's place: no line, and no link to /me.
        assert.doesNotMatch(body, /data-entries-line=|data-entries-enter/u);
        assert.ok(!body.includes(giveaway1Copy.entries.enterOnMe));
        assert.deepEqual(await entryRows(members.open.id), []);
      },
    );

    await t.test(
      'the landing card points a member who has not entered to the step on /me',
      async () => {
        const body = await page('/', sessions.open);
        assert.equal(stepOf(body), undefined);
        const link = /<a\b[^>]*data-entries-enter[^>]*>[\s\S]*?<\/a>/u.exec(
          body,
        )?.[0];
        assert.ok(link, 'the landing line');
        assert.match(link, /href="\/me"/u);
        assert.ok(link.includes(giveaway1Copy.entries.enterOnMe));
        assert.ok(body.includes(giveaway1Copy.entries.eligibility));
      },
    );

    await t.test('a limited member sees no step', async () => {
      const body = await page('/me', sessions.limited);
      assert.equal(stepOf(body), undefined);
      assert.ok(!body.includes(giveaway1Copy.entries.enterOnMe));
      const refused = await enter('DE', sessions.limited);
      assert.equal(refused.status, 303);
      assert.equal(
        refused.headers.get('Location'),
        '/me?giveaway=enter-not-eligible',
      );
      assert.deepEqual(await answerOf(members.limited.id), []);
      assert.deepEqual(await entryRows(members.limited.id), []);
    });

    await t.test(
      'entering from an open country stores the answer and the joining entry, and the step is gone',
      async () => {
        const entered = await enter('DE', sessions.open);
        assert.equal(entered.status, 303);
        assert.equal(entered.headers.get('Location'), '/me?giveaway=entered');
        assert.deepEqual(await answerOf(members.open.id), ['DE']);
        assert.deepEqual(await entryRows(members.open.id), ['base']);
        const body = await page('/me?giveaway=entered', sessions.open);
        assert.ok(body.includes(giveawayEntryStepCopy.results.entered));
        assert.equal(stepOf(body), undefined);
        assert.ok(!body.includes(giveaway1Copy.entries.enterOnMe));
        assert.doesNotMatch(body, /data-entries-line="(?:enter|not-open)"/u);
        // The country is never shown back.
        assert.doesNotMatch(body, />Germany</u);

        const again = await enter('NL', sessions.open);
        assert.equal(
          again.headers.get('Location'),
          '/me?giveaway=already-answered',
        );
        assert.deepEqual(await answerOf(members.open.id), ['DE']);
        assert.deepEqual(await entryRows(members.open.id), ['base']);
      },
    );

    await t.test(
      'a member whose country is not open is told so, gets no entry and sees no step',
      async () => {
        const answered = await enter('US', sessions.closed);
        assert.equal(answered.status, 303);
        assert.equal(
          answered.headers.get('Location'),
          '/me?giveaway=country-not-open',
        );
        assert.deepEqual(await answerOf(members.closed.id), ['US']);
        assert.deepEqual(await entryRows(members.closed.id), []);
        const body = await page(
          '/me?giveaway=country-not-open',
          sessions.closed,
        );
        assert.ok(body.includes(giveawayEntryStepCopy.results.countryNotOpen));
        assert.equal(stepOf(body), undefined);
        assert.match(body, /data-entries-line="not-open"/u);
        assert.ok(body.includes(giveawayEntryStepCopy.notOpenThere));
        // The member stays on the waitlist.
        assert.equal(/data-me-state="([a-z-]+)"/u.exec(body)?.[1], 'verified');
        // Every other value is ignored.
        const bogus = await page('/me?giveaway=not-open', sessions.closed);
        for (const message of Object.values(giveawayEntryStepCopy.results))
          assert.ok(!bogus.includes(message), message);
      },
    );

    await t.test(
      'AC4: with giveaway.visible off, /me and the landing page show none of this',
      async () => {
        // A member who has not entered yet, so the step would show.
        const fresh = { id: randomUUID(), steamId64: '76561198000514204' };
        await owner.query(
          `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised, email_domain,
            verified_at, steam_limited)
          VALUES ($1, $2, 'verified', 'fresh-enter@example.test',
            'fresh-enter@example.test', 'example.test', $3, false)`,
          [fresh.id, fresh.steamId64, new Date('2026-12-20T10:00:00Z')],
        );
        sessions.fresh = await seedSteamSession(database, fresh.steamId64);
        assert.ok(stepOf(await page('/me', sessions.fresh)), 'shown when on');

        await owner.query(
          "UPDATE campaign_flag SET enabled = false WHERE key = 'giveaway.visible'",
        );
        await delay(flagCacheTtlMilliseconds + 250);
        for (const [key, session] of Object.entries(sessions)) {
          for (const path of [
            '/me',
            '/me?giveaway=entered',
            '/me?giveaway=country-not-open',
            '/',
          ]) {
            const body = await page(path, session);
            assert.equal(stepOf(body), undefined, `${key} ${path}`);
            assert.doesNotMatch(
              body,
              /data-me-enter|data-entries-enter|data-entries-line=|me-enter-country/u,
              `${key} ${path}`,
            );
            for (const text of stepTexts)
              assert.ok(!body.includes(text), `${key} ${path}: ${text}`);
          }
        }
      },
    );
  },
);
