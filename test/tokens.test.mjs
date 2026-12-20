import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { astroStyles, cssDeclarations } from '../scripts/ci/literal-values.mjs';

const tokenPath = new URL('../src/styles/tokens.css', import.meta.url);
const brandTokensPath = new URL('../docs/brand/tokens.md', import.meta.url);
const sourceDirectory = new URL('../src/', import.meta.url);
const rootPattern = /^:root\s*\{(?<block>[\s\S]*?)\}/mu;

const expectedRootTokens = {
  '--font-display':
    "'Schibsted Grotesk', 'Schibsted Grotesk Fallback', system-ui, sans-serif",
  '--font-body':
    "'IBM Plex Sans', 'IBM Plex Sans Fallback', system-ui, sans-serif",
  '--font-mono':
    "'IBM Plex Mono', 'IBM Plex Mono Fallback', ui-monospace, monospace",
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
  '--button-tone': 'color-mix(in srgb, var(--bone-50) 8%, transparent)',
  '--button-tone-hover': 'color-mix(in srgb, var(--bone-50) 14%, transparent)',
};

const redesignLightTokens = {
  ...redesignSharedTokens,
  '--section-min-at-width': '0px',
  '--redesign-container-max': '80rem',
  '--panel-ground':
    'linear-gradient(to bottom, var(--ink-800), var(--ink-900))',
  '--shadow-mock':
    '0 4px 10px rgba(0, 0, 0, 0.25), 0 16px 32px rgba(0, 0, 0, 0.46)',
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
  '--panel-ground':
    'linear-gradient(to bottom, var(--ink-800), var(--ink-900))',
  '--shadow-mock':
    '0 4px 10px rgba(0, 0, 0, 0.25), 0 16px 32px rgba(0, 0, 0, 0.46)',

  '--ink-600': '#3a3438',

  // E11.5-11j: the token delta's dark values, and the dark success icon.

  // E11.5-11m: the recessed fill for the echoed address.

  '--bone-50-alpha-74': 'rgba(243, 238, 231, 0.74)',
  '--bone-50-alpha-06': 'rgba(243, 238, 231, 0.06)',
  '--bone-50-alpha-10': 'rgba(243, 238, 231, 0.1)',
  '--teal-400-alpha-28': 'rgba(47, 191, 165, 0.28)',
  '--rose-400-alpha-24': 'rgba(240, 100, 110, 0.24)',
  '--overlay-hover': 'inset 0 0 0 100px rgba(18, 16, 18, 0.1)',
  '--shadow-1': '0 1px 2px rgba(0, 0, 0, 0.4), 0 8px 20px rgba(0, 0, 0, 0.35)',
  '--shadow-2':
    '0 2px 6px rgba(0, 0, 0, 0.45), 0 20px 48px rgba(0, 0, 0, 0.55)',
  '--shadow-3': '0 4px 8px rgb(0 0 0 / 0.40), 0 16px 40px rgb(0 0 0 / 0.50)',
  '--edge': '0 0 0 1px rgba(243, 238, 231, 0.1)',
  '--banner-edge': 'inset 0 0 0 1px rgba(243, 238, 231, 0.1)',
  '--banner-edge-hero': 'inset 0 0 0 1px rgba(243, 238, 231, 0.12)',
  '--banner-edge-hover': 'inset 0 0 0 1px rgba(243, 238, 231, 0.14)',
  '--shadow-chip-dark':
    '0 0 0 1px rgba(243, 238, 231, 0.18), 0 6px 14px rgba(0, 0, 0, 0.3)',
  '--shadow-band':
    '0 0 0 1px rgba(243, 238, 231, 0.1), 0 24px 64px rgba(0, 0, 0, 0.6)',
};

