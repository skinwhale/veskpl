import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import {
  bannerForeground,
  bannerTone,
  checkHeroLead,
  checkHeroLogoMap,
  parseLandingHero,
  relativeLuminance,
  svgIntrinsicSize,
  type LandingHeroContent,
} from '../src/content/landing-hero.ts';
import { validateProviderShowcase } from '../src/content/provider-showcase.ts';
import { landingCopy } from '../src/copy/landing.ts';
import { readPriceSiteInputs } from '../src/server/prices/files.ts';
import { resolveHeroCards } from '../src/server/prices/hero.ts';
import { createPriceSite } from '../src/server/prices/site.ts';
import { couponLadder } from '../src/server/referral/config.ts';
import {
  ladderPresentationConfiguration,
  landingEarlyAccessLine,
  landingHeroNote,
  landingLaunchLine,
} from '../src/server/referral/ladder-presentation.ts';

const executeFile = promisify(execFile);
const heroFile: unknown = JSON.parse(
  await readFile('src/content/landing-hero.json', 'utf8'),
);
const providers = await validateProviderShowcase(
  JSON.parse(await readFile('src/content/provider-showcase.json', 'utf8')),
);
// The shipped hero, read against the repository's own catalogue and price
// data (founder, 2026-12-03).
const priceInputs = await readPriceSiteInputs(process.cwd());
const site = createPriceSite(priceInputs);
const catalogueServices = (
  priceInputs.catalogue as {
    services: { service_id: string; name: string; status: string }[];
  }
).services;
const hero = parseLandingHero(heroFile, providers);

function resolve(content: LandingHeroContent, offersOn = true) {
  return resolveHeroCards({
    site,
    content,
    providers,
    offersOn,
    logoSize: () => null,
  });
}

type Offer = LandingHeroContent['cards'][number][number];

/** The shipped hero with one product replaced. Card and row count from 1. */
function withOffer(
  card: number,
  row: number,
  offer: Offer,
): LandingHeroContent {
  return {
    ...hero,
    cards: hero.cards.map((offers, index) =>
      index === card - 1
        ? offers.map((item, position) => (position === row - 1 ? offer : item))
        : offers,
    ),
  };
}

test('the hero shows the founder’s nine products and discounts', () => {
  // Founder, 2026-12-03. Card 1's discounts are computed from the published
  // United States list prices; cards 2 and 3 carry the founder's discounts.
  const view = resolve(hero).cards.map((card) => [
    card.heading,
    ...card.products.map(
      ({ name, term, discount }) => `${name}, ${term}, ${discount}`,
    ),
  ]);
  assert.deepEqual(view, [
    [
      '1–3 months',
      'ChatGPT Plus, 1 month, 40% off',
      'Netflix Premium (4K), 1 month, 40% off',
      'Spotify Premium Individual, 3 months, 48% off',
    ],
    [
      '12 months',
      'Netflix Premium (4K), 12 months, 58% off',
      'Spotify Premium Individual, 12 months, 62% off',
      'LinkedIn Premium Business, 12 months, 66% off',
    ],
    [
      '12–24 months',
      'Duolingo Max, 12 months, 71% off',
      'Notion Plus, 12 months, 73% off',
      'Figma Professional, 24 months, 78% off',
    ],
  ]);
  assert.deepEqual(hero.discount, { minimum: 40, maximum: 80 });
  for (const offer of hero.cards.flat())
    assert.equal(
      catalogueServices.find((item) => item.service_id === offer.service_id)
        ?.status,
      'launch',
      offer.service_id,
    );
  assert.doesNotMatch(JSON.stringify(resolve(hero, false)), /% off|\$/u);
});

