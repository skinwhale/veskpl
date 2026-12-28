import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const layoutUrl = new URL('../src/layouts/BaseLayout.astro', import.meta.url);
const copyUrl = new URL('../src/copy/layout.ts', import.meta.url);

async function layoutSource() {
  return readFile(layoutUrl, 'utf8');
}

async function copySource() {
  return readFile(copyUrl, 'utf8');
}

test('the layout mounts no island and ships only its JSON-LD script', async () => {
  const source = await layoutSource();

  // The shell mounts no island.
  const islandImports = [
    ...source.matchAll(/import\s+\w+\s+from\s+'[^']*\/islands\/[^']*'/gu),
  ].map((match) => match[0]);
  assert.deepEqual(islandImports, []);

  // No hydrated framework island is introduced by the shell.
  assert.doesNotMatch(source, /\sclient:[a-z]/u);

  // The shell inlines its JSON-LD data block.
  const scripts = [...source.matchAll(/<script\b[^>]*>/gu)].map(
    (match) => match[0],
  );
  assert.equal(scripts.length, 1);
  assert.match(scripts[0], /\bis:inline\b/u);
  assert.match(scripts[0], /type="application\/ld\+json"/u);
  assert.match(scripts[0], /set:html=\{jsonLd\(organisationData\(\)\)\}/u);
});

test('the layout selectively preloads only the above-fold Schibsted Grotesk WOFF2', async () => {
  const source = await layoutSource();
  const preloads = [
    ...source.matchAll(/<link[\s\S]*?rel="preload"[\s\S]*?\/>/gu),
  ].map((match) => match[0]);
  assert.equal(preloads.length, 1);
  assert.match(preloads[0], /schibsted-grotesk-latin-wght-normal\.woff2/u);
  assert.doesNotMatch(preloads[0], /ibm-plex-mono/u);
});

