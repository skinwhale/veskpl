# Change inventory — Valstara pre-launch → Velskins pre-launch

Status: authoritative list of what happens to every part of the copied codebase. Written 2026-12-15 from [`00-valstara-prelaunch-review.md`](00-valstara-prelaunch-review.md). Every row is covered by at least one ticket in [`plan/development-plan.md`](plan/development-plan.md); a ticket cites its rows as `CI-NNN`.

**Classes.** **KEEP** works as is for Velskins (it may still be renamed by the global rename in E1-01). **REBRAND** keeps the behaviour and replaces Valstara name, brand, copy or assets. **CHANGE** the behaviour differs. **REMOVE** Velskins does not use it: code, routes, database objects (by a new migration), copy, tests, config, flags and docs go, with no dead code left. **NEW** required for Velskins and missing.

**Sources.** `[BP §x]`, `[BG §x]`, `[TD §x]` (the founder's documents in [`sources/`](sources/)); `[main: path §x]` (the main platform's documents, snapshot in [`sources/main-platform/`](sources/main-platform/)); `[mock-up NN]` ([`design/mockups/`](design/mockups/)); `[note]` (the founder's note on the mock-up, [`design/design-spec.md`](design/design-spec.md) §1); `[OQ …]` ([`open-questions.md`](open-questions.md)).

---

## 1. Inventory

### 1.1 Identity, sign-up and verification

| ID | Item (copied code) | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-001 | E-mail-first signup island and `POST /api/signup` (`src/islands/SignupForm.astro`, `src/pages/api/signup.ts`, `src/server/subscriber/signup.ts`) | CHANGE | Join = Steam sign-in, then an immediate e-mail prompt with verification | [BP §8.4], [TD §17], [mock-up 03] | E4-01, E4-02, E5-04 |
| CI-002 | E-mail normalisation and uniqueness (`src/server/subscriber/normalise-email.ts`) | KEEP | Applies to the e-mail step; one verified e-mail per member | [BP §8.4] | E4-02 |
| CI-003 | Turnstile server-side on public writes (`src/server/turnstile/*`) | KEEP | On the e-mail step and the partner application | [TD §17] (rate limits, input) | E4-02, E4-06 |
| CI-004 | Double opt-in: tokens stored hashed, inert `/verify` page, `POST /verify` (`src/server/verification/*`, `src/pages/verify.astro`) | REBRAND | Verified e-mail is part of joining | [BP §8.4], [BG §7.4] | E4-02, E7-02 |
| CI-005 | Reminder ladder and unverified expiry | KEEP | Every waiting state has an expiry | [BP §8.4] | E4-02 |
| CI-006 | Resend verification without an enumeration oracle (`/api/resend-verification`) | KEEP | — | [TD §17] | E4-02 |
| CI-007 | Verification-rate monitoring (`src/server/verification-rate/*`) | REBRAND | Rate of Steam sign-ins that complete the e-mail step | [BP §11] (e-mail capture rate) | E4-02, E9-01 |
| CI-008 | Optional marketing opt-in, separate from giveaway entry | KEEP | E-mail is used for marketplace, giveaway, leaderboard and marketing updates; entry never depends on marketing consent | [BP §8.4] | E4-02 |
| CI-009 | Steam OpenID 2.0 sign-in | NEW | Typed verifier: endpoint, return URL, browser-bound state, nonce replay, `check_authentication`, SteamID64 format | [TD §17], [BP §8.4] | E1-04, E4-01 |
| CI-010 | Member session after sign-in | NEW | Random token stored hashed; one HttpOnly, Secure, SameSite=Lax cookie; browser binding at start, rotation at callback, CSRF at sign-out | [TD §17], [mock-up 06] ("Sign in with Steam to track your entries") | E4-01 |
| CI-011 | Steam persona name, avatar and non-limited account check | NEW | Entries need a non-limited Steam account; Velskins' own key, never a user's | [BG §7.4], [main: open-questions OQ-21] | E1-04, E4-03 |
| CI-012 | Age boxes 13+ / 16+ / 18+ behind `waitlist.age_13`, the admission policy, the partner application's and the winner's age boxes and their columns, removed in E2-05 (`0090-remove-age-mechanics.sql`) | REMOVE | PL-OQ-13: no age question (2026-12-20) | [OQ PL-OQ-13] | E2-05 |
| CI-013 | Language field in the signup form | REMOVE | PL-OQ-04: English only (2026-12-20) | [TD §20] | E2-07 |
| CI-014 | Signed `?ref=` hidden field | CHANGE | Carried through the OpenID round trip in signed state; no client-side attribution | [main: specs/referrals-partners-campaigns §2] | E4-05 |
| CI-223 | Thin verification path named after a Valstara ticket (`src/server/e1-11/verify.ts`, its unused copy `src/copy/e1-11.ts`, `test/e1-11*.test.*`) | CHANGE | Folded into `src/server/verification/` or removed; no module named after a ticket | Standards (naming) | E4-02 |
| CI-015 | "Verify the exact URL: velskins.com" and "We will never ask for your Steam API key." on sign-in | NEW | Required phrases | [BG §2.5, §6.8], [main: brand/copy-rules §2] | E3-04, E4-01, E5-02 |

### 1.2 Referrals

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-020 | Referral code generation, `A–Z0–9`, 4–16 (`src/server/referral/*`) | CHANGE | 12 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`; chosen partner codes match `^[A-HJ-NP-Z2-9]{6,16}$`, case-insensitive | [main: specs/referrals-partners-campaigns §1, §2.1] | E4-04 |
| CI-021 | One referral edge per referred person, `referred_by_id` write-once | CHANGE | One attribution per referred SteamID64, first touch, immutable; self-referral by SteamID64 rejected | [TD §15], [main: specs §2] | E4-05 |
| CI-022 | Typed referral code | KEEP | — | [BP §8.4] | E4-05 |
| CI-023 | `/r/{CODE}` link (`src/pages/r/[code].ts`) | KEEP | Server-side, signed | [main: specs §2.2] | E4-05 |
| CI-024 | Edge `attributed` → `confirmed` on verification | CHANGE | Confirmed when the friend completes Steam sign-in **and** verified e-mail | [BP §8.4] | E4-05 |
| CI-025 | Admin void / unvoid of a referral | KEEP | — | [BP §8.4] (anti-abuse) | E8-01 |
| CI-026 | Milestone ladder and tiers | REMOVE | Velskins has no referral tiers. Migration 0080 drops the award table and subscriber tier. | [BP §8.4] | E2-03 |
| CI-027 | Referral coupons, coupon ladder, welcome discounts 10/15/20 %, retained partner entitlements | REMOVE | Velskins pays partners commission on the marketplace. Migration 0080 drops coupons, discount data and retained entitlements. | [BP §5, §8.5] | E2-03 |
| CI-028 | Reward gating until a first store order (ADR-012 invariant) | REMOVE | No rewards to gate; the invariant "nothing counts unverified" stays. The order-based reward gating code is removed. | [BP §8.4] | E2-03 |
| CI-029 | Referral reminder line in the welcome e-mail (`email.referred_welcome_line`) | REMOVE | The welcome reminder and its flag are removed. | — | E2-03 |
| CI-030 | Referral link on `/me` | CHANGE | Signed-in member page | [mock-up 07] | E5-14 |

### 1.3 Launch, early access, countdown

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-035 | Early access, access windows by referral count (`src/server/referral/config.ts`, copy) | REMOVE | One launch. Access windows and their presentation are removed. | [BP §1, §13] | E2-03 |
| CI-036 | Two launch dates in copy (early access Sep 2027, launch Dec 2027) | CHANGE | "Launching July 2027". E2-03 owns the two-date lines in `src/copy/landing.ts`; E4-10 removes any second date left elsewhere. The landing FAQ and closing line read July 2027 from the launch month setting. | [BP §1], [BG §9.2] | E2-03, E4-10 |
| CI-037 | Countdown | NEW | Days/hours/minutes/seconds to `launch.at`; hidden while empty | [BG §4.2], [mock-up 01], [OQ PL-OQ-03] | E4-10, E5-02 |
| CI-038 | `couponLadder.publicLaunchDate` | CHANGE | Becomes `launch.at` in the settings registry. E2-03 deletes it with the coupon ladder, and the launch copy reads `launch.month`; the countdown reads `launch.at` (E4-10). | [BP §1] | E1-05, E2-03, E4-10 |

### 1.4 Leaderboard and campaigns

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-040 | Public leaderboard (`/leaderboard`, `Leaderboard` island, snapshot, `leaderboard.public`) | CHANGE | Per PL-OQ-07 and OQ-19 | [BG §7.4], [note], [mock-up 08] | E4-12, E5-09 |
| CI-041 | Partner leaderboard snapshot and rank | CHANGE | One public leaderboard, the member ranking, which ranks each partner once through its linked verified Steam member. The partner snapshot and rank stay, unpublished, for the partner dashboard and the partner digest | [OQ PL-OQ-07] | E4-12 |
| CI-042 | Giveaway 2 announcement and meter | NEW | Removed 2026-12-29 (PL-OQ-08, amended): the referral competition has no draw, so Giveaway 2 no longer exists | [BP §8.4], [mock-up 07], [note] | E4-12, E5-08 |
| CI-043 | Referral competition prize ladder | NEW | Per PL-OQ-08, OQ-06 | [BP §8.4], [note], [mock-up 08] | E4-12, E5-09 |
| CI-044 | Top-twenty review before awards | KEEP | Applies to Giveaway 1 winners | [BP §8.4] | E4-09 |

### 1.5 Giveaway

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-045 | Entry accrual stamped with rules version and hash (`src/server/giveaway/accrue.ts`) | CHANGE | Entries: 1 for joining; 1 per referred friend who joins and verifies, max 3; cap 10 | [BP §8.4], [BG §4.5, §7.4] | E4-07 |
| CI-046 | Valstara rules content (`src/content/giveaway-rules/VAL-GW-LAUNCH-*.md`, 5 × €300, Hong Kong promoter) | REMOVE | Velskins rules are founder input, published before opening, never changed | [BP §8.4] | E4-09 |
| CI-047 | Entries for sharing on X and joining Discord | NEW | Per PL-OQ-05. The Discord entry was removed 2026-12-29 (PL-OQ-07, amended): joining the Discord earns no entry; the X entry stays | [BP §8.4], [BG §7.4] | E4-08, E4-13 |
| CI-048 | Entry cap of 10 per person | NEW | "max about 10 entries" | [BP §8.4] | E4-07 |
| CI-049 | drand-based reproducible draw (`src/server/giveaway/draw.ts`) | KEEP | Audited draw; never an AI picks | [BG §4.5, §7.4], [OQ PL-OQ-06] | E4-09 |
| CI-050 | Award page and award flow (`src/pages/giveaway/award.astro`) | CHANGE | Winner verified (OQ-03), 37-day hold, announced in Discord | [BP §8.4], [BG §4.5] | E4-09 |
| CI-051 | Store-credit / bundle prize catalogue (`src/content/giveaway-award-catalog.json`) | REMOVE | Prize is a skin | [BP §8.4] | E4-09 |
| CI-052 | `giveaway.open` flag | KEEP | Off until the rules are published | [BP §8.4] | E4-07 |
| CI-053 | Activity check before the draw | NEW | Per OQ-18 | [BP §8.4], [main: OQ-18] | E4-09, E8-03 |

### 1.6 Survey and member area

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-055 | Survey (two questions after verification, `survey.enabled`, `survey_response`, the `subscriber.category_preference` copy of its answer and that column in the admin CSV), removed in E2-06 | REMOVE | No source | — | E2-06 |
| CI-056 | `/me` reached by a signed status link | CHANGE | Reached by Steam sign-in | [TD §17], [mock-up 06, 07] | E5-14 |
| CI-057 | `/api/me/leave`, `/api/me/marketing`, `/api/me/giveaway` | CHANGE | E4-01 returns `401 session_required`. E4-02 and E4-08 connect session-authenticated, CSRF-protected member writes. | [TD §17] | E4-01, E4-02, E4-08, E5-14 |
| CI-058 | `status_link` e-mail | REMOVE | Members sign in with Steam | [TD §17] | E4-01, E7-02 |
| CI-059 | `member.dashboard` flag | KEEP | — | — | E5-14 |

### 1.7 Partner program

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-060 | Partner types `standard`, `student_ambassador`, `creator` | CHANGE | `creator`, `vendor`, `community` (applied); `user` for regular referrers in the export | [BP §8.4, §8.5], [main: specs §1] | E4-06 |
| CI-061 | Student ambassadors: type, university and student e-mail fields, 15 % floor, copy, tests | REMOVE | Retired type converted to `standard` and fields dropped by migration 0081. E2-03 removed the welcome discount floor | [BP §8.4, §8.5] | E2-04 |
| CI-062 | `/partners` information page | CHANGE | 20 % of the seller fee generated by referred users, for life; non-gambling partners only | [BP §8.5], [BG §8], [mock-up 09] | E4-06, E5-15 |
| CI-063 | `/partners/apply` form | CHANGE | Per PL-OQ-17 | [BP §8.4, §8.5], [BG §5.1] | E4-06 |
| CI-064 | Partner admin lifecycle (approve, reject, contract sent/signed, pause, terminate, reactivate, change type, note) | KEEP | Kinds change | [BP §8.4] | E4-06, E8-01 |
| CI-065 | Partner dashboard (`/partners/dashboard`) | CHANGE | Link, code, completed referrals; no discount figures | [BP §8.4] | E4-06, E5-15 |
| CI-066 | Printable flyer with QR code (`/partners/dashboard/flyer`) | REMOVE | Route returns 404. Migration 0081 removes the legacy channel | [BP §8.5], [BG §7] | E2-04 |
| CI-067 | Partner kit downloads (`src/components/partner-kit-downloads.astro`, `src/content/partner-kit.json`) | REMOVE | Kit, message templates and build step removed. The dashboard and welcome email retain the referral link | — | E2-04 |
| CI-068 | Partner digest e-mail (`partners.digest`) | REBRAND | — | [BP §8.4] | E7-05 |
| CI-069 | Partner announcements (`partners.announcements`, `src/content/partner-announcements/`) | REBRAND | — | [BP §8.4] | E7-05 |
| CI-070 | Partner-code blocklist (`config/partner-code-blocklist.json`) | CHANGE | Extended to the main code format | [main: specs §1] | E4-04 |
| CI-071 | Preferred partner code | KEEP | Main code format | [main: specs §2.1] | E4-06 |
| CI-072 | Partner country of residence (`src/content/partner-countries.json`) | REMOVE | The form asks no country (PL-OQ-17, answered 2026-12-20) | [OQ PL-OQ-17] | E4-06 |
| CI-073 | Partner programme seed script (`scripts/seed-partner-programme.ts`) | CHANGE | Velskins kinds and fixtures | — | E4-06 |
| CI-074 | Commission and non-gambling terms copy | NEW | 20 % lifetime, non-gambling screening | [BP §8.5], [BG §8] | E4-06, E5-10 |

### 1.8 E-mails and notifications

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-075 | Resend transactional adapter, webhooks | KEEP | Per PL-OQ-16 | [OQ PL-OQ-16] | E7-01 |
| CI-076 | Brevo broadcast adapter and contact sync | KEEP | Per PL-OQ-16 | [OQ PL-OQ-16] | E7-01 |
| CI-077 | Sender domains `send.valstara.com`, `mail.valstara.com`, sender names | REBRAND | Settings `email.transactionalDomain` (`mail.velskins.com`), `email.broadcastDomain` (`news.velskins.com`), PL-OQ-14 answered 2026-12-20 | [BG §2.5], [OQ PL-OQ-14] | E7-01 |
| CI-078 | E-mail layout and template copy | REBRAND | BG voice and tokens | [BG §4, §6] | E7-01 |
| CI-079 | `verification_test`, `verification_reminder`, `welcome` | REBRAND | Welcome carries the referral link and entry count | [BP §8.4] | E7-02 |
| CI-080 | `milestone_reached` | REMOVE | Migration 0080 marks queued messages failed and preserves send history. | [BP §8.4] | E2-03 |
| CI-081 | Weekly campaign update | CHANGE | Countdown, entries, partner and campaign news; communication increasing toward July | [BP §8.4] | E7-03 |
| CI-082 | Founder note in the weekly update (`email.weekly_note`) | REBRAND | Flag off by default | [BG §3.1] ("Named founders") | E7-03 |
| CI-083 | IMAP seed tests | KEEP | Seed mailboxes are founder setup | — | E7-01 |
| CI-084 | Quotas, suppression re-check at dispatch, unsubscribe | KEEP | — | — | E7-01 |
| CI-085 | Launch announcement e-mail | NEW | Sent at launch to verified members with marketing consent | [BP §8.4] | E7-04 |
| CI-086 | Subslush legacy (announcement, `subslush.com` addresses, ADR-010/028 code) | REMOVE | Subslush is wound down; not a Velskins audience | [BP §1] | E2-08 |
| CI-087 | `giveaway_entry_receipt`, `giveaway_winner` | REBRAND | Giveaway 1 | [BP §8.4] | E4-07, E4-09 |

### 1.9 Fraud and admin

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-090 | Velocity, self-referral and domain flags (`src/server/fraud/*`) | CHANGE | Self-referral by SteamID64; linked IP ranges | [BP §8.4], [TD §16] | E8-02 |
| CI-091 | Allow-domain script | KEEP | — | — | E8-02 |
| CI-092 | Linked accounts by device | NEW | Not built here: no device check on this site (OQ-33, answered 2026-12-27) | [BP §8.4], [main: OQ-33] | E8-02 |
| CI-093 | No `disqualified` without a human actor | KEEP | — | [BP §8.4] | E8-02 |
| CI-094 | Admin auth (credential + TOTP) | KEEP | — | [TD §17] (admin 2FA) | E8-01 |
| CI-095 | Admin routes and CLI (`src/pages/api/admin/**`, `src/server/admin/cli.ts`) | CHANGE | Members by SteamID64; partner kinds; no coupon, price or ledger commands | — | E8-01 |
| CI-096 | Admin CSV export | CHANGE | SteamID64 columns; no store hand-off | — | E8-01 |
| CI-097 | Source report (`report sources`) | KEEP | — | [BP §11] | E9-01 |
| CI-098 | Trust-ledger admin route | REMOVE | E2-02 removes the route and its registration. | — | E2-02 |
| CI-099 | Admin draw route | KEEP | — | [BG §7.4] | E4-09 |

### 1.10 Analytics and exports

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-100 | Umami, cookieless, no personal data in events | REBRAND | — | [BP §11] | E9-01 |
| CI-101 | Event registry (`page_view`, `signup_submitted`, …) | CHANGE | Steam sign-in started/completed, e-mail submitted, verified, referral confirmed, giveaway entered, partner applied, comparison changed | [BP §11] | E9-01 |
| CI-102 | UTM convention and check | KEEP | — | — | E9-01 |
| CI-103 | Valstara attribution export (`attribution.json` + four CSVs, format `valstara-attribution-export`) | REMOVE | Replaced by the JSON Lines contract | [main: specs §2.1] | E2-08 (removal), E6-02 (replacement) |
| CI-104 | Store hand-off export of verified subscribers (Medusa import) | REMOVE | No store import; the main platform imports only partners and attributions | [main: specs §2.1] | E2-08 |
| CI-105 | `partners.jsonl` (`PrelaunchPartnerLine`) and `attributions.jsonl` (`PrelaunchAttributionLine`) | NEW | Exact contract, SteamID64, main code format | [main: specs §2.1], [TD §15] | E6-02 |
| CI-106 | Contract test against the main schemas | NEW | — | [main: specs §2.1] | E6-01 |
| CI-107 | Export freeze and hand-over procedure | NEW | Per PL-OQ-15 | [main: plan P11] | E6-03 |

### 1.11 Trust, legal and content pages

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-110 | `/legit`, `/guarantee`, `/about` and their content, support photo card | REMOVE | Removed in E2-02 with their links, translations and FAQ support card. Legal routes retain their rendering. | [mock-up 12] (no such links) | E2-02 |
| CI-111 | Trust Ledger (`/trust-ledger`, entries, CLI, sitemap, `trust_ledger.page`, privacy reviews config) | REMOVE | Removed in E2-02. The checked-in schema contains no ledger table. | — | E2-02 |
| CI-112 | `/privacy`, `/privacy/storage`, `/terms` with Valstara legal text | CHANGE | Placeholder routes only, no legal text | Brief rule 8, [OQ PL-OQ-14] | E5-16 |
| CI-113 | `/dsr` data-subject export and erasure | CHANGE | Covers SteamID64 and Steam data | [BP §9] (compliance placeholder) | E4-02, E5-16 |
| CI-114 | Giveaway rules pages per version (`/giveaway/rules`, `/giveaway/rules/[rulesVersion]`) | KEEP | Velskins rules content | [BG §4.5] ("published today, never changed") | E4-07, E5-16 |

### 1.12 Price index, languages, SEO

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-115 | `packages/price-index`, `data/price-index`, `reports/`, `docs/price-index-runbook` | REMOVE | Removed in E2-01. No price data, reports or tool are carried into the build. | — | E2-01 |
| CI-116 | Price pages `/prices/**`, `/price-index/**`, price layouts, paused pages, price sitemaps | REMOVE | Removed in E2-01. The site answers 404 for the old routes. | — | E2-01 |
| CI-117 | Hero price cards, provider showcase, provider rail and banner, service marks, market flags, price tabs | REMOVE | Removed in E2-01. The landing page keeps the existing headings used when offers were off. | — | E2-01 |
| CI-118 | `config/{catalogue,markets,price-index,valstara-prices}.json` | REMOVE | Removed in E2-01 with their fixture and build inputs. | — | E2-01 |
| CI-119 | Price-page, price-comparison and landing-offer flags | REMOVE | Removed in E2-01. Boot reports unregistered keys once within a five-second deadline. | — | E2-01 |
| CI-120 | CI checks `price-index-*`, `provider-showcase-check`, `utm` price parts | REMOVE | Removed in E2-01. The edge checks use a kept redirect path and favicon. | — | E2-01 |
| CI-121 | Language layer, header menu, `hreflang`, language sitemaps, `config/languages.json`, six translations, `site.languages` | REMOVE | PL-OQ-04: English only (2026-12-20) | [TD §20] | E2-07 |
| CI-122 | Titles, descriptions, canonical (`src/server/seo.ts`, `src/copy/seo.ts`) | REBRAND | `velskins.com`; "pair the name with CS2 early" | [BG §2.4, §5.3] | E9-02 |
| CI-123 | Sitemaps | CHANGE | Only the remaining routes | — | E9-02 |
| CI-124 | OG social cards | REBRAND | — | [BG §6] | E9-02 |
| CI-125 | `public/llms.txt` | REBRAND | — | [BG §5.3] | E9-02 |
| CI-126 | `robots.txt` | KEEP | — | — | E9-02 |

### 1.13 Design system and front end

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-130 | `src/styles/tokens.css` (Valstara light-first palette) | REBRAND | Crimson Ledger tokens, dark product UI, Paper for editorial | [BG §6.1–6.4], [main: brand/tokens] | E3-01 |
| CI-131 | Fonts Instrument Sans, JetBrains Mono | REBRAND | Schibsted Grotesk, IBM Plex Sans, IBM Plex Mono (OQ-41) | [BG §6.6], [main: OQ-41] | E3-02 |
| CI-132 | Theme toggle island and storage write | REMOVE | Dark only at launch; light product theme later | [BG §6.4] | E2-08 |
| CI-133 | Primitives (button, card, pill, field, input, checkbox, select, accordion, text link, icon) | REBRAND | Crimson primary, Bone secondary, Rose errors with icon, 1.5 px icons | [BG §6.1, §6.7, §6.8] | E3-05 |
| CI-134 | Literal-value and motion CI checks | KEEP | — | [main: brand/tokens] | E3-01 |
| CI-135 | Brand lockup, logo, favicon, touch icon (`src/components/brand-lockup.astro`, `public/favicon.*`, `public/images/brand/*`) | REBRAND | The founder's kit, `docs/brand/velskins-logo/` (PL-OQ-11, 2026-12-20) | [BG §6.9], [note] | E3-03 |
| CI-136 | Valstara landing sections (`src/components/landing/*`: steps, products, seller, guarantee, rewards, close, FAQ) | CHANGE | E2-01 removes Products and Seller. E2-02 removes the Guarantee band, including its heading and cards. The redesign replaces the remaining sections. | [mock-up 01–12] | E2-01, E2-02, E5-01 … E5-13 |
| CI-137 | Header, navigation, footer (`BaseLayout.astro`, `src/copy/layout.ts`) | CHANGE | Mock-up shell | [mock-up 01, 12] | E5-01 |
| CI-138 | Hero with launch line, countdown, CTAs, "What you keep" card | NEW | — | [mock-up 01], [BG §9.2, §6.8] | E5-02 |
| CI-139 | Trust strip | NEW | — | [mock-up 02], [BG §1.4] | E5-03 |
| CI-140 | How joining works | NEW | — | [mock-up 03], [BP §8.4] | E5-04 |
| CI-141 | Built for traders who sell | NEW | — | [mock-up 04], [BG §1.4] | E5-05 |
| CI-142 | Comparison engine (net payout by marketplace and price) | NEW | Dated, sourced, best-case. Implemented with server-side presets and typed-price calculations. | [note], [BP §2.3, §8.6], [BG §7.5] | E4-11 |
| CI-143 | Comparison section (replaces the mock-up's calculator) | NEW | Compact, one competitor at a time | [note], [mock-up 05] | E5-06 |
| CI-144 | Giveaway 1 section | NEW | — | [mock-up 06], [note] | E5-07 |
| CI-145 | Referral program section | NEW | Its Giveaway 2 card was removed on 2026-12-29 (PL-OQ-08, amended) | [mock-up 07], [note] | E5-08 |
| CI-146 | Referral competition section with prize ladder and leaderboard | NEW | — | [mock-up 08], [note] | E5-09 |
| CI-147 | Partner program section | NEW | — | [mock-up 09], [BG §5.1, §8] | E5-10 |
| CI-148 | How trading works at launch | NEW | — | [mock-up 10], [BP §4.2], [BG §6.8] | E5-11 |
| CI-149 | FAQ (`faq-section.astro`) | CHANGE | Velskins questions | [mock-up 11] | E5-12 |
| CI-150 | Closing call to action | CHANGE | — | [mock-up 12] | E5-13 |
| CI-151 | Member, partner, rules, legal-placeholder, error, verify and unsubscribe pages | CHANGE | Restyled to the Velskins shell | [mock-up 01, 12] (shell) | E5-14, E5-15, E5-16 |
| CI-152 | Responsive and accessibility behaviour | CHANGE | BG contrast pairs; focus on Crimson-Rose | [BG §6.3] | E5-01 … E5-16, E10-01 |
| CI-153 | Taste Skill requirement and `scripts/dev/taste-skill.mjs` | REBRAND | Kept and renamed: every UI ticket uses the skill, with the design spec, mock-up and BG winning over it | Founder decision 2026-12-15 | E1-06; every UI ticket |

### 1.14 Configuration, flags and settings

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-160 | Validated environment (`src/server/config.ts`), names `VALSTARA_*` | REBRAND | `VELSKINS_*` | — | E1-01 |
| CI-161 | Campaign configuration files and constants | CHANGE | The Velskins settings registry | [`config/settings-registry.md`](config/settings-registry.md) | E1-05 |
| CI-162 | Flag registry (17 flags) | CHANGE | Remove price, offer, language, trust-ledger, survey, age and welcome-line flags; add `comparison.enabled`. E2-03 removes the welcome-line flag. | [`features/README.md`](features/README.md) | E2-01, E2-02, E2-03, E2-05, E2-06, E2-07, E4-11 |
| CI-163 | `config/utm-convention.json` | KEEP | — | — | E9-01 |
| CI-164 | `.env.example` | NEW | Placeholders only | Brief rule 7 | E1-01 |
| CI-165 | `infra/ENV.md` | REBRAND | — | — | E1-01 |

### 1.15 Data model

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-170 | `subscriber` | CHANGE | `steam_id64` unique, persona, limited flag, e-mail nullable until the e-mail step | [BP §8.4], [TD §17] | E4-02, E4-03 |
| CI-171 | `verification_token` | KEEP | — | — | E4-02 |
| CI-172 | `referral_code` | CHANGE | Main format | [main: specs §1] | E4-04 |
| CI-173 | `referral_edge` | CHANGE | Referred SteamID64 unique | [TD §15] | E4-05 |
| CI-174 | `milestone_award`, `referral_coupon`, `retained_partner_entitlement` | REMOVE | Migration 0080 drops all three tables. | [BP §8.4] | E2-03 |
| CI-175 | `partner`, `partner_form_intake` | CHANGE | Kinds, Steam link, fields per PL-OQ-17 | [main: specs §1] | E2-04, E4-06 |
| CI-176 | `partner_leaderboard_snapshot`, `partner_leaderboard_rank`, `leaderboard_snapshot`, `leaderboard_served_snapshot` | CHANGE | One public leaderboard: `leaderboard_snapshot` holds the member ranking, which ranks partners through their linked members, and stores the Steam name beside the handle. The partner tables stay for the dashboard and the digest | [OQ PL-OQ-07] | E4-12 |
| CI-177 | `survey_response`, dropped by `0082-remove-survey.sql` with its first-answer trigger and function | REMOVE | — | — | E2-06 |
| CI-178 | `giveaway_entry`, `giveaway_draw`, `giveaway_award`, `top_twenty_review*` | CHANGE | Entry kinds per BP | [BP §8.4] | E4-07, E4-08, E4-09 |
| CI-179 | `fraud_flag`, `domain_allow` | KEEP | — | — | E8-02 |
| CI-180 | `email_send`, seed tests, quota alerts, `brevo_contact_sync`, `suppression`, `weekly_campaign_run`, partner digest tables | KEEP | — | — | E7-01 |
| CI-181 | `campaign_flag`, `audit_log`, `rate_limit_bucket`, `purge_job_run`, `maintenance_heartbeat`, `migration_ledger` | KEEP | — | — | E1-02 |
| CI-182 | `member_session` and `openid_nonce` | NEW | Hashed tokens; nonce replay store in PostgreSQL | [TD §17] | E4-01 |
| CI-183 | DSR structures (`dsr_erasure`, `erasure_ledger`, `giveaway_draw_void`) | KEEP | Include Steam data | — | E4-02 |
| CI-184 | Retention rules | CHANGE | Steam data and sessions added | — | E4-01, E4-02 |

### 1.16 Jobs, integrations, infrastructure

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-190 | Sweeps: reminders, expiry, purge, verification-rate | KEEP | — | — | E4-02 |
| CI-191 | Weekly campaign job, partner digest schedule, Brevo sync | KEEP | — | — | E7-03 |
| CI-192 | Leaderboard snapshot job | CHANGE | Per PL-OQ-07 | — | E4-12 |
| CI-193 | Cloudflare (proxy, Turnstile), drand, Umami | KEEP | Configuration renamed | — | E1-01 |
| CI-194 | Steam OpenID endpoint and Steam Web API with Velskins' publisher key | NEW | Through a provider interface | [TD §4, §17], [main: OQ-21] | E4-01, E4-03 |
| CI-195 | X and Discord verification | NEW | Per PL-OQ-05. The Discord part (the bot's codes and the winner's membership check) was removed 2026-12-29 (PL-OQ-07, amended); the X check stays | [BG §7.4] | E4-08, E4-13 |
| CI-196 | Trustpilot link | CHANGE | No score pre-launch; link hidden until set | [main: OQ-47] | E5-01 |
| CI-197 | Compose project `valstara-prelaunch`, ports, database `valstara_waitlist`, users, image `valstara-postgres-pgbackrest` | REBRAND | Own names and ports so it never collides with another local stack | — | E1-01 |
| CI-198 | GitHub Actions workflows, GHCR image name | REBRAND | — | — | E1-03 |
| CI-199 | systemd units `valstara-*`, backups (pgBackRest, R2), firewall, OOM watch, deploy and rollback scripts | REBRAND | Structure kept; hosting is out of scope | Brief rule 8 | E1-03 |
| CI-200 | Runbook and cutover | CHANGE | Per PL-OQ-14, PL-OQ-15 | — | E10-06, E10-07 |
| CI-201 | Load and chaos scripts | REBRAND | — | — | E10-04 |
| CI-224 | Comments citing Valstara tickets, Valstara ADR numbers and Valstara founder decisions (217 files in `src`, `scripts`, `test`, `infra`; for example `src/server/release-header.ts`) | REBRAND | A Valstara `ADR-0NN` means something else here: each ticket rewrites the citations in files it touches; E10-05 rewrites the rest and scans for them | DoD 10 | E10-05 |

### 1.17 Assets

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-205 | `public/images/brand/*`, favicons, touch icon | REBRAND | The founder's kit, `docs/brand/velskins-logo/` (PL-OQ-11, 2026-12-20) | [BG §6.9] | E3-03 |
| CI-206 | `public/images/providers/*`, `public/images/flags/*` | REMOVE | Removed in E2-01. The language button shows its code below 80rem. | — | E2-01 |
| CI-207 | `public/fonts/*` | REBRAND | — | [BG §6.6] | E3-02 |
| CI-208 | Item renders (hero, Giveaway 1, competition prizes) | NEW | Self-hosted, founder-supplied | [BG §6.7], [OQ PL-OQ-19] | E5-02, E5-07, E5-08, E5-09 |

### 1.18 Tests and checks

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-210 | Tests of removed features | REMOVE | Removed in the same ticket as their feature. E2-01 keeps shared assertions and records its test changes. | DoD | E2-01 … E2-08 |
| CI-211 | Tests that read Valstara documents | CHANGE | Point at the Velskins documents or move with their feature | — | E1-02 |
| CI-212 | Fixtures and helpers with Valstara names, defaults to port 5434 | REBRAND | Own database URL | — | E1-01, E1-02 |
| CI-213 | Security and privacy gates (no cookies, no third-party requests) | CHANGE | Allow the session cookie and the Steam OpenID redirect; still no third-party request from a rendered page | [TD §17], [ADR-002](architecture/adr/002-member-session.md) | E4-01, E10-02 |
| CI-214 | Accessibility suite (axe) | KEEP | BG contrast pairs | [BG §6.3] | E10-01 |
| CI-215 | Claims audit, forbidden-copy scan | CHANGE | BG §4.4 list | [BG §4.4], [main: brand/copy-rules §3] | E3-04, E10-03 |
| CI-216 | Load test | KEEP | — | — | E10-04 |
| CI-217 | Brand scan: no Valstara name, domain, colour or ambassador term | NEW | Zero matches outside an allowlist | Brief step 6 | E10-05 |

### 1.19 Documentation and process

| ID | Item | Class | Velskins rule | Source | Tickets |
|---|---|---|---|---|---|
| CI-220 | `AGENTS.md`, `README.md`, `docs/**` | REBRAND | Replaced by Velskins documentation in this change | Brief step 3.5 | — (done, this change) |
| CI-221 | Agent prompts `docs/engineering/prompts/*` | REBRAND | Rewritten for Velskins, same placeholders and result blocks | Brief step 6 | — (done, this change) |
| CI-222 | `docs/design/final-ui`, `docs/design/redesign-2026-11` canvases | REMOVE | Replaced by the mock-up and design spec | — | — (done, this change) |

---

## 2. Counts

| Class | Rows |
|---|---|
| KEEP | 38 |
| REBRAND | 30 |
| CHANGE | 52 |
| REMOVE | 33 |
| NEW | 33 |
| **Total** | **186** |

## 3. Mock-up screens to tickets

| Screen | File | Tickets |
|---|---|---|
| Full page | `00-landing-full-page.jpg` | E5-01 … E5-16 |
| 01 Header and hero | `01-header-and-hero.jpg` | E5-01, E5-02, E4-10 |
| 02 Trust strip | `02-trust-strip.jpg` | E5-03 |
| 03 How joining works | `03-how-joining-works.jpg` | E5-04, E4-01, E4-02 |
| 04 Built for traders | `04-built-for-traders.jpg` | E5-05 |
| 05 What you keep → comparison | `05-what-you-keep.jpg` | E4-11, E5-06 |
| 06 Giveaway 1 | `06-giveaway-1.jpg` | E5-07, E4-07, E4-08 |
| 07 Referral program and Giveaway 2 | `07-referral-program-and-giveaway-2.jpg` | E5-08, E4-05, E4-12 |
| 08 Referral competition | `08-referral-competition.jpg` | E5-09, E4-12 |
| 09 Partner program | `09-partner-program.jpg` | E5-10, E4-06 |
| 10 How trading works | `10-how-trading-works.jpg` | E5-11 |
| 11 FAQ | `11-faq.jpg` | E5-12 |
| 12 Closing CTA and footer | `12-closing-cta-and-footer.jpg` | E5-13, E5-01 |

## 4. The main-platform import contract against what Valstara collects

The main platform imports two JSON Lines files at launch ([`sources/main-platform/referrals-partners-campaigns.md`](sources/main-platform/referrals-partners-campaigns.md) §2.1, ticket M6-01, prerequisite P11).

| Contract field | What Valstara has | Gap | Handled by |
|---|---|---|---|
| `PrelaunchPartnerLine.externalPartnerId` (1–64) | `partner.id` (UUID, 36 chars) | None | E6-02 |
| `.kind` `creator \| vendor \| community \| user` | `standard \| student_ambassador \| creator`; regular referrers are not partners | Kinds differ; regular referrers missing | E4-06 (kinds), PL-OQ-09 (d), E6-02 |
| `.displayName` (1–64, public) | Applicant's full name and an optional display name | A public name is needed for every exported partner, including `user` | PL-OQ-09 (d), OQ-19 |
| `.steamId64` (optional) | None (e-mail identity) | No SteamID64 at all | E4-01, E4-02; PL-OQ-17 (a) for partners |
| `.referralCode` `^[A-HJ-NP-Z2-9]{6,16}$` | `A–Z0–9`, 4–16 | Format | E4-04, ADR-005 |
| `.approvedAt` (ISO datetime) | Approval timestamp exists | Which statuses are exported | PL-OQ-09 (c) |
| `PrelaunchAttributionLine.referredSteamId64` | Referred person known by e-mail only | Must be SteamID64 | E4-02, E4-05 |
| `.externalPartnerId` | Edge's partner, or a member referrer | Member referrers need a `user` partner row | PL-OQ-09 (d) |
| `.attributedAt` | Edge created (attributed) and confirmed times | Which time | PL-OQ-09 (b) |
| Who is in the file | Only verified, unsuppressed people; voided edges exported with `voided = true` | Contract has no void field; e-mail verification vs Steam-only sign-ins | PL-OQ-09 (a), (e) |
| File format | One JSON document + four CSVs | JSON Lines, two files, `.strict()` objects | E6-02 |
| Idempotency | Byte-identical exports | Kept | E6-02 |
