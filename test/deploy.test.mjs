import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { clearTimeout, setTimeout } from 'node:timers';

import { productionTestEnvironment } from '../infra/compose/production-test-environment.mjs';
import { productionResendSendingDomain } from '../src/server/config.ts';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';

const deployUrl = new URL('../infra/deploy/deploy.sh', import.meta.url);
const rollbackUrl = new URL('../infra/deploy/rollback.sh', import.meta.url);
const productionComposeUrl = new URL(
  '../infra/compose/docker-compose.production.yml',
  import.meta.url,
);
const dockerfileUrl = new URL('../Dockerfile', import.meta.url);
const campaignSettingsUrl = new URL('../config/campaign.json', import.meta.url);
const oldImage =
  'ghcr.io/example/velskins-prelaunch:1111111111111111111111111111111111111111';
const newImage =
  'ghcr.io/example/velskins-prelaunch:2222222222222222222222222222222222222222';
const migrationModuleUrl = new URL(
  '../src/server/db/migration.ts',
  import.meta.url,
).href;
const drillCommandTimeoutMs = 45_000;
const drillImageBuildTimeoutMs = 5 * 60_000;
const checksumMismatchProgram = `
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runMigrations } from '${migrationModuleUrl}';

const directory = await mkdtemp(join(tmpdir(), 'velskins-checksum-mismatch-'));
const filename = '0001-checksum.sql';

try {
  const appliedSql = 'SELECT 1;\\n';
  const appliedChecksum = createHash('sha256').update(appliedSql).digest('hex');
  await writeFile(join(directory, filename), appliedSql);
  await writeFile(join(directory, filename), 'SELECT 2;\\n');

  const connection = {
    async execute() {},
    async list() {
      return [{ filename }];
    },
    async readOne(query) {
      if (query.text.includes('SELECT checksum FROM migration_ledger')) {
        return { checksum: appliedChecksum };
      }
      return undefined;
    },
    release() {},
  };
  const database = {
    async connect() {
      return connection;
    },
  };

  await runMigrations(database, {
    applicationRolePassword: 'test-password',
    directory,
    release: '2222222222222222222222222222222222222222',
  });
  process.exitCode = 1;
} catch (error) {
  if (error instanceof Error) {
    console.error(error.message);
  }
  process.exitCode = 1;
} finally {
  await rm(directory, { force: true, recursive: true });
}
`;

async function run(command, arguments_, options = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = process.hrtime.bigint();
    const { timeoutMs = drillCommandTimeoutMs, ...spawnOptions } = options;
    const child = spawn(command, arguments_, spawnOptions);
    let stderr = '';
    let stdout = '';
    let timedOut = false;
    let killTimer;
    const timeout =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
            killTimer = setTimeout(() => child.kill('SIGKILL'), 5_000);
          }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
      if (killTimer !== undefined) {
        clearTimeout(killTimer);
      }
      if (process.env.VELSKINS_E107_DRILL_DIAGNOSTICS === '1') {
        process.stderr.write(
          `[E1-07 drill] ${command} ${arguments_.join(' ')} completed in ${Math.round(Number(process.hrtime.bigint() - startedAt) / 1_000_000)}ms\n`,
        );
      }
      resolve({ code, stderr, stdout, timedOut });
    });
  });
}

async function runChecked(command, arguments_, options) {
  const result = await run(command, arguments_, {
    ...options,
    timeoutMs: options?.timeoutMs ?? drillCommandTimeoutMs,
  });
  assert.equal(
    result.timedOut,
    false,
    `${command} ${arguments_.join(' ')} timed out after ${options?.timeoutMs ?? drillCommandTimeoutMs}ms:\n${result.stderr}${result.stdout}`,
  );
  assert.equal(
    result.code,
    0,
    `${command} ${arguments_.join(' ')} failed:\n${result.stderr}${result.stdout}`,
  );
  return result;
}

