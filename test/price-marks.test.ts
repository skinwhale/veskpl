import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

import catalogue from '../config/catalogue.json' with { type: 'json' };
import markets from '../config/markets.json' with { type: 'json' };
import { svgIntrinsicSize } from '../src/components/provider-banner.ts';
import landingHero from '../src/content/landing-hero.json' with { type: 'json' };
import providerData from '../src/content/provider-showcase.json' with { type: 'json' };
import type { Provider } from '../src/content/provider-showcase.ts';
import {
  flagCodes,
  marketFlag,
  serviceMark,
} from '../src/server/prices/marks.ts';

// S-02: the marks the price pages show beside a name. A service's mark is
// the landing's logo for it; a market's is its flag, a same-origin file.

const providers = providerData as Provider[];
const logos = landingHero.logos as Record<string, string>;
const flagDirectory = new URL('../public/images/flags/', import.meta.url);
const providerDirectory = new URL('../public/', import.meta.url);

async function logoSize(logo: string) {
  return svgIntrinsicSize(
    await readFile(new URL(`.${logo}`, providerDirectory), 'utf8'),
  );
}

test('every launch service resolves to its showcase logo with a declared size, and an unknown service to none', async () => {
  const sizes = new Map<string, { width: number; height: number } | null>();
  for (const provider of providers)
    sizes.set(provider.logo, await logoSize(provider.logo));
  const size = (logo: string) => sizes.get(logo) ?? null;
  for (const service of catalogue.services.filter(
    (item) => item.status === 'launch',
  )) {
    const mark = serviceMark(service.service_id, logos, providers, size);
    assert.ok(mark, `${service.service_id} has a logo`);
    assert.match(mark.src, /^\/images\/providers\/[a-z0-9-]+\.svg$/u);
    assert.ok(mark.width > 0 && mark.height > 0, service.service_id);
  }
  assert.deepEqual(serviceMark('netflix', logos, providers, size), {
    src: '/images/providers/netflix.svg',
    ...(await logoSize('/images/providers/netflix.svg')),
    ink: false,
  });
  // Amazon Prime shows the Prime Video logo, as the landing does.
  assert.equal(
    serviceMark('amazon-prime', logos, providers, size)?.src,
    '/images/providers/prime-video.svg',
  );
  assert.equal(serviceMark('perplexity', logos, providers, size), null);
  assert.equal(serviceMark('toString', logos, providers, size), null);
  // A logo map entry naming no showcase provider, or a logo with no size,
  // shows no mark rather than a broken image.
  assert.equal(
    serviceMark('netflix', { netflix: 'Nobody' }, providers, size),
    null,
  );
  assert.equal(
    serviceMark('netflix', logos, providers, () => null),
    null,
  );
});

test('a white-only logo takes the ink chip', () => {
  const ink = providers.find((provider) => provider.chipTone === 'dark');
  assert.ok(ink, 'the showcase has a white-only logo');
  const mark = serviceMark(
    'white-only',
    { 'white-only': ink.name },
    providers,
    () => ({ width: 10, height: 10 }),
  );
  assert.equal(mark?.ink, true);
});

test('every enabled market has a same-origin 4:3 flag with no external reference, and the licence ships beside them', async () => {
  const files = await readdir(flagDirectory);
  const codes = flagCodes(files.map((file) => `/public/images/flags/${file}`));
  for (const market of markets.markets.filter((item) => item.enabled)) {
    assert.deepEqual(marketFlag(market.code, codes), {
      src: `/images/flags/${market.code.toLowerCase()}.svg`,
      width: 4,
      height: 3,
    });
    const svg = await readFile(
      new URL(`${market.code.toLowerCase()}.svg`, flagDirectory),
      'utf8',
    );
    assert.match(svg, /viewBox="0 0 640 480"/u, market.code);
    // Namespaces only: an SVG that loads nothing from anywhere.
    const references = [...svg.matchAll(/(?:href|src)\s*=\s*"([^"]*)"/gu)]
      .map((match) => match[1])
      .filter((value) => !value.startsWith('#'));
    assert.deepEqual(references, [], market.code);
    assert.doesNotMatch(svg, /<script|<image|@import|url\(\s*['"]?http/iu);
  }
  const licence = await readFile(new URL('LICENSE.txt', flagDirectory), 'utf8');
  assert.match(licence, /The MIT License/u);
  assert.match(licence, /Panayiotis Lipiridis/u);
});

test('a market with no flag file, or a code that is not one, shows no flag', () => {
  const codes = flagCodes([
    '/public/images/flags/se.svg',
    '/public/images/flags/readme.txt',
    '/public/images/other/de.svg',
  ]);
  assert.deepEqual([...codes], ['SE']);
  assert.equal(marketFlag('SE', codes)?.src, '/images/flags/se.svg');
  assert.equal(marketFlag('DE', codes), null);
  assert.equal(marketFlag('se', codes), null);
  assert.equal(marketFlag('../SE', codes), null);
});
