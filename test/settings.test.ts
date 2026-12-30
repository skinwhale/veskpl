import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { getCampaignSettings } from '../src/server/settings/index.ts';
import { campaignSettingsSchema } from '../src/server/settings/schema.ts';

const settingsFile = new URL('../config/campaign.json', import.meta.url);
const configModule = new URL('../src/server/config.ts', import.meta.url);
const defaults = {
  launch: { month: '2027-07', at: null },
  fees: { sellerFeeBps: 180, buyerFeeBps: 0, withdrawalFeeBps: 50 },
  site: { canonicalHost: 'velskins.com', marketplaceUrl: null },
  comparison: {
    currency: 'EUR',
    defaultPriceMinor: '10000',
    pricePresetsMinor: ['10000', '30000', '50000', '100000'],
    minPriceMinor: '100',
    maxPriceMinor: '1000000',
    defaultCompetitor: 'csfloat',
    maxAgeDays: 31,
    rounding: {
      sellerFee: 'half_up',
      withdrawalFee: 'floor',
      conversionFee: 'floor',
    },
  },
  campaign: {
    giveaway1: {
      prizeName: null,
      prizeValueMinor: null,
      currency: null,
      imagePath: null,
      drawAt: null,
      entries: {
        join: 1,
        referralPerFriend: 1,
        referralMax: 3,
        xShare: 1,
        cap: 10,
      },
      prizeHoldDays: 37,
      // The founder's answer of 2026-12-29 (E4-16).
      winnerResponseDays: 7,
      // E4-14 (D-273): empty until the founder names the countries
      // (FOUNDER-INPUT P-056).
      openCountries: [],
    },
    competition: {
      topN: 10,
      poolMinor: null,
      currency: null,
      durationMonths: 3,
      prizes: [],
      prizeHoldDays: 37,
    },
  },
  leaderboard: { publicRows: 10, snapshotMinutes: 15 },
  partners: { commissionBps: 2000, replyWithinDays: 7, signupLinkTtlDays: 14 },
  session: { maxAgeDays: 30, idleDays: 14 },
  steam: { profileRefreshHours: 24, recheckCooldownMinutes: 10 },
  verification: { tokenHours: 168 },
  email: {
    fromName: 'Velskins',
    transactionalDomain: null,
    broadcastDomain: null,
  },
  contact: { email: null },
  company: { name: null, address: null, registrationNumber: null },
  social: {
    x: null,
    discord: null,
    youtube: null,
    tiktok: null,
    instagram: null,
    reddit: null,
  },
  trustpilot: { url: null },
  hero: { imagePath: null },
};

function settingsEntries(
  object: Record<string, unknown>,
  prefix = '',
): [string, unknown][] {
  return Object.entries(object).flatMap(([key, value]): [string, unknown][] => {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? settingsEntries(value as Record<string, unknown>, path)
      : [[path, value]];
  });
}

