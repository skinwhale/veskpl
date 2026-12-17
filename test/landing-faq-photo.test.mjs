import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer } from 'astro/container';
import { createServer } from 'vite';

import { landingCopy } from '../src/copy/landing.ts';
import { landingFaq } from '../src/server/referral/ladder-presentation.ts';

// E11.9-11: the support photograph's slot in both states. P14 is optional,
// so until the founder supplies it the support card stands alone: no image
// element and no empty frame. With a fixture photograph the image renders
// above the card with its intrinsic size, its alt text from the copy layer,
// lazily and from the site's own origin. The section is rendered on its own,
// through Vite's SSR loader and Astro's container.
const sectionPath = fileURLToPath(
  new URL('../src/components/landing/faq-section.astro', import.meta.url),
);

let server;
let container;
let FaqSection;

before(async () => {
  const config = await getViteConfig(
    { server: { middlewareMode: true }, logLevel: 'silent' },
    { logLevel: 'silent' },
  )({ mode: 'test', command: 'serve' });
  server = await createServer(config);
  FaqSection = (await server.ssrLoadModule(sectionPath)).default;
  container = await experimental_AstroContainer.create();
});

after(async () => {
  await server?.close();
});

const items = landingFaq({
  referralEnabled: true,
  giveawayOpen: false,
  rules: null,
  boxPolicy: null,
});

test('with no photograph supplied, no image element renders and the support card stands alone', async () => {
  const html = await container.renderToString(FaqSection, {
    props: { items, photo: null },
  });
  assert.doesNotMatch(html, /<img\b/u);
  assert.doesNotMatch(html, /<picture\b|class="faq__photo"/u);
  assert.match(html, /class="faq__panel[^"]*"/u);
  assert.ok(html.includes(landingCopy.faq.card.title));
});

test('with a fixture photograph, it renders above the card with its intrinsic size, alt text, lazily and same-origin', async () => {
  const photo = {
    src: '/_astro/support-fixture.abc123.jpg',
    width: 960,
    height: 1200,
  };
  const html = await container.renderToString(FaqSection, {
    props: { items, photo },
  });
  const images = html.match(/<img\b[^>]*>/gu) ?? [];
  assert.equal(images.length, 1);
  const [image] = images;
  const attribute = (name) =>
    new RegExp(`\\s${name}="([^"]*)"`, 'u').exec(image)?.[1];
  assert.equal(attribute('src'), photo.src);
  assert.ok(
    attribute('src').startsWith('/') && !attribute('src').startsWith('//'),
  );
  assert.equal(attribute('width'), '960');
  assert.equal(attribute('height'), '1200');
  assert.equal(attribute('alt'), landingCopy.faq.photoAlt);
  assert.ok(attribute('alt').length > 0);
  assert.equal(attribute('loading'), 'lazy');
  assert.equal(attribute('decoding'), 'async');
  // Above the support card, in the left column.
  assert.ok(html.indexOf('<img') < html.indexOf('class="faq__panel'));
  assert.ok(html.indexOf('<img') > html.indexOf('id="faq-title"'));
  assert.ok(html.indexOf('<img') < html.indexOf('class="faq__list'));
});
