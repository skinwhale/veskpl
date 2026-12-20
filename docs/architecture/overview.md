# Architecture overview

Status: authoritative. Describes the **target** after the plan; the review ([`../00-valstara-prelaunch-review.md`](../00-valstara-prelaunch-review.md) §3) describes the copied code as it is today.

## 1. Shape

One server-rendered Astro 7 site on the Node adapter (standalone), TypeScript strict, Zod 4, PostgreSQL 17 through raw SQL in `src/server/db` only. Background work (reminders, sweeps, weekly e-mail, leaderboard snapshots, draw worker) runs in the same process on schedulers, as copied. Docker Compose locally and in production behind Caddy and Cloudflare. **No change of stack** from Valstara (inherited decisions, [`adr/README.md`](adr/README.md)).

## 2. What is new for Velskins

| Area | Change | ADR |
|---|---|---|
| Identity | Steam OpenID 2.0 sign-in; SteamID64 is the member key; e-mail verified as a second step | [ADR-001](adr/001-steam-openid-identity.md) |
| Sessions | A member session cookie (HttpOnly, Secure, SameSite=Lax), token stored hashed — replaces Valstara's signed status links | [ADR-002](adr/002-member-session.md) |
| Launch | One launch date; a countdown to the real date only | [ADR-003](adr/003-one-launch-date-countdown.md) |
| Islands | Countdown, JoinBlock, Comparison, CopyLink and Leaderboard (Valstara allowed three) | [ADR-004](adr/004-islands.md) |
| Referral codes | Main-platform format | [ADR-005](adr/005-referral-code-format.md) |
| Partners | Kinds creator, community, vendor (and `user` in the export); no ambassadors, no discounts | [ADR-006](adr/006-partner-kinds.md) |
| Removals | Price index, trust ledger, early access, reward ladder, survey, theme toggle, Subslush legacy, store hand-off and legacy attribution exports | [ADR-007](adr/007-removed-valstara-features.md) |
| Giveaway 1 | BP's entry model | [ADR-008](adr/008-giveaway-1-entries.md) |
| Language | English pages, form responses and e-mail (PL-OQ-04). Localized routes, alternates and language sitemaps are retired.. Localized routes, alternates and language sitemaps are retired. | [ADR-007](adr/007-removed-valstara-features.md) |
| Brand | Crimson Ledger tokens and the Velskins copy layer | [ADR-009](adr/009-brand-tokens-and-copy.md) |
| Theme | Server-rendered dark theme with no browser-storage use | [ADR-010](adr/010-dark-only.md) |
| Comparison | Dated, sourced data file; server-side arithmetic | [ADR-011](adr/011-comparison-data.md) |
| Export | Two JSON Lines files matching the main platform's schemas | [ADR-012](adr/012-export-contract.md) |

## 3. External services

| Service | Use | Through | Status |
|---|---|---|---|
| Steam OpenID | Sign-in (user-started redirect) | `src/server/steam/openid.ts` | Decided (TD §17) |
| Steam Web API | Persona, avatar, limited-account check, with Velskins' own key | `src/server/steam/profile.ts` | E4-03 (OQ-21 answered) |
| Cloudflare | Proxy, Turnstile | `src/server/turnstile/` | Kept; account per PL-OQ-14 |
| Resend, Brevo | Transactional and broadcast e-mail | `src/server/email/providers/` | Kept; accounts per PL-OQ-16 |
| drand | Public randomness for the audited draw | `src/server/giveaway/beacon.ts` | Kept |
| Umami (self-hosted) | Cookieless analytics | `src/server/analytics/` | Kept |
| Backups (pgBackRest, object storage) | Database backups | `infra/backups/` | Kept; storage per PL-OQ-14 |

No page view calls a third party except Turnstile on protected forms (`AGENTS.md` §2 rule 6).

## 4. Local and production names

The local Compose project is `velskins-prelaunch`. Its loopback ports are PostgreSQL `55432`, app `54321`, Umami `53000` and Caddy `58080`. The waitlist database is `velskins_waitlist`, with `velskins_owner` for migrations and `velskins_app` for the running app. Umami uses its own `velskins_umami` role.

Production Compose uses `velskins-prelaunch-production`. Both stacks use the `VELSKINS_` environment prefix for project-specific variables, the `velskins-postgres-pgbackrest` database image and the `velskins` backup stanza. E1-03 sets the published app image name to `ghcr.io/<owner>/velskins-prelaunch`. See [the environment inventory](../../infra/ENV.md).

## 5. Relationship to the main platform

None at runtime. At launch this site exports `partners.jsonl` and `attributions.jsonl` ([`../data/export-contract.md`](../data/export-contract.md)); the main platform imports them (its ticket M6-01). The orchestrator that runs this repository's tickets is not connected to the main platform.