function documentedDefaults(registry: string): Map<string, unknown> {
  const entries = new Map<string, unknown>();
  for (const [row] of registry.matchAll(/^\| .* \|$/gmu)) {
    const [, keyCell, type, value] = row
      .split(/(?<!\\)\|/u)
      .map((cell) => cell.trim());
    if (keyCell === 'Key' || keyCell === 'Competitor data') continue;
    const keys = keyCell.split(', ').map((key) => {
      assert.match(key, /^`[a-z][a-zA-Z0-9.]+`$/u, row);
      return key.slice(1, -1);
    });
    for (const key of keys) {
      assert.equal(
        entries.has(key),
        false,
        `duplicate registry setting ${key}`,
      );
      if (value === 'empty') {
        entries.set(key, type.startsWith('list of ') ? [] : null);
        continue;
      }
      const literal = /^`([^`]+)`/u.exec(value)?.[1];
      assert.ok(literal !== undefined, row);
      if (key === 'comparison.rounding') {
        const fields = /^`\{ (.+) \}`/u.exec(type)?.[1].split(', ');
        const values = literal.split(', ');
        assert.ok(fields && fields.length === values.length, row);
        for (const [index, field] of fields.entries()) {
          const path: string = `${key}.${field}`;
          assert.equal(
            entries.has(path),
            false,
            `duplicate registry setting ${path}`,
          );
          entries.set(path, values[index]);
        }
      } else if (type === 'minor[]') {
        entries.set(key, literal.split(', '));
      } else if (type.startsWith('list of ')) {
        // A filled list is a JSON literal; a table cell escapes its pipes.
        entries.set(key, JSON.parse(literal.replaceAll('\\|', '|')));
      } else if (type === 'integer' || type.startsWith('bps')) {
        assert.match(literal, /^\d+$/u, row);
        entries.set(key, Number(literal));
      } else {
        entries.set(key, literal);
      }
    }
  }
  return entries;
}

async function boot(context: TestContext, raw?: string) {
  const root = await mkdtemp(join(tmpdir(), 'velskins-settings-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  if (raw !== undefined) {
    await mkdir(join(root, 'config'));
    await writeFile(join(root, 'config/campaign.json'), raw);
    await writeFile(
      join(root, 'config/comparison.json'),
      await readFile(new URL('../config/comparison.json', import.meta.url)),
    );
  }

  // Import the app's boot module in a fresh process without running its unrelated
  // environment CLI. An import must fail before the application can start.
  const result = spawnSync(
    process.execPath,
    ['--import', configModule.href, '--eval', ''],
    { cwd: root, encoding: 'utf8', timeout: 10_000 },
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return result;
}

test('campaign.json ships every registered key with its documented default', async () => {
  const raw = await readFile(settingsFile, 'utf8');
  const registry = await readFile(
    new URL('../docs/config/settings-registry.md', import.meta.url),
    'utf8',
  );
  const actual = new Map(settingsEntries(JSON.parse(raw)));
  const documented = documentedDefaults(registry);
  assert.deepEqual([...actual.keys()].sort(), [...documented.keys()].sort());
  for (const [key, value] of documented) {
    assert.deepEqual(actual.get(key), value, key);
  }
  const parsed = getCampaignSettings();
  assert.strictEqual(getCampaignSettings(), parsed);
  assert.equal(parsed.launch.at, null);
  assert.equal(parsed.campaign.giveaway1.prizeValueMinor, null);
  assert.equal(parsed.social.discord, null);
  // E5-17 (PL-OQ-14, founder 2026-12-29): the company that runs Velskins.
  assert.deepEqual(parsed.company, {
    name: '3NITY Digital Limited',
    address: '28 Yee Wo Street, Causeway Bay, Hong Kong',
    registrationNumber: '79886556',
  });
  assert.deepEqual(parsed.campaign.competition.prizes, [
    {
      places: { from: 1, to: 1 },
      label: 'AWP | Dragon Lore (Factory New)',
      valueMinor: 1_000_000n,
      kind: 'item',
    },
    {
      places: { from: 2, to: 2 },
      label: 'M4A4 | Howl (Factory New)',
      valueMinor: 500_000n,
      kind: 'item',
    },
    {
      places: { from: 3, to: 3 },
      label: 'An item',
      valueMinor: 250_000n,
      kind: 'item',
    },
    {
      places: { from: 4, to: 10 },
      label: 'On-site balance',
      valueMinor: 30_000n,
      kind: 'balance',
    },
  ]);
  assert.equal(parsed.comparison.defaultPriceMinor, 10_000n);
  assert.deepEqual(parsed.comparison.pricePresetsMinor, [
    10_000n,
    30_000n,
    50_000n,
    100_000n,
  ]);
  assert.equal(parsed.comparison.minPriceMinor, 100n);
  assert.equal(parsed.comparison.maxPriceMinor, 1_000_000n);
  assert.equal(parsed.fees.sellerFeeBps, 180);
});

test('the boot module accepts both defaults and a filled configuration', async (context) => {
  const empty = await boot(context, JSON.stringify(defaults));
  assert.equal(empty.status, 0, empty.stderr);
  const settings = {
    ...defaults,
    launch: { month: '2027-07', at: '2027-07-06T14:30:00Z' },
    site: {
      canonicalHost: 'velskins.com',
      marketplaceUrl: 'https://market.example.test/',
    },
    contact: { email: 'contact@example.test' },
    // E5-17: fixture company details, not the shipped ones.
    company: {
      name: 'Fixture Trading Limited',
      address: 'Fixture Street, Fixture District',
      registrationNumber: 'FIXTURE-0001',
    },
    email: {
      fromName: 'Velskins',
      transactionalDomain: 'send.example.test',
      broadcastDomain: 'mail.example.test',
    },
    social: {
      ...defaults.social,
      discord: 'https://discord.example.test/invite/velskins',
    },
    trustpilot: { url: 'https://reviews.example.test/review/velskins.com' },
    hero: { imagePath: 'public/images/items/renders/hero.webp' },
    campaign: {
      giveaway1: {
        ...defaults.campaign.giveaway1,
        prizeName: 'Field-Tested Skin',
        prizeValueMinor: '9007199254740993',
        currency: 'EUR',
        imagePath: 'public/images/items/field-tested.webp',
        drawAt: '2027-07-20T14:30:00.125Z',
        winnerResponseDays: 7,
        openCountries: ['DE', 'NL'],
      },
      competition: {
        ...defaults.campaign.competition,
        poolMinor: '800000',
        currency: 'EUR',
        prizes: [
          {
            places: { from: 1, to: 1 },
            label: 'First place item',
            kind: 'item',
            imagePath: 'public/images/items/first.webp',
          },
          {
            places: { from: 2, to: 10 },
            label: 'Account balance',
            kind: 'balance',
            valueMinor: '65000',
          },
        ],
      },
    },
  };
  const filled = await boot(context, JSON.stringify(settings));
  assert.equal(filled.status, 0, filled.stderr);
  const parsed = campaignSettingsSchema.parse(settings);
  assert.equal(
    parsed.campaign.giveaway1.prizeValueMinor,
    9_007_199_254_740_993n,
  );
  assert.equal(parsed.campaign.competition.poolMinor, 800_000n);
  assert.equal(parsed.campaign.giveaway1.winnerResponseDays, 7);
  assert.deepEqual(parsed.campaign.giveaway1.openCountries, ['DE', 'NL']);
  assert.equal(parsed.campaign.competition.prizes[1].valueMinor, 65_000n);
  assert.equal(parsed.launch.at, settings.launch.at);
  assert.deepEqual(parsed.company, settings.company);
});

test('malformed or missing files abort boot without printing raw input', async (context) => {
  const missing = await boot(context);
  assert.equal(missing.status, 1);
  assert.match(
    missing.stderr,
    /config\/campaign\.json: <root>: could not read file/u,
  );

  const raw = 'broken json with private contents';
  const malformed = await boot(context, raw);
  assert.equal(malformed.status, 1);
  assert.match(
    malformed.stderr,
    /config\/campaign\.json: <root>: expected valid JSON/u,
  );
  assert.ok(!malformed.stderr.includes(raw));
});

test('unknown nested keys and invalid known values abort boot with their paths', async (context) => {
  const extra = await boot(
    context,
    JSON.stringify({
      ...defaults,
      comparison: {
        ...defaults.comparison,
        rounding: { ...defaults.comparison.rounding, stray: 'extra value' },
      },
    }),
  );
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /comparison\.rounding\.stray: unknown setting/u);
  assert.ok(!extra.stderr.includes('extra value'));

  const invalid = await boot(
    context,
    JSON.stringify({
      ...defaults,
      launch: { ...defaults.launch, at: 'invalid-date-marker' },
    }),
  );
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /launch\.at: invalid value/u);
  assert.ok(!invalid.stderr.includes('invalid-date-marker'));
});

test('duplicate campaign properties abort boot with redacted setting paths', async (context) => {
  const invalid = 'invalid-launch-marker';
  const credential = 're_' + 'fake'.repeat(4);
  const cases = [
    {
      path: 'launch',
      value: invalid,
      raw: JSON.stringify(defaults).replace(
        '{"launch":',
        `{"launch":${JSON.stringify(invalid)},"launch":`,
      ),
    },
    {
      path: 'campaign.competition.prizes[1].label',
      value: credential,
      raw: JSON.stringify(defaults).replace(
        '"prizes":[]',
        `"prizes":[
          {"places":{"from":1,"to":1},"kind":"item",
           "label":${JSON.stringify('First prize ["label": "display text"]')}},
          {"places":{"from":2,"to":2},"kind":"item",
           "label":${JSON.stringify(credential)},"l\\u0061bel":"Second prize"}
        ]`,
      ),
    },
  ];
  for (const { path, value, raw } of cases) {
    await context.test(path, async (subtest) => {
      const result = await boot(subtest, raw);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(`${path}: duplicate property.`));
      assert.ok(!result.stderr.includes(value));
      assert.equal(result.stdout, '');
    });
  }
});

test('boot rejects each credential format with a redacted setting diagnostic', async (context) => {
  const cases: readonly [string, string][] = [
    [['-----BEGIN', ' PRIVATE KEY-----'].join(''), 'private key header'],
    ['ghp_' + 'exampletest'.repeat(2), 'GitHub credential pattern'],
    ['AKIA' + 'TEST'.repeat(4), 'AWS credential pattern'],
    ['sk_test_' + 'fake'.repeat(4), 'secret key pattern'],
    ['re_' + 'fake'.repeat(4), 'Resend credential pattern'],
    ['xkeysib-example', 'Brevo credential prefix'],
    ['xsmtpsib-example', 'Brevo credential prefix'],
    ['eyJfake.fixture.signature', 'JWT pattern'],
    ['a1'.repeat(16), '32-character token pattern'],
    ['https://user:example@host.example.test/path', 'URL user information'],
    ['https://user@host.example.test/path', 'URL user information'],
    ['https:\t//user@host.example.test/path', 'URL user information'],
  ];
  for (const [value, reason] of cases) {
    const failed = await boot(
      context,
      JSON.stringify({
        ...defaults,
        campaign: {
          ...defaults.campaign,
          competition: {
            ...defaults.campaign.competition,
            prizes: [
              {
                places: { from: 1, to: 1 },
                kind: 'item',
                label: value,
              },
            ],
          },
        },
      }),
    );
    assert.equal(failed.status, 1);
    assert.ok(
      failed.stderr.includes(
        `campaign.competition.prizes[0].label: ${reason}.`,
      ),
      failed.stderr,
    );
    assert.ok(!failed.stderr.includes(value));
    assert.equal(failed.stdout, '');
  }
});

test('strict schema rejects missing keys, invalid formats and inconsistent price bounds', () => {
  const invalidCases: [unknown, string][] = [
    [{ ...defaults, hero: {} }, 'hero.imagePath'],
    [{ ...defaults, unexpected: null }, ''],
    [
      { ...defaults, launch: { ...defaults.launch, month: '2027-13' } },
      'launch.month',
    ],
    ...[
      '2027-02-30T12:00:00Z',
      '2027-07-01T12:00Z',
      '2027-07-01T12:00:00+01:00',
    ].map((at): [unknown, string] => [
      { ...defaults, launch: { ...defaults.launch, at } },
      'launch.at',
    ]),
    ...[-1, 0.5, 10001, '180'].map((rate): [unknown, string] => [
      { ...defaults, fees: { ...defaults.fees, sellerFeeBps: rate } },
      'fees.sellerFeeBps',
    ]),
    ...[10000, '100.00', '-100', '1e2'].map((money): [unknown, string] => [
      {
        ...defaults,
        comparison: { ...defaults.comparison, defaultPriceMinor: money },
      },
      'comparison.defaultPriceMinor',
    ]),
    [
      { ...defaults, comparison: { ...defaults.comparison, currency: 'ZZZ' } },
      'comparison.currency',
    ],
    [
      {
        ...defaults,
        comparison: { ...defaults.comparison, maxPriceMinor: '99' },
      },
      'comparison.maxPriceMinor',
    ],
    [
      {
        ...defaults,
        comparison: { ...defaults.comparison, defaultPriceMinor: '99' },
      },
      'comparison.defaultPriceMinor',
    ],
    [
      {
        ...defaults,
        comparison: { ...defaults.comparison, pricePresetsMinor: ['99'] },
      },
      'comparison.pricePresetsMinor.0',
    ],
    [
      {
        ...defaults,
        site: { ...defaults.site, marketplaceUrl: 'file:///market' },
      },
      'site.marketplaceUrl',
    ],
    [{ ...defaults, contact: { email: 'not-an-email' } }, 'contact.email'],
    // E5-17: an empty company value is null, never a blank string.
    ...(['name', 'address', 'registrationNumber'] as const).map(
      (key): [unknown, string] => [
        { ...defaults, company: { ...defaults.company, [key]: '  ' } },
        `company.${key}`,
      ],
    ),
    ...(['transactionalDomain', 'broadcastDomain'] as const).map(
      (key): [unknown, string] => [
        {
          ...defaults,
          email: { ...defaults.email, [key]: 'Mixed.Example.test' },
        },
        `email.${key}`,
      ],
    ),
    ...[
      '/public/images/items/item.webp',
      'public/images/items/',
      'public/images/items/../item.webp',
      'public/images/items/./item.webp',
      'public/images/items/group//item.webp',
      'public/images/items/..\\item.webp',
      'public/images/items/%2e%2e/item.webp',
      'public/images/items/item.webp?variant=1',
      'https://example.test/public/images/items/item.webp',
    ].map((imagePath): [unknown, string] => [
      { ...defaults, hero: { imagePath } },
      'hero.imagePath',
    ]),
  ];
  for (const [input, path] of invalidCases) {
    const result = campaignSettingsSchema.safeParse(input);
    assert.equal(result.success, false);
    assert.ok(
      result.error?.issues.some((issue) => issue.path.join('.') === path),
      path,
    );
  }
});

test('E4-07 item 4: entries.join and entries.referralPerFriend accept only 0 or 1', () => {
  for (const key of ['join', 'referralPerFriend'] as const) {
    const withValue = (value: unknown) => ({
      ...defaults,
      campaign: {
        ...defaults.campaign,
        giveaway1: {
          ...defaults.campaign.giveaway1,
          entries: { ...defaults.campaign.giveaway1.entries, [key]: value },
        },
      },
    });
    for (const value of [0, 1])
      assert.equal(
        campaignSettingsSchema.safeParse(withValue(value)).success,
        true,
        `${key} = ${value}`,
      );
    for (const value of [2, -1, 0.5]) {
      const result = campaignSettingsSchema.safeParse(withValue(value));
      assert.equal(result.success, false, `${key} = ${value}`);
      assert.ok(
        result.error?.issues.some(
          (issue) =>
            issue.path.join('.') === `campaign.giveaway1.entries.${key}`,
        ),
        `${key} = ${value}`,
      );
    }
  }
});

test('E4-14: campaign.giveaway1.openCountries holds unique ISO 3166-1 alpha-2 codes and ships empty', () => {
  const withCountries = (value: unknown) => ({
    ...defaults,
    campaign: {
      ...defaults.campaign,
      giveaway1: { ...defaults.campaign.giveaway1, openCountries: value },
    },
  });
  assert.deepEqual(
    campaignSettingsSchema.parse(defaults).campaign.giveaway1.openCountries,
    [],
  );
  for (const value of [[], ['DE'], ['DE', 'NL', 'SE'], ['GB']])
    assert.equal(
      campaignSettingsSchema.safeParse(withCountries(value)).success,
      true,
      JSON.stringify(value),
    );
  for (const value of [
    ['de'],
    ['DEU'],
    ['UK'],
    ['ZZ'],
    [''],
    ['DE', 'DE'],
    'DE',
    null,
    [276],
  ]) {
    const result = campaignSettingsSchema.safeParse(withCountries(value));
    assert.equal(result.success, false, JSON.stringify(value));
    assert.ok(
      result.error?.issues.some((issue) =>
        issue.path.join('.').startsWith('campaign.giveaway1.openCountries'),
      ),
      JSON.stringify(value),
    );
  }
});

test('competition places must be strict positive ranges in ascending non-overlapping order', () => {
  const invalidRanges = [
    [{ from: 0, to: 1 }],
    [{ from: 1, to: 1.5 }],
    [{ from: 2, to: 1 }],
    [{ from: 1, to: 2, rank: 1 }],
    [
      { from: 1, to: 3 },
      { from: 3, to: 5 },
    ],
    [
      { from: 4, to: 5 },
      { from: 1, to: 3 },
    ],
  ];
  for (const ranges of invalidRanges) {
    const result = campaignSettingsSchema.safeParse({
      ...defaults,
      campaign: {
        ...defaults.campaign,
        competition: {
          ...defaults.campaign.competition,
          prizes: ranges.map((places) => ({
            places,
            label: 'Prize',
            kind: 'item',
          })),
        },
      },
    });
    assert.equal(result.success, false);
    assert.ok(
      result.error?.issues.some(
        (issue) =>
          issue.path.slice(0, 3).join('.') === 'campaign.competition.prizes',
      ),
    );
  }
});

test('the production image ships the campaign file and settings module', async () => {
  const dockerfile = await readFile(
    new URL('../Dockerfile', import.meta.url),
    'utf8',
  );
  const runtime = dockerfile.split(/^FROM\s/mu).at(-1) ?? '';
  const copies = ['src/server/settings', 'config/campaign.json'].map(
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
    /^COPY config\/campaign\.json \.\/config\/campaign\.json$/mu,
  );
});
