import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { startPriceAuditServer } from './helpers/price-audit.mjs';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const rulesVersion = 'VAL-GW-LAUNCH-20261126-r1';
const earlierRulesVersions = [
  'VAL-GW-LAUNCH-20260925-r1',
  'VAL-GW-LAUNCH-20261001-r1',
  'VAL-GW-LAUNCH-20261009-r1',
];
// The two revisions before E11-04's correction still carry the superseded
// representative sentence, unchanged, as records.
const representativeRevisions = new Set([
  'VAL-GW-LAUNCH-20260925-r1',
  'VAL-GW-LAUNCH-20261001-r1',
]);

async function recordedSha256(version) {
  const source = await readFile(
    join(projectRoot, 'src', 'content', 'giveaway-rules', `${version}.md`),
    'utf8',
  );
  return /^sha256: '([a-f0-9]{64})'$/mu.exec(source)?.[1];
}
const contentPath = join(
  'src',
  'content',
  'giveaway-rules',
  `${rulesVersion}.md`,
);
const buildPath = join(projectRoot, 'node_modules', '.bin', 'astro');

async function buildFixture(changeContent) {
  const root = await mkdtemp(join(tmpdir(), 'valstara-rules-'));
  try {
    await cp(join(projectRoot, 'src'), join(root, 'src'), { recursive: true });
    await cp(join(projectRoot, 'public'), join(root, 'public'), {
      recursive: true,
    });
    await cp(
      join(projectRoot, 'astro.config.mjs'),
      join(root, 'astro.config.mjs'),
    );
    // E11.6-10: the build bundles the price data and the price-index
    // package's site-importable parts (scripts/ci/app-build.mjs), and since
    // E11.6-11 the Valstara prices.
    for (const input of [
      'config/campaign.json',
      'config/catalogue.json',
      'config/languages.json',
      'config/markets.json',
      'config/valstara-prices.json',
      // E11.7-05: the partner application's code blocklist.
      'config/partner-code-blocklist.json',
      // E11.8-02: the source report's UTM convention.
      'config/utm-convention.json',
      'data/price-index',
      'packages/price-index/src/publish',
      'packages/price-index/src/schema',
    ]) {
      await cp(join(projectRoot, input), join(root, input), {
        recursive: true,
      });
    }
    await writeFile(join(root, 'package.json'), '{"type":"module"}\n');
    await symlink(
      join(projectRoot, 'node_modules'),
      join(root, 'node_modules'),
    );
    const file = join(root, contentPath);
    const original = await readFile(file, 'utf8');
    await writeFile(file, changeContent(original));
    const result = spawnSync(buildPath, ['build'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      timeout: 120_000,
    });
    return { ...result, output: `${result.stdout}\n${result.stderr}` };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test(
  'a prize over the per-prize limit fails the Astro build',
  { timeout: 150_000 },
  async () => {
    const result = await buildFixture((content) =>
      content.replace(
        'prizeApproxRetailValueEur: 300',
        'prizeApproxRetailValueEur: 450',
      ),
    );
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /exceeds €449/u);
  },
);

test(
  'a placeholder in the published rules fails the Astro build',
  { timeout: 150_000 },
  async () => {
    const result = await buildFixture(
      (content) => `${content}\nTODO: choose a prize\n`,
    );
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /placeholder marker/u);
  },
);

test(
  'a pool at or above US$5,000 fails the Astro build',
  { timeout: 150_000 },
  async () => {
    const result = await buildFixture((content) =>
      content.replace('conservativeUsdPerEur: 2', 'conservativeUsdPerEur: 4'),
    );
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /below US\$5,000/u);
  },
);

test(
  'editing a published revision under the same hash fails the Astro build',
  { timeout: 150_000 },
  async () => {
    const result = await buildFixture((content) =>
      content.replace(
        'You can enter from any country',
        'You can enter from everywhere',
      ),
    );
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /SHA-256 mismatch/u);
  },
);

