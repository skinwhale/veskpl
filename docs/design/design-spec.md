# Design spec — Velskins pre-launch site

Status: authoritative for the front end (milestone E5). Written 2026-12-15. Sources: the founder's mock-up ([`mockups/`](mockups/)), the founder's note (§1), [BG §4, §6, §7, §9], [BP §8.4–§8.6], the main platform's [`tokens.md`](../sources/main-platform/tokens.md) and [`copy-rules.md`](../sources/main-platform/copy-rules.md). Change-inventory rows CI-130 … CI-153, CI-208.

Where the mock-up and the Brand Guidelines disagree, this spec follows the Brand Guidelines: the founder answered [PL-OQ-12](../open-questions.md#pl-oq-12--mock-up-details-that-conflict-with-the-brand-guidelines) on 2026-12-20. The mock-up is a visual example, never the exact copy, words, colours or placement.

---

## 1. The founder's note on the mock-up (verbatim, 2026-12-15)

> I am attaching a mockup UI/UX design of the Velskins pre-launch campaign. However, please note the word mockup. This is only a mockup to show you the visuals of how it should look. This design isn't the final design, This design doesn't have all the correct details and informations and copywriting and also it's not sure that these sections will be ordered in exactly this way. However, we have tried to get it to look very similar to how we envision it to actually look like. Of course, there's a header, how joining works, and what it is we offer. Then at "what you keep section", we will replace that section instead to have a sort of comparison between us and several other marketplaces in terms of net payouts. So that people can actually compare to other marketplaces and not just see a calculator. But this section shouldn't be like super big. It should more be that we display, for example, our rates to the left side, at a sort of default set price, let's say 100 euros, and then on the right side it displays CS Float as the default option. But then they can swap maybe to another marketplace like Skinport, Buff Market, Skin Baron, etc. So when they swap between different marketplaces to compare us with, it just swaps that section to their details, right? Instead of having all marketplaces list their own ones in a very long section. So we keep it clean, compact, and neat. And that price which the user can set, like for example 100 euros, 300 euros, 500 euros, this one should be possible to change for the user if they want to see maybe how much will change if they sell an item at, let's say, 1,000 euros instead of only 100, because then they are charged less at some marketplaces, such as Skinport only charges 6% instead of 8% if the item is over 1,000 euros. And then below that, we place the giveaway, referral program, and giveaway 2, and pre-launch referral competition. I'm not sure exactly this is how we will display it, but I do think it's a start at least. The only issue there is that it doesn't display that third item as an image. It only displays the giveaway 1 image and the first place prize, Dragon Lore. So I would rather have it instead show of course the giveaway 1 image of the $1,500 item that is very achievable for anyone, since they can just join and get their entries like anyone else, and it's a draw, so it's by chance and they have a chance to win, right? But then for the referral program, giveaway 2, and the pre-launch referral competition, I would want it to display even the giveaway 2 image of some item that I will select, like a CS2 item. But it should also show maybe some image or some type of text or whatever, right, for that there's a prize pool for top 10 placements, not only top 1 and top 2. So first place is the Dragon Lore, second place will be another item at $5,000 in value, and the fourth to 10th place will get on-site balance to win. So I would want this change a bit to be more clear that it's different, sort of like we don't want people to mix up the first giveaway with the referral competition. Like they shouldn't think that just because they join the waitlist they have a chance to win the Dragon Lore. And also, if they are interested in joining and competing in the referral competition, they should also understand that there are more prizes than just the Dragon Lore if they don't come at first place. There's one at second place, one at third place, and then you have cash wins or like on-site balance wins for a couple of $100 for the rest, like 4th to 10th place. And then next to the Dragon Lore, it displays like a sort of leaderboard. I'm not sure if it was intentional to actually have a leaderboard there. But I do want the leaderboard to be shown because this shows new visitors that it's active and something is happening, and maybe they even see one influencer or content creator that they recognize who is on that leaderboard, and they can see that this is actually ongoing. The partner program is good. How trading works at launch is good. FAQ section is good. And the bottom join the waitlist section is also good. The same goes with the footer. I also think that's good. And just one more thing, that logo of Wellskins is just a mock-up, a made-up logo. It's not 100% sure that will be the one we use at launch. However, the colors and such as the logo color or the CTA colors and the background colors and the teal color, etc. Like those are all brand colors that is also available in the brand guidelines. So those one we want to keep.

### 1.1 How this spec applies the note

| Note says | This spec |
|---|---|
| Mock-up is visual only; details, copy and order are not final | Layout, density and colour come from the mock-up. **Every number, name, prize, handle, count and date in the mock-up is placeholder** and is never copied. Copy comes from BG, BP and the copy keys in §9. |
| Replace "What you keep" calculator with a compact comparison | §4.6: Velskins on the left, one competitor on the right, CSFloat by default, switchable; price presets and a free price field. Engine: E4-11. Data: PL-OQ-10. |
| Order: giveaway, referral program, Giveaway 2, competition | §4.7–§4.9 in that order. Giveaway 2 was removed on 2026-12-29 (PL-OQ-08, amended). |
| Show the Giveaway 1 item image and the Giveaway 2 item image | The Giveaway 1 card has an image slot filled from settings; the founder supplies the item (PL-OQ-19). Giveaway 2 was removed on 2026-12-29. |
| Make the top-10 prize pool clear; 2nd place an item, 3rd an item, 4th–10th on-site balance | §4.9 renders the configured prize ladder for all ten places. The ladder is PL-OQ-08, answered 2026-12-20 with the note's form. |
| Do not let visitors confuse Giveaway 1 with the competition | §4.7 and §4.9 have separate headings, separate visual treatment, and the explicit line in §4.9 "Joining the waitlist does not enter you in the competition." |
| Keep the leaderboard next to the first-place prize | §4.9. What it ranks before launch is PL-OQ-07. |
| Logo is a placeholder | The final logo kit is supplied (PL-OQ-11, answered 2026-12-20): `docs/brand/velskins-logo/` and its `README.md`. Until E3-03 puts it in, the shell shows the text wordmark "Velskins" in Schibsted Grotesk. |
| Keep the brand colours | Crimson, Ink, Bone, Teal etc. from BG §6.1 via the tokens (E3-01). Use rules (what teal may mean) are BG §6.1 and PL-OQ-12 (b). |

---

## 2. Principles

1. **No invented numbers.** Every figure on the site comes from (a) the settings registry ([`../config/settings-registry.md`](../config/settings-registry.md)), (b) the comparison data file `config/comparison.json` (dated and sourced), or (c) live data from the database. When the value is not set, the element that would show it is not rendered; the section still renders.
2. **Brand.** Dark product UI on Ink; Paper only for editorial blocks (BG §6.4). Crimson only for the logo, the primary button and key brand moments; teal only for "money arrived / verified"; rose with an icon for errors; amber for pending (BG §6.1). Numbers in the mono font with tabular figures (BG §6.6).
3. **Copy.** British-neutral plain English, sentence case, no exclamation marks, figures not words, no forbidden words (BG §4, [`copy-rules.md`](../sources/main-platform/copy-rules.md)). Fee figures are labelled as targets until OQ-04 is answered. Comparisons carry the date checked and the source (BG §7.5).
4. **No third-party request from a rendered page** (kept from the Valstara privacy gates; CI-213), except Cloudflare Turnstile on protected forms. Fonts, images and item renders are self-hosted. Steam is reached only by the sign-in redirect the user starts.
5. **Islands only where interaction needs them** ([ADR-004](../architecture/adr/004-islands.md)): countdown, comparison, Steam/e-mail join block, copy-link button, FAQ is native `<details>`. Every island renders useful server HTML first and works without JavaScript where §4 says so.
6. **Server state is the truth.** Entry counts, referral link and leaderboard come from the server; the client never computes them.
7. **The Taste Skill raises the craft; this spec sets the design** (founder decision 2026-12-15). Every UI ticket is built with the `design-taste-frontend` skill ([`../engineering/taste-skill.md`](../engineering/taste-skill.md)). Where the skill and this spec, the mock-up as this spec applies it, or the Brand Guidelines differ, this spec and BG win.

---

## 3. Global

### 3.1 Tokens

From [`../sources/main-platform/tokens.md`](../sources/main-platform/tokens.md) (BG §6.1–§6.6); implemented in `src/styles/tokens.css` by E3-01. Contrast pairs allowed for text: Bone-50 on Ink-900/800/700; Ash-300 on Ink-900/800 (secondary text); Ink-900 on Paper-50; Paper-Ink-600 on Paper-50 (secondary); Bone-50 on Crimson-600 (buttons, 4.5:1+). Ash-500 is for disabled and decorative lines only. Focus ring: 2 px Crimson-Rose-400 with 2 px offset (BG §6.3).

### 3.2 Type

Headings Schibsted Grotesk 600/700; body IBM Plex Sans 400/500; numbers IBM Plex Mono with `font-variant-numeric: tabular-nums` (OQ-41 pending; IBM Plex Mono is the default). Self-hosted WOFF2, `font-display: swap`. E3-02.

### 3.3 Layout and breakpoints

Content width 1200 px, 24 px gutters. Breakpoints: `sm` < 768, `md` 768–1023, `lg` ≥ 1024, written in media queries as `48rem` and `64rem`, the registered media-query widths of the literal-value check (`scripts/ci/literal-values.mjs`, which `test/literal-values.test.mjs` pins to `22.5rem`, `48rem`, `64rem` and `80rem` and which refuses `40rem`) *(decided by the tech lead: settled by E3-01's Scope in ("the literal-value check kept") and Files, and the check and its test as E3-01 left them; no source document gives a breakpoint, and E5-01 already builds `md` from 768 px)*. Sections stack to one column below `md`; two-card rows stack below `md`; three-card grids become two columns at `md` and one below `sm`. Section rhythm: 96 px vertical at `lg`, 64 px at `md`, 48 px at `sm`. Minimum target size 44 × 44 px.

### 3.4 Motion

Only opacity and transform, 150–250 ms. No motion on the countdown digits beyond the text change. `prefers-reduced-motion: reduce` turns every transition off. The Valstara motion check (`scripts/ci/motion-check`) is kept (CI-134).

### 3.5 Accessibility

WCAG 2.2 AA. One `<h1>` per page; sections are `<section aria-labelledby>`. Skip link to `#main`. Every icon-only control has an accessible name. Errors are announced (`aria-live="polite"`) and shown in Rose-400 **with** an icon and text (never colour alone). The countdown exposes a static text alternative ("Launching on {date}") and is not a live region. Tables (leaderboard) use `<th scope>`. The axe suite runs on every page (CI-214, E10-01).

### 3.6 Shared states

Every component that shows server data has these states. The component table in §6 lists which apply.

| State | Rule |
|---|---|
| Loading | Server-rendered pages have no loading state. Islands that fetch after load show a skeleton of the final size (no layout shift) for at most 10 s, then the error state. |
| Empty | Text that says what will appear and when, from the copy keys; no zero-padding like "0 / 10" for data that does not exist yet. |
| Error | Rose-400 icon + one sentence + a retry where retrying helps. Never a stack trace or a code. |
| Success | Confirmation in place (BG §4.2: "say what happened, then what happens next"). Teal only when it is a verified state. |
| Not configured | The value's setting is empty: the element is not rendered (§2.1). |

---

## 4. Landing page `/`

Sections in this order. Each subsection gives: mock-up screen, ticket, purpose, content and data source per value, components, states, responsive, copy keys, open questions.

### 4.1 Header and navigation — mock-up 01 (top), ticket E5-01

- **Content:** wordmark (PL-OQ-11) with descriptor "CS2 P2P marketplace"; links: How it works (`#how-joining`), Giveaway (`#giveaway`), Referrals (`#referrals`), Partners (`/partners`), Fees (`#comparison`), FAQ (`#faq`); secondary button "Sign in with Steam" (signed out) or the member's Steam persona and avatar with a link to `/me` (signed in, E4-01/E4-03); primary button "Join the waitlist" (scrolls to the join block); under the buttons the required line "Verify the exact URL: velskins.com" with a lock icon (BG §2.5).
- **Data:** persona and avatar from the member session, added by E4-03 after E5-01; until then the button reads "Signed in".
- **Responsive:** below `lg` the links collapse into a menu button (`aria-expanded`, focus trapped while open, Escape closes). Header is sticky, Ink-900 at 92 % with a 1 px Ink-600 bottom line.
- **Copy keys:** `layout.nav.*`, `layout.header.verifyUrl`, `layout.header.signIn`, `layout.header.join`.
- **Implemented (E5-01, 2026-12-25):** `src/layouts/BaseLayout.astro`, `src/components/brand-lockup.astro` (text wordmark and descriptor until E3-03) and `src/copy/layout.ts` (`navLinks`, `existingNavTargets`, `signInLabel`, `signedInLabel`, `joinLabel`, `verifyUrl`). A link renders only while its target is on `existingNavTargets` (today FAQ and Partners; E5-04, E5-06, E5-07 and E5-08 add theirs). "Signed in" shows only on `/` and `/me`, where the middleware resolves the session; every other page, and every cached body, shows the Sign in form, which `auth.steam` off hides on server-rendered pages. On `/` the header's Steam form carries the same signed `referral_capture` field as the join block. Below `lg` the bar keeps the wordmark, the menu button and Join; the menu is a script-free modal `<dialog>` (popover fallback) with the Sign in control and the URL line at its top. The header ground is solid Ink-900: no token holds Ink-900 at 92 %.

### 4.2 Hero — mock-up 01, ticket E5-02 (countdown E4-10)

- **Content:** eyebrow pills "Launching July 2027" and "Peer-to-peer CS2 marketplace"; `<h1>` "A CS2 marketplace that shows its numbers." (BG §9.2 option A); subline "1.8% to sell. Payout times published. Launching July 2027." (BG §9.2) followed by "Peer-to-peer trading built in Europe for people who sell." — the second sentence is subject to the claims audit E10-03; countdown; primary button "Join the waitlist" and secondary "Sign in with Steam"; the line "Verify the exact URL: velskins.com · We will never ask for your Steam API key." (BG §2.5, §6.8).
- **"What you keep" card** (right column, mock-up 01): a receipt at the example price. Rows: List at · Seller fee (1.8% target) · Net proceeds · Bank withdrawal (0.5% target) · In your bank. Values computed server-side from `comparison.defaultPriceMinor` and `fees.sellerFeeBps` / `fees.withdrawalFeeBps` (bigint minor units, rounding as E4-11 defines). Footnote "Fee figures are targets until confirmed with our payment providers. No buyer fee." Mock-up's €500 is placeholder.
- **Item render:** `hero.imagePath` (PL-OQ-19). Not set → no image; the receipt card stays in the right column on a neutral graphite panel.
- **`payout.figures` (E5-18, P-009):** off (the default), the hero renders without the "What you keep" card and its panel, and the text column keeps its place and width (the first seven of twelve columns from `lg`); no figure that lands in the bank shows. On, the card and its panel render exactly as above. The flag goes on only once the payment provider's confirmation of the 0.5% withdrawal fee is recorded under P-009 (E10-06).
- **Countdown:** days / hours / minutes / seconds to `launch.at` (PL-OQ-03). When the setting is empty, "Launching July 2027" stands alone. At and after `launch.at`, the island shows "Velskins is live" and links it to `site.marketplaceUrl` when configured. The server renders the initial values, labels and the static text alternative "Launching on {date}" in the page language. The island starts updating once per second on its first intersection with the viewport, or immediately in browsers without IntersectionObserver. Without JavaScript the server values stay.
- **Responsive:** one column below `lg`; the receipt card moves under the buttons; the image is hidden below `md`.
- **Copy keys:** `landing.hero.*`, `landing.keepCard.*`, `landing.countdown.{days,hours,minutes,seconds,live,launchingOn}`.
- **Implemented (E5-02, 2026-12-26):** `src/components/landing/hero.astro`, `src/components/landing/keep-card.astro`, `src/pages/index.astro` and `src/copy/landing.ts` (`hero.*`, `keepCard.*`). The launch month comes from `launch.month` and the seller fee in the subline from the engine's `sellerFeeBps`. The copy rules' fee-target footnote sits directly under the approved subline. The hero uses the 1200 px content cap and 24 px gutters from §3.3. The receipt shows the comparison engine's Velskins result at `comparison.defaultPriceMinor` (E4-11), with "No buyer fee." only while `fees.buyerFeeBps` is 0. The countdown island renders only while `launch.at` is set. The item render renders with `alt=""` only while `hero.imagePath` is set (E5-02 founder decision 5), from 768 px. "Sign in with Steam" is a native POST carrying the page's one signed `referral_capture` field, shown only signed out with `auth.steam` on; "Join the waitlist" links to `#join`. The join block stands in `<div id="join">` directly after the hero until E5-04 moves it (founder decision 1). The hero has no entrance and no ambient light (founder decisions 3, 4 and 7). The rhythm's `md` step starts at 768 px, because 640 px is not a registered media-query breakpoint (`scripts/ci/literal-values.mjs`).

### 4.3 Trust strip — mock-up 02, ticket E5-03

Three items with 1.5 px line icons: "We never ask for your Steam API key" · "Verify the exact URL: velskins.com" · "No gambling, ever." (wording per PL-OQ-12 a). Ink-800 band with Ink-600 hairlines. Stacks vertically below `sm`. Copy keys `landing.trust.*`.

- **Implemented (E5-03, 2026-12-27):** `src/components/landing/trust-strip.astro`, `src/pages/index.astro` and `src/copy/landing.ts` (`trust.*`). The first item is copy rules §3's required trust-strip phrase, "We will never ask for your Steam API key."; the third is PL-OQ-12 a's wording, "No gambling, ever. No gambling sponsors, partners or features." The icons are drawn in the component with the `--stroke-icon` (1.5) stroke. The strip is a list without a heading, so it is not a `<section>` (§3.5). While the join block holds its place after the hero (E5-02 founder decision 1), the strip comes after the block; once E5-04 moves the block, it follows the hero directly.

### 4.4 How joining works — mock-up 03, ticket E5-04

`id="how-joining"`. Heading "How joining works", subline about securing launch access and giveaway eligibility.

| Step | Content | Source |
|---|---|---|
| 01 Sign in with Steam | Steam OpenID; "Your skins stay in your inventory." | BP §8.4, TD §17 |
| 02 Verify your e-mail | The e-mail field appears after sign-in (PL-OQ-12 e); signed-out the card shows the Steam button. After the address is sent: "We've sent a confirmation e-mail to {email}", open it and press the button, and check the spam or junk folder if it is not there. The e-mail's button confirms on the site by itself, with a loader and no second button (PL-OQ-12, joining flow) | BP §8.4 |
| 03 Get your giveaway entry and referral link | "Claim your entry to Giveaway 1 and your referral link." | BP §8.4 |

**Join block (island, E4-01/E4-02):** the single interactive element used here, in the closing CTA (§4.13) and on `/me`.

| State | Shows |
|---|---|
| Signed out | "Sign in with Steam" button (a plain form POST that starts OpenID; works without JavaScript) and the required phrases; while `referral.enabled` is on, the collapsed typed referral-code field, prefilled from `?ref=` and posted with the button (CI-022, E4-05) |
| Signed in, no e-mail | E-mail field, optional marketing checkbox (unticked), Turnstile, submit "Send verification e-mail" |
| E-mail sent | "Check your inbox. We sent a link to {masked e-mail}. It expires in {hours} hours." + resend (rate-limited) |
| Verified | "You are on the list." + entry count + referral link with copy button |
| Error (sign-in failed, OpenID invalid, Turnstile failed, rate-limited, e-mail rejected) | One sentence each from `join.error.*`; no detail on why an e-mail is rejected (no enumeration) |
| Steam profile not set up (E4-03 decision 1) | The account has no Steam Community profile yet: set one up on Steam and sign in again. Nothing is created. |
| Steam account limited (E4-03 decision 2) | Steam lists the account as limited (new, or under $5.00 USD spent in the Steam store), with a link to Steam's page on lifting the limit; the member can still join but will not be eligible for giveaways; a mistake can be reported to `contact.email`. Two actions: continue without giveaway eligibility, or cancel the request to join. |

Step numbers: Ink-700 badge with Bone number (PL-OQ-12 h). Copy keys `landing.joining.*`, `join.*`.

- **Implemented (E5-04, 2026-12-27):** `src/components/landing/how-joining.astro` and `src/components/landing/steps.astro`, placed in `src/pages/index.astro` right after the trust strip, which now follows the hero directly (§4.3). The section holds the heading, the subline, three static step cards and then the landing page's main join block inside the unchanged `<div id="join">`, centred at 560 px; no card changes with the visitor's state or holds a form, and the join block alone carries every state, with its masked sent message (founder decision 2026-12-27 item 1). Step 03 renders the table's text with `giveaway.open` and `referral.enabled` both on, "Get your giveaway entry" / "Claim your entry to Giveaway 1." with only `giveaway.open`, "Get your referral link" / "Claim your referral link." with only `referral.enabled`, and is not rendered with both off (item 2). The subline ("Join the waitlist for launch updates and the community draw.", without the draw while `giveaway.open` is off) and step 02's line are founder decision 2026-12-29, P-028 (item 3), in place of the "launch access" subline above. The badge is the Ink-700 tile with a Bone number in IBM Plex Mono. One column below 768 px, two from 768 px, the three cards in one row from 1024 px.

### 4.5 Built for traders who sell — mock-up 04, ticket E5-05

Heading "Built for traders who sell"; subline from the copy layer (the mock-up's subline is placeholder copy). Six cards in a 3 × 2 grid:

| Card | Claim | Source | Chip |
|---|---|---|---|
| 1.8% to sell, 0% to buy | Fee targets, withdrawal at 0.5% target | BP §5, OQ-04 | Neutral outlined "Target" |
| Your skin stays in your inventory | Until sold; item moves directly between Steam accounts | BP §4.2 | — |
| Every trade verified on Steam | Velskins confirms the trade before funds are released | BP §4.2, TD §8 | Teal "Verified" (allowed: verified state) |
| Two independent payout routes | Primary and secondary payout provider; no payout-time claim before launch | BP §6.2 | — |
| Early payouts for identity-verified sellers | "Your early payout limit grows with every sale." Never "instant payouts" | BP §4.7, BG §4.4 | — |
| No API key, no gambling, ever | "We will never ask for your Steam API key." + PL-OQ-12 a wording | BG §6.8, §4.4 | — |

Each card's claim names its source in a comment beside the copy key; the claims audit (E10-04) checks it. "Current payout times published openly" is replaced per PL-OQ-12 f. Copy keys `landing.traders.*`.

- **Implemented (E5-05, 2026-12-27):** `src/components/landing/traders.astro`, `src/pages/index.astro` (after How joining works, before the comparison) and `src/copy/landing.ts` (`traders.*`, each card with a `// Source:` comment beside its key). The fee card's figures come from `fees.sellerFeeBps`, `fees.buyerFeeBps` and `fees.withdrawalFeeBps` and carry the fee-target note; its chip is the neutral pill, outlined Bone on Ink-700 (PL-OQ-12 b). The verified pill on "Every trade verified on Steam" is the section's only teal. The payout-routes card names no provider and uses PL-OQ-12 f's wording. Three columns from `lg`, two from `md`, one below.

### 4.6 Comparison: "What you keep" — mock-up 05 (replaced per the note), tickets E4-11 + E5-06

`id="comparison"`. Paper-50 editorial band as in the mock-up (BG §6.4 allows Paper for editorial). Heading "What you keep", subline "Compare your net payout before you list."

**Layout (compact):** a price control on top, then two panels side by side of equal size.

- **Price control:** preset chips from `comparison.pricePresetsMinor` (default €100, €300, €500, €1,000 per the note) and a numeric field (`inputmode="decimal"`, whole euros, bounds `comparison.minPriceMinor`–`comparison.maxPriceMinor`). Default `comparison.defaultPriceMinor` (€100). A configured preset or default with cents is accepted as euros with a dot and two decimal places. Invalid input shows the error state and keeps the last valid result.
- **Left panel — Velskins:** List price · Seller fee (1.8% target) · Net sale proceeds · Withdrawal fee (0.5% target) · **Lands in your bank** (mono, Bone, larger). Teal is **not** used for this figure (it is an estimate, not money arrived; BG §6.1 rule 4).
- **Right panel — competitor:** a select (`<select>` styled, keyboard-native) of marketplaces from `config/comparison.json`, default `comparison.defaultCompetitor` (`csfloat`). Same rows with that marketplace's fee tier for the chosen price (tiers per price band, e.g. the note's Skinport example), withdrawal or cash-out cost as published, and a line "Fees checked {checkedOn} · Source: {sourceLabel}" linking to the source URL (rel="nofollow noopener", opens on click only — no third-party request on render).
- **Difference line** under both panels: "At €{price}, you keep €{diff} more on Velskins than on {name}." only when the difference is positive; otherwise "At €{price}, {name} pays out €{diff} more." For an exact tie, show “At €{price}, you keep the same on Velskins as on {name}.” (founder decision 2026-12-29, P-025). Never hidden selectively (BG §7.5 honesty).
- **Footnote:** "Best-case figures for each marketplace. Velskins fees are targets until launch. No buyer fee." (BG §7.5).
- **Data:** the E4-11 engine computes all figures server-side in bigint minor units. Presets render inline. A custom price uses the landing GET. Amounts use the engine’s configured currency (EUR by default, OQ-49).
- **`payout.figures` (E5-18, P-009):** off (the default), the section is not rendered at all, and the header, the menu and the footer show no Fees (`#comparison`) link, on `/` and on every other page. The prerendered 404 and 500 pages read no flag and never show it. `comparison.enabled` keeps its meaning: it governs only the competitor panel. On, the section and its links render exactly as described here.
- **States:** flag `comparison.enabled` off or a competitor's `checkedOn` older than `comparison.maxAgeDays` → that competitor is not offered; no competitor left → the right panel is not rendered and the left panel shows Velskins alone. Not configured data is never filled in (PL-OQ-10).
- **Without JavaScript:** a form GET with `?price=&competitor=&shown=` renders the same result server-side. Parameterised GETs render fresh and are never cached. The hidden `shown` field carries the exact displayed price in euros. An invalid price keeps the typed value and the result at a valid `shown`, or uses `comparison.defaultPriceMinor` when `shown` is invalid or absent. Every comparison form (the presets and the price field, with or without JavaScript) also carries the request's `ref` and accepted `utm_*` values as hidden fields, so the page it opens signs the same referral capture (QA finding G3-1-B1; [`../modules/referral.md`](../modules/referral.md)).
- **Responsive:** panels stack below `md` (Velskins first).
- **Keyboard:** focused comparison controls and the fee-source link scroll into view immediately.
- **Copy keys:** `landing.comparison.*`.

### 4.7 Giveaway 1 — mock-up 06, tickets E5-07, E4-14, data E4-07/E4-08/E4-09

`id="giveaway"`. Heading "Giveaway 1: pre-launch draw". Subline from settings: "{prize value} skin, funded by Velskins, drawn {drawWhen}. Audited draw, rules published in advance." — value `campaign.giveaway1.prizeValueMinor` (BP §8.4 "about $1,500"; currency OQ-15), draw timing `campaign.giveaway1.drawAt` (BP: a few weeks after launch; exact date PL-OQ-06). Unset parts are dropped from the sentence.

- **Prize card (left):** item name `campaign.giveaway1.prizeName`, image `campaign.giveaway1.imagePath` (PL-OQ-19), rarity as a 3 px card edge with a Bone text tag, StatTrak/Souvenir as outlined chips (BG §6.5; PL-OQ-12 c), approximate value in mono. Crimson top border as the key brand moment (PL-OQ-12 h). Not set → a neutral card "Prize to be announced with the rules." Until the founder reveals the item, the card shows a Karambit silhouette (the knife's shape, skin hidden) and the value, with no item name, rarity or chips (PL-OQ-06 a, answered 2026-12-20).
- **Entries card (right):** "Your entries: {n} / {cap}" (cap from `campaign.giveaway1.entries.cap`, BP §8.4 "about 10"). Checklist rows with their entry value from settings: Enter the giveaway from an open country +1 (E4-14, stand-in P-056; was "Join the waitlist (Steam sign-in + verified e-mail)") · Refer a friend who joins and verifies, +1 each, max 3 · Share on X +1 (the X row only when `giveaway.social_entries` is on; it opens its dialog, PL-OQ-05, E4-08). Three ways to earn entries: joining the Discord earns none (PL-OQ-06, amended 2026-12-29; E4-13). Ticked rows from the server.
- **Not eligible:** a member whose Steam account is limited sees "Not eligible for giveaways", every row greyed out and not clickable, and a link to the re-check on `/me` (PL-OQ-12, answered 2026-12-20).
- **Signed out:** the checklist without ticks and "Sign in with Steam to track your entries."
- **Not entered yet (E4-14, stand-in P-056):** while `giveaway.open` is on, a verified member whose account is not limited and who has given no country sees, in the confirm-e-mail line's place, "Enter the giveaway on your page to start collecting entries." On the landing page it links to `/me` only while `/me` shows the step (`member.dashboard` on). On `/me` the card shows the step in its place: the line "Giveaway 1 is open to residents of some countries. Choose the country you live in to enter.", one select labelled "Country of residence" listing every country by its English name (`Intl.DisplayNames`), the button "Enter the giveaway" and the link "Read the rules" → `/giveaway/rules`. After an answer from a country that is not open, `/me` shows "Giveaway 1 is not open in your country. You stay on the waitlist and keep your referrals." The answer to each submission is a notice at the top of `/me` (`giveawayEntryStepCopy.results.*`). Nothing of this shows while `giveaway.visible` is off.
- **Footer line:** "Eligible: verified members with a non-limited Steam account who enter from an open country. Audited draw." (E4-14, stand-in P-056; was "Eligible Steam accounts only (non-limited, verified e-mail). Audited draw.") + link "Read the rules" → `/giveaway/rules`. No age line here (PL-OQ-13). The join form's giveaway line says "By entering, you confirm you are 13 or older." (founder, 2026-12-29).
- **Hidden (founder, 2026-12-29):** while `giveaway.visible` is off (the default), this section, its menu and footer links and the FAQ's giveaway question are not rendered ([giveaway module](../modules/giveaway.md#hidden-giveaway)).
- **States:** `giveaway.open` off → the card shows "Entries open when the rules are published." and no checklist; rules published → as above; draw done → winner announcement (masked name per OQ-19) and draw proof link (E4-09).
- **Visual distinction from §4.9:** Giveaway 1 is a draw among eligible entries (BG §4.5 wording: prize, draw, entry, randomly selected, audited draw), a single prize card and the entries checklist; no ranks, no leaderboard.
- **Copy keys:** `landing.giveaway1.*`; in code `giveaway1Copy.*` and, for the step, `giveawayEntryStepCopy.*` (`src/copy/giveaway.ts`).

### 4.8 Referral program — mock-up 07, ticket E5-08, data E4-05/E4-12

`id="referrals"`. Heading "Referral program", subline "Referrals made now stay attributed after launch." (PL-OQ-12 d, OQ-17).

- **Your personal referral link (the one card):** signed out → disabled field "Sign in with Steam to get your link" and the Steam button; signed in, not verified → "Verify your e-mail to get your link"; verified → link `https://{site.canonicalHost}/r/{code}`, code, copy button (island, falls back to a selectable field), count of completed referrals. Chip "Attributed after launch" neutral outline (PL-OQ-12 b). No commission wording for regular users: only approved partners earn commission (OQ-14, answered 2026-12-27).
- **No draw card (founder, 2026-12-29):** the right card, "The referral draw", was removed with Giveaway 2: every place of the competition is ranked (PL-OQ-08, amended).
- **Copy keys:** `landing.referrals.*`.
- **Implemented (E5-08, 2026-12-28):** `src/components/landing/referrals.astro`, placed in `src/pages/index.astro` after the giveaway section, with `src/copy/landing.ts` (`referrals.*`, `copyLink.*`) and the `referrals` navigation target in `src/copy/layout.ts`. The verified card's link is `referralLandingUrl(code)`, `https://{site.canonicalHost}/?ref={code}`, the same link as the join block and `/me`, per E4-05 founder decision 4; it is not `/r/{code}`, which resolves only live partner codes (E5-08 founder decision 2026-12-28 item 1). The heading and the subline always render; the referral-link card renders only while `referral.enabled` is on, with no notice in its place while it is off (item 2). The signed-out state's Steam button is a native POST carrying the page's one signed `referral_capture` field, shown with `auth.steam` on; every signed-in state that is not verified shows the "Verify your e-mail" field. The `CopyLink` island (`src/islands/CopyLink.astro`, `src/islands/copy-link.ts`) wraps the read-only, labelled field on the card, in the join block's Verified state and on `/me`, and renders only where that field does. Without JavaScript the field alone shows; with it, a "Copy link" button, "Link copied." announced for `--copy-confirm-hold`, or on failure the link selected and "Select and copy the link instead."

### 4.9 Referral competition — mock-up 08, ticket E5-09, data E4-12

`id="competition"`. Heading "Referral competition" (PL-OQ-07, answered 2026-12-20). Subline from settings: "Top {topN} referrers share {pool} in prizes." (`campaign.competition.topN` 10; `campaign.competition.poolMinor` $19,600, PL-OQ-08; USD, OQ-15). Directly under it, always shown: **"A referral competition is planned for launch. The rules and dates will be published before it starts. All places are ranked by net fee revenue: the more your referred users generate, the higher you finish. If two people are level, whoever got there first finishes higher. It starts at launch and ends {durationMonths} months later, for all places. Joining the waitlist does not enter you in the competition. One prize per person."** (PL-OQ-08, amended 2026-12-29; `campaign.competition.durationMonths` = 3.)

- **Prize ladder (left):** first place card large with image (`campaign.competition.prizes[0]`: the AWP | Dragon Lore (FN), about $10,000, PL-OQ-08); below it, smaller cards for 2nd and 3rd (items of about $5,000 and $2,500) with image and value; then one row "4th–10th: $300 on-site balance each" with the line "On-site balance buys items. It cannot be withdrawn." The ladder renders exactly `campaign.competition.prizes`; empty → "Prizes are announced with the rules."
- **Leaderboard (right, next to the first-place prize):** table of the top `leaderboard.publicRows` rows: Rank · Name (the Steam profile name, OQ-19, answered 2026-12-27) · completed referrals (PL-OQ-07 option 1). "Net fee generated" and "Current prize" columns are not shown before launch (no data exists). Snapshot time "Updated {time}". Empty → "The leaderboard fills as referrals are confirmed." Error → "The leaderboard is unavailable right now." (cached snapshot served when possible).
- **Footer line:** "{holdDays}-day hold on prizes. Winners must pass identity verification." (`campaign.competition.prizeHoldDays` = 37, BP §8.4; OQ-03).
- **Responsive:** ladder above the table below `lg`; the table scrolls horizontally inside its card below `sm` with the Rank and Name columns visible.
- **Copy keys:** `landing.competition.*`, `leaderboard.*`.
- **Implemented (E5-09, 2026-12-28):** `src/components/landing/competition.astro`, placed in `src/pages/index.astro` after the referral section, with `src/copy/landing.ts` (`competition.*`) and `src/copy/leaderboard.ts` (the column headers, "Updated {time}", and the empty and error wording). The heading, the distinction line, the prize ladder and the footer line always render; the subline renders while `campaign.competition.poolMinor` is set. The ladder renders exactly `campaign.competition.prizes`: the first item as the large card, the other items as smaller cards, each item's value as "About {value}", and each balance place as one row with "On-site balance buys items. It cannot be withdrawn."; without an `imagePath` an item shows the neutral tile with its name (§7), and the cards are built inside the section, not in a shared prize card (E5-09 founder decision 7). The table is the `Leaderboard` island (`velskins-leaderboard`, `src/islands/Leaderboard.astro`): `<th scope>` headers Rank, Name and Completed referrals, the rank and count cells showing only their figure, "Updated {time}" under the rows, a skeleton of one row per public row for at most 10 s before the error state (§3.6), and the cached snapshot kept on a failed poll. While `leaderboard.public` is off the table's column is left out with no notice, the ladder takes the full width and no island ships; with it on, a poll answered with the paused `unavailable` removes only the table's column (founder decision 4). `/leaderboard` shows the same snapshot rows as the landing table, up to `leaderboard.publicRows`, with its intro, side panels and paused card; §5's "Same table as §4.9 with more rows" is not met, because a stored snapshot holds at most 10 rows (E5-09 founder decision 5).

### 4.10 Partner program — mock-up 09, ticket E5-10, data E4-06

Heading "Partner program", subline "For creators, communities and bulk vendors." Two cards:

- **Creator and community partners:** "Earn 20% of the seller fee generated by your referred users, for life. Non-gambling partners only." (`partners.commissionBps` = 2000, BP §8.5; BG §8) → button "Apply as partner" → `/partners/apply?kind=creator`.
- **Bulk vendors:** benefits per BP §8.5; the tool compatibility line names MastersPanel, SkinDeck and CS2Dock as compatible at launch (OQ-24, answered 2026-12-27) → "Apply for vendor access" → `/partners/apply?kind=vendor`.

Copy keys `landing.partners.*`.

### 4.11 How trading works at launch — mock-up 10, ticket E5-11

Numbered list (Ink-700 badges): 1 Buyer pays from on-site balance · 2 Seller is notified and sends the Steam trade offer · 3 Velskins verifies the trade on Steam · 4 7-day Trade Protection · 5 Automatic release. An **illustrative** status bar ("Example: Day 3 of 7 — Pending Trade Protection", amber; "Example: Verified and released", teal) marked as an example; the release wording is OQ-07's answer (2026-12-27): once Steam's 7-day Trade Protection has ended and Steam confirms the trade, Velskins releases the money, with no hour or date promised; the date in the mock-up is placeholder (no date shown). Sources BP §4.2, TD §7–§8, BG §9.9. Copy keys `landing.trading.*`.

### 4.12 FAQ — mock-up 11, ticket E5-12

`id="faq"`. Native `<details>`/`<summary>` (no island). Questions (answers from the sources, each with a source note next to the copy key):

1. How does Velskins verify trades without an API key? (BP §4.2, BG §6.8)
2. What happens during Steam's 7-day Trade Protection? (BP §4.2)
3. What are the exact seller and buyer fees? (BP §5, OQ-04 — "targets")
4. Can I get paid early if I am an identity-verified seller? (BP §4.7)
5. Why is Velskins strictly non-gambling? (BP §1, BG §8)
6. How do the giveaways and the referral competition differ? (BP §8.4; new, from the note's concern)
7. When does Velskins launch? (BP §1)

FAQ structured data (`FAQPage`) generated from the same keys (E9-02). Copy keys `landing.faq.*`.

### 4.13 Closing call to action — mock-up 12, ticket E5-13

Ink-800 panel with a Crimson left and right edge. Heading "Know what you keep. Launching July 2027." (BG tagline + BP §1). The join block (§4.4) in its compact form: signed out = "Join the waitlist with Steam" (no e-mail field before sign-in, PL-OQ-12 e). Line "We will never ask for your Steam API key · No gambling, ever." Copy keys `landing.close.*`.

### 4.14 Footer — mock-up 12, ticket E5-01

Wordmark and the line "Peer-to-peer CS2 skins marketplace. 1.8% to sell, payout times published, no gambling." (fee as target per OQ-04 audit). Link columns: Giveaway rules, Partner program, FAQ, Contact (`contact.email`, hidden until set), Fees (`#comparison`), Terms and Privacy (placeholder routes, E5-16). Social icons only for the handles that are set (`social.x`, `social.discord`, `social.tiktok`, `social.instagram`, `social.youtube`, `social.reddit`; PL-OQ-18); Trustpilot link only when `trustpilot.url` is set, no score (OQ-47). Bottom line "© {year} Velskins · Verify the exact URL: velskins.com", and under it one quiet line naming the company that runs Velskins: "{company.name}, {company.address}" (E5-17, PL-OQ-14), in the same muted text, shown only while `company.name` is set; never the registration number, which belongs on the legal pages (P-011). Copy keys `layout.footer.*`.

**Implemented (E5-01, 2026-12-25):** in `src/layouts/BaseLayout.astro` and `src/copy/layout.ts` (`footerColumns`, `footerFacts`, `feeTargetNote`, `footerLine`, `socialLabels`). The seller fee comes from `fees.sellerFeeBps`, with the copy rules' target footnote and the Steam API key line under it. Fees shows once `#comparison` exists (E5-06). Social icons are self-hosted one-colour marks drawn in the text colour. The link columns sit two to a row below `md` (768 px) and three from `md` (§3.3).

**Implemented (E5-17, 2026-12-29):** the company line is an `<address class="site-footer__company">` under the copyright line in `.site-footer__lines`, built by `companyLine()` in `src/copy/layout.ts` from the `company.*` settings; e-mail uses the same function above its unsubscribe link (`docs/modules/email.md`), and the organisation metadata carries `legalName` and `address` (`src/server/seo.ts`).

---

## 5. Other pages

All use the shell (§4.1, §4.14). Tickets E5-14, E5-15, E5-16.

| Route | Purpose | Content and states | Ticket |
|---|---|---|---|
| `/me` | Member page (session) | Persona, avatar, e-mail status, entries checklist (§4.7) with the "Enter the giveaway" step for a verified member who has not given a country (§4.7, E4-14), referral link (§4.8), marketing opt-in toggle, leave the waitlist (confirm step), DSR links. Signed out → Steam sign-in. | E5-14 (persona and avatar: E4-03) |
| `/auth/steam/start`, `/auth/steam/callback` | OpenID round trip (no page body; errors redirect to `/?join=error-…`) | — | E4-01 |
| `/verify` | E-mail verification (inert GET, POST confirms) | Pending, success, expired, already verified, invalid | E5-16 (copy), E4-02 |
| `/unsubscribe` | One-click unsubscribe | Confirm, done, invalid | E5-16 |
| `/r/{code}` | Referral link | Redirect to `/` with signed state; unknown code → `/` without state | E4-05 |
| `/partners` | Partner program details | §4.10 content in full, terms summary, FAQ for partners | E5-15 |
| `/partners/apply` | Application | Fields per PL-OQ-17; success "We reply within {days} days" (setting) | E5-15, E4-06 |
| `/partners/dashboard` | Partner dashboard | Code, link, completed referrals, status; no discount figures | E5-15 |
| `/giveaway/rules`, `/giveaway/rules/{version}`, `/rules` | Published rules per version; `/rules` redirects to the current rules (BG §4.5 sample copy names velskins.com/rules) | Markdown content, version and hash, published date | E5-16 |
| `/giveaway/draw` | Draw proof | For each published draw only: rules version and hash, entry count, commit time, drand chain, round and beacon, seed, snapshot hash, winning entry IDs and the draw it replaces, and one link to download the draw's anonymous entry list (CSV: entry ID and pseudonym); no subscriber ID or name. Above the draws, the steps to recompute the winners, starting with checking the file's SHA-256 against the snapshot hash. Before any published draw, or with `giveaway.open` off, one line saying no draw has taken place | E4-09, E8-05 |
| `/giveaway/award` | Winner status (status token) | Read-only: the award's state (notified, confirmed, delivered, replaced) or "not available"; no form, nothing collected | E4-09 |
| `/leaderboard` | Full leaderboard | Same table as §4.9 with more rows | E5-09 |
| `/privacy`, `/terms` | **Placeholder routes only** | "This page will be published before the site opens." No legal text (brief rule 8, PL-OQ-14) | E5-16 |
| `/dsr` | Data request | Export and erasure request flow | E5-16 |
| 404, 500 | Errors | One sentence + link home | E5-16 |

**Implemented (E5-15, 2026-12-27):** `/partners` keeps the content file's terms summary (`src/content/partner-programme.json`) and the apply card, then shows the §4.10 subline and two cards through `landingCopy.partners.*` (without the section's heading; card titles are H2) and the "FAQ for partners" (`partnersCopy.faq.*`, founder decision 2026-12-29, P-037) as native `<details>`, with no FAQ structured data; both follow the prose on columns 1–6 from `lg`. `/partners` reads no flag: with `partners.enabled` off it renders in full and its buttons lead to the paused `/partners/apply` (`docs/features/README.md`). The application's success states (`accepted`, `confirmed`) add "We reply within {days} days" from `partners.replyWithinDays` ("day" when 1).

Removed routes (E2): `/prices/**`, `/price-index/**`, `/trust-ledger`, `/legit`, `/guarantee`, `/about`, `/partners/dashboard/flyer`, language-prefixed routes, `/survey`.

---

## 6. Components

The shared interface primitives are implemented in E3-05. The page and island rows describe their consuming designs.

| Component | File (target) | States | Notes |
|---|---|---|---|
| Button (primary, secondary, ghost) | `src/components/button.astro` | default, hover, focus, active, disabled, busy | Primary Crimson-600, hover and active Crimson-800. Secondary Bone outline. ghost Bone-50 label on a translucent Bone-50 fill, no border |
| Chip (neutral, verified, pending, error) | `src/components/pill.astro` | — | Neutral uses Bone, verified uses Teal, pending uses Amber and error uses Rose. Each has an icon and text (BG §6.1). Pending (Amber) appears only in banners, never on item cards (BG §6.5) |
| Card | `src/components/card.astro` | default, rarity edge | Rarity edge 3 px (BG §6.5) |
| Field / input / checkbox / select | `src/components/field.astro` etc. | default, focus, invalid, disabled | Label always visible; error text linked by `aria-describedby` |
| Countdown (island) | `src/islands/Countdown.astro` | running, not configured, live | Server values and a static text alternative. Updates start on first visibility (§4.2). |
| Join block (island) | `src/islands/JoinBlock.astro` | §4.4 table | Replaces `SignupForm` |
| Comparison (island) | `src/islands/Comparison.astro` | default, invalid price, competitor unavailable, not configured | §4.6 |
| Copy-link button (island) | `src/islands/CopyLink.astro` | idle, copied (announced), failed | Falls back to a selectable field |
| Receipt card | `src/components/landing/keep-card.astro` | configured, not configured | §4.2 |
| Prize card | `src/components/landing/prize-card.astro` | configured, not configured | §4.7–§4.9 |
| Entries checklist | `src/components/landing/entries.astro` | signed out, signed in, closed, drawn | §4.7 |
| Leaderboard table (island kept) | `src/islands/Leaderboard.astro` | loading (skeleton), empty, error, filled | §4.9 |
| Step list | `src/components/landing/steps.astro` | — | §4.4, §4.11 |
| FAQ | `src/components/landing/faq-section.astro` | — | §4.12 |
| Header, footer | `src/layouts/BaseLayout.astro` | signed in/out, menu open/closed | §4.1, §4.14; implemented by E5-01 |

---

## 7. Data sources by value

| Value | Source | Empty behaviour |
|---|---|---|
| Launch month "July 2027" | Copy (BP §1, decided) | — |
| Countdown target | `launch.at` | Countdown hidden |
| Seller, buyer, withdrawal fee | `fees.sellerFeeBps` 180, `fees.buyerFeeBps` 0, `fees.withdrawalFeeBps` 50 (targets, OQ-04) | — |
| Example price, presets, bounds | `comparison.defaultPriceMinor` 10000, `comparison.pricePresetsMinor`, `comparison.minPriceMinor`, `comparison.maxPriceMinor` | — |
| Competitor fees, tiers, checked date, source | `config/comparison.json` (PL-OQ-10) | Competitor not offered |
| Giveaway 1 prize, value, image, draw date | `campaign.giveaway1.*` | Element hidden |
| Entry values and cap | `campaign.giveaway1.entries.*` (BP §8.4) | — |
| Member's entries, link, completed referrals | Database (E4-05, E4-07) | Signed-out state |
| Competition pool, top N, prizes, hold days | `campaign.competition.*` | Ladder: "Prizes are announced with the rules." |
| Leaderboard rows | Snapshot table (E4-12) | Empty state |
| Partner commission | `partners.commissionBps` 2000 | — |
| Social handles, contact, Trustpilot | `social.*`, `contact.email`, `trustpilot.url` | Link hidden |
| Item images | `hero.imagePath`, `campaign.*.imagePath`, self-hosted under `public/images/items/` | Neutral tile with the item name (PL-OQ-19); never another item |

---

## 8. Mock-up placeholder data that must never be copied

Every value in these screens is placeholder: the €500 receipt and "€488.55"; the countdown "198 : 14 : 32 : 05"; "Butterfly Knife | Fade (Factory New)" and "~$1,500"; "Your entries: 0 / 10" as a static value; "$1,420.00 / $5,000.00 USD" and "+$3,580.00 until draw"; the leaderboard handles (@Anomaly…, @TradeLink…, @Skins_EU…, @Kev_CS2…, @NeedleTr…), their referral counts, fee figures and prize amounts; "Releases Tue 30 Mar, 14:32 CET"; the logo. Tests in E5 assert that none of these strings appears in the built site (added to the E10-01 scan list).

A figure the comparison engine computes from the configured settings may equal one of these values (at the target fees the €500 preset yields €488.55). It is shown because it is computed, not copied. The ban covers literals in source, copy, content, settings and fixtures.

---

## 9. Copy keys

All user-facing strings live in the copy layer `src/copy/` (kept from Valstara, rewritten by E3-04): `layout.ts` (`layout.*`), `landing.ts` (`landing.*`), `join.ts` (`join.*`), `leaderboard.ts`, `partners.ts`, `giveaway.ts`, `member.ts`, `errors.ts`, `email/*.ts`. Each key that states a fact has a source comment (`// BP §8.4`). The forbidden-word scan (E3-04, E10-04) runs on the whole copy layer and the built HTML.

## 10. Screen-to-ticket map

See [`../change-inventory.md`](../change-inventory.md) §3.