const literalColour = /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(/iu;
const tokenisedProperties = [
  /\b(?:background-)?color\s*:\s*([^;]+)/giu,
  /\bfont(?:-family|-size)?\s*:\s*([^;]+)/giu,
  /\bline-height\s*:\s*([^;]+)/giu,
  /\bborder-radius\s*:\s*([^;]+)/giu,
  /\b(?:margin|padding|gap|inset|top|right|bottom|left|outline-offset)(?:-[\w-]+)?\s*:\s*([^;]+)/giu,
  /\b(?:animation|transition)-duration\s*:\s*([^;]+)/giu,
];

// Tokens carry themed values; unitless zero and keywords are not values a
// token could hold, so they are permitted. A calc() built only from var()
// tokens, unitless numbers and operators is still tokens, as in the E11.5-01
// scan (E11.5-11b, founder-authorised 2026-10-26).
function tokenisedValue(value) {
  if (
    /^(?:var\(|inherit\b|currentColor\b|transparent\b|0\b|none\b|auto\b)/u.test(
      value,
    )
  )
    return true;
  if (!value.startsWith('calc(')) return false;
  const outsideTokens = value
    .replace(/var\(--[\w-]+\)/gu, '')
    .replace(/^calc/u, '');
  return /^[\d.\s()+\-*/]*$/u.test(outsideTokens);
}

function literalValues(source) {
  const found = [];
  if (literalColour.test(source)) found.push('a literal colour');
  for (const propertyPattern of tokenisedProperties) {
    for (const match of source.matchAll(propertyPattern)) {
      if (!tokenisedValue(match[1].trim())) found.push(match[0]);
    }
  }
  return found;
}

test('the layout carries no literal colour, font, radius, spacing or duration value', async () => {
  assert.deepEqual(literalValues(await layoutSource()), []);
});

test('a token-only calc() passes the layout scan and a calc() with a literal length fails it', () => {
  for (const sound of [
    '.a { padding-inline: calc(var(--space-2-5) / 2); }',
    '.a { margin-block-start: calc((var(--leading-3) - var(--tap-min)) / 2); }',
    '.a { gap: var(--space-1); }',
  ]) {
    assert.deepEqual(literalValues(sound), [], sound);
  }
  for (const planted of [
    '.a { padding-inline: calc(var(--space-2) + 3px); }',
    '.a { margin-block-start: calc(var(--space-1) * 1rem); }',
    '.a { gap: calc(10px); }',
    '.a { padding-inline: 10px; }',
  ]) {
    assert.equal(literalValues(planted).length, 1, planted);
  }
});

test('every customer-visible layout string comes from the copy layer', async () => {
  const source = await layoutSource();
  assert.match(
    source,
    /import\s+\{\s*layoutCopy,\s*type NavTarget\s*\}\s+from\s+'\.\.\/copy\/layout\.ts'/u,
  );
  for (const reference of [
    'layoutCopy.skipToContent',
    'layoutCopy.siteName',
    'layoutCopy.footerNavLabel',
    'layoutCopy.footerColumns',
    'layoutCopy.navLinks',
    'layoutCopy.signInLabel',
    'layoutCopy.verifyUrl',
  ]) {
    assert.ok(source.includes(reference), `layout references ${reference}`);
  }
});

test('each page drives its own title and description through the layout props', async () => {
  const source = await layoutSource();
  assert.match(
    source,
    /interface Props\s*\{[^}]*title:\s*string;[^}]*description:\s*string;/su,
  );
  assert.match(source, /<title>\{title\}<\/title>/u);
  assert.match(source, /<meta name="description" content=\{description\} \/>/u);

  for (const page of ['index.astro', 'verify.astro']) {
    const pageSource = await readFile(
      new URL(`../src/pages/${page}`, import.meta.url),
      'utf8',
    );
    assert.match(pageSource, /<BaseLayout/u, `${page} uses the layout`);
    assert.match(pageSource, /title=\{/u, `${page} passes a title`);
    assert.match(pageSource, /description=\{/u, `${page} passes a description`);
  }
});

test('the footer copy keeps the permanent URLs in the design spec columns', async () => {
  const source = await copySource();
  const { layoutCopy } = await import('../src/copy/layout.ts');

  // Design spec §4.14, in the mock-up's reading order.
  assert.deepEqual(layoutCopy.footerColumns, [
    [
      { href: '/giveaway/rules', label: 'Giveaway rules' },
      { target: '/partners', label: 'Partner program' },
      { target: 'comparison', label: 'Fees' },
    ],
    [
      { target: 'faq', label: 'FAQ' },
      { contact: true, label: 'Contact' },
    ],
    [
      { href: '/terms', label: 'Terms' },
      { href: '/privacy', label: 'Privacy' },
    ],
  ]);
  const hrefs = layoutCopy.footerColumns.flat().map((link) => link.href);
  for (const permanent of ['/terms', '/privacy']) {
    assert.ok(hrefs.includes(permanent), `the footer keeps ${permanent}`);
  }
  for (const link of layoutCopy.footerColumns.flat()) {
    assert.ok(link.label.length > 0, `${JSON.stringify(link)} has a label`);
  }
  assert.equal(
    layoutCopy.footerBoilerplate,
    'Peer-to-peer CS2 skins marketplace.',
  );
  assert.equal(
    layoutCopy.footerFacts('1.8%'),
    '1.8% to sell, payout times published, no gambling.',
  );
  assert.equal(
    layoutCopy.feeTargetNote,
    'Fee figures are targets until confirmed with our payment providers.',
  );
  assert.equal(
    layoutCopy.footerLine(2027),
    '© 2027 Velskins · Verify the exact URL: velskins.com',
  );
  assert.equal(Object.hasOwn(layoutCopy, 'supportEmail'), false);
  assert.equal(Object.hasOwn(layoutCopy, 'legalLine'), false);
  assert.match(source, /skipToContent:\s*'[^']+'/u);
});

test('the header copy carries the design spec links, the targets that exist and the Join action', async () => {
  const { layoutCopy } = await import('../src/copy/layout.ts');
  // Design spec §4.1, in the spec's order (E5-01 item 4).
  assert.deepEqual(
    layoutCopy.navLinks.map((link) => [link.target, link.label]),
    [
      ['how-joining', 'How it works'],
      ['giveaway', 'Giveaway'],
      ['referrals', 'Referrals'],
      ['/partners', 'Partners'],
      ['comparison', 'Fees'],
      ['faq', 'FAQ'],
    ],
  );
  // E5-04 named rewrite (founder-authorised 2026-12-27): How joining works.
  // E5-08 named rewrite (founder-authorised 2026-12-28): Referrals.
  assert.deepEqual(layoutCopy.existingNavTargets, [
    'faq',
    '/partners',
    'comparison',
    'how-joining',
    'giveaway',
    'referrals',
  ]);
  assert.equal(layoutCopy.joinAnchor, '#join');
  assert.equal(layoutCopy.joinLabel, 'Join the waitlist');
  assert.equal(layoutCopy.signInLabel, 'Sign in with Steam');
  assert.equal(layoutCopy.signedInLabel, 'Signed in');
  assert.equal(layoutCopy.verifyUrl, 'Verify the exact URL: velskins.com');
  assert.equal(layoutCopy.siteDescriptor, 'CS2 P2P marketplace');
});

test('header and footer copy stays within the E11.5 copy budget', async () => {
  const { layoutCopy } = await import('../src/copy/layout.ts');
  const words = (text) => text.trim().split(/\s+/u).length;
  // Link, button and badge-sized text at most 15 words; a supporting line at
  // most 20.
  for (const label of [
    ...layoutCopy.navLinks.map((link) => link.label),
    ...layoutCopy.footerColumns.flat().map((link) => link.label),
    ...Object.values(layoutCopy.socialLabels),
    layoutCopy.joinLabel,
    layoutCopy.signInLabel,
    layoutCopy.signedInLabel,
    layoutCopy.menuLabel,
    layoutCopy.closeMenuLabel,
    layoutCopy.siteName,
    layoutCopy.siteDescriptor,
  ]) {
    assert.ok(words(label) <= 15, label);
  }
  for (const line of [
    layoutCopy.verifyUrl,
    `${layoutCopy.footerBoilerplate} ${layoutCopy.footerFacts('1.8%')}`,
    layoutCopy.feeTargetNote,
    layoutCopy.footerLine(2027),
  ]) {
    assert.ok(words(line) <= 20, line);
  }
  assert.equal(layoutCopy.legalLine, undefined);
});

test('the English header Join label fits inside the fixed-width button', async () => {
  // Measured in Chromium on the live site, 2026-12-12: the 160px button
  // (130px below 22.5rem) holds the English label, 17 characters, at full size
  // with 1px to spare.
  const { layoutCopy: english } = await import('../src/copy/layout.ts');
  assert.equal(english.joinLabel.length, 17);
});
