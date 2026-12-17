import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const tokenPath = new URL('../src/styles/tokens.css', import.meta.url);
const brandGuidelinesPath = new URL(
  '../test/fixtures/legacy/palette.txt',
  import.meta.url,
);
const typographyPath = new URL(
  '../test/fixtures/legacy/brand-typography.txt',
  import.meta.url,
);
const tokenContractPath = new URL(
  '../test/fixtures/legacy/storefront-stylesheet.txt',
  import.meta.url,
);

const expectedRootTokens = {
  '--paper': '#FAFAFA',
  '--surface': '#FFFFFF',
  '--ink': '#101014',
  '--ink-600': '#55555E',
  '--ink-300': '#A0A0A8',
  '--line': '#E5E5E5',
  '--coral': '#E8654A',
  '--coral-lift': '#FF8A66',
  '--coral-tint': '#FDEEE9',
  '--midnight': '#171733',
  '--midnight-deep': '#0D0D1F',
  '--error': '#C0392B',
  '--warning': '#B7791F',
  '--success': '#2E7D57',
  '--font-sans':
    "'Instrument Sans', 'Instrument Sans Fallback', system-ui, sans-serif",
  '--font-mono':
    "'JetBrains Mono', 'JetBrains Mono Fallback', ui-monospace, monospace",
  '--step-5': '2rem',
  '--leading-5': '2.5rem',
  '--step-4': '1.5rem',
  '--leading-4': '2rem',
  '--step-3': '1.25rem',
  '--leading-3': '1.75rem',
  '--step-2': '1rem',
  '--leading-2': '1.5rem',
  '--step-1': '0.875rem',
  '--leading-1': '1.25rem',
  '--step-0': '0.8125rem',
  '--leading-0': '1.125rem',
  '--radius-card': '12px',
  '--radius-control': '8px',
  '--radius-pill': '999px',
  '--duration-fast': '150ms',
  '--duration-base': '200ms',
  '--ease-out': 'cubic-bezier(0.16, 1, 0.3, 1)',
};

// E11.9-01: the founder-authorised waitlist display scale and shared surfaces.
const redesignSharedTokens = {
  '--text-display-1':
    'clamp(2.375rem, 2.375rem + (100vw - 24.375rem) * 34 / 1050, 4.5rem)',
  '--leading-display-1':
    'clamp(2.5rem, 2.5rem + (100vw - 24.375rem) * 34 / 1050, 4.625rem)',
  '--text-display-2':
    'clamp(1.875rem, 1.875rem + (100vw - 24.375rem) * 18 / 1050, 3rem)',
  '--leading-display-2':
    'clamp(2.25rem, 2.25rem + (100vw - 24.375rem) * 16 / 1050, 3.25rem)',
  '--tracking-display': '-0.025em',
  '--section-min': 'var(--section-min-at-width)',
  '--button-tone': 'color-mix(in srgb, var(--ink) 8%, transparent)',
  '--button-tone-hover': 'color-mix(in srgb, var(--ink) 14%, transparent)',
};

const redesignLightTokens = {
  ...redesignSharedTokens,
  '--section-min-at-width': '0px',
  '--redesign-container-max': '80rem',
  '--panel-ground':
    'linear-gradient(to bottom, var(--coral-tint), var(--paper))',
  '--shadow-mock':
    '0 4px 10px rgba(16, 16, 20, 0.08), 0 16px 32px rgba(16, 16, 20, 0.14)',
};

// E11.9-03 (D-106 Q5 B, founder-authorised 2026-12-01): the landing hero
// frame's least height, a size token on bare :root only.
const heroFrameTokens = {};

// Values in both dark blocks. E11.5-11a replaces the E11.5-01 dark
// --shadow-1 and --shadow-2 with the wireframe values and adds the dark line,
// coral-tint, error text and edges; --shadow-3 keeps its E11.5-01 value,
// because the wireframes give no dark overlay shadow.
const expectedDarkTokens = {
  ...redesignSharedTokens,
  '--panel-ground': 'linear-gradient(to bottom, var(--surface), var(--paper))',
  '--shadow-mock':
    '0 4px 10px rgba(0, 0, 0, 0.25), 0 16px 32px rgba(0, 0, 0, 0.46)',
  '--paper': '#0F0F1A',
  '--surface': '#171733',
  '--ink': '#F0F0EE',
  '--ink-600': '#A0A0A8',
  '--coral': '#FF8A66',
  '--on-midnight': '#F0F0EE',
  '--line': 'rgba(240,240,238,.14)',
  '--coral-tint': 'rgba(255,138,102,.16)',
  '--error-text': 'var(--ink)',
  // E11.5-11j: the token delta's dark values, and the dark success icon.
  '--success-icon': 'var(--ink)',
  // E11.5-11m: the recessed fill for the echoed address.
  '--well': 'var(--midnight-deep)',
  '--on-midnight-600': 'rgba(240,240,238,.74)',
  '--wash': 'rgba(240,240,238,.06)',
  '--wash-strong': 'rgba(240,240,238,.10)',
  '--success-tint': 'rgba(46,125,87,.28)',
  '--error-tint': 'rgba(192,57,43,.24)',
  '--overlay-hover': 'inset 0 0 0 100px rgba(16,16,20,.10)',
  '--shadow-sticky':
    '0 -1px 0 rgba(240,240,238,.1), 0 -16px 40px rgba(0,0,0,.5)',
  '--shadow-1': '0 1px 2px rgba(0,0,0,.4), 0 8px 20px rgba(0,0,0,.35)',
  '--shadow-2': '0 2px 6px rgba(0,0,0,.45), 0 20px 48px rgba(0,0,0,.55)',
  '--shadow-3': '0 4px 8px rgb(0 0 0 / 0.40), 0 16px 40px rgb(0 0 0 / 0.50)',
  '--edge': '0 0 0 1px rgba(240,240,238,.1)',
  '--banner-edge': 'inset 0 0 0 1px rgba(240,240,238,.1)',
  '--banner-edge-hero': 'inset 0 0 0 1px rgba(240,240,238,.12)',
  '--banner-edge-hover': 'inset 0 0 0 1px rgba(240,240,238,.14)',
  '--shadow-chip-dark':
    '0 0 0 1px rgba(240,240,238,.18), 0 6px 14px rgba(0,0,0,.3)',
  '--shadow-band': '0 0 0 1px rgba(240,240,238,.1), 0 24px 64px rgba(0,0,0,.6)',
};

