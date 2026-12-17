import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const legacyName = /[a-z0-9._-]*valstara[a-z0-9._-]*/giu;
const legacySendingDomain = /(?:send|mail)\.valstara\.com$/iu;

test('workflow and infrastructure names use Velskins', async () => {
  const findings = [];
  for (const directory of ['.github', 'infra']) {
    const entries = await readdir(resolve(root, directory), {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries) {
      const path = resolve(entry.parentPath, entry.name);
      const name = relative(root, path);
      if (entry.name.match(legacyName)) findings.push(name);
      if (!entry.isFile()) continue;
      const content = await readFile(path, 'utf8');
      for (const match of content.matchAll(legacyName)) {
        if (!legacySendingDomain.test(match[0]))
          findings.push(`${name}: ${match[0]}`);
      }
    }
  }
  assert.deepEqual(findings.sort(), []);
});

test('every Cloudflare command requires the zone name and site origin', () => {
  for (const script of ['zone', 'assert-edge', 'assert-live-privacy']) {
    for (const missing of ['CLOUDFLARE_ZONE_NAME', 'SITE_ORIGIN']) {
      const env = {
        ...process.env,
        CLOUDFLARE_ZONE_NAME: 'zone.example.test',
        SITE_ORIGIN: 'https://site.example.test',
      };
      delete env[missing];
      const result = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          `await import('./infra/cloudflare/${script}.mjs')`,
        ],
        { cwd: root, env, encoding: 'utf8' },
      );
      assert.equal(result.status, 1, script);
      assert.match(
        result.stderr,
        new RegExp(`${missing} must be set`, 'u'),
        script,
      );
    }
  }
});