async function reserveLoopbackPort() {
  const net = await import('node:net');
  const server = net.createServer();

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const { port } = address;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function compose(
  project,
  environment,
  arguments_,
  timeoutMs = drillCommandTimeoutMs,
) {
  const result = await run(
    'docker',
    [
      'compose',
      '-p',
      project,
      '-f',
      productionComposeUrl.pathname,
      ...arguments_,
    ],
    { env: environment, timeoutMs },
  );
  if (result.code !== 0 || result.timedOut) {
    const logs = await run(
      'docker',
      [
        'compose',
        '-p',
        project,
        '-f',
        productionComposeUrl.pathname,
        'logs',
        'migrate',
        'app',
      ],
      { env: environment },
    );
    assert.fail(
      `docker compose ${arguments_.join(' ')} ${result.timedOut ? `timed out after ${timeoutMs}ms` : 'failed'}:\n${result.stderr}${result.stdout}\n${logs.stderr}${logs.stdout}`,
    );
  }
  return result;
}

async function createFixture(options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'velskins-e107-'));
  const auditFile = join(directory, 'audit', 'deploy-audit.jsonl');
  const commandLog = join(directory, 'docker.log');
  const dockerPath = join(directory, 'docker');
  const statePath = join(directory, 'state');
  const composeFile = join(directory, 'compose.yml');
  const checksumMismatchPath = join(directory, 'checksum-mismatch.mjs');
  const currentImage = options.currentImage ?? oldImage;

  await writeFile(composeFile, 'services: {}\n');
  await writeFile(statePath, currentImage);
  await writeFile(checksumMismatchPath, checksumMismatchProgram);
  await writeFile(
    dockerPath,
    `#!/bin/sh
set -eu
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
state=$(cat "$FAKE_DOCKER_STATE")
case "$*" in
  *'compose '*" ps -q app")
    if [ "${options.noServingContainer ? '1' : '0'}" = 0 ]; then
      printf '%s\\n' app-container
    fi
    ;;
  *'inspect --format {{.Config.Image}}'*) printf '%s\\n' "$state" ;;
  *'inspect --format {{.State.Health.Status}}'*candidate*) printf '%s\\n' "${options.candidateHealth ?? 'healthy'}" ;;
  *'inspect --format {{.State.Health.Status}}'*) printf '%s\\n' "${options.currentHealth ?? options.restartHealth ?? 'healthy'}" ;;
  *'compose '*" pull app migrate"*)
    if [ "${options.pullFails ? '1' : '0'}" = 1 ]; then exit 1; fi
    ;;
  *'compose '*" run --rm migrate"*)
    if [ "${options.checksumMismatch ? '1' : '0'}" = 1 ]; then
      node --import tsx "$FAKE_CHECKSUM_MISMATCH_FIXTURE"
      exit $?
    fi
    if [ "${options.migrationFails ? '1' : '0'}" = 1 ]; then exit 1; fi
    printf '%s\\n' 'Applied migrations: 0004-deployment-audit.sql'
    ;;
  *'compose '*" exec -T postgres psql"*) printf '%s\\n' '["0004-deployment-audit.sql"]' ;;
  *'compose '*" up -d --no-deps --force-recreate app"*)
    image=$(printf '%s' "$VELSKINS_IMAGE")
    printf '%s\\n' "$image" > "$FAKE_DOCKER_STATE"
    ;;
esac
`,
  );
  await run('chmod', ['+x', dockerPath]);

  const environment = {
    ...process.env,
    DEPLOY_AUDIT_FILE: auditFile,
    DEPLOY_COMPOSE_FILE: composeFile,
    DEPLOY_HEALTH_POLL_SECONDS: '1',
    DEPLOY_HEALTH_TIMEOUT_SECONDS: '1',
    FAKE_DOCKER_LOG: commandLog,
    FAKE_DOCKER_STATE: statePath,
    FAKE_CHECKSUM_MISMATCH_FIXTURE: checksumMismatchPath,
    PATH: `${directory}:${process.env.PATH}`,
    VELSKINS_DB_USER: 'velskins_owner',
  };

  return {
    auditFile,
    commandLog,
    directory,
    environment,
    async dispose() {
      await rm(directory, { force: true, recursive: true });
    },
  };
}

test('a staged bad image fails its candidate health gate while the previous release remains serving and is audited', async () => {
  const fixture = await createFixture({ candidateHealth: 'unhealthy' });

  try {
    const result = await run('sh', [deployUrl.pathname, newImage], {
      env: fixture.environment,
    });
    const commands = await readFile(fixture.commandLog, 'utf8');
    const records = await readFile(fixture.auditFile, 'utf8');

    assert.equal(result.code, 1);
    assert.match(result.stderr, /previous app remains serving/);
    assert.doesNotMatch(commands, /up -d --no-deps --force-recreate app/);
    assert.match(
      records,
      /"image":"ghcr.io\/example\/velskins-prelaunch:2222222222222222222222222222222222222222"/,
    );
    assert.match(records, /"migrations":\["0004-deployment-audit.sql"\]/);
    assert.match(records, /"outcome":"candidate_health_failed"/);
  } finally {
    await fixture.dispose();
  }
});