// E11.5-01 values, with the light elevations replaced by the E11.5-11a
// wireframe values (founder-authorised 2026-10-26), written as the ticket
// states them.
const foundationTokens = {
  '--on-midnight': '#fafafa',
  '--shadow-1': '0 1px 2px rgba(16,16,20,.05), 0 6px 16px rgba(16,16,20,.06)',
  '--shadow-2': '0 2px 6px rgba(16,16,20,.07), 0 18px 44px rgba(16,16,20,.14)',
  '--shadow-3':
    '0 10px 28px rgba(16,16,20,.16), 0 36px 80px rgba(16,16,20,.22)',
  '--container-max': '75rem',
  '--gutter': 'var(--space-2)',
  '--gutter-wide': 'var(--space-4)',
  '--section-gap': 'var(--space-8)',
  '--section-gap-wide': 'var(--space-10)',
  '--measure': '68ch',
  '--weight-regular': '400',
  '--weight-medium': '500',
  '--weight-semibold': '600',
  '--weight-bold': '700',
  '--tracking-tight': '-0.01em',
  '--tracking-normal': '0',
  '--tap-min': '2.75rem',
  '--icon-sm': '1rem',
  '--icon-md': '1.5rem',
  '--icon-lg': '2.5rem',
  '--layer-dock': '20',
  '--layer-skip': '30',
};

// E11.5-11a: the wireframe roles, component values, layout and sizes, light
// values on bare :root. Roles and component values are as the ticket states
// them; sizes are the sheet's pixel values in rem (16px root).
const wireframeTokens = {
  '--edge': '0 0 0 0 transparent',
  '--field': 'var(--ink-600)',
  '--on-coral': '#101014',
  '--error-text': 'var(--error)',
  '--radius-check': '4px',
  '--shadow-button': '0 1px 2px rgba(16,16,20,.14)',
  '--overlay-hover': 'inset 0 0 0 100px rgba(16,16,20,.08)',
  '--overlay-active': 'inset 0 0 0 100px rgba(16,16,20,.12)',
  '--on-midnight-border': 'rgba(250,250,250,.45)',
  '--on-midnight-hover': 'rgba(250,250,250,.08)',
  '--on-midnight-active': 'rgba(250,250,250,.14)',
  '--on-midnight-disabled': 'rgba(250,250,250,.45)',
  // E11.5-11j, rule-7 rewrite: the canvas draws the disabled edge in
  // --on-midnight-line (.12), where the wireframes had .2.
  '--on-midnight-disabled-border': 'var(--on-midnight-line)',
  '--inset-on-midnight': 'inset 0 0 0 1px var(--on-midnight-border)',
  '--inset-on-midnight-disabled':
    'inset 0 0 0 1px var(--on-midnight-disabled-border)',
  // E11.5-11p: the guarantee promise panel's edge.
  '--inset-on-midnight-line': 'inset 0 0 0 1px var(--on-midnight-line)',
  '--shadow-chip': '0 1px 2px rgba(0,0,0,.2), 0 6px 14px rgba(0,0,0,.16)',
  // E11.5-11c (founder-authorised 2026-10-27): the banner chip and white
  // banner text stay #FFFFFF, and the chip name #101014, in both themes.
  '--banner-white': '#ffffff',
  '--banner-ink': '#101014',
  '--banner-tone-dark': 'rgba(255,255,255,.13)',
  '--banner-tone-light': 'rgba(255,255,255,.16)',
  '--banner-tone-ink': 'rgba(16,16,20,.10)',
  // E11.5-11c (founder-authorised 2026-10-27): the wireframe's .t1 to .t3
  // tonal-shape offsets, one token per side each shape sets.
  '--banner-shape-t1-top': '-80%',
  '--banner-shape-t1-right': '-12%',
  '--banner-shape-t2-right': '-20%',
  '--banner-shape-t2-bottom': '-75%',
  '--banner-shape-t3-top': '-140%',
  '--banner-shape-t3-left': '-34%',
  // E11.5-11d (founder-authorised 2026-10-28): the .t4 to .t6 offsets, and
  // the dark chip's shadow, which the dark frames draw with a light ring.
  '--banner-shape-t4-top': '-90%',
  '--banner-shape-t4-right': '16%',
  '--banner-shape-t5-top': '-64%',
  '--banner-shape-t5-right': '6%',
  '--banner-shape-t6-top': '38%',
  '--banner-shape-t6-left': '52%',
  // E11.5-11n: the catalogue ring offsets, the step badge ring and the
  // connector dash.
  '--banner-ring-t1-right': '30%',
  '--banner-ring-t1-bottom': '-70%',
  '--banner-ring-t2-right': '22%',
  '--banner-ring-t2-top': '-46%',
  '--banner-ring-t3-right': '-18%',
  '--banner-ring-t3-bottom': '-60%',
  '--banner-ring-t4-right': '-8%',
  '--banner-ring-t4-top': '-24%',
  '--banner-ring-t5-right': '-24%',
  '--banner-ring-t5-top': '-100%',
  '--banner-ring-t6-left': '34%',
  '--banner-ring-t6-top': '-40%',
  '--ring-badge': '0 0 0 3px var(--surface)',
  '--connector-dash': '6px 6px',
  '--shadow-chip-dark': '0 1px 2px rgba(0,0,0,.2), 0 6px 14px rgba(0,0,0,.16)',
  '--banner-edge': '0 0 0 0 transparent',
  '--banner-edge-hero': '0 0 0 0 transparent',
  '--banner-edge-hover': '0 0 0 0 transparent',
  '--shadow-sticky':
    '0 -2px 6px rgba(16,16,20,.06), 0 -16px 40px rgba(16,16,20,.14)',
  // E11.5-11j, rule-7 rewrite: the token delta's light value.
  '--shadow-band': 'none',
  '--grid-columns': '4',
  '--grid-columns-wide': '12',
  '--grid-gap': 'var(--space-2)',
  '--grid-gap-wide': 'var(--space-3)',
  '--header-height': 'var(--space-9)',
  '--header-height-wide': 'var(--space-10)',
  '--space-0-5': '0.25rem',
  '--space-0-75': '0.375rem',
  '--space-1-5': '0.75rem',
  // E11.5-11c (founder-authorised 2026-10-27): the medium hero chip's 14px.
  '--space-1-75': '0.875rem',
  '--space-2-5': '1.25rem',
  '--border-thin': '1px',
  '--border-check': '1.5px',
  '--border-strong': '2px',
  '--focus-width': '2px',
  '--focus-offset': '2px',
  '--underline-thickness': '2px',
  '--underline-offset': '3px',
  '--ring-focus': '0 0 0 2px var(--surface), 0 0 0 4px var(--coral)',
  '--inset-line': 'inset 0 0 0 1px var(--line)',
  '--inset-strong': 'inset 0 0 0 1px var(--ink-300)',
  // E11.5-11f (founder-authorised 2026-10-29): the guarantee numeral ring.
  '--ring-numeral': 'inset 0 0 0 1.5px var(--coral)',
  '--icon-base': '1.25rem',
  '--star-sm': '0.75rem',
  '--star-md': '1rem',
  '--control-height': '3rem',
  '--control-inset-strong': 'calc(var(--space-2) - var(--border-thin))',
  '--check-size': '1.25rem',
  '--check-target-offset': 'calc((var(--check-size) - var(--tap-min)) / 2)',
  '--badge-size': '1.5rem',
  '--tile-size': '2.5rem',
};

