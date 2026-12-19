import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { promisify } from 'node:util';

import { waitFor } from '../infra/compose/wait-for.mjs';

const execFileAsync = promisify(execFile);
const composeUrl = new URL(
  '../infra/compose/docker-compose.production.yml',
  import.meta.url,
);
const caddyUrl = new URL('../infra/compose/Caddyfile', import.meta.url);
const dockerfileUrl = new URL('../Dockerfile', import.meta.url);
const migrationRunnerUrl = new URL(
  '../src/server/db/run-migrations.ts',
  import.meta.url,
);
const workflowUrl = new URL(
  '../.github/workflows/main-image.yml',
  import.meta.url,
);

const sha = '0123456789012345678901234567890123456789';
const composeEnvironment = {
  ...process.env,
  ADMIN_CREDENTIAL: 'production-infra-admin-credential-32-chars',
  ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  BACKUP_R2_ACCESS_KEY_ID: 'test-r2-access-key',
  BACKUP_R2_BUCKET: 'valstara-backups-test',
  BACKUP_R2_ENDPOINT: 'r2.example.test',
  BACKUP_R2_SECRET_ACCESS_KEY: 'test-r2-secret-key',
  CADDY_ORIGIN_CERT_PATH: '/run/valstara-test-origin-cert.pem',
  CADDY_ORIGIN_KEY_PATH: '/run/valstara-test-origin-key.pem',
  IP_PREFIX_PEPPER: 'test-prefix-pepper',
  REFERRAL_SIGNING_SECRET: 'test-referral-secret',
  CLOUDFLARE_ZONE_NAME: 'velskins.test',
  SITE_ORIGIN: 'https://velskins.test',
  EMAIL_BASE_URL: 'https://velskins.test',
  EMAIL_TOKEN_SECRET: 'production-infra-email-token-secret-32-chars',
  P1_ALERT_WEBHOOK_TOKEN: 'test-alert-token',
  P1_ALERT_WEBHOOK_URL: 'https://alerts.example.test/valstara',
  PGBACKREST_REPO1_CIPHER_PASS: 'test-backup-passphrase',
  RESEND_API_KEY: 'test-resend-key',
  RESEND_WEBHOOK_SECRET: 'whsec_dGVzdC1yZXNlbmQtd2ViaG9vay1zZWNyZXQ=',
  BREVO_WEBHOOK_TOKEN: 'production-infra-brevo-webhook-token-32-chars',
  RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
  RESEND_KEY_MODE: 'live',
  RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
  RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
  RESEND_SENDING_DOMAIN: 'send.valstara.com',
  TURNSTILE_SECRET_KEY: 'test-turnstile-secret',
  UMAMI_APP_SECRET: 'test-umami-app-secret',
  UMAMI_DB_PASSWORD: 'test-umami-database-password',
  UMAMI_DB_USER: 'velskins_umami',
  VELSKINS_APP_DB_PASSWORD: 'test-app-database-password',
  VELSKINS_DB_PASSWORD: 'test-owner-database-password',
  VELSKINS_DB_USER: 'velskins_owner',
  VELSKINS_IMAGE: `ghcr.io/example/velskins-prelaunch:${sha}`,
  VELSKINS_RELEASE: sha,
  WEEKLY_SEND_UTC: '2@09:00',
};

async function renderedProductionCompose() {
  const { stdout } = await execFileAsync(
    'docker',
    ['compose', '-f', composeUrl.pathname, 'config', '--format', 'json'],
    { env: composeEnvironment, maxBuffer: 1024 * 1024 },
  );
  return JSON.parse(stdout);
}

test('production-stack waits use an elapsed-time deadline', async () => {
  let elapsedMs = 0;
  let operationCalls = 0;
  let deadline;
  let deadlineCallback;
  let deadlineCancelled = false;
  const advance = (delayMs) => {
    elapsedMs += delayMs;
    if (deadlineCallback && elapsedMs >= deadline) {
      const callback = deadlineCallback;
      deadlineCallback = undefined;
      callback();
    }
  };
  const scheduler = {
    cancel: () => {
      deadlineCancelled = true;
      deadlineCallback = undefined;
    },
    schedule: (callback, delayMs) => {
      deadline = elapsedMs + delayMs;
      deadlineCallback = callback;
      return 1;
    },
    sleep: async (delayMs) => {
      advance(delayMs);
    },
  };

  await assert.rejects(
    waitFor(
      'backend did not recover',
      async () => {
        operationCalls += 1;
        advance(700);
        return 'unhealthy';
      },
      'healthy',
      1_000,
      scheduler,
    ),
    /backend did not recover: expected healthy, last observed unhealthy/,
  );
  assert.equal(operationCalls, 1);
  assert.equal(deadlineCancelled, true);
});