test(
  'current and versioned URLs serve identical immutable rules HTML and matching SHA-256',
  { timeout: 30_000 },
  async (t) => {
    const app = await startPriceAuditServer({
      label: 'Giveaway rules',
      flags: { 'site.languages': false },
    });
    t.after(() => app.dispose());
    const origin = `http://127.0.0.1:${app.port}`;
    const current = await globalThis.fetch(`${origin}/giveaway/rules`, {
      redirect: 'manual',
      signal: globalThis.AbortSignal.timeout(5_000),
    });
    const permanent = await globalThis.fetch(
      `${origin}/giveaway/rules/${rulesVersion}`,
      {
        redirect: 'manual',
        signal: globalThis.AbortSignal.timeout(5_000),
      },
    );
    assert.equal(current.status, 200);
    assert.equal(permanent.status, 200);
    assert.doesNotMatch(current.url, new RegExp(`${rulesVersion}$`, 'u'));
    assert.match(permanent.url, new RegExp(`${rulesVersion}$`, 'u'));
    const currentPage = await current.text();
    const permanentPage = await permanent.text();
    const articlePattern =
      /<article\b[^>]*data-rules-version="([^"]+)"[^>]*data-rules-sha256="([a-f0-9]{64})"[^>]*>([\s\S]*?)<\/article>/u;
    const currentArticle = articlePattern.exec(currentPage);
    const permanentArticle = articlePattern.exec(permanentPage);
    assert.ok(currentArticle);
    assert.ok(permanentArticle);
    assert.equal(currentArticle[1], rulesVersion);
    assert.equal(permanentArticle[1], rulesVersion);
    assert.equal(currentArticle[2], permanentArticle[2]);
    assert.equal(currentArticle[3], permanentArticle[3]);
    assert.match(currentArticle[3], /support@valstara\.com/u);
    assert.doesNotMatch(currentArticle[3], /@subslush\.com/u);
    assert.doesNotMatch(currentArticle[3], /data-protection representatives/iu);
    for (const page of [currentPage, permanentPage]) {
      assert.doesNotMatch(page, /data-archived-rules-notice/u);
      assert.doesNotMatch(page, /<meta name="robots" content="noindex"/u);
    }
    for (const version of earlierRulesVersions) {
      const response = await globalThis.fetch(
        `${origin}/giveaway/rules/${version}`,
        { redirect: 'manual', signal: globalThis.AbortSignal.timeout(5_000) },
      );
      assert.equal(response.status, 200);
      const page = await response.text();
      const article = articlePattern.exec(page);
      assert.ok(article);
      assert.equal(article[1], version);
      if (representativeRevisions.has(version))
        assert.match(article[3], /data-protection representatives/iu);
      else assert.doesNotMatch(article[3], /data-protection representatives/iu);
      assert.equal(
        createHash('sha256').update(article[3]).digest('hex'),
        article[2],
      );
      // The served hash is still the one recorded when it was published.
      assert.equal(article[2], await recordedSha256(version));
      assert.match(page, /data-archived-rules-notice/u);
      const notice =
        /<aside\b[^>]*data-archived-rules-notice[^>]*>([\s\S]*?)<\/aside>/u.exec(
          page,
        )?.[1];
      assert.ok(notice);
      assert.equal(
        notice
          .replace(/<[^>]+>/gu, '')
          .replace(/\s+/gu, ' ')
          .trim(),
        'This is an earlier version of our giveaway rules. It has been replaced and is kept here unchanged as a record. Some details in it are no longer accurate. The rules in force are at valstara.com/giveaway/rules.',
      );
      assert.match(
        page,
        /<a href="\/giveaway\/rules">valstara.com\/giveaway\/rules<\/a>/u,
      );
      assert.match(page, /<meta name="robots" content="noindex"/u);
      assert.match(
        page,
        new RegExp(
          `<link rel="canonical" href="https://valstara.com/giveaway/rules/${version}"`,
          'u',
        ),
      );
    }
    assert.equal(
      createHash('sha256').update(currentArticle[3], 'utf8').digest('hex'),
      currentArticle[2],
    );
    assert.equal(currentArticle[2], await recordedSha256(rulesVersion));
    // E11.8-05: the current revision states the new dates, not the old.
    assert.match(
      currentArticle[3],
      /They close at <strong>23:59:59 UTC on 31 August 2027<\/strong>\./u,
    );
    assert.match(
      currentArticle[3],
      /Winners are drawn on <strong>1 September 2027<\/strong> by/u,
    );
    assert.doesNotMatch(currentArticle[3], /1 March 2027|1 April 2027/u);
    assert.match(currentArticle[3], /country of residence/u);
    assert.match(currentArticle[3], /don.t need your postal address/u);
    assert.match(currentArticle[3], /No purchase or payment is necessary/u);
    assert.match(currentArticle[3], /approximate retail value of €300/u);
    assert.match(
      currentArticle[3],
      /goods in the bundle will be listed on this page before the draw/iu,
    );
    assert.doesNotMatch(currentArticle[3], /dummy product|TODO|TBD/iu);
    assert.doesNotMatch(currentArticle[3], /<script\b|<iframe\b/iu);
  },
);