// E11.5-11i (founder-authorised 2026-10-30): the motion system's starting
// values, on bare :root only, because motion does not change with the theme.
const motionTokens = {
  '--duration-enter': '400ms',
  '--stagger': '60ms',
  '--duration-page': '200ms',
  '--ease-enter': 'cubic-bezier(0.22, 1, 0.36, 1)',
  '--reveal-distance': '1.5rem',
  '--enter-distance': '0.75rem',
  '--lift': '-0.125rem',
  '--press-shift': '0.0625rem',
  '--reveal-range': 'entry 0% entry min(100% - 1px, 20vh)',
  '--reveal-step': 'min(20%, 4vh)',
  // E11.5-11j: the primitives' state motion. The canvas's arrow moves of 2px
  // and 3px, the field error's rise, and the spinner's look and turn.
  '--arrow-shift': '0.125rem',
  '--arrow-shift-card': '0.1875rem',
  '--error-rise': '0.25rem',
  '--spinner-opacity': '0.8',
  '--duration-spin': '800ms',
  // S-02 (founder, 2026-12-08): the landing hero's ambient light drifts once,
  // within five seconds, and this far, under no-preference only.
  '--duration-drift': '5s',
  '--ease-drift': 'cubic-bezier(0.45, 0, 0.55, 1)',
  '--drift-distance': '3rem',
  // E11.5-11l: the hero star's entrance turns from -45deg and scales from 0.6.
  '--star-turn': '-45deg',
  '--star-scale': '0.6',
  // E11.5-11m: the success panel's mail tile scales from 0.9 as it enters.
  '--enter-scale': '0.9',
  // E11.5-11n: the banner's tonal shift and the connector drawing range.
  '--tone-shift': '4%',
  '--draw-range': 'entry min(100% - 1px, 20vh) cover 25vh',
  // E11.5-11o: the referral equation's sequence, from 10vh to 25vh into its
  // tier's cover range.
  '--sequence-start': '10vh',
  '--sequence-end': '25vh',
  // E11.9-07: the seller letters finish during their section's entry.
  '--seller-stagger-range': '40svh',
  '--seller-travel-range': '30svh',
  // E11.9-08: the Guarantee cover clears before its top reaches 20%.
  // E11.5-11q (founder decision 2026-11-10): Copy link's confirmation hold.
  '--copy-confirm-hold': '2s',
  // E11.5-11r (founder decision 2026-11-11): the leaderboard rows' step.
  '--stagger-row': '20ms',
};

// E11.5-11j: the token delta in ChangeLog.dc.html, light values on bare :root
// as it states them, and the three values its primitives need beyond it.
const finalDesignTokens = {
  '--on-midnight-600': 'rgba(250,250,250,.74)',
  '--on-midnight-line': 'rgba(250,250,250,.12)',
  '--wash': 'rgba(16,16,20,.05)',
  '--wash-strong': 'rgba(16,16,20,.09)',
  '--success-tint': 'rgba(46,125,87,.12)',
  '--error-tint': 'rgba(192,57,43,.10)',
  '--banner-ring-dark': 'rgba(255,255,255,.20)',
  '--banner-ring-ink': 'rgba(16,16,20,.14)',
  '--banner-sheen': 'rgba(255,255,255,.14)',
  '--success-icon': 'var(--success)',
  '--well': 'var(--paper)',
  '--ring-focus-error': '0 0 0 2px var(--surface), 0 0 0 4px var(--error)',
  '--inset-error': 'inset 0 0 0 1.5px var(--error)',
  '--radius-link': '2px',
  // E11.5-11q: the access-wave badge's bars and the selected link field's
  // 1.5px ink rule (Verify.dc.html, valstara.css .badge-wave__bars and
  // .linkbox.is-selected).
  '--wave-bar-width': '3px',
  '--wave-bar-gap': '2px',
  '--wave-bar-radius': '1px',
  '--inset-selected': 'inset 0 0 0 1.5px var(--ink)',
  // E11.5-11r: the marketing switch's resting ring (valstara.css .switch).
  '--inset-field': 'inset 0 0 0 1.5px var(--field)',
  '--stroke-heavy': '2.25',
  // E11.5-11s: the full-bleed paint of the document band and the archived
  // rules notice (Doc.dc.html .doc-band, .archived).
  '--bleed': '100vmax',
};

