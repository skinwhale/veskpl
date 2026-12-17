#!/usr/bin/env node

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { promisify } from 'node:util';

import {
  productionTestEnvironment,
  productionTestRelease,
} from './production-test-environment.mjs';
import { releaseHeaderName } from '../../src/server/release-header.ts';
import { waitFor } from './wait-for.mjs';

const execFileAsync = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../..', import.meta.url));
const composeFile = fileURLToPath(
  new URL('./docker-compose.production.yml', import.meta.url),
);
const project = `velskins-prelaunch-e1-06-${process.pid}`;
const cloudflareNetwork = `${project}-cloudflare`;
const release = productionTestRelease;
const image = `ghcr.io/local/velskins-prelaunch:${release}`;
const temporaryDirectory = await mkdtemp(
  join(tmpdir(), 'velskins-prelaunch-e1-06-'),
);
const certificate = join(temporaryDirectory, 'origin-cert.pem');
const privateKey = join(temporaryDirectory, 'origin-key.pem');

const environment = {
  ...process.env,
  ...productionTestEnvironment({ certificate, image, privateKey, release }),
  CADDY_BIND_ADDRESS: '127.0.0.1',
  CADDY_HTTP_PORT: '18080',
  CADDY_HTTPS_PORT: '18443',
};

async function run(command, args, options = {}) {
  const { stdout } = await execFileAsync(command, args, {
    cwd: projectRoot,
    env: environment,
    maxBuffer: 4 * 1024 * 1024,
    ...options,
  });
  return stdout.trim();
}

async function compose(args) {
  return run('docker', ['compose', '-p', project, '-f', composeFile, ...args]);
}

async function inspect(service) {
  const id = await compose(['ps', '--all', '--quiet', service]);
  assert.notEqual(id, '', `${service} has no container`);
  return JSON.parse(await run('docker', ['inspect', id])).at(0);
}

async function requestStatus(network, hostname, sourceIp) {
  return (await request(network, hostname, sourceIp)).status;
}

async function request(network, hostname, sourceIp) {
  const script = `
    const https = require('node:https');
    const request = https.request({
      headers: { host: 'velskins.com' },
      hostname: process.argv[1],
      method: 'GET',
      path: '/',
      rejectUnauthorized: false,
      servername: 'velskins.com',
    }, (response) => {
      response.resume();
      response.on('end', () =>
        process.stdout.write(
          JSON.stringify({
            release: response.headers[${JSON.stringify(releaseHeaderName.toLowerCase())}] ?? null,
            status: response.statusCode,
          }),
        ),
      );
    });
    request.on('error', (error) => {
      process.stderr.write(error.message);
      process.exitCode = 1;
    });
    request.end();
  `;
  const args = ['run', '--rm', '--network', network];
  if (sourceIp) {
    args.push('--ip', sourceIp);
  }
  args.push('node:22.23.5-bookworm-slim', 'node', '-e', script, hostname);
  return JSON.parse(await run('docker', args));
}

async function assertMemoryLimits() {
  for (const service of [
    'app',
    'caddy',
    'maintenance',
    'migrate',
    'postgres',
    'umami',
  ]) {
    const inspection = await inspect(service);
    const memory = inspection.HostConfig.Memory;
    assert.ok(memory > 0, `${service} has no hard memory limit`);
    assert.equal(
      inspection.HostConfig.MemorySwap,
      memory,
      `${service} does not disable swap`,
    );
  }
}

try {
  await run('openssl', [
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
    '/CN=velskins.com',
    '-addext',
    'subjectAltName=DNS:velskins.com',
  ]);
  await run('docker', ['build', '--tag', image, '.']);
  await compose(['up', '-d', '--wait']);

  await assertMemoryLimits();
  const appInspection = await inspect('app');
  const caddyInspection = await inspect('caddy');
  assert.equal(appInspection.Config.Image, image);
  assert.equal(appInspection.State.Health?.Status, 'healthy');
  assert.equal(caddyInspection.State.Health?.Status, 'healthy');

  await run('docker', [
    'network',
    'create',
    '--subnet',
    '173.245.48.0/24',
    cloudflareNetwork,
  ]);
  await run('docker', [
    'network',
    'connect',
    '--ip',
    '173.245.48.2',
    cloudflareNetwork,
    caddyInspection.Id,
  ]);

  assert.equal(
    await requestStatus(`${project}_backend`, 'caddy'),
    403,
    'a non-Cloudflare peer reached the origin',
  );
  const throughProxy = await request(
    cloudflareNetwork,
    '173.245.48.2',
    '173.245.48.3',
  );
  assert.equal(
    throughProxy.status,
    200,
    'a Cloudflare-range peer did not reach the healthy app',
  );
  // E12-03: the release is confirmed through the proxy by its identity.
  assert.equal(
    throughProxy.release,
    release,
    'the proxied response does not name the running release',
  );

  await compose(['stop', 'app']);
  await waitFor(
    'Caddy did not remove the unhealthy app',
    () => requestStatus(cloudflareNetwork, '173.245.48.2', '173.245.48.3'),
    503,
  );

  await compose(['start', 'app']);
  await waitFor(
    'the app container did not recover',
    async () => (await inspect('app')).State.Health?.Status,
    'healthy',
  );
  await waitFor(
    'Caddy did not return the recovered app to service',
    () => requestStatus(cloudflareNetwork, '173.245.48.2', '173.245.48.3'),
    200,
  );

  process.stdout.write(
    'Production image, Compose health gating, and Cloudflare-only origin assertions passed.\n',
  );
} finally {
  await compose(['down', '--volumes', '--remove-orphans']).catch(() => {});
  await run('docker', ['network', 'rm', cloudflareNetwork]).catch(() => {});
  await rm(temporaryDirectory, { force: true, recursive: true });
}
