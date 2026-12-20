# Velskins logo files

The complete logo kit, built from the approved master in `01-source/`. Use these files; never redraw the logo or retype the wordmark.

The main logo is the **Bone tag with the crimson V and the key ring** (`02-logos/symbol/velskins-symbol-colour`). It is the version that represents the brand, so use it wherever possible. The logo is designed for dark backgrounds. On light backgrounds, use it on an Ink tile (the `colour-light` lockups and the app icon).

## Folders

| Folder | Contents |
|---|---|
| `01-source` | `velskins-charm-master.svg`: the approved master on a 2000-unit artboard. Every other file is generated from it |
| `02-logos` | The main logo versions, each as SVG, PDF and EPS, plus PNG at 512, 1024, 2048 and 4096 px wide |
| `03-web-app` | Favicons, app icons and the link preview image |
| `04-social` | Profile pictures and banners |
| `05-email` | Email headers, dark and light, at 600 and 1200 px wide |
| `06-print` | Embroidery artwork; see `06-print/README.md` for the CMYK print PDF, which hasn't been made yet |
| `07-guide` | Brand guide, construction sheet, wordmark font licence |
| `08-special-use` | One-colour and reversed versions, **for specific cases only**; see `08-special-use/README.md` |

## Which logo to use

| Version | Folder | Use |
|---|---|---|
| Horizontal lockup, `colour-dark` | `02-logos/horizontal` | The default logo, on dark backgrounds |
| Horizontal lockup, `colour-light` | `02-logos/horizontal` | Light backgrounds: the symbol sits on an Ink tile, the wordmark is Ink |
| Stacked lockup | `02-logos/stacked` | Square or narrow placements; `colour-dark` and `colour-light` as above |
| Symbol | `02-logos/symbol` | The main symbol, from 64 px tall upward |
| Small symbol | `02-logos/symbol-small` | 48 to 63 px tall. Flat: tag and V only, no ring, eyelet or shading |
| Micro symbol | `02-logos/symbol-micro` | 16 to 47 px tall. As the small symbol, with a heavier V so it stays readable |
| Wordmark | `02-logos/wordmark` | Only where the symbol is already nearby. `bone` on dark, `ink` on light |
| App icon | `02-logos/app-icon` | The symbol on an Ink tile. `rounded` for most uses; `square` for platforms that round the corners themselves (iOS, Android) |

File names follow `velskins-[version]-[colourway]-[size].[ext]`. `colour-dark` means "for dark backgrounds" and `colour-light` means "for light backgrounds".

## Web and app files (`03-web-app`)

| File | Contents |
|---|---|
| `favicon.svg`, `favicon-16.png`, `favicon-32.png` | Micro symbol on an Ink tile |
| `favicon-48.png` | Small symbol on an Ink tile |
| `favicon-96.png` | Main symbol on an Ink tile |
| `favicon.ico` | 16, 32 and 48 px, each drawn for its size (not scaled copies) |
| `apple-touch-icon-180.png` | Main symbol on full-bleed Ink (iOS rounds the corners) |
| `icon-192.png`, `icon-512.png` | Rounded app icon for the web app manifest |
| `icon-maskable-512.png` | Full-bleed Ink with the symbol inside the maskable safe zone |
| `og-image-1200x630.png` / `.jpg` | Link preview: horizontal lockup on Ink |

## Colours

| Name | HEX | Use |
|---|---|---|
| Vel Crimson | `#9B1B30` | The V; the one-colour crimson versions |
| Bone | `#F3EEE7` | The tag and the ring; the wordmark on dark backgrounds |
| Ink | `#121012` | Dark backgrounds, the app icon tile, the wordmark on light backgrounds |
| Paper | `#F4EFE6` | Light backgrounds (light email header) |

The tag and ring also carry warm grey shading (`#CFC8BC` to `#E5DDD2`) from the approved concept. It is part of the symbol, not a separate brand colour. These values come from `docs/brand/tokens.md`.

## Wordmark

The wordmark is "Velskins" in **Schibsted Grotesk Bold (700)**, tracking −0.025 em, outlined in every file so the font doesn't need to be installed. Schibsted Grotesk is the brand's display font (Brand Guidelines §6.6). It is licensed under the SIL Open Font License 1.1, which allows commercial use, including in logos (`07-guide/font-licence-OFL.txt`).

| | |
|---|---|
| Typeface | Schibsted Grotesk, by Bakken & Bæck for Schibsted |
| Version | 1.100 |
| Download | https://fonts.google.com/specimen/Schibsted+Grotesk |
| Source | https://github.com/schibsted/schibsted-grotesk |
| Changes to the letters | None |

## How the files were made

The approved concept existed only as an image. It was redrawn as clean vector geometry, with the colours set to the exact brand values. Two corrections were then approved: the ring was moved so it passes through the eyelet hole, and the ring was kept as one unbroken oval.

All other files are generated from that master. The layers are flattened into plain filled shapes (no masks or clipping), so the PDF and EPS files are pure vector and open cleanly in Illustrator, Figma and Affinity.

The small and micro symbols were made in this step and approved for sizes below 64 px: the heavier V at 16 to 47 px, and the exact V from 48 px. The wordmark was also set in this step and approved on 2026-12-15.

Not included:

- the CMYK print PDF and final CMYK and Pantone values (see `06-print/README.md`);
- Illustrator `.ai` files (open the PDF or SVG in Illustrator instead).