// Compares CSS values as written: whitespace, a leading zero and trailing
// zeros on a number are formatting, not value.
function cssValue(value) {
  return value
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(/\s*([(),/])\s*/gu, '$1')
    .replaceAll(/-?\d*\.?\d+/gu, (number) => String(Number(number)))
    .trim()
    .toLowerCase();
}

function declarations(block) {
  return new Map(
    [...block.matchAll(/(?<name>--[\w-]+):\s*(?<value>[^;]+);/g)].map(
      ({ groups }) => [groups.name, groups.value.trim().replace(/\s+/gu, ' ')],
    ),
  );
}

function colourLuminance(hex) {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)
    .map((value) => Number.parseInt(value, 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const [lighter, darker] = [
    colourLuminance(foreground),
    colourLuminance(background),
  ].sort((left, right) => right - left);
  return (lighter + 0.05) / (darker + 0.05);
}

function lockedColour(brandGuidelines, name) {
  const markdownCode = String.fromCharCode(96);
  const tokenTable = brandGuidelines.slice(
    brandGuidelines.indexOf('## 5. Colour — LOCKED'),
    brandGuidelines.indexOf('### 5.1 The coral rule'),
  );
  const match = tokenTable.match(
    new RegExp(
      `\\| ${markdownCode}${name}${markdownCode} \\| ${markdownCode}(?<value>#[0-9A-F]{6})${markdownCode}`,
      'u',
    ),
  );
  assert.ok(match, `locked colour source is missing ${name}`);
  return match.groups.value;
}

test('tokens exactly transcribe the locked colour and typography sources', async () => {
  const [source, brandGuidelines, typography] = await Promise.all([
    readFile(tokenPath, 'utf8'),
    readFile(brandGuidelinesPath, 'utf8'),
    readFile(typographyPath, 'utf8'),
  ]);
  const root = declarations(
    source.match(/:root\s*\{(?<block>[\s\S]*?)\}/u).groups.block,
  );

  for (const [name, value] of Object.entries(expectedRootTokens)) {
    assert.equal(root.get(name)?.toUpperCase(), value.toUpperCase(), name);
  }
  for (const [name, value] of Object.entries({
    ...foundationTokens,
    ...wireframeTokens,
    ...motionTokens,
    ...finalDesignTokens,
  })) {
    assert.ok(root.has(name), `${name} is declared on bare :root`);
    assert.equal(cssValue(root.get(name)), cssValue(value), name);
  }

  for (const name of [
    'paper',
    'surface',
    'ink',
    'ink-600',
    'ink-300',
    'line',
    'coral',
    'coral-lift',
    'coral-tint',
    'midnight',
    'midnight-deep',
  ]) {
    assert.equal(
      root.get(`--${name}`)?.toUpperCase(),
      lockedColour(brandGuidelines, name),
      name,
    );
  }

  for (const [name, value] of [
    ['error', '#C0392B'],
    ['warning', '#B7791F'],
    ['success', '#2E7D57'],
  ]) {
    const markdownCode = String.fromCharCode(96);
    assert.match(
      brandGuidelines,
      new RegExp(
        `${markdownCode}${name}${markdownCode} ${markdownCode}${value}${markdownCode}`,
        'u',
      ),
    );
    assert.equal(root.get(`--${name}`)?.toUpperCase(), value, name);
  }
  assert.match(typography, /Instrument Sans/u);
  assert.match(typography, /JetBrains Mono/u);

  for (const [name, value] of Object.entries({
    '--space-0': '0',
    '--space-1': '0.5rem',
    '--space-2': '1rem',
    '--space-3': '1.5rem',
    '--space-4': '2rem',
    '--space-5': '2.5rem',
    '--space-6': '3rem',
    '--space-7': '3.5rem',
    '--space-8': '4rem',
    '--space-9': '4.5rem',
    '--space-10': '5rem',
  })) {
    assert.equal(root.get(name), value, name);
  }
});

test('every colour value reuses the locked §5 palette and only the authorised type sizes are present', async () => {
  const [source, guidelines] = await Promise.all([
    readFile(tokenPath, 'utf8'),
    readFile(brandGuidelinesPath, 'utf8'),
  ]);
  const lockedNames = [
    'paper',
    'surface',
    'ink',
    'ink-600',
    'ink-300',
    'line',
    'coral',
    'coral-lift',
    'coral-tint',
    'midnight',
    'midnight-deep',
  ];
  const palette = new Set(
    lockedNames.map((name) => lockedColour(guidelines, name).toLowerCase()),
  );
  for (const value of ['#0F0F1A', '#F0F0EE', '#C0392B', '#B7791F', '#2E7D57']) {
    assert.match(guidelines, new RegExp(value, 'iu'));
    palette.add(value.toLowerCase());
  }
  const root = declarations(
    source.match(/:root\s*\{(?<block>[\s\S]*?)\}/u).groups.block,
  );
  const dark = declarations(
    source.match(/:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u)
      .groups.block,
  );
  assert.deepEqual(
    [...root.keys()].sort(),
    [
      ...Object.keys(expectedRootTokens),
      ...Object.keys(foundationTokens),
      ...Object.keys(wireframeTokens),
      ...Object.keys(motionTokens),
      ...Object.keys(finalDesignTokens),
      ...Object.keys(redesignLightTokens),
      ...Object.keys(heroFrameTokens),
      '--space-0',
      ...Array.from({ length: 10 }, (_, index) => `--space-${index + 1}`),
    ].sort(),
    'bare :root declares exactly the authorised tokens, regardless of colour syntax or size name',
  );
  assert.deepEqual(
    [...dark.keys()].sort(),
    Object.keys(expectedDarkTokens).sort(),
    'dark mode introduces no colour or type-size token',
  );
  assert.deepEqual(
    new Set(
      [...source.matchAll(/(?<name>--[\w-]+)\s*:/gu)].map(
        (match) => match.groups.name,
      ),
    ),
    new Set(root.keys()),
    'no selector introduces an undeclared colour or type-size token',
  );
  assert.equal(
    [...source.matchAll(/--[\w-]+\s*:/gu)].length,
    root.size + dark.size + 1,
    'only the section viewport token is additionally declared at the large breakpoint',
  );
  const expectedColourNames = new Set([
    ...Object.entries(expectedRootTokens)
      .filter(([, value]) => value.startsWith('#'))
      .map(([name]) => name),
    '--on-midnight',
    '--on-coral',
    '--banner-white',
    '--banner-ink',
  ]);
  assert.deepEqual(
    new Set(
      [...root]
        .filter(([, value]) => /^#[0-9a-f]{6}$/iu.test(value))
        .map(([name]) => name),
    ),
    expectedColourNames,
  );
  for (const [name, value] of [...root, ...dark]) {
    if (/^#[0-9a-f]{6}$/iu.test(value)) {
      assert.ok(
        palette.has(value.toLowerCase()),
        `${name} must reuse §5 palette`,
      );
    }
  }
  assert.equal(root.get('--on-midnight'), root.get('--paper'));
  assert.equal(dark.get('--on-midnight'), dark.get('--ink'));
  assert.deepEqual(
    [...root.keys()]
      .filter((name) => /^--(?:step|leading)-/u.test(name))
      .sort(),
    [...Object.keys(expectedRootTokens), ...Object.keys(redesignSharedTokens)]
      .filter((name) => /^--(?:step|leading)-/u.test(name))
      .sort(),
  );
});

test('the motion tokens are theme-independent, never overshoot and keep an entrance within 600ms', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const root = declarations(
    source.match(/:root\s*\{(?<block>[\s\S]*?)\}/u).groups.block,
  );
  const dark = declarations(
    source.match(/:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u)
      .groups.block,
  );
  for (const name of [
    '--duration-fast',
    '--duration-base',
    '--ease-out',
    ...Object.keys(motionTokens),
  ]) {
    assert.ok(root.has(name), `${name} is on bare :root`);
    assert.equal(dark.has(name), false, `${name} has no dark redefinition`);
  }
  // No bounce or overshoot: neither control point's y-value is above 1, or
  // below 0.
  for (const name of ['--ease-out', '--ease-enter']) {
    const [, y1, , y2] = root
      .get(name)
      .match(/^cubic-bezier\((?<points>[^)]*)\)$/u)
      .groups.points.split(',')
      .map(Number);
    for (const y of [y1, y2]) {
      assert.ok(y >= 0 && y <= 1, `${name} y-value ${y} stays within 0..1`);
    }
  }
  // At most four entrance indices (0 to 3): the last ends within 600ms.
  const ms = (name) => Number.parseFloat(root.get(name));
  assert.ok(ms('--duration-enter') + 3 * ms('--stagger') <= 600);
  assert.ok(ms('--duration-page') <= 200);
});

