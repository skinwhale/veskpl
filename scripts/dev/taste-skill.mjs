import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const upstream = {
  url: 'https://github.com/Leonxlnx/taste-skill.git',
  commit: '952435f63acece7d2fcb4b4d3c1786c1c43603e0',
  skillHash: '0c7a5852a5217be79cab422c6d58329b776f0c25bd6da8a7a01707ce75be6206',
};
const skillName = 'design-taste-frontend';
const skillDirectory = 'skills/taste-skill';
const skillFile = join(skillDirectory, 'SKILL.md');
const shellQuote = (value) => "'" + value.replaceAll("'", "'\"'\"'") + "'";

const libraryPackages = {
  'libasound.so.2': 'libasound2',
  'libatk-1.0.so.0': 'libatk1.0-0',
  'libatk-bridge-2.0.so.0': 'libatk-bridge2.0-0',
  'libatspi.so.0': 'libatspi2.0-0',
  'libcairo.so.2': 'libcairo2',
  'libcups.so.2': 'libcups2',
  'libdbus-1.so.3': 'libdbus-1-3',
  'libdrm.so.2': 'libdrm2',
  'libexpat.so.1': 'libexpat1',
  'libgbm.so.1': 'libgbm1',
  'libgio-2.0.so.0': 'libglib2.0-0',
  'libglib-2.0.so.0': 'libglib2.0-0',
  'libgobject-2.0.so.0': 'libglib2.0-0',
  'libnspr4.so': 'libnspr4',
  'libnss3.so': 'libnss3',
  'libnssutil3.so': 'libnss3',
  'libpango-1.0.so.0': 'libpango-1.0-0',
  'libsmime3.so': 'libnss3',
  'libX11.so.6': 'libx11-6',
  'libxcb.so.1': 'libxcb1',
  'libXcomposite.so.1': 'libxcomposite1',
  'libXdamage.so.1': 'libxdamage1',
  'libXext.so.6': 'libxext6',
  'libXfixes.so.3': 'libxfixes3',
  'libxkbcommon.so.0': 'libxkbcommon0',
  'libXrandr.so.2': 'libxrandr2',
};

function command(program, args, options = {}) {
  try {
    return execFileSync(program, args, {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      timeout: 120_000,
      ...options,
    }).trim();
  } catch (error) {
    const detail = error.stderr?.trim() || error.message;
    throw new Error(`${program}: ${detail}`, { cause: error });
  }
}

function entry(path) {
  return lstatSync(path, { throwIfNoEntry: false });
}

function verifyCheckout(checkout, pin) {
  if (!entry(checkout)?.isDirectory()) {
    throw new Error(`Missing cache checkout at ${checkout}. Run install.`);
  }
  const actual = command('git', ['-C', checkout, 'rev-parse', 'HEAD']);
  if (actual !== pin.commit) {
    throw new Error(
      `Wrong cached commit at ${checkout}: expected ${pin.commit}, got ${actual}.`,
    );
  }
  const hash = createHash('sha256')
    .update(readFileSync(join(checkout, skillFile)))
    .digest('hex');
  if (hash !== pin.skillHash) {
    throw new Error(`Cached SKILL.md hash mismatch at ${checkout}.`);
  }
  if (
    command('git', [
      '-C',
      checkout,
      'status',
      '--porcelain',
      '--',
      skillDirectory,
    ])
  ) {
    throw new Error(`Cached skill files have local changes at ${checkout}.`);
  }
}