test('an induced applied-migration checksum mismatch aborts before a candidate or restart and persists the failed attempt', async () => {
  const fixture = await createFixture({ checksumMismatch: true });

  try {
    const result = await run('sh', [deployUrl.pathname, newImage], {
      env: fixture.environment,
    });
    const commands = await readFile(fixture.commandLog, 'utf8');
    const records = await readFile(fixture.auditFile, 'utf8');

    assert.equal(result.code, 1);
    assert.match(
      result.stderr,
      /Applied migration checksum does not match: 0001-checksum.sql/,
    );
    assert.match(result.stderr, /Migration failed/);
    assert.doesNotMatch(commands, /run -d --no-deps --name/);
    assert.doesNotMatch(commands, /up -d --no-deps --force-recreate app/);
    assert.match(records, /"migrations":\["0004-deployment-audit.sql"\]/);
    assert.match(records, /"outcome":"migration_failed"/);
  } finally {
    await fixture.dispose();
  }
});

test(
  'the local production-Compose drill pulls, migrates, health-gates, and restores without measuring an RTO',
  {},
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'velskins-e107-drill-'));
    const certificate = join(directory, 'origin-cert.pem');
    const privateKey = join(directory, 'origin-key.pem');
    const auditFile = join(directory, 'audit', 'deploy-audit.jsonl');
    const migrationPath = join(directory, '9999-local-deployment-drill.sql');
    const initialDockerfile = join(directory, 'Dockerfile.initial');
    const deployedDockerfile = join(directory, 'Dockerfile.deployed');
    const unhealthyDockerfile = join(directory, 'Dockerfile.unhealthy');
    const invalidSettingsDockerfile = join(
      directory,
      'Dockerfile.invalid-settings',
    );
    const invalidSettingsFile = join(directory, 'campaign.invalid.json');
    const suffix = `${process.pid}-${Date.now()}`;
    const project = `velskins-prelaunch-e107-drill-${suffix}`;
    const registry = `velskins-e107-registry-${suffix}`;
    const registryPort = await reserveLoopbackPort();
    const repository = `localhost:${registryPort}/velskins-prelaunch-e107-drill-${suffix}`;
    const initialRelease = '1111111111111111111111111111111111111111';
    const deployedRelease = '2222222222222222222222222222222222222222';
    const unhealthyRelease = '3333333333333333333333333333333333333333';
    const invalidSettingsRelease = '4444444444444444444444444444444444444444';
    const sourceImage = `${repository}:source`;
    const initialImage = `${repository}:${initialRelease}`;
    const deployedImage = `${repository}:${deployedRelease}`;
    const unhealthyImage = `${repository}:${unhealthyRelease}`;
    const invalidSettingsImage = `${repository}:${invalidSettingsRelease}`;
    const siteHost = 'velskins.com';
    const {
      BREVO_WEBHOOK_TOKEN,
      IP_PREFIX_PEPPER,
      RESEND_WEBHOOK_SECRET,
      TURNSTILE_SECRET_KEY,
    } = productionTestEnvironment();
    const environment = {
      ...process.env,
      BREVO_WEBHOOK_TOKEN,
      IP_PREFIX_PEPPER,
      RESEND_WEBHOOK_SECRET,
      TURNSTILE_SECRET_KEY,
      ADMIN_CREDENTIAL: 'production-drill-admin-credential-32-chars',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      // E12-04: an unresolvable R2 endpoint; archive-push fails closed.
      BACKUP_R2_ACCESS_KEY_ID: 'local-production-drill-r2-key',
      BACKUP_R2_BUCKET: 'velskins-backups-drill',
      BACKUP_R2_ENDPOINT: 'r2.example.test',
      BACKUP_R2_SECRET_ACCESS_KEY: 'local-production-drill-r2-secret',
      CADDY_ORIGIN_CERT_PATH: certificate,
      CADDY_ORIGIN_KEY_PATH: privateKey,
      COMPOSE_PROJECT_NAME: project,
      DEPLOY_AUDIT_FILE: auditFile,
      DEPLOY_COMPOSE_FILE: productionComposeUrl.pathname,
      DEPLOY_HEALTH_POLL_SECONDS: '1',
      DEPLOY_HEALTH_TIMEOUT_SECONDS: '10',
      P1_ALERT_WEBHOOK_TOKEN: 'local-production-drill-alert-token',
      P1_ALERT_WEBHOOK_URL: 'https://alerts.example.test/velskins',
      PGBACKREST_REPO1_CIPHER_PASS: 'local-production-drill-backup-passphrase',
      REFERRAL_SIGNING_SECRET: 'local-production-drill-referral-secret',
      RESEND_API_KEY: 'local-production-drill-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=local-production-drill-public-key',
      RESEND_KEY_MODE: 'live',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      RESEND_SENDING_DOMAIN: productionResendSendingDomain,
      EMAIL_BASE_URL: `https://${siteHost}`,
      EMAIL_TOKEN_SECRET: 'local-production-drill-email-token-secret-32-chars',
      SITE_HOST: siteHost,
      UMAMI_APP_SECRET: 'local-production-drill-umami-secret',
      UMAMI_DB_PASSWORD: 'local-production-drill-umami-password',
      UMAMI_DB_USER: 'velskins_umami',
      VELSKINS_APP_DB_PASSWORD: 'local-production-drill-app-password',
      VELSKINS_DB_PASSWORD: 'local-production-drill-owner-password',
      VELSKINS_DB_USER: 'velskins_owner',
      VELSKINS_IMAGE: initialImage,
      VELSKINS_RELEASE: initialRelease,
      WEEKLY_SEND_UTC: '2@09:00',
    };

    try {
      await compose(project, environment, ['config', '--quiet']);
      await runChecked('openssl', [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        privateKey,
        '-out',
        certificate,
        '-days',
        '1',
        '-subj',
        `/CN=${siteHost}`,
        '-addext',
        `subjectAltName=DNS:${siteHost}`,
      ]);
      await removeOrphanedContainers();
      await runChecked('docker', [
        'run',
        '--detach',
        ...containerOwnerArguments(),
        '--rm',
        '--name',
        registry,
        '--publish',
        `127.0.0.1:${registryPort}:5000`,
        'registry:2',
      ]);
      await writeFile(
        migrationPath,
        'CREATE TABLE local_deployment_drill_marker (id integer PRIMARY KEY);\n',
      );
      // The drill gates on the image's own probe, with shorter timings.
      const shippedProbe = (await readFile(dockerfileUrl, 'utf8')).match(
        /^HEALTHCHECK [^\n]*\\\n\s*(CMD \[[^\n]*\])$/mu,
      )?.[1];
      assert.ok(shippedProbe, 'the Dockerfile declares a HEALTHCHECK command');
      await writeFile(
        initialDockerfile,
        `FROM ${sourceImage}\nHEALTHCHECK --interval=1s --timeout=1s --start-period=0s --retries=2 ${shippedProbe}\n`,
      );
      await writeFile(
        deployedDockerfile,
        `FROM ${initialImage}\nUSER root\nCOPY --chown=node:node 9999-local-deployment-drill.sql /app/src/server/db/migrations/9999-local-deployment-drill.sql\nUSER node\n`,
      );
      await runChecked('docker', ['build', '--tag', sourceImage, '.'], {
        timeoutMs: drillImageBuildTimeoutMs,
      });
      await runChecked(
        'docker',
        [
          'build',
          '--file',
          initialDockerfile,
          '--tag',
          initialImage,
          directory,
        ],
        { timeoutMs: drillImageBuildTimeoutMs },
      );
      await runChecked(
        'docker',
        [
          'build',
          '--tag',
          deployedImage,
          '--file',
          deployedDockerfile,
          directory,
        ],
        { timeoutMs: drillImageBuildTimeoutMs },
      );
      await writeFile(
        unhealthyDockerfile,
        `FROM ${deployedImage}\nHEALTHCHECK --interval=1s --timeout=1s --start-period=0s --retries=1 CMD ["sh", "-c", "exit 1"]\n`,
      );
      await runChecked(
        'docker',
        [
          'build',
          '--file',
          unhealthyDockerfile,
          '--tag',
          unhealthyImage,
          directory,
        ],
        { timeoutMs: drillImageBuildTimeoutMs },
      );

      const campaign = JSON.parse(await readFile(campaignSettingsUrl, 'utf8'));
      campaign.fees.sellerFeeBps = 'invalid';
      await writeFile(invalidSettingsFile, JSON.stringify(campaign));
      await writeFile(
        invalidSettingsDockerfile,
        `FROM ${deployedImage}\nCOPY --chown=node:node campaign.invalid.json /app/config/campaign.json\n`,
      );
      await runChecked(
        'docker',
        [
          'build',
          '--file',
          invalidSettingsDockerfile,
          '--tag',
          invalidSettingsImage,
          directory,
        ],
        { timeoutMs: drillImageBuildTimeoutMs },
      );
      for (const image of [
        initialImage,
        deployedImage,
        unhealthyImage,
        invalidSettingsImage,
      ]) {
        await runChecked('docker', ['push', image]);
      }
      await runChecked('docker', [
        'image',
        'rm',
        sourceImage,
        invalidSettingsImage,
        unhealthyImage,
        deployedImage,
        initialImage,
      ]);

      // A cold runner compiles pgBackRest. Use the image build budget before
      // starting the existing service readiness deadline.
      await compose(
        project,
        environment,
        ['build', 'postgres'],
        drillImageBuildTimeoutMs,
      );
      await compose(project, environment, [
        'up',
        '--detach',
        '--wait',
        '--no-build',
        'postgres',
        'migrate',
        'app',
      ]);
      await runChecked('sh', [deployUrl.pathname, initialImage], {
        env: environment,
      });

      const absentBeforePull = await run('docker', [
        'image',
        'inspect',
        deployedImage,
      ]);
      assert.notEqual(
        absentBeforePull.code,
        0,
        'candidate image was already local',
      );
      await runChecked('sh', [deployUrl.pathname, deployedImage], {
        env: environment,
      });
      await runChecked('docker', ['image', 'inspect', deployedImage]);

      const migrations = await compose(project, environment, [
        'exec',
        '--no-TTY',
        'postgres',
        'psql',
        '-X',
        '-q',
        '-A',
        '-t',
        '-U',
        'velskins_owner',
        '-d',
        'velskins_waitlist',
        '-c',
        "SELECT filename FROM migration_ledger WHERE applied_by_release = '2222222222222222222222222222222222222222';",
      ]);
      assert.equal(migrations.stdout.trim(), '9999-local-deployment-drill.sql');

      const failedCandidate = await run(
        'sh',
        [deployUrl.pathname, unhealthyImage],
        {
          env: environment,
        },
      );
      assert.equal(failedCandidate.code, 1);
      assert.match(failedCandidate.stderr, /previous app remains serving/);
      const servingCandidate = await compose(project, environment, [
        'ps',
        '--quiet',
        'app',
      ]);
      const servingImage = await runChecked('docker', [
        'inspect',
        '--format',
        '{{.Config.Image}}',
        servingCandidate.stdout.trim(),
      ]);
      assert.equal(servingImage.stdout.trim(), deployedImage);

      const invalidSettingsCandidate = await run(
        'sh',
        [deployUrl.pathname, invalidSettingsImage],
        { env: environment },
      );
      assert.equal(
        invalidSettingsCandidate.code,
        1,
        invalidSettingsCandidate.stderr,
      );
      assert.match(
        invalidSettingsCandidate.stderr,
        /Candidate health check failed; the previous app remains serving/u,
      );
      const stillServing = await compose(project, environment, [
        'ps',
        '--quiet',
        'app',
      ]);
      assert.equal(stillServing.stdout.trim(), servingCandidate.stdout.trim());
      await runChecked('docker', [
        'exec',
        stillServing.stdout.trim(),
        ...JSON.parse(shippedProbe.slice('CMD '.length)),
      ]);

      // E12-03: the host's settings name no image or release; only
      // deploy.sh exports them. The host also sets no COMPOSE_PROJECT_NAME,
      // so Compose reads the project name from the file and interpolates it
      // first, before listing containers. With the variable set, Compose
      // v5.1 skips that, which hid the failure. A copy of the file under an
      // unused name, with the variable unset, reproduces the host lookup.
      const hostEnvironment = { ...environment };
      delete hostEnvironment.VELSKINS_IMAGE;
      delete hostEnvironment.VELSKINS_RELEASE;
      const absentComposeFile = join(directory, 'docker-compose.absent.yml');
      await writeFile(
        absentComposeFile,
        (await readFile(productionComposeUrl, 'utf8')).replace(
          /^name: .*$/mu,
          `name: ${project}-absent`,
        ),
      );
      const absentEnvironment = {
        ...hostEnvironment,
        DEPLOY_COMPOSE_FILE: absentComposeFile,
      };
      delete absentEnvironment.COMPOSE_PROJECT_NAME;
      const hostLookup = await run('sh', [rollbackUrl.pathname], {
        env: absentEnvironment,
      });
      assert.equal(hostLookup.code, 1);
      assert.doesNotMatch(hostLookup.stderr, /interpolating/u);
      assert.match(hostLookup.stderr, /No currently serving app container/u);
      await runChecked('sh', [rollbackUrl.pathname], { env: hostEnvironment });
      const restoredContainer = await compose(project, environment, [
        'ps',
        '--quiet',
        'app',
      ]);
      const restoredImage = await runChecked('docker', [
        'inspect',
        '--format',
        '{{.Config.Image}}',
        restoredContainer.stdout.trim(),
      ]);
      assert.equal(restoredImage.stdout.trim(), initialImage);

      const records = (await readFile(auditFile, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.ok(
        records.some(
          (record) =>
            record.image === deployedImage &&
            record.outcome === 'succeeded' &&
            record.migrations.includes('9999-local-deployment-drill.sql'),
        ),
      );
      assert.ok(
        records.some(
          (record) =>
            record.image === unhealthyImage &&
            record.outcome === 'candidate_health_failed',
        ),
      );
      assert.ok(
        records.some(
          (record) =>
            record.image === invalidSettingsImage &&
            record.outcome === 'candidate_health_failed',
        ),
      );
      assert.equal(records.at(-1).outcome, 'rollback_succeeded');
    } finally {
      await run(
        'docker',
        [
          'compose',
          '-p',
          project,
          '-f',
          productionComposeUrl.pathname,
          'down',
          '--volumes',
          '--remove-orphans',
        ],
        { env: environment },
      );
      await run('docker', ['rm', '--force', '--volumes', registry]);
      await run('docker', [
        'image',
        'rm',
        '--force',
        sourceImage,
        invalidSettingsImage,
        unhealthyImage,
        deployedImage,
        initialImage,
      ]);
      await rm(directory, { force: true, recursive: true });
    }
  },
);