test('the token delta is built as stated, and what is not built stays out', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const root = declarations(
    source.match(/:root\s*\{(?<block>[\s\S]*?)\}/u).groups.block,
  );
  const dark = declarations(
    source.match(/:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u)
      .groups.block,
  );
  // [token, light, dark]. A null dark value is the delta's "same": the token
  // inherits its light value and has no dark redefinition.
  const delta = [
    ['--on-midnight-600', 'rgba(250,250,250,.74)', 'rgba(240,240,238,.74)'],
    ['--on-midnight-line', 'rgba(250,250,250,.12)', null],
    ['--on-midnight-border', 'rgba(250,250,250,.45)', null],
    ['--on-midnight-hover', 'rgba(250,250,250,.08)', null],
    ['--on-midnight-active', 'rgba(250,250,250,.14)', null],
    ['--on-midnight-disabled', 'rgba(250,250,250,.45)', null],
    ['--wash', 'rgba(16,16,20,.05)', 'rgba(240,240,238,.06)'],
    ['--wash-strong', 'rgba(16,16,20,.09)', 'rgba(240,240,238,.10)'],
    ['--success-tint', 'rgba(46,125,87,.12)', 'rgba(46,125,87,.28)'],
    ['--error-tint', 'rgba(192,57,43,.10)', 'rgba(192,57,43,.24)'],
    ['--banner-ring-dark', 'rgba(255,255,255,.20)', null],
    ['--banner-ring-ink', 'rgba(16,16,20,.14)', null],
    ['--banner-sheen', 'rgba(255,255,255,.14)', null],
    [
      '--shadow-sticky',
      '0 -2px 6px rgba(16,16,20,.06), 0 -16px 40px rgba(16,16,20,.14)',
      '0 -1px 0 rgba(240,240,238,.1), 0 -16px 40px rgba(0,0,0,.5)',
    ],
    [
      '--shadow-band',
      'none',
      '0 0 0 1px rgba(240,240,238,.1), 0 24px 64px rgba(0,0,0,.6)',
    ],
    [
      '--shadow-chip',
      '0 1px 2px rgba(0,0,0,.2), 0 6px 14px rgba(0,0,0,.16)',
      null,
    ],
    [
      '--shadow-chip-dark',
      '0 1px 2px rgba(0,0,0,.2), 0 6px 14px rgba(0,0,0,.16)',
      '0 0 0 1px rgba(240,240,238,.18), 0 6px 14px rgba(0,0,0,.3)',
    ],
    ['--shadow-button', '0 1px 2px rgba(16,16,20,.14)', null],
    [
      '--overlay-hover',
      'inset 0 0 0 100px rgba(16,16,20,.08)',
      'inset 0 0 0 100px rgba(16,16,20,.10)',
    ],
    ['--overlay-active', 'inset 0 0 0 100px rgba(16,16,20,.12)', null],
    ['--ease-out', 'cubic-bezier(.16,1,.3,1)', null],
  ];
  for (const [name, light, darkValue] of delta) {
    assert.equal(cssValue(root.get(name)), cssValue(light), `${name} light`);
    if (darkValue === null) {
      assert.equal(dark.has(name), false, `${name} has no dark redefinition`);
    } else {
      assert.equal(cssValue(dark.get(name)), cssValue(darkValue), `${name}`);
    }
  }
  // The delta's reserved dark overlay, which section 4 gives no value for.
  assert.equal(
    cssValue(dark.get('--shadow-3')),
    cssValue('0 4px 8px rgb(0 0 0 / 0.40), 0 16px 40px rgb(0 0 0 / 0.50)'),
  );
  // Not built: the image placeholder (rule 3) and the frames-only 6px radius.
  assert.doesNotMatch(source, /--placeholder-(?:block|text)/u);
  for (const [name, value] of root) {
    if (name.startsWith('--radius')) assert.notEqual(value, '6px', name);
  }
});