test('main pushes produce an immutable SHA image and retain three versions', async () => {
  const workflow = await readFile(workflowUrl, 'utf8');

  assert.match(workflow, /push:\n {4}branches:\n {6}- main/);
  assert.match(
    workflow,
    /paths:\n {6}- 'src\/\*\*'\n {6}- 'infra\/\*\*'\n {6}- 'scripts\/\*\*'/,
  );
  assert.doesNotMatch(workflow, /docs\/\*\*/);
  assert.match(
    workflow,
    /tags: \$\{\{ steps\.image\.outputs\.name \}\}:\$\{\{ github\.sha \}\}/,
  );
  assert.match(workflow, /push: true/);
  // G7-1-T3: the built image's maintenance worker is smoke-started before
  // anything is pushed.
  const smoke = workflow.indexOf(
    'run: node infra/compose/assert-maintenance-start.mjs',
  );
  assert.ok(smoke > 0, 'the maintenance smoke start is missing');
  assert.ok(
    workflow.indexOf('load: true') < smoke &&
      smoke < workflow.indexOf('push: true'),
    'the smoke start must run on the loaded image before the push',
  );
  assert.match(workflow, /min-versions-to-keep: 3/);
  assert.match(workflow, /package-type: container/);
  // Retention counts every manifest as a package version. A pushed index's
  // attestation children were pruned while tagged indexes still referenced
  // them, so no tag was pullable on the host (E12-02). The push must be one
  // plain manifest, unique to its commit.
  const pushStep = workflow.slice(
    workflow.indexOf('name: Build and push immutable image'),
    workflow.indexOf('name: Keep only the newest three images'),
  );
  assert.match(pushStep, /push: true/);
  assert.match(pushStep, /^ {10}provenance: false$/m);
  assert.match(pushStep, /^ {10}sbom: false$/m);
  assert.match(
    pushStep,
    /^ {10}labels: org\.opencontainers\.image\.revision=\$\{\{ github\.sha \}\}$/m,
  );
  // The job holds packages: write, so every action it runs is pinned to a
  // commit SHA rather than a mutable tag (pre-PR review R1-N1).
  const actions = [...workflow.matchAll(/^\s*(?:- )?uses: (\S+)/gm)].map(
    (match) => match[1],
  );
  assert.ok(actions.length > 0, 'no actions found in the workflow');
  for (const action of actions) {
    assert.match(action, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, action);
  }
});

test('the production image is multi-stage, health-checked, and non-root', async () => {
  const dockerfile = await readFile(dockerfileUrl, 'utf8');

  assert.equal((dockerfile.match(/^FROM /gm) ?? []).length, 4);
  assert.match(dockerfile, /RUN npm run build/);
  assert.match(dockerfile, /RUN npm prune --omit=dev/);
  assert.match(dockerfile, /^USER node$/m);
  assert.match(dockerfile, /^HEALTHCHECK /m);
  assert.match(
    dockerfile,
    /^COPY --chown=node:node --from=build \/app\/src\/content\/giveaway-award-catalog\.json \.\/src\/content\/giveaway-award-catalog\.json$/m,
  );
  assert.match(
    dockerfile,
    /CMD \["sh", "-c", "node \.\/src\/server\/config\.ts && exec node \.\/dist\/server\/entry\.mjs"\]/,
  );
});

test('the production migration entry point resolves under native Node TypeScript', async () => {
  const environment = { ...process.env };
  delete environment.MIGRATION_DATABASE_URL;
  delete environment.VELSKINS_APP_DB_PASSWORD;

  await assert.rejects(
    execFileAsync(process.execPath, [migrationRunnerUrl.pathname], {
      env: environment,
    }),
    (error) => {
      assert.match(error.stderr, /MIGRATION_DATABASE_URL is required/);
      assert.doesNotMatch(error.stderr, /ERR_MODULE_NOT_FOUND/);
      return true;
    },
  );
});