// E11.5-01 values, with the light elevations replaced by the E11.5-11a
// wireframe values (founder-authorised 2026-10-26), written as the ticket
// states them.
const foundationTokens = {
  '--shadow-1': '0 1px 2px rgba(0, 0, 0, 0.4), 0 8px 20px rgba(0, 0, 0, 0.35)',
  '--shadow-2':
    '0 2px 6px rgba(0, 0, 0, 0.45), 0 20px 48px rgba(0, 0, 0, 0.55)',
  '--shadow-3': '0 4px 8px rgb(0 0 0 / 0.40), 0 16px 40px rgb(0 0 0 / 0.50)',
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
  '--edge': '0 0 0 1px rgba(243, 238, 231, 0.1)',

  '--radius-check': '4px',
  '--shadow-button': '0 1px 2px rgba(18, 16, 18, 0.14)',
  '--overlay-hover': 'inset 0 0 0 100px rgba(18, 16, 18, 0.1)',
  '--overlay-active': 'inset 0 0 0 100px rgba(18, 16, 18, 0.12)',
  '--bone-50-alpha-45': 'rgba(243, 238, 231, 0.45)',
  '--bone-50-alpha-08': 'rgba(243, 238, 231, 0.08)',
  '--bone-50-alpha-14': 'rgba(243, 238, 231, 0.14)',

  // E11.5-11j, rule-7 rewrite: the canvas draws the disabled edge in
  // --bone-50-alpha-12 (.12), where the wireframes had .2.

  '--inset-bone': 'inset 0 0 0 1px var(--bone-50-alpha-45)',
  '--inset-bone-disabled': 'inset 0 0 0 1px var(--bone-50-alpha-12)',
  '--shadow-chip':
    '0 1px 2px rgba(0, 0, 0, 0.2), 0 6px 14px rgba(0, 0, 0, 0.16)',
  // E11.5-11c (founder-authorised 2026-10-27): the banner chip and white
  // banner text stay #F3EEE7, and the chip name #121012, in both themes.

  '--banner-tone-dark': 'rgba(243, 238, 231, 0.13)',
  '--banner-tone-light': 'rgba(243, 238, 231, 0.16)',
  '--banner-tone-ink': 'rgba(18, 16, 18, 0.1)',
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
  '--ring-badge': '0 0 0 3px var(--ink-800)',
  '--connector-dash': '6px 6px',
  '--shadow-chip-dark':
    '0 0 0 1px rgba(243, 238, 231, 0.18), 0 6px 14px rgba(0, 0, 0, 0.3)',
  '--banner-edge': 'inset 0 0 0 1px rgba(243, 238, 231, 0.1)',
  '--banner-edge-hero': 'inset 0 0 0 1px rgba(243, 238, 231, 0.12)',
  '--banner-edge-hover': 'inset 0 0 0 1px rgba(243, 238, 231, 0.14)',
  // E11.5-11j, rule-7 rewrite: the token delta's light value.
  '--shadow-band':
    '0 0 0 1px rgba(243, 238, 231, 0.1), 0 24px 64px rgba(0, 0, 0, 0.6)',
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
  '--ring-focus': '0 0 0 2px var(--ink-800), 0 0 0 4px var(--crimson-rose-400)',
  '--inset-line': 'inset 0 0 0 1px var(--ink-600)',
  '--inset-strong': 'inset 0 0 0 1px var(--ash-500)',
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
  '--bone-50-alpha-74': 'rgba(243, 238, 231, 0.74)',
  '--bone-50-alpha-12': 'rgba(243, 238, 231, 0.12)',
  '--bone-50-alpha-06': 'rgba(243, 238, 231, 0.06)',
  '--bone-50-alpha-10': 'rgba(243, 238, 231, 0.1)',
  '--teal-400-alpha-28': 'rgba(47, 191, 165, 0.28)',
  '--rose-400-alpha-24': 'rgba(240, 100, 110, 0.24)',
  '--banner-ring-dark': 'rgba(243, 238, 231, 0.2)',
  '--banner-ring-ink': 'rgba(18, 16, 18, 0.14)',
  '--banner-sheen': 'rgba(243, 238, 231, 0.14)',

  '--ring-focus-error': '0 0 0 2px var(--ink-800), 0 0 0 4px var(--rose-400)',
  '--inset-error': 'inset 0 0 0 1.5px var(--rose-400)',
  '--radius-link': '2px',
  // E11.5-11q: the access-wave badge's bars and the selected link field's
  // 1.5px ink rule (Verify.dc.html, valstara.css .badge-wave__bars and
  // .linkbox.is-selected).
  '--wave-bar-width': '3px',
  '--wave-bar-gap': '2px',
  '--wave-bar-radius': '1px',
  '--inset-selected': 'inset 0 0 0 1.5px var(--bone-50)',
  // E11.5-11r: the marketing switch's resting ring (valstara.css .switch).
  '--inset-field': 'inset 0 0 0 1.5px var(--ash-500)',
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

const rarityTokens = {
  '--rarity-consumer': '#b0c3d9',
  '--rarity-industrial': '#5e98d9',
  '--rarity-milspec': '#4b69ff',
  '--rarity-restricted': '#8847ff',
  '--rarity-classified': '#d32ce6',
  '--rarity-covert': '#eb4b4b',
  '--rarity-contraband': '#e4ae39',
  '--rarity-stattrak': '#cf6a32',
  '--rarity-souvenir': '#ffd700',
  '--rarity-star': '#8650ac',
};

async function paletteTokens() {
  const markdown = await readFile(brandTokensPath, 'utf8');
  const colours = markdown.split('## Colours')[1].split('## Rarity')[0];
  const matches = [...colours.matchAll(/`(--[\w-]+)` (#[\da-f]{6})\b/giu)];
  const entries = Object.fromEntries(
    matches.map(([, name, hex]) => [name, hex]),
  );
  assert.equal(Object.keys(entries).length, 17, 'brand colours');
  return { ...entries, ...rarityTokens };
}

function assertDeclaredOnce(source, name) {
  assert.equal(
    [...source.matchAll(/(?<![\w.-])(--[\w-]+)\s*:/gu)].filter(
      ([, token]) => token === name,
    ).length,
    1,
    `${name} is declared exactly once`,
  );
}

test('tokens exactly transcribe the locked colour and typography sources', async () => {
  const [source, palette, typography] = await Promise.all([
    readFile(tokenPath, 'utf8'),
    paletteTokens(),
    readFile(brandTokensPath, 'utf8'),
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

  for (const [name, hex] of Object.entries(palette)) {
    assert.equal(root.get(name)?.toUpperCase(), hex.toUpperCase(), name);
  }
  assert.match(typography, /Schibsted Grotesk/u);
  assert.match(typography, /IBM Plex Sans/u);
  assert.match(typography, /IBM Plex Mono/u);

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
  const [source, entries] = await Promise.all([
    readFile(tokenPath, 'utf8'),
    paletteTokens(),
  ]);
  const palette = new Set(
    Object.values(entries).map((hex) => hex.toLowerCase()),
  );
  const root = blockOf(source, rootPattern);
  assert.deepEqual(
    [...root.keys()].sort(),
    [
      ...Object.keys(entries),
      ...Object.keys(expectedRootTokens),
      '--bone-50-alpha-16',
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
    root.size + 1,
    'only the section viewport token is additionally declared at the large breakpoint',
  );
  const expectedColourNames = new Set(Object.keys(entries));
  assert.deepEqual(
    new Set(
      [...root]
        .filter(([, value]) => /^#[0-9a-f]{6}$/iu.test(value))
        .map(([name]) => name),
    ),
    expectedColourNames,
  );
  for (const [name, value] of root) {
    if (/^#[0-9a-f]{6}$/iu.test(value)) {
      assert.ok(
        palette.has(value.toLowerCase()),
        `${name} must reuse §5 palette`,
      );
    }
  }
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
  for (const name of [
    '--duration-fast',
    '--duration-base',
    '--ease-out',
    ...Object.keys(motionTokens),
  ]) {
    assert.ok(root.has(name), `${name} is on bare :root`);
    assertDeclaredOnce(source, name);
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
  const delta = {
    '--bone-50-alpha-74': 'rgba(243, 238, 231, 0.74)',
    '--bone-50-alpha-12': 'rgba(243, 238, 231, 0.12)',
    '--bone-50-alpha-45': 'rgba(243, 238, 231, 0.45)',
    '--bone-50-alpha-08': 'rgba(243, 238, 231, 0.08)',
    '--bone-50-alpha-14': 'rgba(243, 238, 231, 0.14)',
    '--bone-50-alpha-06': 'rgba(243, 238, 231, 0.06)',
    '--bone-50-alpha-10': 'rgba(243, 238, 231, 0.1)',
    '--teal-400-alpha-28': 'rgba(47, 191, 165, 0.28)',
    '--rose-400-alpha-24': 'rgba(240, 100, 110, 0.24)',
    '--banner-ring-dark': 'rgba(243, 238, 231, 0.2)',
    '--banner-ring-ink': 'rgba(18, 16, 18, 0.14)',
    '--banner-sheen': 'rgba(243, 238, 231, 0.14)',
    '--shadow-band':
      '0 0 0 1px rgba(243, 238, 231, 0.1), 0 24px 64px rgba(0, 0, 0, 0.6)',
    '--shadow-chip':
      '0 1px 2px rgba(0, 0, 0, 0.2), 0 6px 14px rgba(0, 0, 0, 0.16)',
    '--shadow-chip-dark':
      '0 0 0 1px rgba(243, 238, 231, 0.18), 0 6px 14px rgba(0, 0, 0, 0.3)',
    '--shadow-button': '0 1px 2px rgba(18, 16, 18, 0.14)',
    '--overlay-hover': 'inset 0 0 0 100px rgba(18, 16, 18, 0.1)',
    '--overlay-active': 'inset 0 0 0 100px rgba(18, 16, 18, 0.12)',
    '--ease-out': 'cubic-bezier(0.16, 1, 0.3, 1)',
  };
  for (const [name, value] of Object.entries(delta)) {
    assert.equal(cssValue(root.get(name)), cssValue(value), name);
    assertDeclaredOnce(source, name);
  }
  assert.equal(
    cssValue(root.get('--shadow-3')),
    cssValue('0 4px 8px rgb(0 0 0 / 0.40), 0 16px 40px rgb(0 0 0 / 0.50)'),
  );
  // Not built: the image placeholder (rule 3) and the frames-only 6px radius.
  assert.doesNotMatch(source, /--placeholder-(?:block|text)/u);
  for (const [name, value] of root) {
    if (name.startsWith('--radius')) assert.notEqual(value, '6px', name);
  }
});

test('tokens are a framework-free, single-block portable CSS file', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const rootMatch = source.match(/:root\s*\{(?<block>[\s\S]*?)\}/u);
  assert.ok(rootMatch);
  // Founder, 2026-12-03: the device's dark setting does not decide.
  assert.doesNotMatch(source, /prefers-color-scheme/u);
  assert.doesNotMatch(source, /\[data-theme/u);
  assert.doesNotMatch(source, /@(?:import|use|tailwind|layer)\b/u);
  assert.doesNotMatch(source, /(?:theme\(|var\(--tw-|styled\.)/u);

  const root = declarations(rootMatch.groups.block);
  for (const [name, value] of Object.entries(expectedDarkTokens)) {
    assert.ok(root.has(name), `${name} is on bare :root`);
    assert.equal(cssValue(root.get(name)), cssValue(value), name);
  }
});

const allowedPairs = new Map([
  [
    '--bone-50',
    ['--ink-900', '--ink-800', '--ink-700', '--crimson-600', '--crimson-800'],
  ],
  ['--ash-300', ['--ink-900', '--ink-800', '--ink-700']],
  ['--ash-500', ['--ink-900', '--ink-800']],
  ['--crimson-rose-400', ['--ink-900', '--ink-800', '--ink-700']],
  ['--teal-400', ['--ink-900', '--ink-800']],
  ['--ink-900', ['--teal-400', '--paper-50']],
  ['--amber-400', ['--ink-900', '--ink-800']],
  ['--rose-400', ['--ink-900', '--ink-800']],
  ['--steel-300', ['--ink-900']],
  ['--crimson-600', ['--paper-50']],
  ['--paper-ink-600', ['--paper-50']],
  ['--teal-700', ['--paper-50']],
]);

function isAllowedPair(foreground, background) {
  return allowedPairs.get(foreground)?.includes(background) ?? false;
}

test('declared body-text pairings meet WCAG AA', async () => {
  const source = await readFile(tokenPath, 'utf8');
  const root = blockOf(source, rootPattern);
  for (const [foreground, backgrounds] of allowedPairs) {
    for (const background of backgrounds) {
      assert.ok(
        contrastRatio(root.get(foreground), root.get(background)) >= 4.5,
        `${foreground} on ${background} must meet WCAG AA`,
      );
    }
  }
  assert.ok(contrastRatio(root.get('--bone-50'), root.get('--ink-900')) >= 4.5);
  assert.ok(
    contrastRatio(root.get('--crimson-rose-400'), root.get('--ink-900')) >= 3,
  );
  assert.notEqual(root.get('--rose-400'), root.get('--crimson-600'));
  assert.ok(
    contrastRatio(root.get('--rose-400'), root.get('--crimson-600')) >= 1.2,
    '--rose-400 must be visibly distinct from --crimson-600',
  );
});

test('self-hosted brand fonts have metric fallbacks and tabular-figure contract', async () => {
  const source = await readFile(tokenPath, 'utf8');
  for (const filename of [
    'LICENSES.md',
    'OFL-IBM-Plex-Mono.txt',
    'OFL-IBM-Plex-Sans.txt',
    'OFL-Schibsted-Grotesk.txt',
    'ibm-plex-mono-latin-ext-wght-normal.woff2',
    'ibm-plex-mono-latin-wght-normal.woff2',
    'ibm-plex-sans-latin-ext-wght-normal.woff2',
    'ibm-plex-sans-latin-wght-normal.woff2',
    'schibsted-grotesk-latin-ext-wght-normal.woff2',
    'schibsted-grotesk-latin-wght-normal.woff',
    'schibsted-grotesk-latin-wght-normal.woff2',
  ]) {
    assert.ok(
      (await readFile(new URL(`../public/fonts/${filename}`, import.meta.url)))
        .byteLength > 0,
      `${filename} must ship`,
    );
  }
  const css = source.replace(/\/\*[\s\S]*?\*\//gu, '');
  const faces = [...css.matchAll(/@font-face\s*\{([^}]+)\}/gu)].map(
    ([, block]) =>
      new Map(
        cssDeclarations(block).map(({ property, value }) => [property, value]),
      ),
  );
  for (const [family, weights] of [
    ['Schibsted Grotesk Fallback', ['600', '700']],
    ['IBM Plex Sans Fallback', ['400', '500', '600']],
    ['IBM Plex Mono Fallback', ['400 500']],
  ]) {
    const fallbackFaces = faces.filter(
      (face) => face.get('font-family') === `'${family}'`,
    );
    assert.deepEqual(
      fallbackFaces.map((face) => face.get('font-weight')).sort(),
      weights,
      family,
    );
    for (const face of fallbackFaces) {
      for (const descriptor of [
        'size-adjust',
        'ascent-override',
        'descent-override',
        'line-gap-override',
      ]) {
        assert.match(
          face.get(descriptor) ?? '',
          /^\d+(?:\.\d+)?%$/u,
          `${family} ${face.get('font-weight')} must declare ${descriptor}`,
        );
      }
    }
  }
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

function resolveColourVariables(value, tokens, resolving = []) {
  return value.replaceAll(/var\((--[\w-]+)\)/gu, (reference, name) => {
    if (!tokens.has(name)) return reference;
    assert.ok(!resolving.includes(name), `cyclic token ${name}`);
    const target = tokens.get(name);
    if (!/^(?:#|rgba?\(|color-mix\(|var\()/u.test(target)) return reference;
    return resolveColourVariables(target, tokens, [...resolving, name]);
  });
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
  const [source, entries] = await Promise.all([
    readFile(tokenPath, 'utf8'),
    paletteTokens(),
  ]);
  const palette = new Set(
    Object.values(entries).map((hex) => hex.toLowerCase()),
  );
  const hex = ([red, green, blue]) =>
    `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  const root = blockOf(source, rootPattern);
  const assertNoNewHue = (checkedBlocks) => {
    let checked = 0;
    for (const block of checkedBlocks) {
      for (const [name, value] of block) {
        for (const colour of colourLiterals(
          resolveColourVariables(value, root),
        )) {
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
  const checked = assertNoNewHue([root]);
  assert.throws(
    () =>
      assertNoNewHue([
        new Map([
          [
            '--panel-ground',
            'linear-gradient(to bottom, #f00, var(--ink-900))',
          ],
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
  assert.deepEqual(colourLiterals(root.get('--banner-tone-dark')), [
    [243, 238, 231, 0.13],
  ]);
});

function toHex([red, green, blue]) {
  return `#${[red, green, blue].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

function composite(colour, background) {
  return colour
    .slice(0, 3)
    .map(
      (channel, index) =>
        channel * colour[3] + background[index] * (1 - colour[3]),
    );
}

function resolvedColour(root, name) {
  const value = root.get(name);
  assert.ok(value, name);
  const resolved = resolveColourVariables(value, root);
  const mix =
    /^color-mix\(in srgb, (#[\da-f]{6}) (\d+)%?, transparent\)$/iu.exec(
      resolved,
    );
  if (mix) {
    const [colour] = colourLiterals(mix[1]);
    return [...colour.slice(0, 3), Number(mix[2]) / 100];
  }
  const [colour] = colourLiterals(resolved);
  assert.ok(colour, name);
  return colour;
}

function opaqueToken(root, colour) {
  const hex = toHex(colour);
  const match = [...root].find(([, value]) => value.toLowerCase() === hex);
  assert.ok(match, `no palette token for ${hex}`);
  return match[0];
}

function checkPair(root, foreground, background, ground, minimum) {
  const text = resolvedColour(root, foreground);
  const fill = resolvedColour(root, background);
  const surface =
    fill[3] === 1 ? fill : composite(fill, resolvedColour(root, ground));
  if (minimum === 4.5) {
    assert.ok(
      isAllowedPair(
        opaqueToken(root, text),
        fill[3] === 1 ? opaqueToken(root, fill) : ground,
      ),
      `${foreground} on ${background} over ${ground} is outside the allowed pairs`,
    );
  }
  const ratio = contrastRatio(toHex(composite(text, surface)), toHex(surface));
  assert.ok(
    ratio >= minimum,
    `${foreground} on ${background}: ${ratio.toFixed(2)}`,
  );
}

test('every text pairing on the component sheet clears its WCAG threshold', async () => {
  const root = blockOf(await readFile(tokenPath, 'utf8'), rootPattern);
  const pairs = [
    ['--bone-50', '--crimson-600', null, 4.5],
    ['--bone-50', '--ink-800', null, 4.5],
    ['--bone-50', '--ink-900', null, 4.5],
    ['--ash-300', '--ink-800', null, 4.5],
    ['--ash-500', '--ink-800', null, 4.5],
    ['--ash-300', '--ink-900', null, 4.5],
    ['--ash-500', '--ink-900', null, 4.5],
    ...['--ink-800', '--ink-900'].flatMap((ground) =>
      ['--bone-50', '--ash-300'].map((foreground) => [
        foreground,
        '--bone-50-alpha-16',
        ground,
        4.5,
      ]),
    ),
    ['--bone-50', '--ink-700', null, 4.5],
    ['--bone-50', '--bone-50-alpha-08', '--ink-900', 4.5],
    ['--bone-50', '--bone-50-alpha-14', '--ink-900', 4.5],
    ['--ash-500', '--ink-800', null, 3],
    ['--rose-400', '--ink-800', null, 3],
    ['--crimson-rose-400', '--ink-900', null, 3],
    ['--crimson-rose-400', '--ink-800', null, 3],
    ...['--ink-900', '--ink-800'].flatMap((ground) => [
      ['--bone-50', '--bone-50-alpha-06', ground, 4.5],
      ['--ash-300', '--bone-50-alpha-06', ground, 4.5],
      ['--bone-50', '--bone-50-alpha-10', ground, 4.5],
    ]),
    ['--teal-400', '--ink-800', null, 3],
    ['--teal-400', '--ink-900', null, 3],
    ['--teal-400', '--teal-400-alpha-28', '--ink-800', 3],
    ['--bone-50', '--teal-400-alpha-28', '--ink-800', 4.5],
    ['--bone-50', '--rose-400-alpha-24', '--ink-800', 3],
    ['--rose-400', '--ink-800', null, 3],
  ];
  for (const args of pairs) checkPair(root, ...args);
  for (const ground of ['--ink-900', '--ink-800']) {
    checkPair(root, '--bone-50-alpha-74', ground, null, 4.5);
  }
  assert.equal(root.get('--bone-50').toLowerCase(), '#f3eee7');
  assert.ok(
    !pairs.some(([fg, bg]) => fg === '--ash-500' && bg === '--ink-700'),
  );
  assert.ok(!isAllowedPair('--ash-500', '--ink-700'));
  assert.ok(
    contrastRatio(root.get('--ash-500'), root.get('--ink-700')) < 4.5,
    'Ash-500 on Ink-700 would fail as text, hence it is not allowed',
  );
});

const removedColours = new Set(
  `paper surface ink ink-300 line coral coral-lift coral-tint midnight midnight-deep on-midnight
   error warning success field on-coral error-text success-icon well on-midnight-600 on-midnight-line
   wash wash-strong success-tint error-tint on-midnight-border on-midnight-hover on-midnight-active
   on-midnight-disabled on-midnight-disabled-border inset-on-midnight inset-on-midnight-disabled
   banner-white banner-ink`
    .split(/\s+/u)
    .map((name) => `--${name}`),
);

test('src declares every referenced property and uses no removed colours', async () => {
  const declarations = new Set();
  const references = [];
  const legacyHex =
    /#(?:0d0d1f|0f0f1a|101014|171733|2e7d57|55555e|a0a0a8|b7791f|c0392b|e5e5e5|e8654a|f0f0ee|fafafa|fdeee9|ff8a66|ffffff)\b/iu;
  for (const entry of await readdir(sourceDirectory, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const path = `${entry.parentPath}/${entry.name}`;
    const source = (await readFile(path, 'utf8')).replaceAll(
      /\/\*[\s\S]*?\*\//gu,
      '',
    );
    assert.doesNotMatch(source, legacyHex, path);
    for (const [, name] of source.matchAll(/(?<![\w.-])(--[\w-]+)\s*:/gu)) {
      if (name) declarations.add(name);
    }
    for (const [, name] of source.matchAll(
      /\.style\.setProperty\(\s*['"](--[\w-]+)['"]/gu,
    )) {
      declarations.add(name);
    }
    for (const [, name] of source.matchAll(/var\(\s*(--[\w-]+)/gu)) {
      references.push([path, name]);
    }
  }
  for (const name of removedColours) {
    assert.ok(!declarations.has(name), `${name} is a removed declaration`);
  }
  for (const [path, name] of references) {
    assert.ok(!removedColours.has(name), `${path} references removed ${name}`);
    assert.ok(declarations.has(name), `${path} references undeclared ${name}`);
  }
});

// Resolve the colour cascade for the simple selectors used by components.
// Keep ancestor/sibling context, but let an unqualified rule match any state
// of the same subject. BEM modifiers are applied alongside their base class.
function componentColourRules(source) {
  return cssDeclarations(astroStyles(source).join('\n')).flatMap(
    ({ property, value, preludes }) => {
      if (!['color', 'background', 'background-color'].includes(property))
        return [];
      const selectorList = preludes.at(-1);
      if (!selectorList || selectorList.startsWith('@')) return [];
      return selectorList.split(/,(?![^()]*\))/u).map((selector) => {
        selector = selector.trim().replaceAll(/:global\(([^()]*)\)/gu, '$1');
        const subject = /(?:\[[^\]]*\]|:[\w-]+\([^()]*\)|[^\s>+~])+$/u.exec(
          selector,
        )[0];
        const context = selector.slice(0, -subject.length);
        const parts =
          subject.match(
            /\[[^\]]*\]|:{1,2}[\w-]+(?:\([^()]*\))?|[.#]?[\w-]+/gu,
          ) ?? [];
        const pseudo = parts.find((part) => part.startsWith('::'));
        const subjectClass = parts.find((part) => part.startsWith('.'));
        const specificityParts =
          selector
            .replaceAll(/:not\(([^()]*)\)/gu, '$1')
            .match(/\[[^\]]*\]|:{1,2}[\w-]+|[.#]?[\w-]+/gu) ?? [];
        const specificity = [
          specificityParts.filter((part) => part.startsWith('#')).length,
          specificityParts.filter(
            (part) => '.:['.includes(part[0]) && !part.startsWith('::'),
          ).length,
          specificityParts.filter((part) => /^(?:\w|::)/u.test(part)).length,
        ];
        return {
          selector,
          context,
          parts,
          pseudo,
          subjectClass,
          specificity,
          conditions: preludes.slice(0, -1),
          property: property === 'color' ? 'foreground' : 'background',
          value,
        };
      });
    },
  );
}

function rulesByMediaState(rules) {
  const widthQueries = new Map();
  const motionQueries = new Map();
  for (const condition of new Set(rules.flatMap((rule) => rule.conditions))) {
    const media = condition.toLowerCase();
    if (!/^@media\b/u.test(media)) continue;
    const motion =
      /^@media\s*\(\s*prefers-reduced-motion\s*:\s*(reduce|no-preference)\s*\)$/u.exec(
        media,
      );
    if (motion) {
      motionQueries.set(condition, motion[1]);
      continue;
    }
    const query =
      /^@media\s*\(\s*(?:(min-width|max-width|width)\s*:|width\s*(<=|>=|<|>|=))\s*(\d+(?:\.\d+)?)(px|rem|em)\s*\)$/u.exec(
        media,
      );
    assert.ok(query, `Unsupported media query in colour rule: ${condition}`);
    const [, feature, operator, length, unit] = query;
    const breakpoint = Number(length) * (unit === 'px' ? 1 : 16);
    const comparison =
      operator ?? { 'min-width': '>=', 'max-width': '<=', width: '=' }[feature];
    const matches = {
      '<': (width) => width < breakpoint,
      '<=': (width) => width <= breakpoint,
      '>': (width) => width > breakpoint,
      '>=': (width) => width >= breakpoint,
      '=': (width) => width === breakpoint,
    }[comparison];
    widthQueries.set(condition, { breakpoint, matches });
  }
  // Query results are constant between adjacent breakpoints. Check those
  // intervals and the endpoints, where inclusive and strict ranges differ.
  const boundaries = [
    ...new Set([
      0,
      ...[...widthQueries.values()].map(({ breakpoint }) => breakpoint),
    ]),
  ].sort((left, right) => left - right);
  const widths = widthQueries.size
    ? boundaries.flatMap((width, index) => [
        width,
        (width + (boundaries[index + 1] ?? width + 2)) / 2,
      ])
    : [null];
  const motionPreferences = motionQueries.size
    ? ['no-preference', 'reduce']
    : [null];
  // All enclosing media queries must match before an active rule enters
  // the same selector cascade as the unconditional rules.
  return widths.flatMap((width) =>
    motionPreferences.map((motionPreference) => ({
      width,
      motionPreference,
      rules: rules
        .filter((rule) =>
          rule.conditions.every(
            (condition) =>
              (widthQueries.get(condition)?.matches(width) ?? true) &&
              (motionQueries.get(condition) ?? motionPreference) ===
                motionPreference,
          ),
        )
        .map((rule) => ({
          ...rule,
          conditions: rule.conditions.filter(
            (condition) =>
              !widthQueries.has(condition) && !motionQueries.has(condition),
          ),
        })),
    })),
  );
}

// A foreground-only state and a background-only state can coexist (for
// example hover and focus-visible). Test their intersection as well as each
// rule's own state. Different component variants are sampled separately.
function componentStates(rules) {
  const states = [...rules];
  for (const foreground of rules.filter(
    (rule) => rule.property === 'foreground',
  )) {
    for (const background of rules.filter(
      (rule) => rule.property === 'background',
    )) {
      if (
        !foreground.subjectClass ||
        foreground.subjectClass !== background.subjectClass ||
        foreground.context !== background.context ||
        foreground.conditions.join('\n') !== background.conditions.join('\n')
      )
        continue;
      const parts = [...new Set([...foreground.parts, ...background.parts])];
      if (
        parts.length === foreground.parts.length ||
        parts.length === background.parts.length
      )
        continue;
      if (
        parts.some(
          (part) =>
            part.startsWith(':not(') && parts.includes(part.slice(5, -1)),
        )
      )
        continue;
      states.push({
        ...foreground,
        parts,
        selector: `${foreground.selector} with ${background.selector}`,
      });
    }
  }
  return states;
}

function stateColours(rules, state) {
  const parts = new Set(state.parts);
  for (const part of state.parts) {
    if (part.startsWith('.') && part.includes('--'))
      parts.add(part.split('--')[0]);
  }
  const matching = rules.filter(
    (rule) =>
      (!rule.context || rule.context === state.context) &&
      rule.parts.every((part) =>
        part.startsWith(':not(')
          ? !parts.has(part.slice(5, -1))
          : parts.has(part),
      ) &&
      rule.conditions.every((condition) =>
        state.conditions.includes(condition),
      ),
  );
  matching.sort((left, right) => {
    for (const [index, specificity] of left.specificity.entries()) {
      const difference = specificity - right.specificity[index];
      if (difference) return difference;
    }
    return 0;
  });
  const foreground = matching.findLast(
    (rule) => rule.property === 'foreground' && rule.pseudo === state.pseudo,
  )?.value;
  const background = matching.findLast(
    (rule) => rule.property === 'background' && !rule.pseudo,
  )?.value;
  return [foreground, background];
}

test('component colour declarations use allowed text pairs', async () => {
  const root = blockOf(await readFile(tokenPath, 'utf8'), rootPattern);
  const components = new URL('components/', sourceDirectory);
  const token = (value) => /^var\((--[\w-]+)\)$/u.exec(value ?? '')?.[1];
  for (const entry of await readdir(components, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.name.endsWith('.astro')) continue;
    const source = await readFile(`${entry.parentPath}/${entry.name}`, 'utf8');
    for (const { rules, width, motionPreference } of rulesByMediaState(
      componentColourRules(source),
    )) {
      for (const state of componentStates(rules)) {
        const [foreground, background] = stateColours(rules, state);
        const text = token(foreground);
        if (!text) continue;
        const fill = token(background);
        const grounds =
          fill && resolvedColour(root, fill)[3] === 1
            ? [null]
            : ['--ink-900', '--ink-800'];
        for (const ground of grounds) {
          try {
            checkPair(root, text, fill ?? ground, ground, 4.5);
          } catch (cause) {
            const viewport = width === null ? '' : ` at ${width}px`;
            const motion = motionPreference
              ? ` with prefers-reduced-motion: ${motionPreference}`
              : '';
            throw new Error(
              `${entry.name} ${state.selector}${viewport}${motion}: ${cause.message}`,
              {
                cause,
              },
            );
          }
        }
      }
    }
  }
});

test('select, links and landing decorations use their assigned colour roles', async () => {
  const declarationsIn = async (file, selector, property) => {
    const source = await readFile(new URL(file, sourceDirectory), 'utf8');
    return cssDeclarations(astroStyles(source).join('\n')).findLast(
      (declaration) =>
        declaration.preludes.at(-1) === selector &&
        declaration.property === property,
    )?.value;
  };
  const expectations = [
    [
      'components/select.astro',
      '.select',
      'border',
      'thin solid var(--ash-500)',
    ],
    [
      'components/text-link.astro',
      '.text-link',
      'color',
      'var(--crimson-rose-400)',
    ],
    [
      'components/text-link.astro',
      '.text-link--on-midnight',
      'color',
      'var(--crimson-rose-400)',
    ],
    [
      'layouts/document-page.astro',
      '.rules-archived-notice a:focus-visible',
      'outline',
      'var(--focus-width) solid var(--crimson-rose-400)',
    ],
    [
      'pages/index.astro',
      '.landing-hero__note :global(.icon)',
      'color',
      'var(--ash-300)',
    ],
    [
      'components/landing/close-section.astro',
      '.close__note :global(.icon)',
      'color',
      'var(--ash-300)',
    ],
    ...[
      ['one', '--ash-500', 26],
      ['two', '--ink-900', 14],
      ['three', '--ash-500', 12],
      ['four', '--ash-500', 20],
    ].map(([light, token, alpha]) => [
      'pages/index.astro',
      `.landing-hero__light--${light}`,
      'background-image',
      `radial-gradient( closest-side, color-mix(in srgb, var(${token}) ${alpha}%, transparent), transparent )`,
    ]),
  ];
  const actual = await Promise.all(
    expectations.map(async ([file, selector, property]) => [
      `${file} ${selector} ${property}`,
      cssValue((await declarationsIn(file, selector, property)) ?? ''),
    ]),
  );
  const expected = expectations.map(([file, selector, property, value]) => [
    `${file} ${selector} ${property}`,
    cssValue(value),
  ]);
  assert.deepEqual(actual, expected);
  const root = blockOf(await readFile(tokenPath, 'utf8'), rootPattern);
  checkPair(root, '--ash-500', '--ink-800', null, 3);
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
  for (const [name, value] of Object.entries(heroFrameTokens)) {
    assert.equal(cssValue(root.get(name)), cssValue(value), name);
    assertDeclaredOnce(source, name);
  }
});