test('the port checklist names the storefront target for the verbatim token file', async () => {
  const contract = await readFile(tokenContractPath, 'utf8');
  assert.match(
    contract,
    /\| `src\/styles\/tokens\.css` \| Storefront global stylesheet, \*\*verbatim\*\*/u,
  );
});

test('tokens are a framework-free, light-first portable CSS file', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const rootMatch = source.match(/:root\s*\{(?<block>[\s\S]*?)\}/u);
  const explicitDarkMatch = source.match(
    /:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u,
  );

  assert.ok(rootMatch);
  // Founder, 2026-12-03: the device's dark setting does not decide.
  assert.doesNotMatch(source, /prefers-color-scheme/u);
  assert.ok(explicitDarkMatch);
  assert.doesNotMatch(source, /@(?:import|use|tailwind|layer)\b/u);
  assert.doesNotMatch(source, /(?:theme\(|var\(--tw-|styled\.)/u);

  const root = declarations(rootMatch.groups.block);
  const explicitDark = declarations(explicitDarkMatch.groups.block);

  for (const [name, value] of Object.entries(expectedDarkTokens)) {
    assert.ok(explicitDark.has(name), `${name} is in the dark block`);
    assert.equal(cssValue(explicitDark.get(name)), cssValue(value), name);
  }
  assert.deepEqual(
    [...explicitDark.keys()].sort(),
    Object.keys(expectedDarkTokens).sort(),
  );

  for (const name of explicitDark.keys()) {
    assert.ok(root.has(name), `${name} must have a light base definition`);
  }
});

test('declared body-text pairings meet WCAG AA in both themes', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const root = Object.fromEntries(
    [
      ...declarations(
        source.match(/:root\s*\{(?<block>[\s\S]*?)\}/u).groups.block,
      ),
    ].filter(([, value]) => value.startsWith('#')),
  );
  const explicitDarkMatch = source.match(
    /:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u,
  );
  assert.ok(explicitDarkMatch);
  const dark = Object.fromEntries(
    [...declarations(explicitDarkMatch.groups.block)].filter(([, value]) =>
      value.startsWith('#'),
    ),
  );
  const themes = [
    {
      name: 'light',
      tokens: root,
      pairings: [
        ['--ink', '--paper'],
        ['--ink', '--surface'],
        ['--ink-600', '--paper'],
        ['--paper', '--midnight'],
        ['--paper', '--midnight-deep'],
        ['--error', '--paper'],
      ],
    },
    {
      name: 'dark',
      tokens: { ...root, ...dark },
      pairings: [
        ['--ink', '--paper'],
        ['--ink', '--surface'],
        // Muted text must clear AA in dark too. --ink-600 gains a dark override
        // (#A0A0A8, the light --ink-300 value — founder-authorised 2026-09-05)
        // because at its light value it fails on the dark grounds. --ink-300 is
        // tertiary/placeholder text and is checked for parity.
        ['--ink-600', '--paper'],
        ['--ink-600', '--surface'],
        ['--ink-300', '--paper'],
        ['--ink-300', '--surface'],
      ],
    },
  ];

  for (const theme of themes) {
    for (const [foreground, background] of theme.pairings) {
      assert.ok(
        contrastRatio(theme.tokens[foreground], theme.tokens[background]) >=
          4.5,
        `${theme.name} ${foreground} on ${background} must meet WCAG AA`,
      );
    }
  }

  for (const theme of themes) {
    const foreground =
      theme.name === 'light' ? root['--on-midnight'] : dark['--on-midnight'];
    assert.ok(contrastRatio(foreground, root['--midnight']) >= 4.5);
    assert.ok(
      contrastRatio(theme.tokens['--coral'], root['--midnight']) >= 3,
      `${theme.name} coral on midnight must meet large-text and accent contrast`,
    );
  }

  assert.notEqual(root['--error'], root['--coral']);
  assert.ok(
    contrastRatio(root['--error'], root['--coral']) >= 1.2,
    '--error must be visibly distinct from --coral',
  );
});

