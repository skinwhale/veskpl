import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import fc from 'fast-check';

import { createMarketplaceFreshness } from '../src/server/comparison/freshness.ts';
import {
  createComparisonEngine,
  getComparisonEngine,
} from '../src/server/comparison/index.ts';
import { parseComparisonData } from '../src/server/comparison/schema.ts';
import { campaignFlagRegistry } from '../src/server/flags/registry.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import fixture from './fixtures/comparison.json' with { type: 'json' };

const [tiered] = fixture;
const marketplaces = parseComparisonData(fixture);
const settings = getCampaignSettings();
const now = '2027-01-01T23:59:59.999Z';
const engine = createComparisonEngine({
  settings,
  marketplaces,
  isEnabled: async (key) => key === 'comparison.enabled',
  fresh: createMarketplaceFreshness({ clock: () => new Date(now) }),
});

function amounts(result: {
  sellerFeeMinor: bigint;
  netMinor: bigint;
  withdrawalFeeMinor: bigint;
  conversionFeeMinor: bigint;
  landedMinor: bigint;
}) {
  return [
    result.sellerFeeMinor,
    result.netMinor,
    result.withdrawalFeeMinor,
    result.conversionFeeMinor,
    result.landedMinor,
  ];
}

test('every preset and a free price return exact bigint payouts and source metadata', async () => {
  const expected = [
    [
      10_000n,
      [180n, 9_820n, 49n, 0n, 9_771n],
      [315n, 9_685n, 200n, 61n, 9_424n],
      [0n, 10_000n, 200n, 0n, 9_800n],
    ],
    [
      30_000n,
      [540n, 29_460n, 147n, 0n, 29_313n],
      [645n, 29_355n, 544n, 184n, 28_627n],
      [0n, 30_000n, 200n, 0n, 29_800n],
    ],
    [
      50_000n,
      [900n, 49_100n, 245n, 0n, 48_855n],
      [1_075n, 48_925n, 887n, 308n, 47_730n],
      [0n, 50_000n, 200n, 0n, 49_800n],
    ],
    [
      100_000n,
      [1_800n, 98_200n, 491n, 0n, 97_709n],
      [2_150n, 97_850n, 1_743n, 616n, 95_491n],
      [0n, 100_000n, 200n, 0n, 99_800n],
    ],
    [
      45_679n,
      [822n, 44_857n, 224n, 0n, 44_633n],
      [982n, 44_697n, 813n, 281n, 43_603n],
      [0n, 45_679n, 200n, 0n, 45_479n],
    ],
  ];
  const results = [...(await engine.presets()), await engine.atPrice(45_679n)];
  assert.deepEqual(
    results.map(({ velskins, competitors }) => [
      velskins.listPriceMinor,
      amounts(velskins),
      ...competitors.map(amounts),
    ]),
    expected,
  );
  assert.deepEqual(await engine.atPrice(), results[0]);
  assert.equal(results[0].currency, 'EUR');
  assert.equal(results[0].velskins.kind, 'target');
  const [first] = results[0].competitors;
  assert.equal(first.kind, 'estimate');
  assert.equal(first.displayName, tiered.displayName);
  assert.equal(first.checkedOn, tiered.checkedOn);
  assert.equal(first.sourceUrl, tiered.sourceUrl);
  assert.equal(first.sourceLabel, tiered.sourceLabel);
  assert.equal(first.note, tiered.note);
});

test('closed-tier bounds are inclusive and prices outside them still return Velskins', async () => {
  for (const [price, expectedBps] of [
    [999n, undefined],
    [1_000n, 315],
    [29_999n, 315],
    [30_000n, 215],
    [100_000n, 215],
    [100_001n, undefined],
  ] as const) {
    const { velskins, competitors } = await engine.atPrice(price);
    assert.equal(velskins.listPriceMinor, price);
    const result = competitors.find(({ id }) => id === 'tiered-fixture');
    assert.equal(result?.sellerFeeBps, expectedBps, `price ${price}`);
  }
});

test('a competitor with a negative landed amount is omitted, while zero is offered', async () => {
  assert.deepEqual((await engine.atPrice(100n)).competitors, []);
  const exact = await engine.atPrice(200n);
  assert.deepEqual(
    exact.competitors.map(({ id, landedMinor }) => [id, landedMinor]),
    [['fixed-fixture', 0n]],
  );
});

test('rates and all three rounding modes come from campaign settings', async () => {
  const alternative = createComparisonEngine({
    settings: {
      ...settings,
      fees: { ...settings.fees, sellerFeeBps: 250, withdrawalFeeBps: 75 },
      comparison: {
        ...settings.comparison,
        rounding: {
          sellerFee: 'floor',
          withdrawalFee: 'half_up',
          conversionFee: 'half_up',
        },
      },
    },
    marketplaces,
    isEnabled: async () => true,
    fresh: createMarketplaceFreshness({ clock: () => new Date(now) }),
  });
  const low = await alternative.atPrice(1_000n);
  assert.deepEqual(amounts(low.velskins), [25n, 975n, 7n, 0n, 968n]);
  assert.deepEqual(amounts(low.competitors[0]), [31n, 969n, 48n, 6n, 915n]);
  const high = await alternative.atPrice(45_679n);
  assert.deepEqual(amounts(high.competitors[0]), [
    982n,
    44_697n,
    813n,
    282n,
    43_602n,
  ]);
});