test('production Compose uses the SHA image and hard-disables swap', async () => {
  const config = await renderedProductionCompose();
  const expectedServices = [
    'app',
    'caddy',
    'maintenance',
    'migrate',
    'postgres',
    'umami',
  ];

  assert.deepEqual(Object.keys(config.services).sort(), expectedServices);
  assert.equal(
    config.services.app.image,
    `ghcr.io/example/velskins-prelaunch:${sha}`,
  );
  assert.equal(config.services.migrate.image, config.services.app.image);
  assert.equal(config.services.maintenance.image, config.services.app.image);
  for (const key of [
    'ADMIN_CREDENTIAL',
    'ADMIN_TOTP_SECRET',
    'DATABASE_URL',
    'EMAIL_BASE_URL',
    'EMAIL_TOKEN_SECRET',
    'IP_PREFIX_PEPPER',
    'REFERRAL_SIGNING_SECRET',
    'RESEND_API_KEY',
    'RESEND_WEBHOOK_SECRET',
    'BREVO_WEBHOOK_TOKEN',
    'RESEND_DKIM_EXPECTED_VALUE',
    'RESEND_KEY_MODE',
    'RESEND_RSEND_CNAME_EXPECTED_TARGET',
    'RESEND_SENDING_DOMAIN',
    'RESEND_SEND_CNAME_EXPECTED_TARGET',
    'TURNSTILE_SECRET_KEY',
    'WEEKLY_SEND_UTC',
  ]) {
    assert.notEqual(
      config.services.app.environment[key],
      undefined,
      `production app is missing ${key}`,
    );
  }

  for (const service of expectedServices) {
    const definition = config.services[service];
    assert.ok(definition.mem_limit > 0, `${service} has no memory limit`);
    assert.equal(
      definition.memswap_limit,
      definition.mem_limit,
      `${service} does not disable swap`,
    );
  }

  assert.equal(config.services.app.ports, undefined);
  assert.equal(config.services.maintenance.ports, undefined);
  assert.deepEqual(Object.keys(config.services.maintenance.environment), [
    'BREVO_API_KEY',
    'BREVO_DAILY_CAP',
    'BREVO_LIST_ID',
    'BREVO_SENDING_DOMAIN',
    'BREVO_TIER',
    'BREVO_WEBHOOK_TOKEN',
    'DATABASE_URL',
    'DRAND_CHAIN_HASH',
    'DRAND_CHAIN_PUBLIC_KEY',
    'DRAND_RELAY_URLS',
    'EMAIL_BASE_URL',
    'EMAIL_TOKEN_SECRET',
    'GIVEAWAY_SANCTIONED_COUNTRIES',
    'GIVEAWAY_SUBSTITUTION_DAYS',
    // GATE-8: the partner-form intake job runs in maintenance and reads the
    // IP-velocity settings.
    'IP_VELOCITY_THRESHOLD',
    'IP_VELOCITY_WINDOW_MINUTES',
    'NODE_ENV',
    'P1_ALERT_WEBHOOK_TOKEN',
    'P1_ALERT_WEBHOOK_URL',
    // E11.7-13: the partner digest's schedule, read by the maintenance worker.
    'PARTNER_DIGEST_CADENCE',
    'PARTNER_DIGEST_SEND_UTC',
    'REFERRAL_ATTRIBUTION_BASELINE_DAYS',
    'REFERRAL_ATTRIBUTION_COHORT_HOURS',
    'REFERRAL_ATTRIBUTION_DROP_PERCENT',
    'REFERRAL_ATTRIBUTION_MINIMUM_SIGNUPS',
    'RESEND_API_KEY',
    'RESEND_DAILY_CAP',
    'RESEND_DKIM_EXPECTED_VALUE',
    'RESEND_KEY_MODE',
    'RESEND_RSEND_CNAME_EXPECTED_TARGET',
    'RESEND_SENDING_DOMAIN',
    'RESEND_SEND_CNAME_EXPECTED_TARGET',
    'RESEND_TIER',
    'RESEND_WEBHOOK_GAP_MINUTES',
    'RESEND_WEBHOOK_SECRET',
    'SEED_TEST_CONFIG_PATH',
    'VERIFICATION_RATE_BASELINE_DAYS',
    'VERIFICATION_RATE_COHORT_HOURS',
    'VERIFICATION_RATE_COLLAPSE_PERCENT',
    'VERIFICATION_RATE_MINIMUM_SIGNUPS',
    'WAITLIST_LIVE_AT',
    'WEEKLY_SEND_UTC',
  ]);
  assert.equal(config.services.postgres.ports, undefined);
  assert.equal(config.services.umami.ports, undefined);
  assert.equal(config.networks.backend.internal, true);
  assert.notEqual(config.networks.outbound.internal, true);
  assert.deepEqual(Object.keys(config.services.app.networks), [
    'backend',
    'outbound',
  ]);
  assert.deepEqual(Object.keys(config.services.maintenance.networks), [
    'backend',
    'outbound',
  ]);
  // E12-04: PostgreSQL reaches R2 for WAL archiving and backups, so it joins
  // the outbound network as well; it still publishes no port.
  assert.deepEqual(Object.keys(config.services.postgres.networks), [
    'backend',
    'outbound',
  ]);
  assert.deepEqual(Object.keys(config.services.caddy.ports).length, 2);
});

