// The built partner dashboard and the private link issued by the welcome email.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import { testPool } from './helpers/test-pool.ts';

import { checkPageLayout } from '../scripts/design/layout-checks.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { createPartnerWelcomeRepository } from '../src/server/db/partner-welcome.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createEmailService } from '../src/server/email/service.ts';
import { partnerApplicationRenderers } from '../src/server/partner/templates.ts';
import { createPartnerWelcomeJob } from '../src/server/partner/welcome.ts';
import {
  deriveEmailToken,
  emailTokenSecret,
  hashEmailToken,
} from '../src/server/verification/token-derivation.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { transactionalDomain } from './helpers/sending-domains.ts';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const browserImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const browserContainer = 'velskins-partner-dashboard-' + process.pid;
const secret = emailTokenSecret();

let admin;
let database;
let name;
let appUrl;
let app;
let browserServer;
let browser;
let active;

const decode = (value) =>
  value
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
async function verifiedMember(email, at) {
  const now = new Date(at);
  const pool = createPool(appUrl);
  try {
    const member = await submitMemberEmail(pool, now, { email });
    await verifyFixtureMember(pool, now, member.token);
    return member.id;
  } finally {
    await pool.close();
  }
}

async function seedPartner(
  code,
  status,
  { partnerType = 'creator', confirmed = 0 } = {},
) {
  const partnerId = randomUUID();
  const linkId = randomUUID();
  const email = `${code.toLowerCase()}@example.test`;
  // E4-02 2026-12-24 item 114: the owner and every friend are Steam members
  // who sent the e-mail step and verified it through the completion service
  // (item 82's way in); the partner and referral rows follow for them.
  const subscriberId = await verifiedMember(email, '2026-11-01T00:00:00Z');
  await database.query(
    `INSERT INTO partner (id, subscriber_id, status, status_changed_at,
      submitted_at, applied_at, full_name, country_of_residence, partner_type,
      channels, handles, audience_size, promotion_plan, requested_code,
      age_confirmed, programme_terms_agreed, contract_sent_at, contract_signed_at,
      contract_version)
    VALUES ($1, $2, 'active', '2026-11-02Z', '2026-11-02Z', '2026-11-02Z',
      'Dashboard Fixture', 'SE', $4, ARRAY['tiktok'], ARRAY['@fixture'],
      'under_1k', 'A video', $3, true, true, '2026-11-02Z', '2026-11-02',
      'fixture-v1')`,
    [partnerId, subscriberId, code, partnerType],
  );
  await database.query(
    "INSERT INTO referral_code (code, owner_kind, owner_id) VALUES ($1, 'partner', $2)",
    [code, partnerId],
  );
  await database.query('SELECT set_partner_code_active($1, true)', [partnerId]);
  if (status === 'paused') {
    await database.query("UPDATE partner SET status = 'paused' WHERE id = $1", [
      partnerId,
    ]);
  }
  // Confirmed, non-voided partner referrals: the dashboard's count.
  for (let index = 0; index < confirmed; index += 1) {
    const referred = `f${index}-${email}`;
    const referredId = await verifiedMember(referred, '2026-11-03T00:00:00Z');
    await database.query(
      'UPDATE subscriber SET referred_by_id = $2 WHERE id = $1',
      [referredId, subscriberId],
    );
    await database.query(
      `INSERT INTO referral_edge (id, referrer_id, referred_id, state, created_at, confirmed_at, partner_id, signup_confirmed_count)
       VALUES ($1, $2, $3, 'confirmed', '2026-11-03Z', '2026-11-03Z',
        $4, $5)`,
      [randomUUID(), subscriberId, referredId, partnerId, index],
    );
  }
  const token = deriveEmailToken(linkId, secret);
  await database.query(
    `INSERT INTO verification_token (id, subscriber_id, token_hash, purpose, expires_at)
      VALUES ($1, $2, $3, 'partner_dashboard', '2099-01-01Z')`,
    [linkId, subscriberId, hashEmailToken(token)],
  );
  await database.query(
    'UPDATE partner SET dashboard_token_id = $2 WHERE id = $1',
    [partnerId, linkId],
  );
  return { partnerId, subscriberId, code, token, email };
}

async function startApp() {
  return startAppServer({
    label: 'Partner dashboard',
    readyPath: '/privacy',
    cwd: root,
    env: () => ({
      ADMIN_CREDENTIAL: 'partner-dashboard-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: appUrl,
      HOST: '0.0.0.0',
      IP_PREFIX_PEPPER: 'partner-dashboard-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'partner-dashboard-referral-secret',
      RESEND_API_KEY: 'partner-dashboard-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'partner-dashboard-turnstile-secret',
    }),
  });
}