test('a malformed hero file fails', () => {
  const file = heroFile as {
    cards: Record<string, unknown>[][];
    logos: unknown;
  };
  const withFirst = (offer: Record<string, unknown>) => ({
    ...file,
    cards: [
      [{ ...file.cards[0][0], ...offer }, ...file.cards[0].slice(1)],
      ...file.cards.slice(1),
    ],
  });
  for (const [input, message] of [
    [[], /Landing hero must be an object/u],
    [{ ...file, stack: [] }, /Landing hero has unknown key stack/u],
    [{ ...file, market: 'us' }, /must be an ISO 3166-1 alpha-2 code/u],
    [{ ...file, cards: file.cards.slice(0, 2) }, /must have 3 cards/u],
    [
      { ...file, cards: [file.cards[0].slice(1), ...file.cards.slice(1)] },
      /card 1 must have 3 products/u,
    ],
    [
      { ...file, cards: [file.cards[0], file.cards[0], file.cards[2]] },
      /Landing hero repeats chatgpt\/plus\/1/u,
    ],
    [
      { ...file, discount: { minimum: 80, maximum: 40 } },
      /discount must be a range below 100/u,
    ],
    [
      { ...file, discount: { minimum: 40, maximum: 100 } },
      /discount must be a range below 100/u,
    ],
    [{ ...file, more_products: 0 }, /more_products must be a whole number/u],
    [withFirst({ term_months: 0 }), /term_months must be a whole number/u],
    [withFirst({ percent: 40 }), /needs either valstara_price or percent/u],
    [
      withFirst({ valstara_price: undefined }),
      /needs either valstara_price or percent/u,
    ],
    [withFirst({ valstara_price: '11.9' }), /must be written like "11.99"/u],
    [withFirst({ market: 'US' }), /unknown key market/u],
    [
      { ...file, logos: { chatgpt: 'OpenAI' } },
      /logo for chatgpt names a provider the showcase lacks: OpenAI/u,
    ],
  ] as const) {
    assert.throws(() => parseLandingHero(input, providers), message);
  }
});