test('self-hosted Latin variable fonts have metric fallbacks and tabular-figure contract', async () => {
  const source = await readFile(tokenPath, 'utf8');
  for (const filename of [
    'instrument-sans-latin-wght-normal.woff2',
    'instrument-sans-latin-wght-normal.woff',
    'jetbrains-mono-latin-wght-normal.woff2',
    'jetbrains-mono-latin-wght-normal.woff',
    'OFL-Instrument-Sans.txt',
    'OFL-JetBrains-Mono.txt',
  ]) {
    assert.ok(
      (await readFile(new URL(`../public/fonts/${filename}`, import.meta.url)))
        .byteLength > 0,
      `${filename} must ship`,
    );
  }
  assert.match(
    source,
    /font-family: 'Instrument Sans Fallback'[\s\S]*size-adjust:[\s\S]*ascent-override:[\s\S]*descent-override:[\s\S]*line-gap-override:/u,
  );
  assert.match(
    source,
    /font-family: 'JetBrains Mono Fallback'[\s\S]*size-adjust:[\s\S]*ascent-override:[\s\S]*descent-override:[\s\S]*line-gap-override:/u,
  );
  assert.match(
    source,
    /\.tabular-figure\s*\{[\s\S]*font-family: var\(--font-mono\);[\s\S]*font-variant-numeric: tabular-nums;/u,
  );
});

// E11.5-11a: read the colour forms used by tokens.css and fail closed on
// other colour syntax, so a new spelling cannot evade the palette check.
function colourLiterals(value) {
  const colours = [];
  let remainder = value.replaceAll(/#[0-9a-f]+/giu, (literal) => {
    const digits = literal.slice(1);
    assert.match(digits, /^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu);
    const expanded =
      digits.length <= 4
        ? [...digits].map((digit) => digit.repeat(2))
        : digits.match(/.{2}/gu);
    const [red, green, blue, alpha = 255] = expanded.map((channel) =>
      Number.parseInt(channel, 16),
    );
    colours.push([red, green, blue, alpha / 255]);
    return '';
  });
  assert.doesNotMatch(remainder, /#/u, `unsupported colour in ${value}`);
  remainder = remainder.replaceAll(/\brgba?\(([^()]*)\)/giu, (_, body) => {
    const parts = body.split(/[\s,/]+/u).filter(Boolean);
    assert.ok(
      (parts.length === 3 || parts.length === 4) &&
        parts.every((part) => /^(?:\d+(?:\.\d*)?|\.\d+)$/u.test(part)),
      `unsupported colour in ${value}`,
    );
    const [red, green, blue, alpha = 1] = parts.map(Number);
    assert.ok(
      [red, green, blue].every((channel) => channel <= 255) && alpha <= 1,
      `unsupported colour in ${value}`,
    );
    colours.push([red, green, blue, alpha]);
    return '';
  });
  const allowedWords = new Set([
    'bottom',
    'calc',
    'clamp',
    'color-mix',
    // E11.5-11n: the connector's drawing range ends in the cover range.
    'cover',
    'cubic-bezier',
    'currentcolor',
    // E11.5-11i: the named timeline range and the function in the reveal tokens.
    'entry',
    'in',
    'inset',
    'linear-gradient',
    'min',
    'monospace',
    // E11.5-11j: the token delta's light --shadow-band.
    'none',
    'right',
    'sans-serif',
    'srgb',
    // E11.9-08: a whole block appears at the end of its cover's travel.
    'step-end',
    'system-ui',
    'to',
    'transparent',
    'ui-monospace',
  ]);
  remainder = remainder
    .replaceAll(/var\(--[\w-]+\)/gu, '')
    .replaceAll(/'[^']*'|"[^"]*"/gu, '');
  for (const [word] of remainder.matchAll(/\b[a-z][a-z-]*\b/giu)) {
    assert.ok(
      allowedWords.has(word.toLowerCase()),
      `unsupported colour in ${value}`,
    );
  }
  return colours;
}

function blockOf(source, pattern) {
  return declarations(source.match(pattern).groups.block);
}

test('no new hue: every colour token is a locked palette value, an alpha variant of one, or a black-based shadow', async () => {
  assert.deepEqual(colourLiterals('#f00'), [[255, 0, 0, 1]]);
  assert.deepEqual(colourLiterals('#f008'), [[255, 0, 0, 136 / 255]]);
  assert.deepEqual(colourLiterals('#ff000088'), [[255, 0, 0, 136 / 255]]);
  assert.throws(() => colourLiterals('hsl(0 100% 50%)'), /unsupported colour/u);
  assert.throws(() => colourLiterals('red'), /unsupported colour/u);
  // E11.5-11i: the range keywords are allowed words, but a hue named beside
  // them still fails.
  assert.deepEqual(colourLiterals('entry 0% entry min(100% - 1px, 20vh)'), []);
  assert.throws(
    () => colourLiterals('entry 0% entry min(100% - 1px, 20vh) red'),
    /unsupported colour/u,
  );
  assert.deepEqual(colourLiterals('none'), []);
  assert.throws(() => colourLiterals('none red'), /unsupported colour/u);
  assert.deepEqual(colourLiterals('step-end'), []);
  assert.throws(() => colourLiterals('step-end red'), /unsupported colour/u);
  const [source, guidelines] = await Promise.all([
    readFile(tokenPath, 'utf8'),
    readFile(brandGuidelinesPath, 'utf8'),
  ]);
  const palette = new Set(
    [
      'paper',
      'surface',
      'ink',
      'ink-600',
      'ink-300',
      'line',
      'coral',
      'coral-lift',
      'coral-tint',
      'midnight',
      'midnight-deep',
    ].map((name) => lockedColour(guidelines, name).toLowerCase()),
  );
  // The dark palette and the functional colours, each quoted in §5.
  for (const value of ['#0F0F1A', '#F0F0EE', '#C0392B', '#B7791F', '#2E7D57']) {
    assert.match(guidelines, new RegExp(value, 'iu'));
    palette.add(value.toLowerCase());
  }
  const hex = ([red, green, blue]) =>
    `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  const blocks = [
    blockOf(source, /:root\s*\{(?<block>[\s\S]*?)\}/u),
    blockOf(
      source,
      /:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u,
    ),
  ];
  const assertNoNewHue = (checkedBlocks) => {
    let checked = 0;
    for (const block of checkedBlocks) {
      for (const [name, value] of block) {
        for (const colour of colourLiterals(value)) {
          checked += 1;
          const shade = hex(colour);
          if (palette.has(shade)) continue;
          // Black appears only inside a shadow or edge value, never as a fill.
          assert.equal(shade, '#000000', `${name} adds the hue ${shade}`);
          assert.match(
            name,
            /^--(?:shadow|edge)/u,
            `${name} uses black outside a shadow`,
          );
          assert.match(value, /\d+px/u, `${name} is a shadow value`);
        }
      }
    }
    return checked;
  };
  const checked = assertNoNewHue(blocks);
  assert.throws(
    () =>
      assertNoNewHue([
        new Map([
          ['--panel-ground', 'linear-gradient(to bottom, #f00, var(--paper))'],
        ]),
      ]),
    /--panel-ground adds the hue #ff0000/u,
  );
  assert.throws(
    () => assertNoNewHue([new Map([['--on-coral', '#f00']])]),
    /--on-coral adds the hue #ff0000/u,
  );
  // The alpha variants named by the ticket are among the colours checked.
  assert.ok(checked >= 40, `${checked} colour literals checked`);
  const root = blocks[0];
  assert.deepEqual(colourLiterals(root.get('--banner-tone-dark')), [
    [255, 255, 255, 0.13],
  ]);
  assert.deepEqual(colourLiterals(blocks[1].get('--line')), [
    [240, 240, 238, 0.14],
  ]);
  assert.deepEqual(colourLiterals(blocks[1].get('--coral-tint')), [
    [255, 138, 102, 0.16],
  ]);
});

test('every text pairing on the component sheet clears its WCAG threshold in both themes', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const root = blockOf(source, /:root\s*\{(?<block>[\s\S]*?)\}/u);
  const dark = blockOf(
    source,
    /:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u,
  );
  const toHex = ([red, green, blue]) =>
    `#${[red, green, blue].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;

  for (const [themeName, scheme] of [
    ['light', root],
    ['dark', new Map([...root, ...dark])],
  ]) {
    // A token's opaque colour, following var() references, with a
    // translucent colour composited over the ground it sits on.
    const resolve = (name) => {
      let value = scheme.get(name);
      assert.ok(value, `${themeName} ${name}`);
      for (let depth = 0; value.startsWith('var('); depth += 1) {
        assert.ok(depth < 4);
        value = scheme.get(value.slice(4, -1));
      }
      return value;
    };
    const opaque = (name, ground) => {
      const [colour] = colourLiterals(resolve(name));
      if (colour[3] === 1) return toHex(colour);
      const [base] = colourLiterals(opaque(ground));
      return toHex(
        colour
          .slice(0, 3)
          .map(
            (channel, index) =>
              channel * colour[3] + base[index] * (1 - colour[3]),
          ),
      );
    };
    const pairs = [
      // [foreground, background, ground for a translucent background, min]
      // Primary label on coral; the sheet's 5.8:1.
      ['--on-coral', '--coral', null, 4.5],
      // Labels, field text and secondary button text.
      ['--ink', '--surface', null, 4.5],
      ['--ink', '--paper', null, 4.5],
      // Hint, placeholder (ink-600), checkbox label, Optional pill, FAQ answer.
      ['--ink-600', '--surface', null, 4.5],
      ['--ink-600', '--paper', null, 4.5],
      // Field error message.
      ['--error-text', '--surface', null, 4.5],
      ['--error-text', '--paper', null, 4.5],
      // Reward pill text on coral-tint, over a card and over the page.
      ['--ink', '--coral-tint', '--surface', 4.5],
      ['--ink', '--coral-tint', '--paper', 4.5],
      ['--ink-600', '--coral-tint', '--surface', 4.5],
      ['--ink-600', '--coral-tint', '--paper', 4.5],
      // Step badge and the ticked checkbox's check.
      ['--paper', '--ink', null, 4.5],
      // On-midnight label at rest and over its hover and active fills.
      ['--on-midnight', '--midnight', null, 4.5],
      ['--on-midnight', '--on-midnight-hover', '--midnight', 4.5],
      ['--on-midnight', '--on-midnight-active', '--midnight', 4.5],
      // Non-text: field and checkbox boundary, error icon and border, the
      // focus outline and the link underline (3:1, WCAG 1.4.11).
      ['--field', '--surface', null, 3],
      ['--error', '--surface', null, 3],
      ['--coral', '--paper', null, 3],
      ['--coral', '--surface', null, 3],
      ['--coral-lift', '--midnight', null, 3],
      // E11.5-11j, the component library's added pairings. The info notice,
      // the chevron disc and the neutral tile, on their wash over each ground.
      ['--ink', '--wash', '--paper', 4.5],
      ['--ink', '--wash', '--surface', 4.5],
      ['--ink-600', '--wash', '--paper', 4.5],
      ['--ink-600', '--wash', '--surface', 4.5],
      ['--ink', '--wash-strong', '--paper', 4.5],
      ['--ink', '--wash-strong', '--surface', 4.5],
      // Success and error icons (3:1), and tile glyphs on their tints.
      ['--success-icon', '--surface', null, 3],
      ['--success-icon', '--paper', null, 3],
      ['--success-icon', '--success-tint', '--surface', 3],
      ['--ink', '--success-tint', '--surface', 4.5],
      ['--error-text', '--error-tint', '--surface', 3],
      // The invalid focus ring's --error.
      ['--error', '--surface', null, 3],
    ];
    for (const [foreground, background, ground, minimum] of pairs) {
      const ratio = contrastRatio(
        opaque(foreground),
        opaque(background, ground),
      );
      assert.ok(
        ratio >= minimum,
        `${themeName} ${foreground} on ${background}: ${ratio.toFixed(2)}`,
      );
    }
    // A translucent text colour, composited over the ground it sits on: the
    // secondary text on midnight (body text, so 4.5:1).
    for (const ground of ['--midnight', '--midnight-deep']) {
      const ratio = contrastRatio(
        opaque('--on-midnight-600', ground),
        opaque(ground),
      );
      assert.ok(
        ratio >= 4.5,
        `${themeName} --on-midnight-600 on ${ground}: ${ratio.toFixed(2)}`,
      );
    }
    // The primary label is #101014 on coral in both themes.
    assert.equal(resolve('--on-coral').toLowerCase(), '#101014');
  }
  // Light --ink-300 is never a placeholder or text colour on the sheet:
  assert.ok(
    contrastRatio(root.get('--ink-300'), root.get('--surface')) < 4.5,
    'ink-300 would fail as placeholder text, hence ink-600',
  );
});

test('the redesign types, backgrounds, elevation and loop have the recorded base and dark values', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const root = blockOf(source, /:root\s*\{(?<block>[\s\S]*?)\}/u);
  for (const [name, value] of Object.entries(redesignLightTokens)) {
    assert.equal(cssValue(root.get(name)), cssValue(value), name);
  }
  const min = blockOf(
    source,
    /@media\s*\(min-width:\s*64rem\)\s*\{\s*:root\s*\{(?<block>[\s\S]*?)\}\s*\}/u,
  );
  assert.deepEqual([...min], [['--section-min-at-width', '100svh']]);
});

test('the hero frame minimum is a size token on bare :root only', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const root = blockOf(source, /:root\s*\{(?<block>[\s\S]*?)\}/u);
  const dark = blockOf(
    source,
    /:root\[data-theme=['"]dark['"]\]\s*\{(?<block>[\s\S]*?)\}/u,
  );
  for (const [name, value] of Object.entries(heroFrameTokens)) {
    assert.equal(cssValue(root.get(name)), cssValue(value), name);
    assert.equal(dark.has(name), false, `${name} has no dark redefinition`);
  }
});