function installCheckout(cache, checkout, pin) {
  if (entry(checkout)) {
    verifyCheckout(checkout, pin);
    return;
  }
  mkdirSync(cache, { recursive: true });
  const work = mkdtempSync(join(cache, 'install-'));
  try {
    command('git', ['-C', work, 'init', '--quiet']);
    command('git', [
      '-C',
      work,
      'fetch',
      '--quiet',
      '--depth=1',
      pin.url,
      pin.commit,
    ]);
    command('git', [
      '-C',
      work,
      'checkout',
      '--quiet',
      '--detach',
      'FETCH_HEAD',
    ]);
    verifyCheckout(work, pin);
    try {
      renameSync(work, checkout);
    } catch (error) {
      if (!entry(checkout)) throw error;
      verifyCheckout(checkout, pin);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function ensureLinks(links, target, installing) {
  const canonicalTarget = realpathSync(target);
  for (const link of links) {
    const existing = entry(link);
    if (!existing && installing) {
      mkdirSync(dirname(link), { recursive: true });
      try {
        symlinkSync(target, link, 'dir');
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    const current = entry(link);
    if (!current) throw new Error(`Missing skill link ${link}. Run install.`);
    const destination = current.isSymbolicLink()
      ? resolve(dirname(link), readlinkSync(link))
      : '';
    if (
      !destination ||
      !existsSync(destination) ||
      realpathSync(destination) !== canonicalTarget
    ) {
      throw new Error(
        `Existing skill entry at ${link} points elsewhere or is a real folder. Left in place.`,
      );
    }
    console.log(`Skill link verified: ${link}`);
  }
}

function fallbackChrome(chrome, libraries) {
  const distro = existsSync('/etc/os-release')
    ? readFileSync('/etc/os-release', 'utf8')
    : '';
  if (platform() !== 'linux' || !/^ID=(?:debian|ubuntu)$/m.test(distro)) {
    throw new Error(
      'Install the Playwright Chromium system libraries, then run install again.',
    );
  }
  const libraryPaths = () =>
    ['usr/lib', 'lib']
      .map((path) => join(libraries, path))
      .flatMap((path) => {
        if (!existsSync(path)) return [];
        return [
          path,
          ...readdirSync(path, { withFileTypes: true })
            .filter(
              (entry) =>
                entry.isDirectory() && entry.name.endsWith('-linux-gnu'),
            )
            .map((entry) => join(path, entry.name)),
        ];
      });
  mkdirSync(libraries, { recursive: true });
  const downloads = mkdtempSync(join(libraries, 'download-'));
  try {
    const installed = new Set();
    for (;;) {
      const env = {
        ...process.env,
        LD_LIBRARY_PATH: [...libraryPaths(), process.env.LD_LIBRARY_PATH]
          .filter(Boolean)
          .join(delimiter),
      };
      const listing = command('ldd', [chrome], { env });
      const missing = [...listing.matchAll(/^\s*(\S+)\s+=> not found$/gm)].map(
        (match) => match[1],
      );
      if (!missing.length) break;
      const packages = new Set();
      for (const library of missing) {
        const base = libraryPackages[library];
        if (!base)
          throw new Error(
            `Install the Chromium system library that provides ${library}.`,
          );
        const policy = command('apt-cache', ['policy', base, `${base}t64`]);
        const candidates = [
          ...policy.matchAll(
            /^(\S+):\n\s+Installed:.*\n\s+Candidate: (?!\(none\))(\S+)/gm,
          ),
        ];
        const packageName = candidates[0]?.[1];
        if (!packageName || installed.has(packageName)) {
          throw new Error(
            `Install a Chromium system package that provides ${library} (${base}).`,
          );
        }
        packages.add(packageName);
      }
      command('apt-get', ['download', ...packages], { cwd: downloads });
      for (const name of readdirSync(downloads).filter((name) =>
        name.endsWith('.deb'),
      )) {
        const file = join(downloads, name);
        command('dpkg', ['-x', file, libraries]);
        rmSync(file);
      }
      for (const packageName of packages) installed.add(packageName);
    }
  } finally {
    rmSync(downloads, { recursive: true, force: true });
  }

  const wrapper = join(libraries, 'chrome');
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexport LD_LIBRARY_PATH=${shellQuote(libraryPaths().join(':'))}\${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}\nexec ${shellQuote(chrome)} "$@"\n`,
    { mode: 0o755 },
  );
  return wrapper;
}

function installChrome(cache, browser, libraries) {
  if (!existsSync(browser)) {
    throw new Error(
      'Playwright Chromium is missing. Run npx playwright install chromium, then run install.',
    );
  }
  let chrome = browser;
  try {
    command(chrome, ['--version']);
  } catch (error) {
    if (!/error while loading shared libraries/i.test(error.message))
      throw error;
    chrome = fallbackChrome(chrome, libraries);
    command(chrome, ['--version']);
  }
  writeFileSync(
    join(cache, 'env'),
    `export CHROME_PATH=${shellQuote(chrome)}\n`,
  );
}

function verifyChrome(cache, target) {
  const envFile = join(cache, 'env');
  if (!existsSync(envFile))
    throw new Error(`Missing Chrome configuration at ${envFile}. Run install.`);
  const definition = readFileSync(envFile, 'utf8').trim();
  const match = /^export CHROME_PATH='((?:[^'\n]|'"'"')+)'$/.exec(definition);
  if (!match)
    throw new Error(`Invalid Chrome configuration at ${envFile}. Run install.`);
  const chrome = match[1].replaceAll(`'"'"'`, "'");
  const fixture = mkdtempSync(join(tmpdir(), 'velskins-taste-'));
  try {
    const html = join(fixture, 'check.html');
    const screenshot = join(fixture, 'check.png');
    writeFileSync(
      html,
      '<!doctype html><html lang="en"><title>Skill check</title><p>Chrome renders.</p></html>\n',
    );
    command(
      process.execPath,
      [
        join(target, 'scripts/shoot.mjs'),
        '--url',
        html,
        '--out',
        screenshot,
        '--w',
        '390',
        '--h',
        '160',
        '--no-tiles',
      ],
      { cwd: fixture, env: { ...process.env, CHROME_PATH: chrome } },
    );
    const png = readFileSync(screenshot);
    if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      throw new Error('The Taste Skill renderer did not produce a PNG.');
    }
  } catch (error) {
    throw new Error(
      `Taste Skill Chrome render failed with ${chrome}: ${error.message}`,
      { cause: error },
    );
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
  console.log(`Taste Skill Chrome render passed: ${chrome}`);
}

function verifyDiscovery(codexHomes) {
  for (const codexHome of codexHomes) {
    const prompt = command('codex', ['debug', 'prompt-input', ''], {
      env: { ...process.env, CODEX_HOME: codexHome },
    });
    const skillListing = JSON.parse(prompt).some(
      (item) =>
        item.role === 'developer' &&
        item.content?.some((part) =>
          /^- (?:taste-skill:)?design-taste-frontend:.*\(file: [^\n]*\/design-taste-frontend\/SKILL\.md\)$/m.test(
            part.text,
          ),
        ),
    );
    if (!skillListing) {
      throw new Error(`Codex did not list ${skillName} in ${codexHome}.`);
    }
    console.log(`Codex loaded ${skillName}: ${codexHome}`);
  }
}

export function runTasteSkill(args, pin = upstream) {
  if (Number(process.versions.node.split('.')[0]) < 22)
    throw new Error('Taste Skill requires Node 22 or newer.');
  const [action, ...options] = args;
  if (!['install', 'check'].includes(action)) {
    throw new Error(
      'Usage: npm run taste-skill -- <install|check> [--codex-home <dir> ...]',
    );
  }
  const home = homedir();
  const extraHomes = [];
  for (let index = 0; index < options.length; index += 2) {
    const directory = options[index + 1];
    if (
      options[index] !== '--codex-home' ||
      !directory ||
      directory.startsWith('--')
    ) {
      throw new Error('Expected --codex-home <dir>.');
    }
    extraHomes.push(resolve(directory));
  }
  const codexHomes = new Set([
    resolve(process.env.CODEX_HOME || join(home, '.codex')),
    ...extraHomes,
  ]);
  const agentHomes = [
    join(home, '.claude'),
    ...codexHomes,
    join(home, '.agents'),
  ];
  const links = agentHomes.map((folder) => join(folder, 'skills', skillName));
  const localCache = join(home, '.cache/velskins');
  const cache = join(localCache, 'taste-skill');
  const checkout = join(cache, pin.commit);
  const target = join(checkout, skillDirectory);

  if (action === 'install') {
    installCheckout(cache, checkout, pin);
    ensureLinks(links, target, true);
    installChrome(
      cache,
      chromium.executablePath(),
      join(localCache, 'chrome-libs'),
    );
  } else {
    verifyCheckout(checkout, pin);
    ensureLinks(links, target, false);
    verifyDiscovery(codexHomes);
    verifyChrome(cache, target);
  }
  console.log(`Taste Skill ${action} passed at ${pin.commit}.`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    runTasteSkill(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(
      'See docs/engineering/taste-skill.md for setup and verification.',
    );
    process.exitCode = 1;
  }
}
