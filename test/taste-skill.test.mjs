import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(
  new URL('./helpers/taste-skill-entry.mjs', import.meta.url),
);
const root = fileURLToPath(new URL('..', import.meta.url));

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "taste-skill O'Malley-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const home = join(directory, 'home');
  const personal = join(home, '.codex');
  const extra = join(directory, 'orchestrator');
  const bin = join(directory, 'bin');
  const upstream = join(directory, 'upstream');
  const skill = join(upstream, 'skills/taste-skill');
  const codexLog = join(directory, 'codex.log');
  const browserLog = join(directory, 'browser.log');
  const env = {
    ...process.env,
    HOME: home,
    CODEX_HOME: personal,
    PATH: [bin, process.env.PATH].join(delimiter),
    PLAYWRIGHT_BROWSERS_PATH: join(directory, 'browsers'),
    TASTE_FIXTURE_CODEX_LOG: codexLog,
    TASTE_FIXTURE_BROWSER_LOG: browserLog,
  };
  const chrome = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      'import { chromium } from "playwright"; console.log(chromium.executablePath())',
    ],
    { cwd: root, env, encoding: 'utf8' },
  ).trim();
  for (const path of [bin, dirname(chrome), join(skill, 'scripts')]) {
    mkdirSync(path, { recursive: true });
  }

  writeFileSync(
    join(bin, 'codex'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.join(' ') !== 'debug prompt-input ') process.exit(2);
const home = process.env.CODEX_HOME;
fs.appendFileSync(process.env.TASTE_FIXTURE_CODEX_LOG, home + '\\n');
const label = home === process.env.TASTE_FIXTURE_MISSING_CODEX ? 'other-skill' : 'design-taste-frontend';
console.log(JSON.stringify([{role: 'developer', content: [{text: '- ' + label + ': A skill (file: r0/' + label + '/SKILL.md)'}]}]));
`,
    { mode: 0o755 },
  );
  writeFileSync(
    chrome,
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$TASTE_FIXTURE_BROWSER_LOG"\n',
    { mode: 0o755 },
  );
  writeFileSync(
    join(skill, 'scripts/shoot.mjs'),
    `import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (!readFileSync(args[args.indexOf('--url') + 1], 'utf8').includes('<p>Chrome renders.</p>')) process.exit(2);
execFileSync(process.env.CHROME_PATH, ['fixture-render']);
writeFileSync(args[args.indexOf('--out') + 1], Buffer.from('89504e470d0a1a0a', 'hex'));
`,
  );

  const skillText = '---\nname: design-taste-frontend\n---\n';
  writeFileSync(join(skill, 'SKILL.md'), skillText);
  const git = (cwd, ...args) =>
    execFileSync(
      'git',
      [
        '-C',
        cwd,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { encoding: 'utf8' },
    ).trim();
  git(upstream, 'init', '--quiet');
  git(upstream, 'add', '.');
  git(upstream, 'commit', '--quiet', '-m', 'Pinned revision');
  const pin = {
    url: upstream,
    commit: git(upstream, 'rev-parse', 'HEAD'),
    skillHash: createHash('sha256').update(skillText).digest('hex'),
  };
  git(upstream, 'commit', '--quiet', '--allow-empty', '-m', 'Later revision');
  const cache = join(home, '.cache/valstara/taste-skill');
  const checkout = join(cache, pin.commit);
  const target = join(checkout, 'skills/taste-skill');
  const links = [
    join(home, '.claude'),
    personal,
    extra,
    join(home, '.agents'),
  ].map((folder) => join(folder, 'skills/design-taste-frontend'));
  function run(action, overrides = {}) {
    const result = spawnSync(
      process.execPath,
      [entry, JSON.stringify(pin), action, '--codex-home', extra],
      { env: { ...env, ...overrides }, encoding: 'utf8' },
    );
    assert.ifError(result.error);
    return result;
  }
  return {
    home,
    bin,
    run,
    git,
    upstream,
    checkout,
    target,
    cache,
    links,
    chrome,
    personal,
    extra,
    codexLog,
    browserLog,
  };
}

function passes(result) {
  assert.equal(result.status, 0, result.stderr);
}

function fails(result, reason) {
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, reason);
}

test('install checks out the exact pin and is idempotent; check probes both Codex homes and Chrome', (t) => {
  const {
    run,
    git,
    upstream,
    checkout,
    target,
    links,
    personal,
    extra,
    codexLog,
    browserLog,
  } = fixture(t);
  passes(run('install'));
  const inodes = links.map((link) => {
    assert.equal(readlinkSync(link), target);
    return lstatSync(link).ino;
  });
  assert.equal(
    git(checkout, 'rev-parse', 'HEAD'),
    git(upstream, 'rev-parse', 'HEAD^'),
  );
  const checkoutInode = lstatSync(checkout).ino;
  passes(run('install'));
  assert.equal(lstatSync(checkout).ino, checkoutInode);
  assert.deepEqual(
    links.map((link) => lstatSync(link).ino),
    inodes,
  );
  passes(run('check'));
  assert.deepEqual(readFileSync(codexLog, 'utf8').trim().split('\n'), [
    personal,
    extra,
  ]);
  assert.equal(
    readFileSync(browserLog, 'utf8'),
    '--version\n--version\nfixture-render\n',
  );
});

test('install leaves a foreign link, a dangling link and a real folder in place', (t) => {
  const { run, links, upstream } = fixture(t);
  const [first] = links;
  mkdirSync(dirname(first), { recursive: true });
  for (const destination of [upstream, join(upstream, 'missing')]) {
    symlinkSync(destination, first);
    fails(
      run('install'),
      /Existing skill entry.*points elsewhere.*Left in place/,
    );
    assert.equal(readlinkSync(first), destination);
    rmSync(first);
  }
  mkdirSync(first);
  writeFileSync(join(first, 'keep'), 'untouched');
  fails(run('install'), /Existing skill entry.*real folder.*Left in place/);
  assert.equal(readFileSync(join(first, 'keep'), 'utf8'), 'untouched');
});

test('a wrong cached commit or altered pinned skill is refused by install and check', (t) => {
  const { run, git, upstream, checkout, target } = fixture(t);
  passes(run('install'));
  const head = git(checkout, 'rev-parse', 'HEAD');
  git(checkout, 'fetch', '--quiet', upstream, 'HEAD');
  git(checkout, 'checkout', '--quiet', '--detach', 'FETCH_HEAD');
  for (const action of ['install', 'check'])
    fails(run(action), /Wrong cached commit/);
  git(checkout, 'checkout', '--quiet', '--detach', head);
  writeFileSync(join(target, 'SKILL.md'), 'changed');
  for (const action of ['install', 'check'])
    fails(run(action), /Cached SKILL\.md hash mismatch/);
});

test('check reports missing cache, missing link, missing discovery and missing or failing Chrome', (t) => {
  const { run, target, links, cache, extra, chrome } = fixture(t);
  fails(run('check'), /Missing cache checkout/);
  passes(run('install'));
  rmSync(links[0]);
  fails(run('check'), /Missing skill link/);
  symlinkSync(target, links[0]);
  fails(
    run('check', { TASTE_FIXTURE_MISSING_CODEX: extra }),
    /Codex did not list design-taste-frontend/,
  );
  rmSync(join(cache, 'env'));
  fails(run('check'), /Missing Chrome configuration/);
  passes(run('install'));
  rmSync(chrome);
  fails(run('check'), /Taste Skill Chrome render failed/);
  fails(run('install'), /Playwright Chromium is missing/);
});

test('the Linux Chrome fallback installs only missing packages into the local cache', (t) => {
  const { run, home, bin, browserLog, chrome, cache } = fixture(t);
  const scripts = {
    ldd: `[ -f "$HOME/.cache/valstara/chrome-libs/usr/lib/fake-linux-gnu/libnspr4.so" ] || printf "libnspr4.so => not found\\n"`,
    'apt-cache': `printf "libnspr4:\\n  Installed: (none)\\n  Candidate: 1\\n"`,
    'apt-get': `[ "$*" = "download libnspr4" ] && touch libnspr4.deb`,
    dpkg: `[ "$1" = "-x" ] || exit 2
mkdir -p "$3/usr/lib/fake-linux-gnu"
touch "$3/usr/lib/fake-linux-gnu/libnspr4.so"`,
  };
  for (const [name, script] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }
  writeFileSync(
    chrome,
    `#!/bin/sh
case "$LD_LIBRARY_PATH" in
  *fake-linux-gnu*) printf "%s\\n" "$*" >> "$TASTE_FIXTURE_BROWSER_LOG" ;;
  *) printf "error while loading shared libraries: libnspr4.so\\n" >&2; exit 127 ;;
esac
`,
    { mode: 0o755 },
  );
  const distro = existsSync('/etc/os-release')
    ? readFileSync('/etc/os-release', 'utf8')
    : '';
  if (!/^ID=(?:debian|ubuntu)$/m.test(distro)) {
    fails(run('install'), /Install the Playwright Chromium system libraries/);
    return;
  }
  passes(run('install'));
  passes(run('check'));
  assert.match(
    readFileSync(join(cache, 'env'), 'utf8'),
    /chrome-libs\/chrome'/,
  );
  assert.ok(
    lstatSync(
      join(
        home,
        '.cache/valstara/chrome-libs/usr/lib/fake-linux-gnu/libnspr4.so',
      ),
    ).isFile(),
  );
  assert.equal(readFileSync(browserLog, 'utf8'), '--version\nfixture-render\n');
});