test('a missing serving container is recorded before deployment aborts', async () => {
  const fixture = await createFixture({ noServingContainer: true });

  try {
    const result = await run('sh', [deployUrl.pathname, newImage], {
      env: fixture.environment,
    });
    const records = await readFile(fixture.auditFile, 'utf8');

    assert.equal(result.code, 1);
    assert.match(result.stderr, /No currently serving app container/);
    assert.match(records, /"migrations":\[\]/);
    assert.match(records, /"outcome":"no_serving_container"/);
  } finally {
    await fixture.dispose();
  }
});

test('an unhealthy current app is recorded before deployment aborts', async () => {
  const fixture = await createFixture({ currentHealth: 'unhealthy' });

  try {
    const result = await run('sh', [deployUrl.pathname, newImage], {
      env: fixture.environment,
    });
    const commands = await readFile(fixture.commandLog, 'utf8');
    const records = await readFile(fixture.auditFile, 'utf8');

    assert.equal(result.code, 1);
    assert.match(result.stderr, /current app is not healthy/);
    assert.doesNotMatch(commands, /pull app migrate/);
    assert.match(records, /"migrations":\[\]/);
    assert.match(records, /"outcome":"current_health_failed"/);
  } finally {
    await fixture.dispose();
  }
});

test('an image pull failure is recorded before deployment aborts', async () => {
  const fixture = await createFixture({ pullFails: true });

  try {
    const result = await run('sh', [deployUrl.pathname, newImage], {
      env: fixture.environment,
    });
    const commands = await readFile(fixture.commandLog, 'utf8');
    const records = await readFile(fixture.auditFile, 'utf8');

    assert.equal(result.code, 1);
    assert.match(result.stderr, /Image pull failed/);
    assert.doesNotMatch(commands, /run --rm migrate/);
    assert.match(records, /"migrations":\[\]/);
    assert.match(records, /"outcome":"image_pull_failed"/);
  } finally {
    await fixture.dispose();
  }
});
