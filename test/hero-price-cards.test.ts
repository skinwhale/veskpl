import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  parseLandingHero,
  type HeroOffer,
  type LandingHeroContent,
} from '../src/content/landing-hero.ts';
import {
  validateProviderShowcase,
  type Provider,
} from '../src/content/provider-showcase.ts';
import { resolveHeroCards, type HeroCards } from '../src/server/prices/hero.ts';
import {
  createPriceSite,
  type PriceSiteInputs,
} from '../src/server/prices/site.ts';
import {
  priceFixtureDirectory,
  priceFixtureInputs,
} from './helpers/price-fixture-site.mjs';

// The hero's three cards of three products (founder, 2026-12-03), resolved
// over the price-page fixture dataset (test/fixtures/price-index/pages/). A
// priced product's discount is computed from the published list price and
// rounded down; a discount outside the founder's range fails the build; and
// with `landing.offers` off no price and no discount shows.

const providers = await validateProviderShowcase(
  JSON.parse(await readFile('src/content/provider-showcase.json', 'utf8')),
);
const content = parseLandingHero(
  JSON.parse(
    await readFile(`${priceFixtureDirectory}/landing-hero.json`, 'utf8'),
  ),
  providers,
);
const baseInputs = (await priceFixtureInputs()) as PriceSiteInputs;

function cards(
  offersOn = true,
  hero: LandingHeroContent = content,
  inputs: Partial<PriceSiteInputs> = {},
): HeroCards {
  return resolveHeroCards({
    site: createPriceSite({ ...baseInputs, ...inputs }),
    content: hero,
    providers,
    offersOn,
    logoSize: () => null,
  });
}

/** The fixture with one product replaced. Card and row count from 1. */
function withOffer(
  card: number,
  row: number,
  offer: HeroOffer,
): LandingHeroContent {
  return {
    ...content,
    cards: content.cards.map((offers, index) =>
      index === card - 1
        ? offers.map((item, position) => (position === row - 1 ? offer : item))
        : offers,
    ),
  };
}

const netflix = (valstaraPrice: string, months = 1, plan = 'standard') => ({
  service_id: 'netflix',
  plan_id: plan,
  term_months: months,
  valstara_price: valstaraPrice,
});

test('three cards of three products, each with its name, term and discount', () => {
  const hero = cards();
  assert.deepEqual(
    hero.cards.map(({ position, heading, products }) => ({
      position,
      heading,
      products: products.map(({ name, term, percent, discount: text }) => [
        name,
        term,
        percent,
        text,
      ]),
    })),
    [
      {
        position: 1,
        heading: '1–3 months',
        products: [
          ['ChatGPT Plus', '1 month', 40, '40% off'],
          // 17.99 against 9.99 is 44.47%, floored.
          ['Netflix Standard', '1 month', 44, '44% off'],
          // 3 x 12.99 = 38.97 against 19.99 is 48.70%, floored.
          ['Spotify Premium Individual', '3 months', 48, '48% off'],
        ],
      },
      {
        position: 2,
        heading: '12 months',
        products: [
          ['Netflix Standard', '12 months', 58, '58% off'],
          ['Spotify Premium Individual', '12 months', 62, '62% off'],
          ['Apple Music Individual', '12 months', 66, '66% off'],
        ],
      },
      {
        position: 3,
        heading: '12–24 months',
        products: [
          ['Duolingo Max', '12 months', 71, '71% off'],
          ['Duolingo Super', '12 months', 73, '73% off'],
          ['ChatGPT Plus', '24 months', 78, '78% off'],
        ],
      },
    ],
  );
  assert.equal(hero.more, 'Over 30 brands at 40–\u206080% off retail prices');
});

test('a priced product shows both prices for its whole term; a discount-only product shows none', () => {
  const products = cards().cards.flatMap((card) => card.products);
  assert.deepEqual(
    products.map(({ price }) => price),
    [
      null,
      { list: '$17.99', valstara: '$9.99' },
      { list: '$38.97', valstara: '$19.99' },
      ...Array.from({ length: 6 }, () => null),
    ],
  );
});

test('a changed list price changes the discount and the price shown', () => {
  const latest = structuredClone(baseInputs.latest) as {
    records: {
      service_id: string;
      plan_id: string;
      market: string;
      price_local: string | null;
    }[];
  };
  const record = latest.records.find(
    (item) =>
      item.service_id === 'netflix' &&
      item.plan_id === 'standard' &&
      item.market === 'US',
  );
  assert.ok(record);
  record.price_local = '19.99';
  const [, product] = cards(true, content, { latest }).cards[0].products;
  // 19.99 against 9.99 is 50.03%.
  assert.equal(product.percent, 50);
  assert.equal(product.price?.list, '$19.99');
});

