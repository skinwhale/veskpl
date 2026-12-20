import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { landingCopy } from '../src/copy/landing.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { giveawayCard, renderLanding } from './helpers/landing-render.mjs';
import {
  servedPageText,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const currentVersion = 'VAL-GW-LAUNCH-20261126-r1';
// E11-04's representative correction, superseded by E11.8-05's dates.
const representativeCorrection = 'VAL-GW-LAUNCH-20261009-r1';
const rulesDirectory = join(root, 'src/content/giveaway-rules');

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

test('the founder-approved revision changes only the representative sentence and metadata', async () => {
  const earlier = await readFile(
    join(rulesDirectory, 'VAL-GW-LAUNCH-20261001-r1.md'),
    'utf8',
  );
  const current = await readFile(
    join(rulesDirectory, `${representativeCorrection}.md`),
    'utf8',
  );
  const representativeSentence =
    'Our EU and UK data-protection representatives are listed in our [Privacy Notice](/privacy). They are not the organisers of this giveaway.\n\n';
  assert.equal(earlier.split(representativeSentence).length, 2);
  assert.doesNotMatch(current, /data-protection representatives/iu);
  const expected = earlier
    .replace(representativeSentence, '')
    .replace('VAL-GW-LAUNCH-20261001-r1', representativeCorrection)
    .replace("publishedOn: '2026-10-01'", "publishedOn: '2026-10-09'")
    .replace(
      /sha256: '[a-f0-9]{64}'/u,
      "sha256: 'd35678f459daa99560613337a923b7f2cb5f0347fceae3d77a1ad67bc8b908e4'",
    );
  assert.equal(current, expected);
});

test('E11.8-05: the current revision changes only the dates and metadata of the revision it copies', async () => {
  const source = await readFile(
    join(rulesDirectory, `${representativeCorrection}.md`),
    'utf8',
  );
  const current = await readFile(
    join(rulesDirectory, `${currentVersion}.md`),
    'utf8',
  );
  const close = [
    'They close at **23:59:59 UTC on 1 March 2027**.',
    'They close at **23:59:59 UTC on 31 August 2027**.',
  ];
  const draw = [
    'Winners are drawn on **1 April 2027** by',
    'Winners are drawn on **1 September 2027** by',
  ];
  for (const [before] of [close, draw])
    assert.equal(source.split(before).length, 2, before);
  const sourceSha = /^sha256: '([a-f0-9]{64})'$/mu.exec(source)?.[1];
  assert.ok(sourceSha);
  const expected = source
    .replace(
      `rulesVersion: ${representativeCorrection}`,
      `rulesVersion: ${currentVersion}`,
    )
    .replace("publishedOn: '2026-10-09'", "publishedOn: '2026-11-26'")
    .replace(
      `sha256: '${sourceSha}'`,
      "sha256: '47f6a7662f6884d92498e296adf53aa69a7de4265acec0f47179bad8fbf7f722'",
    )
    .replace(close[0], close[1])
    .replace(draw[0], draw[1]);
  assert.notEqual(expected, source);
  assert.equal(current, expected);
  // The opening sentence is the one the founder kept.
  assert.ok(
    current.includes(
      'Entries open at **00:00 UTC on 1 October 2026**, or when the Valstara waitlist goes live if that is later.',
    ),
  );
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
  assert.equal(archived.length, 3, archived.join(', '));
  let checked = 0;
  for (const name of pages) {
    const html = await readFile(join(client, name), 'utf8');
    assert.doesNotMatch(html, oldDates, name);
    checked += 1;
  }
  const { port, dispose } = await startRenderedSiteServer({
    label: 'Claims audit',
  });
  t.after(dispose);
  for (const path of [
    '/privacy',
    '/privacy/storage',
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
  const rules = await readFile(
    join(rulesDirectory, `${currentVersion}.md`),
    'utf8',
  );
  const signup = await readFile(join(root, 'src/copy/signup.ts'), 'utf8');
  const award = await readFile(
    join(root, 'src/copy/giveaway-award.ts'),
    'utf8',
  );
  const adr = await readFile(
    join(root, 'test/fixtures/legacy/giveaway-prize-limits.txt'),
    'utf8',
  );
  assert.match(
    rules,
    /No purchase or payment is necessary to enter or to win/u,
  );
  assert.match(signup, /No purchase necessary/u);
  assert.match(rules, /18 or older/u);
  assert.match(signup, /giveaway is for people aged 18 and over/u);
  assert.match(award, /18 or older/u);
  assert.match(rules, /No person can win more than one prize/u);
  assert.match(rules, /Every eligible entry counts equally/u);
  assert.match(
    rules,
    /number of eligible entries you hold divided by the total number of eligible entries/u,
  );
  const count = Number(/^prizeCount: (\d+)$/mu.exec(rules)?.[1]);
  const value = Number(/^prizeApproxRetailValueEur: (\d+)$/mu.exec(rules)?.[1]);
  const rate = Number(/^conservativeUsdPerEur: (\d+)$/mu.exec(rules)?.[1]);
  assert.equal(count, 5);
  assert.equal(value, 300);
  assert.ok(value <= 449 && count * value * rate < 5000);
  assert.match(rules, /5 prizes/u);
  assert.match(rules, /€300/u);
  assert.match(rules, /€1,500/u);
  const rendered = await renderLanding({
    flags: [{ key: 'giveaway.open', enabled: true }],
  });
  const card = giveawayCard(rendered.body);
  assert.equal(
    /<h3[^>]*>([^<]+)<\/h3>/u.exec(card)?.[1],
    `${count} bundles worth about €${value} each`,
    'the visible heading matches the current prize figures',
  );
  assert.equal([...card.matchAll(/data-prize-tile/gu)].length, count);
  const drawDate = /Winners are drawn on \*\*([^*]+)\*\*/u.exec(rules)?.[1];
  assert.ok(drawDate, 'the published rules state the draw date');
  assert.ok(card.includes(`Draw on ${drawDate}`));
  assert.ok(card.includes(landingCopy.rewards.freeEntry));
  assert.ok(card.includes(landingCopy.rewards.age));
  assert.equal(landingCopy.rewards.freeEntry, 'No purchase necessary');
  assert.equal(landingCopy.rewards.age, '18 and over');
  assert.match(adr, /€449 or less/u);
  assert.match(adr, /below US\$5,000/u);
});

test('landing data claim names email processors without promising exclusive processing', async () => {
  const landing = await readFile(join(root, 'src/copy/landing.ts'), 'utf8');
  assert.match(
    landing,
    /Our email providers process it to deliver those messages/u,
  );
  assert.doesNotMatch(landing, /and nowhere else/u);
});

// E11.5-12: the claims audit re-run on the redesigned surfaces.

test('the landing has no final banner', async () => {
  const { body } = await renderLanding();
  assert.doesNotMatch(body, /data-final-banner=|class="[^"]*landing-final__/u);
});
