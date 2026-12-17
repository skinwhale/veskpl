import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DomUtils } from 'htmlparser2';
import productsShowcase from './fixtures/products-showcase.json' with { type: 'json' };
import { landingCopy } from '../src/copy/landing.ts';
import { referralLadderCopy } from '../src/copy/referral-ladder.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { giveawayCard, renderLanding } from './helpers/landing-render.mjs';
import {
  documentOf,
  elements,
  elementWith,
  servedPageText,
  startPriceAuditServer,
} from './helpers/price-audit.mjs';

import {
  priceFixtureInputs,
  priceFixtureSite,
} from './helpers/price-fixture-site.mjs';
import { fixtureLanguage } from './helpers/language-fixture.mjs';
import { createPriceSite } from '../src/server/prices/site.ts';
import { readPriceSiteInputs } from '../src/server/prices/files.ts';
import { publishedLanguages } from '../src/server/languages/config.ts';
import { languagePath } from '../src/server/languages/routes.ts';
import { formatLanguageDate } from '../src/server/languages/locale.ts';
import { launchDates } from '../src/server/referral/ladder-presentation.ts';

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

function findPlaceholder(path, source) {
  if (/^src\/(?:copy|content)\/languages\/es\//u.test(path))
    return (
      source.match(/\bTODO\b/u) ??
      source.match(
        /\b(?:TBD|lorem ipsum|dummy product|insert (?:text|copy)|replace this text)\b/iu,
      )
    );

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
    for (const { term } of policy.entries)
      assert.doesNotMatch(
        source,
        forbiddenTermPattern(term),
        `${path}: forbidden ${term}`,
      );
    const placeholder = findPlaceholder(path, source);
    assert.equal(placeholder, null, `${path}: placeholder ${placeholder?.[0]}`);
  }
  const gate = spawnSync(process.execPath, ['scripts/ci/security-gates.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(gate.status, 0, `${gate.stdout}\n${gate.stderr}`);
});

test('the claims audit distinguishes Spanish todo from placeholder markers', () => {
  for (const path of [
    'src/copy/languages/es/landing.ts',
    'src/content/languages/es/about.md',
  ]) {
    assert.equal(findPlaceholder(path, 'en todo el proceso'), null);
    assert.equal(findPlaceholder(path, 'Todo lo que hacemos'), null);
    assert.equal(findPlaceholder(path, 'TODO')?.[0], 'TODO');
    assert.equal(findPlaceholder(path, 'tbd')?.[0], 'tbd');
  }
  assert.equal(findPlaceholder('src/copy/landing.ts', 'todo')?.[0], 'todo');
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
  assert.deepEqual(matches('un compte piraté'), ['pirat']);
  assert.deepEqual(matches('Team'), ['team']);
  assert.deepEqual(matches('Teams'), ['Teams']);
  assert.deepEqual(matches('schwarzmarkt'), ['Schwarzmarkt']);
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
      /^src\/content\/(?:languages\/[a-z]{2}\/)?giveaway-rules\//u.test(path) &&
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
  const { port, dispose } = await startPriceAuditServer({
    label: 'Claims audit',
  });
  t.after(dispose);
  for (const path of [
    '/about',
    '/guarantee',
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

test('guarantee and sourcing claims match the founder-approved source', async () => {
  const source = await readFile(
    join(root, 'test/fixtures/legacy/trust-pages-approved-copy.txt'),
    'utf8',
  );
  for (const name of ['legit', 'guarantee', 'about']) {
    const content = await readFile(
      join(root, `src/content/${name}.md`),
      'utf8',
    );
    const original = source.split(`## /${name}\n`)[1]?.split('\n---\n')[0];
    assert.ok(original, `missing approved /${name} source`);
    const approvedCopy = original
      .split('### Page copy\n')[1]
      ?.split('### Source notes')[0]
      ?.split('*Widget-on variant')[0]
      ?.replace('*Pre-launch paragraph, removed at the storefront port:* ', '')
      ?.trim();
    assert.ok(approvedCopy, `missing approved /${name} page copy`);
    const body = content.split('\n---\n')[1]?.trim();
    const normalizeTables = (value) =>
      value
        .replace(/^\|.*\|$/gmu, (row) =>
          row
            .split('|')
            .slice(1, -1)
            .map((cell) => (/^-+$/u.test(cell.trim()) ? '---' : cell.trim()))
            .join('|'),
        )
        .trim();
    assert.equal(normalizeTables(body), normalizeTables(approvedCopy));
  }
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

// The P8 record's provider tables: display name, logo file, brand colour,
// under the category heading whose v2 token they sit beneath.
async function p8Providers() {
  const record = await readFile(
    join(root, 'test/fixtures/legacy/provider-showcase-confirmations.txt'),
    'utf8',
  );
  const providers = [];
  let category;
  for (const line of record.split('\n')) {
    const heading = /^### .+ — `([a-z_]+)`$/u.exec(line);
    if (heading) {
      category = heading[1];
      continue;
    }
    const row =
      /^\| ([^|]+?) \| `([^`]+)` \| `(#[0-9a-f]{6})` \| [\d,]+ \|(?:\s*([^|]*?)\s*\|)?$/u.exec(
        line,
      );
    if (row && category)
      providers.push({
        name: row[1],
        category,
        logo: `/images/providers/${row[2]}`,
        brandColor: row[3],
        withdrawal: row[4] || null,
      });
  }
  return { record, providers };
}

function showcaseDrift(p8, showcase) {
  const key = ({ name, category, logo, brandColor }) =>
    JSON.stringify({ name, category, logo, brandColor });
  const recorded = new Set(p8.map(key));
  const built = new Set(showcase.map(key));
  return {
    unconfirmed: showcase.filter((entry) => !recorded.has(key(entry))),
    missing: p8.filter((entry) => !built.has(key(entry))),
  };
}

test('every showcase entry matches a current P8 confirmation and the landing page shows exactly those providers', async () => {
  const { record, providers } = await p8Providers();
  const p8 = providers.filter(({ withdrawal }) => withdrawal === null);
  const withdrawn = providers.filter(({ withdrawal }) => withdrawal !== null);
  const showcase = JSON.parse(
    await readFile(join(root, 'src/content/provider-showcase.json'), 'utf8'),
  );
  assert.equal(p8.length, 31, 'the P8 record lists 31 current providers');
  assert.deepEqual(
    withdrawn.map(({ name, withdrawal }) => [name, withdrawal]),
    [['Perplexity', 'Withdrawn 2026-11-25 (founder)']],
  );
  assert.match(
    record,
    /Every provider below is confirmed for the launch catalogue by \*\*Boris Lovrenovic, 2026-10-25\*\*/u,
  );
  const auditShowcase = (entries) =>
    assert.deepEqual(showcaseDrift(p8, entries), {
      unconfirmed: [],
      missing: [],
    });
  auditShowcase(showcase);
  assert.deepEqual(
    showcase.map(({ name }) => name),
    p8.map(({ name }) => name),
    'the showcase keeps the P8 order',
  );
  for (const entry of showcase) {
    assert.deepEqual(
      entry.confirmation,
      { name: 'Boris Lovrenovic', date: '2026-10-25' },
      `${entry.name}: catalogue confirmation`,
    );
    assert.deepEqual(
      entry.source,
      { kind: 'founder-supplied', date: '2026-10-25' },
      `${entry.name}: logo source`,
    );
  }
  // Planted drift in either direction is reported, so the comparison above
  // cannot pass over an unconfirmed or a dropped provider.
  assert.deepEqual(
    showcaseDrift(p8, [
      ...showcase.slice(1),
      { ...showcase[0], name: 'Unconfirmed Provider' },
    ]).unconfirmed.map(({ name }) => name),
    ['Unconfirmed Provider'],
  );
  assert.deepEqual(
    showcaseDrift(p8, showcase.slice(1)).missing.map(({ name }) => name),
    [showcase[0].name],
  );
  assert.throws(
    () => auditShowcase([...showcase, ...withdrawn]),
    { name: 'AssertionError', message: /Perplexity/u },
    'the audit rejects a planted provider matching a withdrawn P8 row',
  );

  const { body } = await renderLanding();
  const section =
    /<section\b[^>]*\bid="products"[^>]*>([\s\S]*?)<\/section>/u.exec(body);
  assert.ok(section, 'Products is rendered');
  const groups = [
    ...section[1].matchAll(
      /<article\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/article>/gu,
    ),
  ];
  assert.deepEqual(
    groups.map(([, id]) => id),
    Object.keys(productsShowcase),
  );
  for (const [, id, content] of groups) {
    const images = [...content.matchAll(/<img\b[^>]*\balt="([^"]+)"[^>]*>/gu)];
    assert.deepEqual(
      images.map(([, name]) => name.replaceAll('&amp;', '&')),
      productsShowcase[id],
      `#${id} renders just the approved group, once each`,
    );
    for (const [tag, name] of images) {
      const entry = p8.find(
        (provider) => provider.name === name.replaceAll('&amp;', '&'),
      );
      assert.ok(entry && tag.includes(`src="${entry.logo}"`), name);
    }
  }
  assert.equal([...section[1].matchAll(/<img\b/gu)].length, 31);
  // The founder withdrew in-game currency on 2026-12-03.
  for (const name of ['World of Warcraft', 'AION2']) {
    assert.ok(!providers.some((provider) => provider.name === name), name);
    assert.ok(!body.includes(name), `${name} is not on the landing`);
  }
  const logos = new Set(
    [...body.matchAll(/\/images\/providers\/[a-z0-9-]+\.(?:svg|webp)/gu)].map(
      ([path]) => path,
    ),
  );
  const confirmedLogos = new Set(p8.map(({ logo }) => logo));
  assert.deepEqual(
    [...logos].filter((logo) => !confirmedLogos.has(logo)),
    [],
    'every rendered logo is a confirmed P8 file',
  );
  assert.doesNotMatch(body, /data-final-banner=|class="[^"]*landing-final__/u);
  const heroProducts = [...body.matchAll(/data-hero-product="([^"]+)"/gu)];
  assert.ok(heroProducts.length > 0, 'hero products render');
  for (const [, name] of heroProducts)
    assert.ok(
      p8.some((provider) => provider.name === name.replaceAll('&amp;', '&')),
      `hero product ${name} is a confirmed provider`,
    );
});

// The hero (founder, 2026-12-03) publishes prices and discounts. A product
// with a Valstara price compares it with the plan's published US list price
// for the same number of months, and its percentage follows from the two.
// The other percentages are the founder's, read from landing-hero.json. With
// `landing.offers` off, no price or percentage renders in the hero.
test('every hero price and discount matches the published price data or the founder record, and none shows with landing.offers off', async () => {
  const { readPriceSiteInputs } = await import('../src/server/prices/files.ts');
  const { createPriceSite } = await import('../src/server/prices/site.ts');
  const inputs = await readPriceSiteInputs(root);
  const site = createPriceSite(inputs);
  const record = JSON.parse(
    await readFile(join(root, 'src/content/landing-hero.json'), 'utf8'),
  );
  const market = inputs.markets.markets.find(
    ({ code }) => code === record.market,
  );
  const attribute = (tag, name) =>
    new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(tag)?.[1] ?? null;
  const hero = (body) => {
    const start = body.search(/<section\b[^>]*\bid="join"/u);
    const end = body.search(/<section\b[^>]*\bid="products"/u);
    assert.ok(start > 0 && end > start, 'the hero renders');
    return body.slice(start, end);
  };
  const { body } = await renderLanding();
  const products = [
    ...hero(body).matchAll(
      /(<li\b[^>]*\bhero-product\b[^>]*>)([\s\S]*?)<\/li>/gu,
    ),
  ];
  const entries = record.cards.flat();
  assert.equal(entries.length, 9);
  assert.equal(products.length, entries.length);
  for (const [index, [, tag, html]] of products.entries()) {
    const entry = entries[index];
    const label = `${entry.service_id} ${entry.plan_id}`;
    assert.equal(attribute(tag, 'data-hero-service'), entry.service_id, label);
    assert.equal(attribute(tag, 'data-hero-plan'), entry.plan_id, label);
    const percent = Number(attribute(tag, 'data-hero-percent'));
    assert.ok(html.includes(`${percent}% off`), label);
    assert.ok(
      percent >= record.discount.minimum && percent <= record.discount.maximum,
      `${label} is inside the stated range`,
    );
    // The hero shows each discount only, never a price (founder,
    // 2026-12-04).
    assert.doesNotMatch(html, /\$/u, `${label} shows no price`);
    if (entry.valstara_price === undefined) {
      assert.equal(percent, entry.percent, label);
      continue;
    }
    const route = site.route(`/prices/${entry.service_id}/${market.slug}`);
    assert.ok(route?.kind === 'generated', `${label} is published`);
    const row = route.rows.find(({ planId }) => planId === entry.plan_id);
    assert.ok(row, `${label} has a published list price`);
    assert.equal(row.currency, 'USD', label);
    const cents = (amount) => Math.round(Number(amount) * 100);
    const list = (cents(row.amount) * entry.term_months) / 100;
    const saved = cents(list) - cents(entry.valstara_price);
    assert.equal(percent, Math.floor((saved * 100) / cents(list)), label);
  }
  const off = await renderLanding({
    flags: [{ key: 'landing.offers', enabled: false }],
  });
  assert.doesNotMatch(
    hero(off.body)
      .replace(/<(style|script)\b[\s\S]*?<\/\1>/gu, ' ')
      .replace(/<[^>]+>/gu, ' '),
    /\$\d|\d% off|\d+–\d+%/u,
    'no price or discount in the hero with landing.offers off',
  );
});

test('E11.5-12: every rendered reward figure matches the referral configuration and its documented source', async () => {
  const { accessWindowBands, couponLadder, waveOneReferralThreshold } =
    await import('../src/server/referral/config.ts');
  const { landingLadder, ladderProgress } =
    await import('../src/server/referral/ladder-presentation.ts');
  const referral = await readFile(
    join(root, 'test/fixtures/legacy/referral-coupon-ladder.txt'),
    'utf8',
  );
  // The founder's coupon ladder (2026-11-17), as configuration and as the
  // referral module records it; E11.7-03 retired the tier-1 discount (D-047).
  assert.deepEqual(couponLadder, {
    unlocks: [3, 21, 39],
    stepReferrals: 3,
    stepPercent: 5,
    maximumPercent: 30,
    publicLaunchDate: '2027-12-12',
    expiryYears: 5,
  });
  const [first, second, third] = couponLadder.unlocks;
  assert.ok(
    referral.includes(
      `Coupons unlock at ${first}, ${second} and ${third} confirmed, non-voided referrals, start at ${couponLadder.stepPercent}%, rise ${couponLadder.stepPercent}% every ${couponLadder.stepReferrals} referrals and stop at ${couponLadder.maximumPercent}%`,
    ),
    'the referral module states the ladder',
  );
  assert.ok(
    referral.includes(
      `**Coupon ladder** (\`couponLadder\`): unlocks at \`[${couponLadder.unlocks.join(', ')}]\` (one coupon each), \`stepReferrals = ${couponLadder.stepReferrals}\`, \`stepPercent = ${couponLadder.stepPercent}\`, \`maximumPercent = ${couponLadder.maximumPercent}\`, \`publicLaunchDate = '${couponLadder.publicLaunchDate}'\`, \`expiryYears = ${couponLadder.expiryYears}\``,
    ),
    'the referral module records the configured figures',
  );
  assert.doesNotMatch(
    referral,
    /qualification deadline 90 days after store launch/u,
  );
  assert.doesNotMatch(
    referral,
    /\(15% \/ 25%\) are \*\*confirmed production values\*\*/u,
  );
  // E11.7-04 (D-047): the landing card states the coupon ladder and wave 1
  // from the same configuration, and nothing states the retired tier.
  assert.equal(waveOneReferralThreshold, 3);

  const { body } = await renderLanding();
  // What a reader sees: the page's text, without its styles and scripts,
  // whose percentages are geometry rather than claims.
  const visible = body
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/\s+/gu, ' ');
  // The founder fixed early access on 12 September 2027 (2026-12-12): the
  // page names that date, as configured, and no other early-access date.
  const earlyAccessSentence = `Early access opens on ${launchDates().earlyAccess}.`;
  assert.equal(earlyAccessSentence, 'Early access opens on 12 September 2027.');
  assert.ok(visible.includes(earlyAccessSentence));
  assert.doesNotMatch(
    visible.replaceAll(earlyAccessSentence, ' '),
    /early access (?:opens |starts )?(?:in|from|on) [^.!?]*20\d\d/iu,
  );
  const row = (name) => {
    const match = new RegExp(
      `<article\\b[^>]*data-reward-row="${name}"[^>]*>([\\s\\S]*?)</article>`,
      'u',
    ).exec(body)?.[1];
    assert.ok(match, `rendered ${name} row`);
    return match;
  };
  const access = row('access');
  const waveOne = accessWindowBands.find(({ window }) => window === 'wave-1');
  assert.equal(waveOne?.maximumVerificationOrder, 1_000);
  // Either way gets in; no wave is named to a visitor.
  assert.ok(
    access.includes(
      `Be one of the first ${waveOne.maximumVerificationOrder.toLocaleString('en-US')} members`,
    ),
  );
  assert.ok(access.includes(`Refer ${waveOneReferralThreshold} friends`));
  assert.ok(access.includes('You only need one.'));
  assert.doesNotMatch(visible, /\bwave[ -]1\b/iu);

  // The card names the most a coupon is worth and its first-order condition;
  // the question states every step and the expiry.
  const coupon = row('referral');
  const ladder = landingLadder();
  assert.ok(
    coupon.includes(referralLadderCopy.landing.condition),
    referralLadderCopy.landing.condition,
  );
  assert.ok(coupon.includes(`Up to ${couponLadder.maximumPercent}% extra off`));
  assert.ok(coupon.includes('already discounted prices'));
  for (const sentence of [ladder.steps, ladder.moreCoupons, ladder.held])
    assert.ok(visible.includes(sentence), sentence);
  assert.ok(
    visible.includes(
      `${first} confirmed referrals earn Coupon 1: ${couponLadder.stepPercent}% extra off.`,
    ),
  );
  assert.ok(
    visible.includes(
      `${couponLadder.stepPercent}% every ${couponLadder.stepReferrals} more confirmed referrals, up to ${couponLadder.maximumPercent}%`,
    ),
  );
  assert.ok(visible.includes(`at ${second} and ${third}`));
  assert.ok(
    visible.includes(
      `first order, for ${couponLadder.expiryYears} years after launch`,
    ),
  );
  // The retired reward is stated nowhere a reader can see.
  assert.doesNotMatch(
    visible,
    /15% off|launch discount|move up an access wave|Tier \d|within \d+ days after/iu,
  );
  // The held condition, wherever a surface states it: the first order and
  // the configured expiry, never the retired 90-day window.
  const ladderCopy = await readFile(
    join(root, 'src/copy/referral-ladder.ts'),
    'utf8',
  );
  assert.match(
    ladderCopy,
    /places their first order, and last \$\{expiryYears\} years after launch/u,
  );
  assert.match(
    ladderCopy,
    /places a first order, for \$\{expiryYears\} years after launch/u,
  );
  for (const path of [
    'src/copy/landing.ts',
    'src/copy/verification.ts',
    'src/copy/member-status.ts',
    'src/copy/email.ts',
    'src/copy/referral-ladder.ts',
  ]) {
    const source = await readFile(join(root, path), 'utf8');
    assert.doesNotMatch(
      source,
      /within \d+ days after (?:store )?launch/u,
      path,
    );
  }
  assert.match(
    ladderProgress(first).held,
    new RegExp(`first order, and last ${couponLadder.expiryYears} years`, 'u'),
  );
});

function claimSections(html) {
  const document = documentOf(html);
  const rules = elementWith(document, 'article', 'data-rules-version');
  const article = rules ?? elementWith(document, 'article');
  assert.ok(article, 'claim-bearing page has an article');
  // The English rules article also includes its revision notice before section 1.
  const start =
    rules === null
      ? 0
      : article.children.findIndex((child) => child.name === 'h2');
  assert.notEqual(start, -1, 'rules have numbered sections');
  const sections = [''];
  for (const child of article.children.slice(start)) {
    const text = DomUtils.textContent(child).replace(/\s+/gu, ' ').trim();
    if (child.name === 'h2') sections.push('');
    sections[sections.length - 1] += ` ${text}`;
  }
  return sections;
}

function claimValues(text) {
  return (
    text.match(/\b\d{2}:\d{2}(?::\d{2})?\b|\d+(?:[., ’]\d{3}(?!\d))*/gu) ?? []
  )
    .map((value) => (value.includes(':') ? value : value.replace(/\D/gu, '')))
    .sort();
}

const hourUnits = {
  en: 'hours?',
  de: 'Stunden?|Std\\.?|h',
  es: 'horas?|h',
  fr: 'heures?|h',
  it: 'or[ae]|h',
  pl: 'godzin(?:a|y|ę)?|godz\\.?|h',
  sv: 'timme|timmar|tim\\.?|h',
};

function hourAmounts(text, language) {
  const hours = new RegExp(
    `(?<![\\p{L}\\p{N}])(\\d+)[\\s-]*(?:${hourUnits[language]})(?![\\p{L}\\p{M}\\p{N}])`,
    'giu',
  );
  return Array.from(text.matchAll(hours), ([, amount]) => amount).sort();
}

function checkLocalizedClaims(path, language, english, localized) {
  const source = claimSections(english);
  const translation = claimSections(localized);
  const label = `${language} ${path}`;
  assert.equal(translation.length, source.length, `${label} claim sections`);
  for (const [index, section] of source.entries()) {
    let translated = translation[index];
    const dates = section.match(/\b\d{1,2} [A-Z][a-z]+ \d{4}\b/gu) ?? [];
    let previousDate = -1;
    for (const date of dates) {
      const iso = new Date(`${date} UTC`).toISOString().slice(0, 10);
      const longDate = formatLanguageDate(language, iso, { dateStyle: 'long' });
      const accepted = [
        longDate,
        ...(language === 'fr' && iso.endsWith('-01')
          ? [longDate.replace(/^1 /u, '1er ')]
          : []),
        ...(language === 'it' && iso.endsWith('-01')
          ? [longDate.replace(/^1 /u, '1º ')]
          : []),
        formatLanguageDate(language, iso, { dateStyle: 'short' }),
        iso,
      ];
      const displayed = accepted.find((value) => translated.includes(value));
      assert.ok(displayed, `${label} must preserve the date ${date}`);
      const position = translated.indexOf(displayed);
      assert.ok(
        position > previousDate,
        `${label} keeps the order of giveaway dates`,
      );
      previousDate = position;
      translated = translated.replace(displayed, date);
    }
    assert.deepEqual(
      claimValues(translated),
      claimValues(section),
      `${label} figures in section ${index}`,
    );
    const deliveryHours = hourAmounts(section, 'en');
    if (deliveryHours.length > 0) {
      assert.deepEqual(
        hourAmounts(translated, language),
        deliveryHours,
        `${label} preserves the delivery promise in hours in section ${index}`,
      );
    }
    for (const fact of [
      '3NITY DIGITAL LIMITED',
      'support@valstara.com',
      'PCI',
      'UTC',
    ]) {
      if (section.toLowerCase().includes(fact.toLowerCase()))
        assert.ok(
          translated.toLowerCase().includes(fact.toLowerCase()),
          `${label} preserves ${fact} in section ${index}`,
        );
    }
    if (section.includes('€')) {
      assert.equal(
        translated.match(/€|\bEUR\b/gu)?.length,
        section.match(/€/gu)?.length,
        `${label} keeps the prize amounts in euros`,
      );
    }
  }
}

test(
  'published language claims match the English rules, trust claims and exact source prices',
  { timeout: 180_000 },
  async (t) => {
    const fixture = await priceFixtureSite({}, { languageFixture: true });
    const fixtureSite = createPriceSite(await priceFixtureInputs());
    const audit = async (buildRoot, languages, site) => {
      const { port, dispose } = await startPriceAuditServer({
        root: buildRoot,
        flags: { 'site.languages': true },
      });
      t.after(dispose);
      const generated = site.routes.filter(
        (route) => route.kind === 'generated',
      );
      assert.ok(generated.length > 0);
      const rulesPath = '/giveaway/rules';
      const claimPaths = [
        rulesPath,
        `/giveaway/rules/${currentVersion}`,
        '/guarantee',
        '/legit',
        '/about',
      ];
      const english = new Map();
      for (const path of claimPaths)
        english.set(path, await servedPageText(port, path));
      for (const language of languages) {
        for (const path of claimPaths) {
          const localized = await servedPageText(
            port,
            languagePath(language, path),
          );
          checkLocalizedClaims(path, language, english.get(path), localized);
          if (path === rulesPath || path.startsWith(`${rulesPath}/`)) {
            assert.match(
              localized,
              new RegExp(`data-rules-version="${currentVersion}"`, 'u'),
            );
            assert.doesNotMatch(localized, /data-rules-sha256=/u);
            assert.doesNotMatch(localized, /2027-03-0[12]|2027-04-01/u);
          }
          if (buildRoot === fixture.root && path === rulesPath) {
            const deadline = elements(
              documentOf(localized),
              (node) => node.name === 'strong',
            ).find((node) =>
              DomUtils.textContent(node).includes('31. August 2027'),
            );
            assert.ok(deadline, 'the fixture renders the localized deadline');
            const changed = localized.replace(
              '31. August 2027',
              '30. August 2027',
            );
            assert.throws(
              () =>
                checkLocalizedClaims(
                  path,
                  language,
                  english.get(path),
                  changed,
                ),
              /must preserve the date 31 August 2027/u,
            );
          }
          if (buildRoot === fixture.root && path === '/guarantee') {
            const changed = localized.replace(
              'Delivered within 24 Stunden.',
              'Delivered within 24 Tage.',
            );
            assert.notEqual(changed, localized, 'fixture delivery promise');
            assert.throws(
              () =>
                checkLocalizedClaims(
                  path,
                  language,
                  english.get(path),
                  changed,
                ),
              /preserves the delivery promise in hours/u,
            );
          }
        }
        for (const route of generated) {
          const html = await servedPageText(
            port,
            languagePath(language, route.path),
          );
          for (const row of route.rows) {
            const precision = row.amount.split('.')[1]?.length ?? 0;
            const price = new Intl.NumberFormat(language, {
              style: 'currency',
              currency: row.currency,
              currencyDisplay: 'code',
              minimumFractionDigits: precision,
              maximumFractionDigits: precision,
            }).format(Number(row.amount));
            assert.ok(
              html.includes(price),
              `${language} ${route.path} preserves ${row.currency} and the published amount`,
            );
          }
        }
      }
    };
    await audit(fixture.root, [fixtureLanguage], fixtureSite);
    const installedLanguages = ['de', 'fr', 'pl', 'sv', 'it', 'es'];
    const installed = await priceFixtureSite(
      {},
      { languageFixture: installedLanguages },
    );
    await audit(installed.root, installedLanguages, fixtureSite);
    if (publishedLanguages.length > 0) {
      await audit(
        root,
        publishedLanguages,
        createPriceSite(await readPriceSiteInputs(root)),
      );
    }
  },
);