test('with offers off no price and no discount shows, and every product stays', () => {
  const on = cards(true);
  const off = cards(false);
  for (const card of off.cards) {
    for (const product of card.products) {
      assert.equal(product.percent, null);
      assert.equal(product.discount, null);
      assert.equal(product.price, null);
    }
  }
  const names = (hero: HeroCards) =>
    hero.cards.map((card) => [
      card.heading,
      ...card.products.map(({ name, term }) => `${name} ${term}`),
    ]);
  assert.deepEqual(names(off), names(on));
  assert.equal(off.more, 'Over 30 brands');
  assert.doesNotMatch(JSON.stringify(off), /%|\$/u);
});

test('a discount outside the founder’s range fails the build, with offers on or off', () => {
  for (const [hero, message] of [
    // 17.99 against 10.80 is 39.97%: floored to 39, not rounded up to 40.
    [
      withOffer(1, 2, netflix('10.80')),
      /Hero card 1 product 2 is 39% off, outside 40–80%/u,
    ],
    [
      withOffer(3, 3, {
        service_id: 'chatgpt',
        plan_id: 'plus',
        term_months: 24,
        percent: 81,
      }),
      /Hero card 3 product 3 is 81% off, outside 40–80%/u,
    ],
    // A price above the list price is no discount at all.
    [withOffer(1, 2, netflix('20.00')), /is -12% off, outside 40–80%/u],
  ] as const) {
    for (const offersOn of [true, false])
      assert.throws(() => cards(offersOn, hero), {
        name: 'HeroCardError',
        message,
      });
  }
  // The ends of the range are inside it: 17.99 against 10.79 is 40.02%.
  assert.equal(
    cards(true, withOffer(1, 2, netflix('10.79'))).cards[0].products[1].percent,
    40,
  );
});

test('an unknown or non-launch product, or a price without a published USD list price, fails', () => {
  const planned = {
    services: (
      baseInputs.catalogue as { services: { service_id: string }[] }
    ).services.map((service) =>
      service.service_id === 'duolingo'
        ? { ...service, status: 'planned' }
        : service,
    ),
  };
  const failures: [LandingHeroContent, Partial<PriceSiteInputs>, RegExp][] = [
    [
      withOffer(1, 1, { ...netflix('9.99'), service_id: 'hulu' }),
      {},
      /card 1 product 1 names a service, plan or market the price configuration does not have/u,
    ],
    [
      withOffer(1, 2, netflix('9.99', 1, 'ultra')),
      {},
      /card 1 product 2 names a service, plan or market/u,
    ],
    [
      { ...content, market: 'JP' },
      {},
      /names a service, plan or market the price configuration does not have/u,
    ],
    [
      content,
      { catalogue: planned },
      /card 3 product 1 is not a launch service: its catalogue status is planned/u,
    ],
    // US Netflix Basic publishes no list price in the fixture data.
    [
      withOffer(1, 2, netflix('4.99', 1, 'basic')),
      {},
      /card 1 product 2 has a price but no published list price/u,
    ],
    // Sweden's list prices are in SEK.
    [
      {
        ...content,
        market: 'SE',
        cards: withOffer(1, 2, netflix('99.00', 1, 'premium')).cards,
      },
      {},
      /card 1 product 2 needs a monthly list price in USD/u,
    ],
  ];
  for (const [hero, inputs, message] of failures)
    for (const offersOn of [true, false])
      assert.throws(() => cards(offersOn, hero, inputs), {
        name: 'HeroCardError',
        message,
      });
});

test('a product shows its service’s mapped showcase logo, and an unmapped service fails', () => {
  const sizes = new Map([
    ['/images/providers/apple-music.svg', { width: 40, height: 48 }],
  ]);
  const hero = resolveHeroCards({
    site: createPriceSite(baseInputs),
    content,
    providers,
    offersOn: true,
    logoSize: (logo) => sizes.get(logo) ?? null,
  });
  const byName = (name: string) =>
    providers.find((provider) => provider.name === name) as Provider;
  const appleMusic = hero.cards[1].products[2];
  assert.equal(appleMusic.provider, byName('Apple Music'));
  assert.deepEqual([appleMusic.logoWidth, appleMusic.logoHeight], [40, 48]);
  // A logo without a declared size is drawn in a square.
  const spotify = hero.cards[1].products[1];
  assert.deepEqual([spotify.logoWidth, spotify.logoHeight], [1, 1]);
  const withoutDuolingo = { ...content.logos };
  delete withoutDuolingo.duolingo;
  assert.throws(() => cards(true, { ...content, logos: withoutDuolingo }), {
    name: 'HeroCardError',
    message:
      /Hero card 3 product 1 has no showcase logo in the landing hero logo map/u,
  });
});
