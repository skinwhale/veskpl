import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

test('the local Compose stack has its own project, resources, host ports and database roles', async () => {
  const env = {
    ...process.env,
    ADMIN_CREDENTIAL: 'compose-config-only',
    ADMIN_TOTP_SECRET: 'compose-config-only',
    IP_PREFIX_PEPPER: 'compose-config-only',
    REFERRAL_SIGNING_SECRET: 'compose-config-only',
    RESEND_API_KEY: 'compose-config-only',
    TURNSTILE_SECRET_KEY: 'compose-config-only',
  };
  delete env.COMPOSE_PROJECT_NAME;
  delete env.POSTGRES_HOST_PORT;
  delete env.VELSKINS_DB_USER;
  delete env.UMAMI_DB_USER;
  const { stdout } = await execFileAsync(
    'docker',
    [
      'compose',
      '--env-file',
      '.env.example',
      '-f',
      'infra/compose/docker-compose.yml',
      'config',
      '--format',
      'json',
    ],
    { cwd: new URL('..', import.meta.url), env },
  );
  const { name, networks, services, volumes } = JSON.parse(stdout);

  assert.equal(name, 'velskins-prelaunch');
  for (const resources of [networks, volumes]) {
    for (const [key, resource] of Object.entries(resources)) {
      assert.equal(resource.name, `${name}_${key}`);
    }
  }
  assert.equal(
    volumes['pgbackrest-repository'].name,
    'velskins-prelaunch_pgbackrest-repository',
  );
  for (const service of Object.values(services)) {
    assert.equal(service.container_name, undefined);
  }
  const published = Object.entries(services)
    .flatMap(([service, config]) =>
      (config.ports ?? []).map(({ host_ip, published, target }) => [
        service,
        host_ip,
        Number(published),
        target,
      ]),
    )
    .sort(([left], [right]) => left.localeCompare(right));
  assert.deepEqual(published, [
    ['app', '127.0.0.1', 54321, 4321],
    ['caddy', '127.0.0.1', 58080, 8080],
    ['postgres', '127.0.0.1', 55432, 5432],
    ['umami', '127.0.0.1', 53000, 3000],
  ]);

  assert.equal(services.postgres.environment.POSTGRES_DB, 'velskins_waitlist');
  assert.equal(services.postgres.environment.POSTGRES_USER, 'velskins_owner');
  assert.equal(services.postgres.environment.UMAMI_DB_USER, 'velskins_umami');

  assert.ok(
    services.postgres.command.includes(
      'archive_command=pgbackrest --stanza=velskins archive-push %p',
    ),
  );
  const rehearsal = await readFile(
    new URL('../scripts/rehearse-cutover.ts', import.meta.url),
    'utf8',
  );
  const snapshotCommands = Array.from(
    rehearsal.matchAll(/'--stanza=([a-z0-9-]+)',\s*'(backup|info)'/gu),
    ([, stanza, command]) => [command, stanza],
  );
  assert.deepEqual(snapshotCommands, [
    ['backup', 'velskins'],
    ['info', 'velskins'],
  ]);

  for (const [connection, role, database] of [
    [
      services.app.environment.DATABASE_URL,
      'velskins_app',
      'velskins_waitlist',
    ],
    [
      services.maintenance.environment.DATABASE_URL,
      'velskins_app',
      'velskins_waitlist',
    ],
    [
      services.migrate.environment.MIGRATION_DATABASE_URL,
      'velskins_owner',
      'velskins_waitlist',
    ],
    [services.umami.environment.DATABASE_URL, 'velskins_umami', 'umami'],
  ]) {
    const url = new URL(connection);
    assert.equal(url.host, 'postgres:5432');
    assert.equal(url.username, role);
    assert.equal(url.pathname, `/${database}`);
  }
});