test('large minor-unit prices retain precision beyond Number.MAX_SAFE_INTEGER', async () => {
  const price = 9_007_199_254_740_993n;
  const large = createComparisonEngine({
    settings: {
      ...settings,
      comparison: { ...settings.comparison, maxPriceMinor: price },
    },
    marketplaces: [],
  });
  assert.deepEqual(amounts((await large.atPrice(price)).velskins), [
    162_129_586_585_338n,
    8_845_069_668_155_655n,
    44_225_348_340_778n,
    0n,
    8_800_844_319_814_877n,
  ]);
  await assert.rejects(engine.atPrice(price));
  await assert.rejects(engine.atPrice(settings.comparison.minPriceMinor - 1n));
});

test('off, flag lookup failure and an empty config all leave Velskins targets available', async () => {
  assert.equal(campaignFlagRegistry['comparison.enabled'], false);
  const defaultOff = createComparisonEngine({ settings, marketplaces });
  const lookupFailed = createComparisonEngine({
    settings,
    marketplaces,
    isEnabled: async () => {
      throw new Error('flag store unavailable');
    },
  });
  for (const variant of [defaultOff, lookupFailed, getComparisonEngine()]) {
    const result = await variant.atPrice(100_000n);
    assert.deepEqual(result.competitors, []);
    assert.equal(result.velskins.landedMinor, 97_709n);
    assert.equal(result.velskins.kind, 'target');
  }
});

test('stale data is excluded and emits one P3 per marketplace per UTC day', async () => {
  let instant = now;
  const events: unknown[] = [];
  const fresh = createMarketplaceFreshness({
    clock: () => new Date(instant),
    report: (event) => events.push(event),
  });
  const stale = createComparisonEngine({
    settings,
    marketplaces: marketplaces.map((row) => ({
      ...row,
      checkedOn: '2026-11-30',
    })),
    isEnabled: async () => true,
    fresh,
  });
  for (const day of [now, '2027-01-02T00:00:00.000Z']) {
    instant = day;
    const first = await stale.atPrice();
    assert.deepEqual(first.competitors, []);
    assert.equal(first.velskins.landedMinor, 9_771n);
    assert.deepEqual(await stale.atPrice(), first);
    assert.ok(
      (await stale.presets()).every(
        ({ competitors }) => competitors.length === 0,
      ),
    );
  }
  assert.deepEqual(
    events,
    [now, '2027-01-02T00:00:00.000Z'].flatMap((day) =>
      marketplaces.map(({ id }) => ({
        event: 'comparison_marketplace_stale',
        severity: 'P3',
        marketplace: id,
        checked_on: '2026-11-30',
        max_age_days: 31,
        occurred_at: day,
      })),
    ),
  );
});

test('the seeded 1,000-price sample bounds net and landed payout for every result', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.bigInt({
        min: settings.comparison.minPriceMinor,
        max: settings.comparison.maxPriceMinor,
      }),
      async (price) => {
        const { velskins, competitors } = await engine.atPrice(price);
        for (const result of [velskins, ...competitors]) {
          assert.ok(result.netMinor >= 0n && result.netMinor <= price);
          assert.ok(result.landedMinor >= 0n);
        }
      },
    ),
    { seed: 411, numRuns: 1_000, examples: [[100n], [200n]] },
  );
});

test('comparison data validates tiers, exact minor units, IDs, dates and source URLs', () => {
  const [first, last] = tiered.sellerFeeTiers;
  for (const [tiers, tierIndex] of [
    [[], 0],
    [[{ ...first, toMinor: '999' }], 0],
    [[{ ...first, toMinor: undefined }, last], 0],
    [[first, { ...last, fromMinor: '30001' }], 1],
    [[first, { ...last, fromMinor: '29999' }], 1],
    [[last, first], 1],
    [[{ ...first, fromMinor: 1000 }], 0],
    [[{ ...first, bps: 10_001 }], 0],
  ] as const) {
    assert.throws(
      () => parseComparisonData([{ ...tiered, sellerFeeTiers: tiers }]),
      new RegExp(
        `marketplace tiered-fixture sellerFeeTiers\\[${tierIndex}\\]`,
        'u',
      ),
    );
  }
  assert.throws(
    () => parseComparisonData([tiered, tiered]),
    /duplicate marketplace id/u,
  );
  assert.throws(
    () => parseComparisonData([{ ...tiered, checkedOn: '2026-02-30' }]),
    /checkedOn/u,
  );
  assert.throws(
    () =>
      parseComparisonData([
        { ...tiered, sourceUrl: 'https://user@tiered.example.test/fees' },
      ]),
    /sourceUrl/u,
  );
  assert.throws(
    () => parseComparisonData([{ ...tiered, sourceUrl: 'file:///etc/hosts' }]),
    /sourceUrl/u,
  );
});

