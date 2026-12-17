import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { assertStack } from '../infra/compose/assert-stack.mjs';

test('Compose keeps dev-generated files off the host checkout', () => {
  const composeFile = (name) =>
    fileURLToPath(new URL(`../infra/compose/${name}`, import.meta.url));
  const base = ['-f', composeFile('docker-compose.yml')];
  for (const ci of [false, true]) {
    const files = ci
      ? [...base, '-f', composeFile('docker-compose.ci.yml')]
      : base;
    const { services } = JSON.parse(
      execFileSync('docker', [
        'compose',
        ...files,
        'config',
        '--format',
        'json',
      ]),
    );
    for (const name of ['app', 'migrate', 'maintenance']) {
      const mounts = new Map(
        services[name].volumes.map((mount) => [mount.target, mount]),
      );
      assert.equal(mounts.has('/workspace'), false, name);
      assert.equal(mounts.has('/workspace/.astro'), false, name);
      assert.equal(mounts.get('/workspace/src')?.type, 'bind', name);
      for (const mount of mounts.values()) {
        if (mount.type === 'bind')
          assert.equal(mount.read_only, true, `${name} ${mount.target}`);
      }
      const dependencies = mounts.get('/workspace/node_modules');
      assert.equal(dependencies?.type, ci ? 'bind' : 'volume', name);
      if (ci && name === 'app')
        assert.equal(mounts.get('/workspace/dist')?.type, 'bind');
    }
  }
});

test(
  'the running Compose stack enforces memory limits and database separation',
  { timeout: 30_000 },
  async () => {
    await assertStack();
  },
);
