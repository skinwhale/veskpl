# Brand tokens (pre-launch implementation)

Status: authoritative for code. Source: BG §6 ("Crimson Ledger"), through the main platform's [`../sources/main-platform/tokens.md`](../sources/main-platform/tokens.md), which copies BG's values exactly. **If this file and BG ever differ, BG wins.** Implemented in `src/styles/tokens.css` by E3-01 (colours, rarity, radius, spacing, motion) and E3-02 (fonts).

## Colours

The seventeen colour tokens, their roles and "never" rules are exactly those in the main tokens file: `--ink-900` #121012, `--ink-800` #1C191B, `--ink-700` #262225, `--ink-600` #3A3438, `--bone-50` #F3EEE7, `--ash-300` #B8AFA8, `--ash-500` #8E857F, `--crimson-600` #9B1B30, `--crimson-800` #6E1023, `--crimson-rose-400` #F47488, `--teal-400` #2FBFA5, `--teal-700` #0F7A68, `--amber-400` #F2B441, `--rose-400` #F0646E, `--steel-300` #94B0C9, `--paper-50` #F4EFE6, `--paper-ink-600` #5C5452.

**Use rules on this site** (BG §6.1, design spec §2):

- Background Ink-900; cards Ink-800; raised surfaces Ink-700; dividers Ink-600. Resting input and select borders use Ash-500.
- Links and focus rings on dark surfaces use Crimson-Rose-400. Ambient gradients and decorative check icons use neutral Ink or Ash tokens.
- Crimson only for the logo, primary buttons, and the key brand moments the design spec names (the Giveaway 1 card top edge, the closing panel edges).
- Teal only for "verified" or "money arrived" states. Not for estimates, not for "1.8%", not for attribution chips (PL-OQ-12 b).
- Amber for pending states with an icon; Rose for errors with an icon and text.
- Paper-50 only for the editorial comparison band (BG §6.4).

## Rarity

`--rarity-*` as in the main tokens file; shown only as a 3 px card edge plus a Bone text tag; StatTrak and Souvenir as outlined chips (BG §6.5).

## Primitive dimensions

- `--border-rarity: 3px` sets the width of the card's rarity edge.
- `--stroke-icon: 1.5` sets the unitless line weight in the icon grid.

## Typography

`--font-display` Schibsted Grotesk 600–800 (H1/H2 `letter-spacing: -0.025em`); `--font-body` IBM Plex Sans 400–600; `--font-mono` IBM Plex Mono 400–500 until OQ-41 is decided. Self-hosted WOFF2, `font-display: swap`, Latin and Latin Extended subsets with metric-matched local fallbacks. The layout preloads only Schibsted Grotesk Latin WOFF2; the Schibsted Grotesk face also lists a self-hosted `.woff` after its `.woff2`, because the build-time social-card generator reads only WOFF (E3-02); `body { font-variant-numeric: tabular-nums; }`.

`--tracking-display` sets the global H1 and H2 rule and every scoped H1 and H2 rule, including the hero signup’s success and paused headings.

The centred hero note, field hint, form microline and submit label have boxes that follow their text, so they render at exact size to keep their place when the web font swaps in.

IBM Plex Sans has separate local fallback faces at 400, 500 and 600. Schibsted Grotesk has separate faces at 600 and 700. The regular IBM Plex Sans face comes last because the email token reader takes the last declaration for a family and needs the regular local names for its body stack.

To reproduce the overrides, instantiate the shipped Latin WOFF2 with FontTools 4.69.1 `varLib.instancer.instantiateVariableFont(TTFont(path), {'wght': weight})` at each declared sans fallback weight and at 400 for the single IBM Plex Mono fallback. Use the Liberation 2.1.5 TTFs as the local metric references: `LiberationSans-Regular.ttf` below 600, `LiberationSans-Bold.ttf` from 600, and `LiberationMono-Regular.ttf` for mono. The corresponding Arial and Courier New faces precede the Liberation faces in CSS.

Use the best Unicode cmap to find the glyphs for `A–Z` and `a–z` for sans, or `0–9` for mono. For each font, sum the glyph advance widths from `hmtx` and divide by `head.unitsPerEm`. The ratio of the shipped font's sum to the local font's sum is the size adjustment. Divide the shipped instance's `hhea.ascent`, negated `hhea.descent` and `hhea.lineGap` by its units per em and by the same ratio to obtain the three overrides. Express all four results as percentages rounded to six decimal places.

## Contrast pairs allowed for text

These are the passing pairs in BG §6.3. Each pair must reach 4.5:1 for text.

