import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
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

// GATE-1 run 1 (G1-1-B2): a workspace bind mount of a path the repository no
// longer tracks is a leftover of a removed feature. On a fresh checkout Docker
// creates the missing host directory itself, owned by root.
test('every workspace bind mount of the local stack names a path the repository tracks', async () => {
  const root = new URL('..', import.meta.url);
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
    { cwd: root, env },
  );
  const { services } = JSON.parse(stdout);
  const { stdout: top } = await execFileAsync(
    'git',
    ['rev-parse', '--show-toplevel'],
    { cwd: root },
  );
  const repository = top.trim();
  const checkout = await realpath(repository);
  const sources = new Set(
    Object.values(services).flatMap((service) =>
      (service.volumes ?? [])
        .filter(
          ({ type, target }) =>
            type === 'bind' &&
            (target === '/workspace' || target.startsWith('/workspace/')),
        )
        .map(({ source }) => source),
    ),
  );
  assert.ok(sources.size > 0, 'the stack binds paths into /workspace');
  for (const source of sources) {
    const path = relative(repository, source) || '.';
    assert.ok(
      isAbsolute(source) &&
        !isAbsolute(path) &&
        path !== '..' &&
        !path.startsWith(`..${sep}`),
      `${source} is outside the checkout`,
    );
    const { stdout: tracked } = await execFileAsync(
      'git',
      ['--literal-pathspecs', 'ls-files', '--', path],
      { cwd: root },
    );
    assert.notEqual(tracked.trim(), '', `${path} is not tracked`);
    const resolved = await realpath(source);
    assert.ok(
      resolved === checkout || resolved.startsWith(`${checkout}${sep}`),
      `${source} resolves outside the checkout`,
    );
  }
});