test('production PostgreSQL archives WAL to the R2 repository with encryption on (E12-04)', async () => {
  const config = await renderedProductionCompose();
  const postgres = config.services.postgres;
  assert.equal(
    postgres.build.dockerfile,
    'postgres-pgbackrest-production.Dockerfile',
  );
  assert.match(postgres.build.context, /infra\/backups$/u);
  assert.deepEqual(postgres.command, [
    'postgres',
    '-c',
    'archive_mode=on',
    '-c',
    'archive_command=pgbackrest --stanza=velskins archive-push %p',
    '-c',
    'archive_timeout=300',
    '-c',
    'wal_level=replica',
  ]);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(postgres.environment).filter(([key]) =>
        key.startsWith('PGBACKREST_'),
      ),
    ),
    {
      PGBACKREST_PG1_USER: 'velskins_owner',
      PGBACKREST_PROCESS_MAX: '4',
      PGBACKREST_REPO1_BUNDLE: 'y',
      PGBACKREST_REPO1_CIPHER_PASS: 'test-backup-passphrase',
      PGBACKREST_REPO1_PATH: '/pgbackrest',
      PGBACKREST_REPO1_S3_BUCKET: 'valstara-backups-test',
      PGBACKREST_REPO1_S3_ENDPOINT: 'r2.example.test',
      PGBACKREST_REPO1_S3_KEY: 'test-r2-access-key',
      PGBACKREST_REPO1_S3_KEY_SECRET: 'test-r2-secret-key',
      PGBACKREST_REPO1_S3_REGION: 'auto',
      PGBACKREST_REPO1_S3_URI_STYLE: 'path',
      PGBACKREST_REPO1_TYPE: 's3',
    },
  );
  assert.ok(
    postgres.volumes.every((volume) => volume.target !== '/var/lib/pgbackrest'),
    'production keeps no local backup repository',
  );

  const pgbackrestConf = await readFile(
    new URL('../infra/backups/pgbackrest.conf', import.meta.url),
    'utf8',
  );
  assert.match(pgbackrestConf, /^repo1-cipher-type=aes-256-cbc$/mu);
  assert.match(pgbackrestConf, /^repo1-retention-full=2$/mu);

  // Each backup setting is required: a missing one stops the stack instead
  // of starting a database that archives nowhere.
  for (const key of [
    'BACKUP_R2_ACCESS_KEY_ID',
    'BACKUP_R2_BUCKET',
    'BACKUP_R2_ENDPOINT',
    'BACKUP_R2_SECRET_ACCESS_KEY',
    'PGBACKREST_REPO1_CIPHER_PASS',
  ]) {
    const environment = { ...composeEnvironment };
    delete environment[key];
    await assert.rejects(
      execFileAsync(
        'docker',
        ['compose', '-f', composeUrl.pathname, 'config', '--quiet'],
        { env: environment },
      ),
      (error) => {
        assert.match(error.stderr, new RegExp(`${key} is required`, 'u'));
        return true;
      },
    );
  }
});