before(async () => {
  await ensureAppBuild();
  name = 'velskins_partner_dashboard_' + randomUUID().replaceAll('-', '');
  const adminUrl = new URL(databaseUrl);
  const fixtureUrl = new URL(adminUrl);
  fixtureUrl.pathname = '/' + name;
  const application = new URL(fixtureUrl);
  application.username = 'velskins_app';
  application.password = appPassword;
  appUrl = application.toString();
  admin = testPool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  database = testPool({ connectionString: fixtureUrl.toString() });
  await executeFile(
    'npx',
    ['tsx', 'src/server/db/run-migrations.ts', 'e2-04-dashboard-test'],
    {
      cwd: root,
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: fixtureUrl.toString(),
        VELSKINS_APP_DB_PASSWORD: appPassword,
      },
    },
  );
  active = await seedPartner('DASH2345', 'active');
  await seedPartner('PAUSED2345', 'paused');
  await seedPartner('LADDER2345', 'active', {
    partnerType: 'standard',
    confirmed: 22,
  });
  await seedPartner('STANDARD2345', 'active', {
    partnerType: 'standard',
  });
  app = await startApp();

  await removeOrphanedContainers();
  browserServer = spawn(
    'docker',
    [
      'run',
      ...containerOwnerArguments(),
      '--rm',
      '--name',
      browserContainer,
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      root + ':/work:ro',
      '--workdir',
      '/work',
      browserImage,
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
  browserServer.stdout.on('data', (chunk) => {
    output += chunk;
  });
  browserServer.stderr.on('data', (chunk) => {
    output += chunk;
  });
  for (
    let attempt = 0;
    attempt < 240 && !output.includes('Listening on');
    attempt += 1
  ) {
    if (browserServer.exitCode !== null) throw new Error(output);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  assert.match(output, /Listening on/u);
  browser = await connectBrowser(
    'ws://127.0.0.1:' + (await publishedPort(browserContainer, 3000)) + '/',
  );
});

after(async () => {
  await browser?.close();
  await executeFile('docker', ['rm', '--force', browserContainer]).catch(
    () => {},
  );
  if (browserServer && browserServer.exitCode === null) {
    const exited = once(browserServer, 'exit');
    browserServer.kill('SIGTERM');
    await exited;
  }
  await app?.stop();
  await database?.end();
  if (admin !== undefined) {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    await admin.query('DROP DATABASE "' + name + '"');
    await admin.end();
  }
});

const hostOrigin = () => 'http://127.0.0.1:' + app.port;
const browserOrigin = () => 'http://host.docker.internal:' + app.port;
const get = (path) => globalThis.fetch(hostOrigin() + path);
const dashboardPath = (token) =>
  `/partners/dashboard?t=${encodeURIComponent(token)}`;
test('the dashboard passes axe and the layout checks at 320 and 1440 in both themes', async () => {
  const path = dashboardPath(active.token);
  for (const width of [320, 1440]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme,
        reducedMotion: 'reduce',
      });
      try {
        const page = await context.newPage();
        await page.goto(browserOrigin() + path);
        assert.equal(
          await page
            .locator('#partner-settings input[name="settings_token"]')
            .count(),
          1,
          `authenticated dashboard at ${width}px in ${colorScheme} mode`,
        );
        await page.addScriptTag({ content: axe.source });
        const violations = await page.evaluate(async () =>
          (
            await globalThis.axe.run(globalThis.document, {
              runOnly: {
                type: 'tag',
                values: [
                  'wcag2a',
                  'wcag2aa',
                  'wcag21a',
                  'wcag21aa',
                  'wcag22aa',
                ],
              },
            })
          ).violations.map(
            (violation) =>
              `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
          ),
        );
        assert.deepEqual(violations, [], `${path} ${width} ${colorScheme}`);
        assert.deepEqual(
          await checkPageLayout(page),
          [],
          `${path} ${width} ${colorScheme} layout`,
        );
      } finally {
        await context.close();
      }
    }
  }
});

test('the welcome email’s dashboard link opens the live dashboard', async () => {
  const owner = new URL(appUrl);
  owner.username = new URL(databaseUrl).username;
  owner.password = new URL(databaseUrl).password;
  const pool = createPool(appUrl);
  const clock = () => new Date();
  try {
    const sent = [];
    const email = createEmailService(pool, {
      clock,
      tokenSecret: secret,
      baseUrl: 'https://valstara.com',
      providers: new Map([
        [
          'resend',
          {
            id: 'resend',
            sendingDomain: transactionalDomain,
            capabilities: {
              broadcast: false,
              contactSync: false,
              dailyFreeCap: 100,
            },
            async send({ message }) {
              sent.push(message);
              return { providerMessageId: randomUUID() };
            },
          },
        ],
      ]),
      renderers: partnerApplicationRenderers(
        'https://valstara.com',
        transactionalDomain,
        {
          welcomeCode: (tokenId) =>
            createPartnerWelcomeRepository(pool).codeForDashboardToken(tokenId),
        },
      ),
      isBroadcastEnabled: async () => false,
      operatorTask: async () => assert.fail('unexpected failed email'),
    });
    const welcomed = await seedPartner('WELCAME2345', 'active');
    assert.equal(
      await createPartnerWelcomeJob(pool, {
        clock,
        email,
        tokenSecret: secret,
      }).run(100),
      4,
      'the four active partners are welcomed; the paused one is not',
    );
    await email.dispatch(100);
    const message = sent.find((entry) => entry.to === welcomed.email);
    assert.ok(message);
    const links = [
      ...(message.html ?? '').matchAll(/<a\b[^>]*\bhref="([^"]*)"/gu),
    ]
      .map((match) => new URL(decode(match[1])))
      .filter((url) => url.pathname.startsWith('/partners/dashboard'));
    assert.deepEqual(
      links.map((url) => url.pathname),
      ['/partners/dashboard'],
    );
    const [link] = links;
    const dashboard = await get(link.pathname + link.search);
    assert.equal(dashboard.status, 200);
    assert.match(await dashboard.text(), /name="settings_token"/u);
    // The seeded fixture link was replaced by the welcome's.
    const replaced = await get(dashboardPath(welcomed.token));
    assert.doesNotMatch(await replaced.text(), /name="settings_token"/u);
  } finally {
    await pool.close();
  }
});