test('boot validates the deployed file and reports staleness before any request', async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'velskins-comparison-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'config'));
  await copyFile(
    new URL('../config/campaign.json', import.meta.url),
    join(root, 'config/campaign.json'),
  );
  const configModule = new URL('../src/server/config.ts', import.meta.url);
  const clock = `data:text/javascript,${encodeURIComponent(`
    import { mock } from 'node:test';
    mock.timers.enable({ apis: ['Date'], now: new Date(${JSON.stringify(now)}) });
  `)}`;
  const boot = () => {
    const result = spawnSync(
      process.execPath,
      ['--import', clock, '--import', configModule.href, '--eval', ''],
      { cwd: root, encoding: 'utf8', timeout: 10_000 },
    );
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  };
  const path = join(root, 'config/comparison.json');
  const missing = boot();
  assert.equal(missing.status, 1);
  assert.match(
    missing.stderr,
    /config\/comparison\.json: <root>: could not read file/u,
  );

  await writeFile(path, 'broken comparison JSON');
  const malformed = boot();
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /expected valid JSON/u);
  assert.ok(!malformed.stderr.includes('broken comparison JSON'));

  await writeFile(path, JSON.stringify([{ ...tiered, sellerFeeTiers: [] }]));
  const invalid = boot();
  assert.equal(invalid.status, 1);
  assert.match(
    invalid.stderr,
    /marketplace tiered-fixture sellerFeeTiers\[0\]/u,
  );

  for (const [label, sellerFeeTiers] of [
    ['missing', undefined],
    ['a non-array', {}],
  ] as const) {
    await context.test(
      `boot names the first tier when the field is ${label}`,
      async () => {
        await writeFile(path, JSON.stringify([{ ...tiered, sellerFeeTiers }]));
        const result = boot();
        assert.equal(result.status, 1);
        assert.match(
          result.stderr,
          /marketplace tiered-fixture sellerFeeTiers\[0\]: invalid value/u,
        );
      },
    );
  }

  for (const [spelling, firstKey] of [
    ['the same spelling', '"bps"'],
    ['an escaped equivalent', String.raw`"b\u0070s"`],
  ] as const) {
    await context.test(
      `boot rejects duplicate tier fee keys written with ${spelling}`,
      async () => {
        const raw = JSON.stringify([tiered]).replace(
          '"bps":',
          `${firstKey}:-1,"bps":`,
        );
        await writeFile(path, raw);
        const result = boot();
        assert.equal(result.status, 1, result.stderr);
        assert.match(
          result.stderr,
          /marketplace tiered-fixture sellerFeeTiers\[0\]: duplicate property/u,
        );
      },
    );
  }

  // G2-1-I5: a `checkedOn` after the current UTC date (the clock's
  // 2027-01-01) stops boot; the current date itself is accepted below.
  await writeFile(
    path,
    JSON.stringify([{ ...tiered, checkedOn: '2027-01-02' }]),
  );
  const future = boot();
  assert.equal(future.status, 1);
  assert.match(
    future.stderr,
    /marketplace tiered-fixture checkedOn: later than the current UTC date/u,
  );
  await writeFile(
    path,
    JSON.stringify([{ ...tiered, checkedOn: '2027-01-01' }]),
  );
  const today = boot();
  assert.equal(today.status, 0, today.stderr);

  await writeFile(
    path,
    JSON.stringify([{ ...tiered, checkedOn: '2026-11-30' }]),
  );
  const valid = boot();
  assert.equal(valid.status, 0, valid.stderr);
  const lines = valid.stderr.split('\n').filter((line) => line.startsWith('{'));
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    [
      {
        event: 'comparison_marketplace_stale',
        severity: 'P3',
        marketplace: tiered.id,
        checked_on: '2026-11-30',
        max_age_days: 31,
        occurred_at: now,
      },
    ],
  );
});

test('the production image copies the comparison module and data into its runtime stage', async () => {
  const dockerfile = await readFile(
    new URL('../Dockerfile', import.meta.url),
    'utf8',
  );
  const runtime = dockerfile.split(/^FROM\s/mu).at(-1) ?? '';
  const copies = ['src/server/comparison', 'config/comparison.json'].map(
    (path) => `COPY --chown=node:node --from=build /app/${path} ./${path}`,
  );
  const missing = (stage: string) =>
    copies.filter((copy) => !stage.split('\n').includes(copy));
  assert.deepEqual(missing(runtime), []);
  for (const line of copies) {
    assert.deepEqual(missing(runtime.replace(line, '')), [line]);
  }
  assert.match(
    dockerfile.slice(0, -runtime.length),
    /^COPY config\/comparison\.json \.\/config\/comparison\.json$/mu,
  );
});