test('Caddy rejects direct peers and actively health-gates the app', async () => {
  const caddyfile = await readFile(caddyUrl, 'utf8');
  const cloudflareRanges = [
    '173.245.48.0/20',
    '103.21.244.0/22',
    '103.22.200.0/22',
    '103.31.4.0/22',
    '141.101.64.0/18',
    '108.162.192.0/18',
    '190.93.240.0/20',
    '188.114.96.0/20',
    '197.234.240.0/22',
    '198.41.128.0/17',
    '162.158.0.0/15',
    '104.16.0.0/13',
    '104.24.0.0/14',
    '172.64.0.0/13',
    '131.0.72.0/22',
    '2400:cb00::/32',
    '2606:4700::/32',
    '2803:f800::/32',
    '2405:b500::/32',
    '2405:8100::/32',
    '2a06:98c0::/29',
    '2c0f:f248::/32',
  ];

  for (const range of cloudflareRanges) {
    assert.ok(caddyfile.includes(range), `missing Cloudflare range ${range}`);
  }

  assert.match(caddyfile, /@not_cloudflare not remote_ip/);
  assert.match(caddyfile, /respond @not_cloudflare 403/);

  // Caddy reorders site-block directives, and `redir` and `handle` sort ahead
  // of `respond`, so a top-level `import cloudflare_only` never runs once a
  // site block proxies through `handle` (found on the host in E12-01). Each
  // site block must hold its handlers in one `route`, which keeps written
  // order, and the Cloudflare-only check must be that route's first line.
  const siteBlocks = [
    ...caddyfile.matchAll(/^(https?:\/\/\S+) \{\n([\s\S]*?)^\}$/gmu),
  ];
  assert.deepEqual(
    siteBlocks.map(([, address]) => address),
    ['http://{$SITE_HOST}', 'https://{$SITE_HOST}'],
  );
  for (const [, address, body] of siteBlocks) {
    const directives = body
      .split('\n')
      .filter((line) => /^\t\S/u.test(line))
      .map((line) => line.trim());
    const handlers = directives.filter((line) => !line.startsWith('tls '));
    assert.deepEqual(
      handlers,
      ['route {', '}'],
      `${address} has a handler outside its route`,
    );
    assert.match(
      body,
      /^\troute \{\n\t\timport cloudflare_only\n/mu,
      `${address} does not check for Cloudflare first`,
    );
  }

  assert.match(caddyfile, /tls \/run\/secrets\/caddy_origin_cert/);
  assert.match(caddyfile, /health_uri \//);
  // E12-06: the host stalls for up to 2.7 s on a cached page at idle.
  assert.match(caddyfile, /health_timeout 5s/);
  assert.match(caddyfile, /health_fails 3/);
  assert.match(caddyfile, /health_passes 2/);
});

// GATE-1 run 1 (G1-1-B1): Astro 7.4 reads X-Forwarded-For, and keeps the Host,
// only for a host in security.allowedDomains. Caddy forwards the production
// SITE_HOST, so a mismatch makes every visitor share Caddy's address in rate
// limits and IP-prefix hashes.
test('the app trusts forwarded client addresses for the host production Caddy serves', async () => {
  const config = await renderedProductionCompose();
  const siteHost = config.services.caddy.environment.SITE_HOST;
  const campaign = JSON.parse(
    await readFile(new URL('../config/campaign.json', import.meta.url), 'utf8'),
  );
  assert.equal(siteHost, campaign.site.canonicalHost);
  const { default: astroConfig } = await import('../astro.config.mjs');
  const hostnames = (astroConfig.security?.allowedDomains ?? []).map(
    ({ hostname }) => hostname,
  );
  assert.ok(
    hostnames.includes(siteHost),
    `allowedDomains ${JSON.stringify(hostnames)} omits ${siteHost}`,
  );
  assert.deepEqual(
    hostnames.filter((hostname) => /valstara/iu.test(hostname)),
    [],
  );
});
