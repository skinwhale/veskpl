import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { renderLanding } from './helpers/landing-render.mjs';
import {
  servedPageText,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const rulesDirectory = join(root, 'src/content/giveaway-rules');
// E4-09 item 22 (b): the current version is the latest content file, by
// publication date and revision.
const currentVersion = readdirSync(rulesDirectory)
  .filter((name) => name.endsWith('.md'))
  .map((name) => {
    const match = /-(\d{8})-r([1-9]\d*)\.md$/u.exec(name);
    assert.ok(match, name);
    return {
      rulesVersion: name.slice(0, -3),
      date: match[1],
      revision: Number(match[2]),
    };
  })
  .sort((left, right) =>
    left.date === right.date
      ? left.revision - right.revision
      : left.date.localeCompare(right.date),
  )
  .at(-1)?.rulesVersion;
assert.ok(currentVersion);

before(async () => {
  await ensureAppBuild();
});

async function filesUnder(directory, extensions) {
  return (await readdir(join(root, directory), { recursive: true }))
    .filter((name) => extensions.some((extension) => name.endsWith(extension)))
    .map((name) => join(directory, name));
}

async function customerSources() {
  const paths = [
    ...(await filesUnder('src/copy', ['.ts'])),
    ...(await filesUnder('src/content', ['.md'])),
    'src/server/email/transactional-templates.ts',
    'src/server/email/weekly-template.ts',
    'src/server/email/template-layout.ts',
  ];
  return Promise.all(
    paths.map(async (path) => ({
      path,
      source: await readFile(join(root, path), 'utf8'),
    })),
  );
}

function forbiddenTermPattern(term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i');
}

function findPlaceholder(source) {
  return source.match(
    /\b(?:TODO|TBD|lorem ipsum|dummy product|insert (?:text|copy)|replace this text)\b/iu,
  );
}

test('full-site customer copy, including email templates, has no forbidden or placeholder prose', async () => {
  const policy = JSON.parse(
    await readFile(join(root, 'scripts/forbidden-copy.json'), 'utf8'),
  );
  const sources = await customerSources();
  for (const { path, source } of sources) {
    if (policy.approvedPaths.includes(path)) {
      for (const { term } of policy.entries)
        assert.doesNotMatch(
          source,
          forbiddenTermPattern(term),
          `${path}: forbidden ${term}`,
        );
    }
    const placeholder = findPlaceholder(source);
    assert.equal(placeholder, null, `${path}: placeholder ${placeholder?.[0]}`);
  }
  const gate = spawnSync(process.execPath, ['scripts/ci/security-gates.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(gate.status, 0, `${gate.stdout}\n${gate.stderr}`);
});

test('the claims audit recognizes placeholder markers in English', () => {
  assert.equal(findPlaceholder('todo')?.[0], 'todo');
});

test('the claims audit matches forbidden terms at the same word boundaries as the gate', async () => {
  const policy = JSON.parse(
    await readFile(join(root, 'scripts/forbidden-copy.json'), 'utf8'),
  );
  const matches = (source) =>
    policy.entries
      .filter(({ term }) => forbiddenTermPattern(term).test(source))
      .map(({ term }) => term);

  assert.deepEqual(matches('Supprimés 30 jours après leur expiration'), []);
  assert.deepEqual(matches('Steam'), []);
  assert.deepEqual(matches('Bet'), ['bet']);
  assert.deepEqual(matches('Better'), []);
});

test('E11.8-05: no current surface states the superseded giveaway dates', async (t) => {
  const oldDates =
    /\b(?:1|2) March 2027\b|\b1 April 2027\b|\b(?:1|2) Mar 2027\b|\b1 Apr 2027\b|2027-03-0[12]|2027-04-01/u;
  // The copy layer, every content file except the archived revisions, and
  // the email templates.
  for (const { path, source } of await customerSources()) {
    if (
      /^src\/content\/giveaway-rules\//u.test(path) &&
      !path.endsWith(`${currentVersion}.md`)
    )
      continue;
    assert.doesNotMatch(source, oldDates, path);
  }
  // Every built page, except the archived revisions, which keep their text
  // unchanged under the archived notice.
  const client = join(root, 'dist/client');
  const pages = (await readdir(client, { recursive: true })).filter((name) =>
    name.endsWith('.html'),
  );
  const versions = (await readdir(rulesDirectory))
    .filter((name) => name.endsWith('.md'))
    .map((name) => `/giveaway/rules/${name.slice(0, -3)}`);
  const archived = versions.filter((path) => !path.endsWith(currentVersion));
  let checked = 0;
  for (const name of pages) {
    const html = await readFile(join(client, name), 'utf8');
    assert.doesNotMatch(html, oldDates, name);
    checked += 1;
  }
  const { port, dispose } = await startRenderedSiteServer({
    label: 'Claims audit',
    flags: { 'giveaway.visible': true },
  });
  t.after(dispose);
  for (const path of [
    '/privacy',
    '/terms',
    '/partners',
    '/giveaway/rules',
    ...versions,
  ]) {
    const html = await servedPageText(port, path);
    if (archived.includes(path)) continue;
    assert.doesNotMatch(html, oldDates, path);
    checked += 1;
  }
  assert.ok(checked > archived.length);
  const rendered = await renderLanding({
    flags: [{ key: 'giveaway.open', enabled: true }],
  });
  assert.doesNotMatch(rendered.body, oldDates);
});

test('current giveaway claims match the approved rules and prize limits', async () => {
  const signup = await readFile(join(root, 'src/copy/join.ts'), 'utf8');
  const award = await readFile(
    join(root, 'src/copy/giveaway-award.ts'),
    'utf8',
  );
  assert.match(signup, /No purchase necessary/u);
  assert.match(signup, /By entering, you confirm you are 13 or older\./u);
  assert.doesNotMatch(award, /18 or older/u);
  // E4-09 item 28: the landing giveaway card is deleted; E5-07 builds the
  // Giveaway 1 section.
  const rendered = await renderLanding({
    flags: [{ key: 'giveaway.open', enabled: true }],
  });
  assert.doesNotMatch(rendered.body, /data-giveaway-card/u);
});

test('landing copy promises no exclusive e-mail processing', async () => {
  const landing = await readFile(join(root, 'src/copy/landing.ts'), 'utf8');
  assert.doesNotMatch(landing, /and nowhere else/u);
});

// E11.5-12: the claims audit re-run on the redesigned surfaces.

test('the landing has no final banner', async () => {
  const { body } = await renderLanding();
  assert.doesNotMatch(body, /data-final-banner=|class="[^"]*landing-final__/u);
});
