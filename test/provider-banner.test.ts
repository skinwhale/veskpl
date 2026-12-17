import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  bannerShapes,
  catalogueShape,
  composeBanner,
} from '../src/components/provider-banner.ts';
import { parseLandingHero } from '../src/content/landing-hero.ts';
import type { Provider } from '../src/content/provider-showcase.ts';
import { readPriceSiteInputs } from '../src/server/prices/files.ts';
import { resolveHeroCards } from '../src/server/prices/hero.ts';
import { createPriceSite } from '../src/server/prices/site.ts';

// E11.5-11d: the one banner function the catalogue and the hero share.

const providers = JSON.parse(
  await readFile('src/content/provider-showcase.json', 'utf8'),
) as Provider[];
const byName = (name: string) =>
  providers.find((provider) => provider.name === name) as Provider;

test('the catalogue cycles the six tonal shapes in order', () => {
  assert.deepEqual(bannerShapes, ['t1', 't2', 't3', 't4', 't5', 't6']);
  assert.deepEqual(
    Array.from({ length: 14 }, (_, index) => catalogueShape(index)),
    [
      't1',
      't2',
      't3',
      't4',
      't5',
      't6',
      't1',
      't2',
      't3',
      't4',
      't5',
      't6',
      't1',
      't2',
    ],
  );
});

test('a composed banner carries its data colours, chip tone and logo size', () => {
  const sizes = new Map([
    ['/images/providers/cyberghost.svg', { width: 149, height: 34 }],
  ]);
  const cyberghost = composeBanner(
    byName('CyberGhost'),
    't4',
    (logo) => sizes.get(logo) ?? null,
  );
  assert.deepEqual(
    {
      shape: cyberghost.shape,
      tone: cyberghost.tone,
      foreground: cyberghost.foreground,
      chipTone: cyberghost.chipTone,
      size: [cyberghost.logoWidth, cyberghost.logoHeight],
    },
    {
      shape: 't4',
      tone: 'ink',
      foreground: 'ink',
      chipTone: 'dark',
      size: [149, 34],
    },
  );
  const netflix = composeBanner(byName('Netflix'), 't2', () => null);
  assert.equal(netflix.chipTone, 'light');
  assert.equal(netflix.tone, 'light');
  assert.equal(netflix.foreground, 'white');
  // A logo without a declared size is a square.
  assert.deepEqual([netflix.logoWidth, netflix.logoHeight], [1, 1]);
});

// A hero product's logo is its mapped showcase entry's logo, resolved over the
// repository's own price data, and a changed mapping changes it.
test('a hero card shows its mapped showcase entry’s logo', async () => {
  const content = parseLandingHero(
    JSON.parse(await readFile('src/content/landing-hero.json', 'utf8')),
    providers,
  );
  const site = createPriceSite(await readPriceSiteInputs(process.cwd()));
  const resolve = (logos: Record<string, string>) =>
    resolveHeroCards({
      site,
      content: { ...content, logos },
      providers,
      offersOn: true,
      logoSize: () => null,
    }).cards.flatMap((card) => card.products);
  const products = resolve(content.logos);
  assert.equal(products.length, 9);
  for (const product of products) {
    const mapped = byName(content.logos[product.serviceId]);
    assert.equal(product.provider.name, mapped.name, product.serviceId);
    assert.equal(product.provider.logo, mapped.logo, product.serviceId);
  }
  const spotify = products.findIndex(
    (product) => product.serviceId === 'spotify',
  );
  assert.equal(
    products[spotify].provider.logo,
    '/images/providers/spotify.svg',
  );
  const remapped = resolve({ ...content.logos, spotify: 'Apple Music' });
  assert.equal(remapped[spotify].provider.logo, byName('Apple Music').logo);
});

test('a composed banner carries the data file’s wordmark height, or null for an icon mark', () => {
  // E11.5-11n (founder decision 2026-11-08).
  assert.equal(
    composeBanner(byName('Netflix'), 't5', () => null).wordmarkHeight,
    18,
  );
  assert.equal(
    composeBanner(byName('Spotify'), 't2', () => null).wordmarkHeight,
    34,
  );
  assert.equal(
    composeBanner(byName('ChatGPT'), 't1', () => null).wordmarkHeight,
    null,
  );
  const planted = { ...byName('ChatGPT'), wordmarkHeight: 21 };
  assert.equal(composeBanner(planted, 't1', () => null).wordmarkHeight, 21);
});
