# Settings registry

Status: authoritative. E1-05 implemented this registry in `config/campaign.json`. The server validates it with Zod at boot, before handling requests. Secrets and per-environment values are **environment variables**, listed in `infra/ENV.md` and `.env.example`, never here.

**Status labels** (as in the main platform's documents): **Decided** — the value is given by a source and is built as written. **Default (configurable)** — a recommended default the founder can change without code. **Open** — no value until the founder answers the open question; while empty, whatever depends on it is not shown.

**Types.** `minor` = money as a string of digits in minor units (cents), parsed into `bigint`; `bps` = integer basis points; `datetime` = RFC 3339 UTC with seconds and a `Z` suffix; `path` = a project-relative file path under `public/images/items/`. Empty scalar settings are JSON `null` and empty lists are `[]`. A prize may omit its optional `valueMinor` and `imagePath` fields.

## Launch and fees

| Key | Type | Value | Status | Source |
|---|---|---|---|---|
| `launch.month` | `YYYY-MM` | `2027-07` | Decided | BP §1, §13 |
| `launch.at` | datetime | empty | Open (PL-OQ-03). The freeze is 24 hours earlier (`getFreezeAt()`, E6-03); empty means no freeze. Set it at least 8 days before launch ([runbook](../ops/export-runbook.md)) | BP §1 |
| `fees.sellerFeeBps` | bps | `180` | Default (configurable); target until OQ-04 | BP §5 |
| `fees.buyerFeeBps` | bps | `0` | Default (configurable) | BP §5 |
| `fees.withdrawalFeeBps` | bps | `50` | Default (configurable); target until OQ-04 | BP §5, §6.2 |
| `site.canonicalHost` | string | `velskins.com` | Decided | BG §2.5 |
| `site.marketplaceUrl` | URL | empty | Open (PL-OQ-15) | — |

## Comparison

| Key | Type | Value | Status | Source |
|---|---|---|---|---|
| `comparison.currency` | ISO 4217 | `EUR` | Default (configurable); OQ-49 | Founder note |
| `comparison.defaultPriceMinor` | minor | `10000` (€100) | Default (configurable) | Founder note |
| `comparison.pricePresetsMinor` | minor[] | `10000, 30000, 50000, 100000` | Default (configurable) | Founder note |
| `comparison.minPriceMinor` | minor | `100` (€1) | Default (configurable) | — |
| `comparison.maxPriceMinor` | minor | `1000000` (€10,000) | Default (configurable) | — |
| `comparison.defaultCompetitor` | marketplace id | `csfloat` | Default (configurable) | Founder note |
| `comparison.maxAgeDays` | integer | `31` | Default (configurable) | BG §7.5, PL-OQ-10 |
| `comparison.rounding` | `{ sellerFee, withdrawalFee, conversionFee }` each `half_up \| floor` | `half_up, floor, floor` | Default (configurable) until main OQ-13 | main OQ-13 |
| Competitor data | file `config/comparison.json` | empty list | Open (PL-OQ-10) | BP §2.3, BG §7.5 |

Boot validates `config/comparison.json` alongside the campaign settings, including when `comparison.enabled` is off. Duplicate JSON properties stop boot. See the [comparison module](../modules/comparison.md#data) for the data schema, inclusive tier validation and payout rules. The settings in this table supply the server-rendered presets, price bounds, rounding modes and staleness window.

## Giveaway 1

| Key | Type | Value | Status | Source |
|---|---|---|---|---|
| `campaign.giveaway1.prizeName` | string | empty | Empty until the founder reveals the item (PL-OQ-06 a, 2026-12-20: a Karambit, shown as a silhouette) | BP §8.4 |
| `campaign.giveaway1.prizeValueMinor` | minor | empty | Founder 2026-12-20: about $1,500 (PL-OQ-06 a, OQ-15) | BP §8.4 |
| `campaign.giveaway1.currency` | ISO 4217 | empty | Decided 2026-12-20: `USD` (OQ-15) | — |
| `campaign.giveaway1.imagePath` | path | empty | Open (PL-OQ-19) | — |
| `campaign.giveaway1.drawAt` | datetime | empty | The founder fills it in later (PL-OQ-06 b, 2026-12-20); BP: a few weeks after launch | BP §8.4 |
| `campaign.giveaway1.entries.join` | integer | `1` | Decided | BP §8.4 |
| `campaign.giveaway1.entries.referralPerFriend` | integer | `1` | Decided | BP §8.4 |
| `campaign.giveaway1.entries.referralMax` | integer | `3` | Decided | BP §8.4 |
| `campaign.giveaway1.entries.xShare` | integer | `1` | Decided (granted at once, PL-OQ-05, 2026-12-20) | BP §8.4 |
| `campaign.giveaway1.entries.cap` | integer | `10` | Default (configurable); BP "max about 10" | BP §8.4, BG §4.5 |
| `campaign.giveaway1.prizeHoldDays` | integer | `37` | Decided | BP §8.4 |
| `campaign.giveaway1.winnerResponseDays` | integer | `7` | The days a drawn winner has before the deadline sweep replaces them by a new draw; the draw takes no snapshot while it is empty (PL-OQ-06 f, E4-09 item 20). Answered by the founder 2026-12-29 (E4-16) | founder note |
| `campaign.giveaway1.openCountries` | list of ISO 3166-1 alpha-2 codes | empty | The countries whose residents may enter Giveaway 1. A member gives the country they live in once, when entering on `/me`; only an answer from a listed country earns entries, counts in the draw and ranks for the top-twenty review. While it is empty, `giveaway.open` cannot be switched on and the refusal is audited (`open_countries_empty`). Adding a country credits its members at the next reconciliation; removing one takes its members out of the draw and the ranking, and their rows stay. Unique, upper-case codes only. Empty until the founder names the countries (FOUNDER-INPUT P-056; E4-14, D-273) | founder decision 2026-12-30 |

## Referral competition

| Key | Type | Value | Status | Source |
|---|---|---|---|---|
| `campaign.competition.topN` | integer | `10` | Decided | BP §8.4 |
| `campaign.competition.poolMinor` | minor | `1960000` | Decided 2026-12-20: $19,600 for the competition; about $21,000 promoted with Giveaway 1 (PL-OQ-08) | BP §8.4 |
| `campaign.competition.currency` | ISO 4217 | `USD` | Decided 2026-12-20 (OQ-15) | — |
| `campaign.competition.durationMonths` | integer | `3` | Decided 2026-12-29 (PL-OQ-08, amended): the competition runs three months from the marketplace launch, for all places | — |
| `campaign.competition.prizes` | list of `{ places, label, valueMinor?, imagePath?, kind: item \| balance }`. `places` is a strict inclusive range `{ from, to }` with positive integer endpoints and `from ≤ to`. Ranges are ascending and do not overlap. | `[{"places":{"from":1,"to":1},"label":"AWP \| Dragon Lore (Factory New)","valueMinor":"1000000","kind":"item"},{"places":{"from":2,"to":2},"label":"M4A4 \| Howl (Factory New)","valueMinor":"500000","kind":"item"},{"places":{"from":3,"to":3},"label":"An item","valueMinor":"250000","kind":"item"},{"places":{"from":4,"to":10},"label":"On-site balance","valueMinor":"30000","kind":"balance"}]` | Decided 2026-12-20 (PL-OQ-08): 1st AWP \| Dragon Lore (FN) about $10,000; 2nd an item about $5,000 and 3rd an item about $2,500; 4th–10th $300 on-site balance each. Every place is ranked by net fee revenue (amended 2026-12-29). 2nd place is the M4A4 \| Howl (Factory New) (founder, 2026-12-29, E4-16); the 3rd label "An item" is a stand-in (P-046, [open questions §6](../open-questions.md#6-placeholders-to-replace-before-go-live)); no image until PL-OQ-19 | BP §8.4, founder note |
| `campaign.competition.prizeHoldDays` | integer | `37` | Decided | BP §8.4 |
| `leaderboard.publicRows` | integer | `10` | Default (configurable), 1 to 10: boot refuses more, because a stored snapshot holds at most 10 rows | BP §8.4 (top 10) |
| `leaderboard.snapshotMinutes` | integer | `15` | Default (configurable) | copied behaviour |

## Partners

| Key | Type | Value | Status | Source |
|---|---|---|---|---|
| `partners.commissionBps` | bps of the seller fee | `2000` | Decided | BP §8.5 |
| `partners.replyWithinDays` | integer | `7` | Default (configurable) | — |
| `partners.signupLinkTtlDays` | integer | `14` | Default (configurable) | PL-OQ-17 |

## Identity and sessions

| Key | Type | Value | Status | Source |
|---|---|---|---|---|
| `session.maxAgeDays` | integer | `30` | Default (configurable) | TD §17 |
| `session.idleDays` | integer | `14` | Default (configurable) | TD §17 |
| `steam.profileRefreshHours` | integer | `24` | Default (configurable). A member's persona, avatar and ban flags are fetched again at sign-in once this long has passed since the last fetch (E4-03 decision 9) | — |
| `steam.recheckCooldownMinutes` | integer | `10` | Default (configurable; decided by the tech lead, E4-03 decision 3). A limited member's re-check on `/me` is refused within this many minutes of the last one; the limit fails closed | — |
| `verification.tokenHours` | integer | `168` (7 days) | Default (configurable) | copied behaviour |

## E-mail, contact, company, social and images

| Key | Type | Value | Status | Source |
|---|---|---|---|---|
| `email.fromName` | string | `Velskins` | Default (configurable) | BG §2.4 |
| `email.transactionalDomain` | host, lowercase | `mail.velskins.com` | Decided 2026-12-20 (PL-OQ-14); set in `config/campaign.json` by E7-01. Empty: no Resend mail is sent, and maintenance raises a P1 alert in production | — |
| `email.broadcastDomain` | host, lowercase | `news.velskins.com` | Decided 2026-12-20 (PL-OQ-14); set in `config/campaign.json` by E7-01. Must differ from `email.transactionalDomain`; boot rejects the two when equal. Empty: no broadcast is sent | — |
| `contact.email` | e-mail | `support@velskins.com` | Founder 2026-12-19 (PL-OQ-18, in part); set in `config/campaign.json` by E4-03 (done) | BG §11.3 |
| `company.name` | string | `3NITY Digital Limited` | Founder 2026-12-29 (PL-OQ-14); set in `config/campaign.json` by E5-17. Shown in the site footer, as the organisation metadata's `legalName` and in every e-mail footer. Empty: the company line and `legalName` are not shown | — |
| `company.address` | string | `28 Yee Wo Street, Causeway Bay, Hong Kong` | Founder 2026-12-29 (PL-OQ-14); set in `config/campaign.json` by E5-17. Shown after the name in the footer and e-mail line, and as the organisation metadata's `address`. Empty: the line shows the name alone and the metadata has no address | — |
| `company.registrationNumber` | string | `79886556` | Founder 2026-12-29 (PL-OQ-14); set in `config/campaign.json` by E5-17. No page or e-mail shows it yet; the legal pages will (P-011) | — |
| `social.x`, `social.discord`, `social.youtube`, `social.tiktok`, `social.instagram`, `social.reddit` | URL | empty | Open (PL-OQ-18) | BG §2.5, §7.1 |
| `trustpilot.url` | URL | empty | Open (OQ-47) | BP §8.8 |
| `hero.imagePath` | path | empty | Open (PL-OQ-19) | — |

## Rules

- A key not listed here is not read. Adding a key adds it here in the same change.
- The file contains public campaign settings only. Keep secrets, personal data and full IP addresses out of it.
- Boot rejects duplicate properties in any JSON object, including keys that decode to the same name after JSON escaping. The diagnostic identifies the setting path without quoting either value.
- Boot rejects any string value matching the four [CI secret-scan formats](../../scripts/ci/security-gates.mjs) (PEM private key header, GitHub token, AWS access key, or `sk_live_` / `sk_test_` key), a Resend `re_` prefix followed by at least 16 ASCII letters, digits or underscores, a Brevo `xkeysib-` or `xsmtpsib-` prefix, a JWT (three base64url segments starting with `eyJ`), any run of at least 32 ASCII letters or digits, or a URL carrying user information. Diagnostics identify the key and the rejection rule and omit raw input values.
- A missing or invalid settings file stops the app at boot. Deployment handles the failure as P1 and keeps the previous release serving. See the [fallback matrix](../architecture/fallbacks.md).
- Changing a value is a configuration change, not a code change, and is recorded in the commit message.
