# Brand tokens (pre-launch implementation)

Status: authoritative for code. Source: BG §6 ("Crimson Ledger"), through the main platform's [`../sources/main-platform/tokens.md`](../sources/main-platform/tokens.md), which copies BG's values exactly. **If this file and BG ever differ, BG wins.** Implemented in `src/styles/tokens.css` by E3-01 (colours, rarity, radius, spacing, motion) and E3-02 (fonts).

## Colours

The seventeen colour tokens, their roles and "never" rules are exactly those in the main tokens file: `--ink-900` #121012, `--ink-800` #1C191B, `--ink-700` #262225, `--ink-600` #3A3438, `--bone-50` #F3EEE7, `--ash-300` #B8AFA8, `--ash-500` #8E857F, `--crimson-600` #9B1B30, `--crimson-800` #6E1023, `--crimson-rose-400` #F47488, `--teal-400` #2FBFA5, `--teal-700` #0F7A68, `--amber-400` #F2B441, `--rose-400` #F0646E, `--steel-300` #94B0C9, `--paper-50` #F4EFE6, `--paper-ink-600` #5C5452.

**Use rules on this site** (BG §6.1, design spec §2):

- Background Ink-900; cards Ink-800; raised surfaces Ink-700; dividers Ink-600.
- Crimson only for the logo, primary buttons, and the key brand moments the design spec names (the Giveaway 1 card top edge, the closing panel edges).
- Teal only for "verified" or "money arrived" states. Not for estimates, not for "1.8%", not for attribution chips (PL-OQ-12 b).
- Amber for pending states with an icon; Rose for errors with an icon and text.
- Paper-50 only for the editorial comparison band (BG §6.4).

## Rarity

`--rarity-*` as in the main tokens file; shown only as a 3 px card edge plus a Bone text tag; StatTrak and Souvenir as outlined chips (BG §6.5).

## Typography

`--font-display` Schibsted Grotesk 600–800 (H1/H2 `letter-spacing: -0.025em`); `--font-body` IBM Plex Sans 400–600; `--font-mono` IBM Plex Mono 400–500 until OQ-41 is decided. Self-hosted WOFF2, `font-display: swap`, Latin and Latin Extended subsets; `body { font-variant-numeric: tabular-nums; }`.

## Contrast pairs allowed for text

As the main tokens file (BG §6.3). The axe and token tests fail on any other pairing below AA.

## Theme

Dark only (ADR-010). No theme toggle, no storage write.

## What is gone

Every Valstara colour (`#0d0d1f #0f0f1a #101014 #171733 #2e7d57 #55555e #a0a0a8 #b7791f #c0392b #e5e5e5 #e8654a #f0f0ee #fafafa #fdeee9 #ff8a66 #ffffff` as brand values), Instrument Sans and JetBrains Mono as brand fonts, and the light theme. Their variable names go too, with no alias: E3-01 renames every reference to the Valstara colour names (`--paper`, `--coral`, `--midnight` …) and E3-02 every reference to `--font-sans`, and the token test fails on a reference to a custom property that `src/` does not declare. The legacy-brand scan (E10-05) enforces it.