| Text | Background |
| --- | --- |
| Bone-50 | Ink-900, Ink-800, Ink-700 |
| Ash-300 | Ink-900, Ink-800, Ink-700 |
| Ash-500 | Ink-900, Ink-800 |
| Bone-50 (button labels) | Crimson-600, Crimson-800 |
| Crimson-Rose-400 | Ink-900, Ink-800, Ink-700 |
| Teal-400 | Ink-900, Ink-800 |
| Ink-900 | Teal-400 |
| Amber-400 | Ink-900, Ink-800 |
| Rose-400 | Ink-900, Ink-800 |
| Steel-300 | Ink-900 |
| Ink-900, Crimson-600, Paper-Ink-600, Teal-700 | Paper-50 |

Translucent text and fills use the text token and the opaque surface for the pair lookup. Their rendered composite must also reach 4.5:1.

## Theme

Dark only (ADR-010). No theme toggle, no storage write.

## Motion inherited until its redesign

Design spec §3.4 specifies opacity and transform at 150–250 ms.

| Inherited motion | Consuming files and ownership |
| --- | --- |
| `--duration-enter` (400 ms) and the `[data-enter]` rule, including `--stagger` (60 ms) | `src/styles/motion.css` (no owner yet, for the tech lead), `src/islands/SignupForm.astro` (E4-02), `src/layouts/document-page.astro` and `src/pages/verify.astro` (E5-16), `src/layouts/task-card.astro` (no owner yet, for the tech lead), `src/pages/me.astro` (E5-14) |
| `--duration-spin` (800 ms) | `src/islands/Leaderboard.astro` (E5-09) |
| `[data-reveal]` and its scroll-driven timing | `src/styles/motion.css` (no owner yet, for the tech lead) |
| Smooth scrolling | `src/styles/motion.css` (no owner yet, for the tech lead) |
| Colour and shadow transitions on the resend control | `src/islands/SignupForm.astro` (E4-02) |
| Colour and shadow transitions in the header, language menu and footer | `src/layouts/BaseLayout.astro` (E5-01) |
| Colour, background and underline transitions in document links | `src/layouts/document-page.astro` (E5-16) |
| Colour, border and shadow transitions on task cards | `src/layouts/task-card.astro` (no owner yet, for the tech lead) |
| Colour and shadow transitions on the member page | `src/pages/me.astro` (E5-14) |
| Verification check drawing with `stroke-dashoffset` at 400 ms plus its stagger | `src/pages/verify.astro` (E5-16) |

## Logo, favicon and touch icon

The founder's kit in [`velskins-logo/`](velskins-logo/) (PL-OQ-11) is copied unchanged; the logo is never redrawn and its colours are not tokens. The header and footer lockup (`src/components/brand-lockup.astro`) shows `public/images/brand/velskins-horizontal-colour-dark.svg`, the kit's default on dark backgrounds, at `--space-7` (56 px) tall, so the Velskins capitals stand about 15 px, as tall as those of the 20 px text wordmark it replaced (15 px) (the file keeps clear space round the artwork; in the header the logo's grid row is `--space-6` (48 px), so the descriptor sits in that clear space and both fit the 72 px phone bar; below 48rem, where the phone bar also holds Sign in, Join and the menu button, it is `--space-7` less `--space-0-5` (52 px, capitals about 14 px) with a 44 px row, so the row fits at 360 px; below 22.5rem, where the logo, Sign in, Join and the menu button no longer fit one row at 56 px, it is `--space-5` less `--space-0-5` (36 px) tall), with the site name as hidden text beside it (the image's alt is empty). `public/favicon.svg`, `public/favicon.ico` (16, 32 and 48 px, each drawn for its size) and `public/apple-touch-icon.png` (180 px) come from `03-web-app/`, as do the 16 to 96 px PNG favicons and the manifest icons (192, 512, maskable 512) in `public/images/brand/`. `test/brand-assets.test.mjs` checks every copy against the kit and refuses any SVG with a script or an external reference.

## What is gone

Every Valstara colour (`#0d0d1f #0f0f1a #101014 #171733 #2e7d57 #55555e #a0a0a8 #b7791f #c0392b #e5e5e5 #e8654a #f0f0ee #fafafa #fdeee9 #ff8a66 #ffffff` as brand values), Instrument Sans and JetBrains Mono as brand fonts, and the light theme. Their variable names go too, with no alias: E3-01 renames every reference to the Valstara colour names (`--paper`, `--coral`, `--midnight` …) and E3-02 every reference to `--font-sans`, and the token test fails on a reference to a custom property that `src/` does not declare. The legacy-brand scan (E10-05) enforces it.