test('the prebuild check fails the build on a mapped name the showcase lacks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'valstara-landing-hero-'));
  try {
    await cp('src', join(root, 'src'), { recursive: true });
    await cp('public/images/providers', join(root, 'public/images/providers'), {
      recursive: true,
    });
    const check = join(process.cwd(), 'scripts/ci/provider-showcase-check.ts');
    const tsx = join(process.cwd(), 'node_modules/.bin/tsx');
    await executeFile(tsx, [check], { cwd: root });
    const file = heroFile as {
      cards: Record<string, unknown>[][];
      logos: Record<string, string>;
    };
    const rejects = async (input: unknown, message: RegExp) => {
      await writeFile(
        join(root, 'src/content/landing-hero.json'),
        JSON.stringify(input),
      );
      await assert.rejects(executeFile(tsx, [check], { cwd: root }), message);
    };
    await rejects(
      { ...file, logos: { ...file.logos, spotify: 'Spotify Premium' } },
      /logo for spotify names a provider the showcase lacks: Spotify Premium/u,
    );
    // A launch service left out of the map fails it too.
    const rest = Object.fromEntries(
      Object.entries(file.logos).filter(([key]) => key !== 'youtube-premium'),
    );
    await rejects(
      { ...file, logos: rest },
      /no showcase name for the launch service youtube-premium/u,
    );
    // So does a product the launch does not have, and a discount out of range.
    const withFirst = (offer: Record<string, unknown>) => ({
      ...file,
      cards: [[offer, ...file.cards[0].slice(1)], ...file.cards.slice(1)],
    });
    await rejects(
      withFirst({
        service_id: 'perplexity',
        plan_id: 'pro',
        term_months: 1,
        percent: 50,
      }),
      /not a launch service: its catalogue status is planned/u,
    );
    await rejects(
      withFirst({ ...file.cards[0][0], valstara_price: '15.00' }),
      /Hero card 1 product 1 is 25% off, outside 40–80%/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('every launch service maps to a showcase entry with a logo, so any hero entry has its real logo', async () => {
  const launch = catalogueServices
    .filter((service) => service.status === 'launch')
    .map((service) => service.service_id)
    .sort();
  assert.equal(launch.length, 18);
  assert.deepEqual(Object.keys(hero.logos).sort(), launch);
  for (const [serviceId, name] of Object.entries(hero.logos)) {
    const provider = providers.find((item) => item.name === name);
    assert.ok(provider, `${serviceId} maps to the showcase entry ${name}`);
    assert.match(provider.logo, /^\/images\/providers\/[a-z0-9-]+\.svg$/u);
    await readFile(join('public', provider.logo));
  }
  // Decision 4's examples.
  assert.equal(hero.logos.spotify, 'Spotify');
  assert.equal(hero.logos['amazon-prime'], 'Prime Video');
  assert.equal(hero.logos['linkedin-premium'], 'LinkedIn');
  checkHeroLogoMap(hero, catalogueServices);
  // A launch service without a mapping, or a key the catalogue lacks, fails.
  const withoutNotion = Object.fromEntries(
    Object.entries(hero.logos).filter(([key]) => key !== 'notion'),
  );
  assert.throws(
    () => checkHeroLogoMap({ logos: withoutNotion }, catalogueServices),
    /no showcase name for the launch service notion/u,
  );
  assert.throws(
    () =>
      checkHeroLogoMap(
        { logos: { ...hero.logos, hulu: 'Netflix' } },
        catalogueServices,
      ),
    /names a service the catalogue lacks: hulu/u,
  );
  // A planned service needs no mapping.
  assert.ok(!('perplexity' in hero.logos));
});

test('banner colours follow luminance and contrast, as the wireframe computes them', () => {
  assert.equal(relativeLuminance('#000000'), 0);
  assert.equal(relativeLuminance('#ffffff'), 1);
  // Near-black takes the 13% white layer; white text sits on it.
  assert.equal(bannerTone('#000000'), 'dark');
  assert.equal(bannerForeground('#000000'), 'white');
  // Mid and saturated colours keep white text and take the 16% layer.
  for (const colour of ['#2d3f80', '#d81f26']) {
    assert.equal(bannerTone(colour), 'light', colour);
    assert.equal(bannerForeground(colour), 'white', colour);
  }
  // Light brands take ink text and the 10% ink layer.
  for (const colour of ['#ffcc00', '#3186ff', '#c7daff']) {
    assert.equal(bannerTone(colour), 'ink', colour);
    assert.equal(bannerForeground(colour), 'ink', colour);
  }
  // The near-black boundary sits at a luminance of 0.03.
  assert.ok(relativeLuminance('#303030') < 0.03);
  assert.equal(bannerTone('#303030'), 'dark');
  assert.ok(relativeLuminance('#323232') > 0.03);
  assert.equal(bannerTone('#323232'), 'light');
});

test('an SVG logo reports its declared size; one without a size reports none', () => {
  assert.deepEqual(
    svgIntrinsicSize('<svg width="1024" height="277" viewBox="0 0 1 1">'),
    { width: 1024, height: 277 },
  );
  assert.equal(svgIntrinsicSize('<svg viewBox="0 0 1 1">'), null);
  assert.equal(svgIntrinsicSize('<svg width="0" height="10">'), null);
});

test('swapping a product changes the resolved card', () => {
  const swapped = resolve(
    withOffer(1, 2, {
      service_id: 'youtube-premium',
      plan_id: 'individual',
      term_months: 1,
      percent: 45,
    }),
  );
  const product = swapped.cards[0].products[1];
  assert.equal(product.provider.logo, '/images/providers/youtube-premium.svg');
  assert.equal(product.name, 'YouTube Premium Individual');
  assert.equal(product.discount, '45% off');
  // The other products keep their places.
  assert.deepEqual(
    swapped.cards[0].products.map((item) => item.provider.name),
    ['ChatGPT', 'YouTube Premium', 'Spotify'],
  );
});

test('the hero names the discount range, its providers, the founder’s counts and the guarantee', () => {
  const { hero: copy } = landingCopy;
  assert.deepEqual(copy.leadProviders, ['ChatGPT', 'Netflix', 'Spotify']);
  assert.equal(
    copy.heading(hero.discount),
    '40–80% off subscriptions and AI tools',
  );
  assert.equal(
    copy.heading({ minimum: 30, maximum: 70 }),
    '30–70% off subscriptions and AI tools',
  );
  // With offers off, no discount figure.
  assert.doesNotMatch(copy.headingWithoutOffers, /%/u);
  assert.equal(
    copy.lead(copy.leadProviders, hero.moreProducts),
    'ChatGPT, Netflix, Spotify and 30+ more products below retail price, all\u00a0covered by our Triple Guarantee. We fix it, replace it, or refund you.',
  );
  assert.match(copy.lead(copy.leadProviders, 25), /25\+ more products/u);
  // "Over 30 brands" stays true of the confirmed launch providers.
  assert.equal(
    copy.cards.more(hero.moreProducts, hero.discount),
    'Over 30 brands at 40–\u206080% off retail prices',
  );
  assert.ok(providers.length > hero.moreProducts);
  // The closing heading follows the same range.
  assert.equal(
    landingCopy.final.heading(hero.discount),
    'Get 40–\u206080% off retail prices when we open',
  );
  assert.doesNotMatch(landingCopy.final.headingWithoutOffers, /%/u);
});

test('the hero lead names only distinct launch providers', () => {
  const named = landingCopy.hero.leadProviders;
  checkHeroLead(named, providers);
  assert.throws(
    () =>
      checkHeroLead(
        named,
        providers.filter((provider) => provider.name !== 'Netflix'),
      ),
    /non-launch provider: Netflix/u,
  );
  assert.throws(
    () => checkHeroLead(['ChatGPT', 'ChatGPT', 'Spotify'], providers),
    /repeats a provider/u,
  );
  assert.throws(() => checkHeroLead([], providers), /names no provider/u);
});

test('the prebuild check fails the build on a hero lead provider the showcase lacks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'valstara-landing-lead-'));
  try {
    await cp('src', join(root, 'src'), { recursive: true });
    await cp('public/images/providers', join(root, 'public/images/providers'), {
      recursive: true,
    });
    const check = join(process.cwd(), 'scripts/ci/provider-showcase-check.ts');
    const tsx = join(process.cwd(), 'node_modules/.bin/tsx');
    await executeFile(tsx, [check], { cwd: root });
    const showcase = JSON.parse(
      await readFile(join(root, 'src/content/provider-showcase.json'), 'utf8'),
    ) as { name: string }[];
    await writeFile(
      join(root, 'src/content/provider-showcase.json'),
      JSON.stringify(showcase.filter(({ name }) => name !== 'Spotify')),
    );
    await assert.rejects(
      executeFile(tsx, [check], { cwd: root }),
      /non-launch provider: Spotify/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the form note, the early-access banner line and the launch line read the member limit and the launch date from configuration', () => {
  // S-02 (founder, 2026-12-08): the note above both forms says only that
  // joining is free; the early-access offer moved into the banner.
  assert.equal(landingHeroNote(), 'Free to join. No credit card needed.');
  assert.equal(
    landingEarlyAccessLine(true),
    'Early access for the first 1,000 members, or anyone who gets 3 friends to join.',
  );
  // Without referrals the banner offers only the member limit.
  assert.equal(
    landingEarlyAccessLine(false),
    'Early access for the first 1,000 members.',
  );
  assert.equal(
    landingLaunchLine(),
    landingCopy.final.launch('12 December 2027'),
  );
  assert.match(landingLaunchLine(), /12 December 2027/u);
  // A moved launch date moves the line.
  assert.match(
    landingLaunchLine({
      ...ladderPresentationConfiguration,
      ladder: { ...couponLadder, publicLaunchDate: '2028-02-29' },
    }),
    /29 February 2028/u,
  );
  assert.throws(
    () =>
      landingLaunchLine({
        ...ladderPresentationConfiguration,
        ladder: { ...couponLadder, publicLaunchDate: '2027-02-30' },
      }),
    /valid YYYY-MM-DD/u,
  );
  // A changed limit changes the banner line; without one there is none.
  const bands = ladderPresentationConfiguration.bands.map((band) =>
    band.window === 'wave-1'
      ? { ...band, maximumVerificationOrder: 2_500 }
      : band,
  );
  assert.match(
    landingEarlyAccessLine(true, {
      ...ladderPresentationConfiguration,
      bands,
      waveOneReferrals: 7,
    }),
    /the first 2,500 members, or anyone who gets 7 friends to join\./u,
  );
  assert.throws(
    () =>
      landingEarlyAccessLine(true, {
        ...ladderPresentationConfiguration,
        bands: ladderPresentationConfiguration.bands.filter(
          ({ window }) => window !== 'wave-1',
        ),
      }),
    /verification-order limit/u,
  );
});
