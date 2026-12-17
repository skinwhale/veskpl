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

test('the layout ships only the theme toggle island and no other client script', async () => {
  const source = await layoutSource();

  // The single island the shell mounts is the theme toggle.
  const islandImports = [
    ...source.matchAll(/import\s+\w+\s+from\s+'[^']*\/islands\/[^']*'/gu),
  ].map((match) => match[0]);
  assert.deepEqual(islandImports, [
    "import ThemeToggle from '../islands/ThemeToggle.astro'",
  ]);

  // No hydrated framework island is introduced by the shell.
  assert.doesNotMatch(source, /\sclient:[a-z]/u);

  // The only script the shell itself emits is the theme bootstrap, and it is
  // inlined verbatim — the shell adds no bundled client JavaScript of its own.
  const scripts = [...source.matchAll(/<script\b[^>]*>/gu)].map(
    (match) => match[0],
  );
  assert.equal(scripts.length, 2);
  assert.match(scripts[0], /\bis:inline\b/u);
  assert.match(scripts[0], /type="application\/ld\+json"/u);
  assert.match(scripts[0], /set:html=\{jsonLd\(organisationData\(\)\)\}/u);
  assert.match(scripts[1], /\bis:inline\b/u);
  assert.match(scripts[1], /set:html=\{themeBootstrapScript\}/u);
});

