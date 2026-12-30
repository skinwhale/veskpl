import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;

// E3-03: the logo, favicons and touch icon are the founder's kit files,
// copied unchanged, and every served SVG is free of scripts and external
// references.

const root = new URL('../', import.meta.url);
const kit = 'docs/brand/velskins-logo/';

const copies = [
  ['public/favicon.svg', `${kit}03-web-app/favicon.svg`],
  ['public/favicon.ico', `${kit}03-web-app/favicon.ico`],
  ['public/apple-touch-icon.png', `${kit}03-web-app/apple-touch-icon-180.png`],
  ['public/images/brand/favicon-16.png', `${kit}03-web-app/favicon-16.png`],
  ['public/images/brand/favicon-32.png', `${kit}03-web-app/favicon-32.png`],
  ['public/images/brand/favicon-48.png', `${kit}03-web-app/favicon-48.png`],
  ['public/images/brand/favicon-96.png', `${kit}03-web-app/favicon-96.png`],
  ['public/images/brand/icon-192.png', `${kit}03-web-app/icon-192.png`],
  ['public/images/brand/icon-512.png', `${kit}03-web-app/icon-512.png`],
  [
    'public/images/brand/icon-maskable-512.png',
    `${kit}03-web-app/icon-maskable-512.png`,
  ],
  [
    'public/images/brand/velskins-horizontal-colour-dark.svg',
    `${kit}02-logos/horizontal/velskins-horizontal-colour-dark.svg`,
  ],
];

const read = (path) => readFile(new URL(path, root));

/** Every reason an SVG would run code or fetch something, or [] if none. */
export function unsafeSvgParts(svg) {
  const problems = [];
  if (/<script\b/iu.test(svg)) problems.push('script element');
  if (/<foreignObject\b/iu.test(svg)) problems.push('foreignObject');
  if (/\son[a-z]+\s*=/iu.test(svg)) problems.push('event handler attribute');
  if (/javascript:/iu.test(svg)) problems.push('javascript: URL');
  if (/@import/iu.test(svg)) problems.push('@import');
  for (const match of svg.matchAll(
    /(?:xlink:)?href\s*=\s*["']([^"']*)["']/giu,
  )) {
    if (!match[1].startsWith('#')) problems.push(`href ${match[1]}`);
  }
  for (const match of svg.matchAll(/url\(\s*["']?([^"')]*)/giu)) {
    if (!match[1].startsWith('#')) problems.push(`url(${match[1]})`);
  }
  return problems;
}

test('every logo, favicon and touch icon exists and is the kit file unchanged', async () => {
  for (const [served, source] of copies) {
    const [a, b] = await Promise.all([read(served), read(source)]);
    assert.ok(a.length > 0, `${served} is empty`);
    assert.ok(a.equals(b), `${served} differs from ${source}`);
  }
});

test('no file outside the kit, and no legacy mark, is in public/images/brand', async () => {
  const served = new Set(
    copies
      .map(([path]) => path)
      .filter((path) => path.startsWith('public/images/brand/'))
      .map((path) => path.slice('public/images/brand/'.length)),
  );
  const files = await readdir(new URL('public/images/brand/', root));
  assert.deepEqual(files.sort(), [...served].sort());
});

test('every served SVG has no script and no external reference', async () => {
  const svgs = copies.map(([path]) => path).filter((p) => p.endsWith('.svg'));
  assert.ok(svgs.length >= 2);
  for (const path of svgs) {
    const svg = (await read(path)).toString('utf8');
    assert.match(svg, /^<svg\b/u, `${path} is not an SVG`);
    assert.deepEqual(unsafeSvgParts(svg), [], path);
  }
});

test('the SVG check refuses scripts and external references', () => {
  const bad = [
    '<svg><script>alert(1)</script></svg>',
    '<svg><image href="https://cdn.example.com/a.png"/></svg>',
    '<svg><use xlink:href="other.svg#a"/></svg>',
    '<svg><rect fill="url(https://x.example/a)"/></svg>',
    '<svg onload="x()"></svg>',
    '<svg><foreignObject></foreignObject></svg>',
    '<svg><style>@import "x.css";</style></svg>',
    '<svg><a href="javascript:x()"></a></svg>',
  ];
  for (const svg of bad) assert.notDeepEqual(unsafeSvgParts(svg), [], svg);
  assert.deepEqual(
    unsafeSvgParts('<svg><rect fill="url(#bevel)"/><use href="#a"/></svg>'),
    [],
  );
});

test('the lockup renders the supplied mark, named for the site', async () => {
  const lockup = (await read('src/components/brand-lockup.astro')).toString();
  assert.match(
    lockup,
    /src="\/images\/brand\/velskins-horizontal-colour-dark\.svg"/u,
  );
  assert.match(lockup, />\{name\}<\/span>/u);
  assert.doesNotMatch(lockup, new RegExp(legacyName, 'iu'));
  const layout = (await read('src/layouts/BaseLayout.astro')).toString();
  assert.match(layout, /href="\/favicon\.svg"/u);
  assert.match(layout, /href="\/favicon\.ico"/u);
  assert.match(layout, /href="\/apple-touch-icon\.png"/u);
});