test('the layout selectively preloads only the above-fold Instrument Sans WOFF2', async () => {
  const source = await layoutSource();
  const preloads = [
    ...source.matchAll(/<link[\s\S]*?rel="preload"[\s\S]*?\/>/gu),
  ].map((match) => match[0]);
  assert.equal(preloads.length, 1);
  assert.match(preloads[0], /instrument-sans-latin-wght-normal\.woff2/u);
  assert.doesNotMatch(preloads[0], /jetbrains/u);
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
    /import\s+\{\s*layoutCopy as englishLayout\s*\}\s+from\s+'\.\.\/copy\/layout\.ts'/u,
  );
  assert.match(
    source,
    /pageCopy\([^,]+, 'layout', \{\s*layoutCopy: englishLayout,?\s*\}\)/u,
  );
  for (const reference of [
    'layoutCopy.skipToContent',
    'layoutCopy.siteName',
    'layoutCopy.footerNavLabel',
    'layoutCopy.footerLinks',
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

test('the footer copy keeps the permanent URLs in Company and the legal row', async () => {
  const source = await copySource();
  const { layoutCopy } = await import('../src/copy/layout.ts');

  assert.deepEqual(
    layoutCopy.footerLinks.map(({ group, href, label }) => [
      group,
      href,
      label,
    ]),
    [
      ['company', '/guarantee', 'Guarantee'],
      ['company', '/about', 'About'],
      ['company', '/legit', 'Is Valstara legit?'],
      ['company', '/prices', 'Price index'],
      ['company', '/partners', 'Partners'],
      ['legal', '/privacy', 'Privacy'],
      ['legal', '/terms', 'Terms'],
      ['legal', '/privacy/storage', 'Storage'],
      ['legal', '/giveaway/rules', 'Giveaway rules'],
    ],
  );
  const hrefs = layoutCopy.footerLinks.map(({ href }) => href);
  for (const permanent of [
    '/legit',
    '/guarantee',
    '/about',
    '/terms',
    '/privacy',
  ]) {
    assert.ok(hrefs.includes(permanent), `the footer keeps ${permanent}`);
  }
  for (const { href, label } of layoutCopy.footerLinks) {
    assert.ok(label.length > 0, `${href} has a label`);
  }
  assert.deepEqual(layoutCopy.footerGroups, [
    { id: 'products', heading: 'Products' },
    { id: 'company', heading: 'Company' },
  ]);
  assert.deepEqual(layoutCopy.trustLedgerFooterLink, {
    group: 'company',
    href: '/trust-ledger',
    label: 'Trust Ledger',
  });
  assert.equal(
    layoutCopy.footerBoilerplate,
    'Valstara sells digital goods with a guarantee.',
  );
  assert.equal(layoutCopy.supportEmail, 'support@valstara.com');
  assert.equal(layoutCopy.contactHeading, 'Contact');
  assert.equal(
    layoutCopy.legalLine,
    'Valstara is a trading brand of 3NITY Digital Limited, registered in Hong Kong.',
  );
  assert.match(source, /skipToContent:\s*'[^']+'/u);
});

test('the header copy carries five landing anchors and the Join action', async () => {
  const { layoutCopy } = await import('../src/copy/layout.ts');
  assert.deepEqual(
    layoutCopy.headerLinks.map((link) => [link.anchor, link.label]),
    [
      ['#products', 'Products'],
      ['#guarantee', 'Triple Guarantee'],
      ['#how', 'How to join'],
      ['#rewards', 'Rewards'],
      ['#faq', 'Questions'],
    ],
  );
  assert.equal(layoutCopy.joinAnchor, '#join');
  assert.equal(layoutCopy.joinLabel, 'Join the waitlist');
});

test('header and footer copy stays within the E11.5 copy budget', async () => {
  const { layoutCopy } = await import('../src/copy/layout.ts');
  const words = (text) => text.trim().split(/\s+/u).length;
  // Headings at most 7 words; link, button and badge-sized text at most 15;
  // a supporting line at most 20.
  for (const heading of [
    ...layoutCopy.footerGroups.map((group) => group.heading),
    layoutCopy.contactHeading,
  ]) {
    assert.ok(words(heading) <= 7, heading);
  }
  for (const label of [
    ...layoutCopy.headerLinks.map((link) => link.label),
    ...layoutCopy.footerLinks.map((link) => link.label),
    layoutCopy.joinLabel,
    layoutCopy.siteName,
  ]) {
    assert.ok(words(label) <= 15, label);
  }
  assert.ok(words(layoutCopy.legalLine) <= 20);
});

test('every language fits its header Join label inside the fixed-width button', async () => {
  // Measured in Chromium on the live site, 2026-12-12: the 160px button
  // (130px below 22.5rem) holds the English label, 17 characters, at full size
  // with 1px to spare. A longer label takes the long style (14px, 12px padding;
  // 13px below 22.5rem), which holds 20 characters on one line; anything
  // longer still wraps inside the button instead of overflowing it.
  const { layoutCopy: english } = await import('../src/copy/layout.ts');
  const labels = {
    de: (await import('../src/copy/languages/de/layout.ts')).layoutCopy
      .joinLabel,
    es: (await import('../src/copy/languages/es/layout.ts')).layoutCopy
      .joinLabel,
    fr: (await import('../src/copy/languages/fr/layout.ts')).layoutCopy
      .joinLabel,
    it: (await import('../src/copy/languages/it/layout.ts')).layoutCopy
      .joinLabel,
    pl: (await import('../src/copy/languages/pl/layout.ts')).layoutCopy
      .joinLabel,
    sv: (await import('../src/copy/languages/sv/layout.ts')).layoutCopy
      .joinLabel,
  };
  const { supportedLanguages } =
    await import('../src/server/languages/config.ts');
  assert.deepEqual(
    Object.keys(labels).sort(),
    Object.keys(supportedLanguages)
      .filter((language) => language !== 'en')
      .sort(),
  );
  const longStyleCharacters = 20;
  for (const [language, label] of Object.entries(labels)) {
    assert.ok(
      label.length <= longStyleCharacters,
      `${language}: "${label}" is longer than the header Join button holds on one line`,
    );
  }
  assert.equal(english.joinLabel.length, 17);

  const source = await layoutSource();
  assert.match(
    source,
    /const joinLabelIsLong =\s+layoutCopy\.joinLabel\.length > englishLayout\.joinLabel\.length;/u,
  );
  assert.match(
    source,
    /\.site-header :global\(\.site-header__join--long\) \{[^}]*white-space: normal;/u,
  );
});

test('below 64rem the language button sits in the bar with its code, and the menu panel lists no languages', async () => {
  // Founder, 2026-12-12 (option A): the language button shows the flag and
  // the language code on phones; the hamburger panel no longer lists them.
  const source = await layoutSource();
  const mobilePanel = source.slice(
    source.indexOf('id="site-mobile-menu"'),
    source.indexOf('class="site-language-menu"'),
  );
  assert.ok(mobilePanel.length > 0);
  assert.doesNotMatch(mobilePanel, /languageLinks|hreflang/u);
  assert.match(
    source,
    /<span class="site-language-toggle__code" aria-hidden="true">\s*\{currentLanguage\.code\}\s*<\/span>/u,
  );
  // The menu is no longer hidden below 64rem, and the code hides from 64rem.
  assert.doesNotMatch(source, /\.site-language-menu \{\s*display: none;/u);
  assert.match(
    source,
    /@media \(min-width: 64rem\) \{\s*\.site-language-toggle__code \{\s*display: none;/u,
  );
});
