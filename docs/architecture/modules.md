# Modules and boundaries

Status: authoritative for the **target** layout after the plan. Valstara's boundary model is kept: pages and API routes validate input, call one server module and shape the response; business logic lives in `src/server/<module>/`; **only `src/server/db/` issues SQL**; vendor SDKs only inside their provider module. Each module with invariants has an `AGENTS.md` beside its code.

## Repository layout (target)

```
src/
  pages/            routes (Astro pages and API routes)
  layouts/          BaseLayout (shell), document and rules layouts
  components/       primitives (E3-05) and landing sections (E5)
  islands/          Countdown, JoinBlock, Comparison, CopyLink, Leaderboard (ADR-004)
  copy/             all visitor-facing strings (E3-04)
  content/          Markdown content: giveaway rules versions, weekly notes, partner announcements
  styles/           tokens.css, motion.css
  server/
    settings/       the settings registry loader (E1-05)
    steam/          Steam OpenID and profile providers (E4-01, E4-03) — new
    discord/        Discord interactions and the guild-member lookup (E4-08) — new
    session/        member sessions and CSRF (E4-01)                 — new
    subscriber/     membership, e-mail step, reminders, expiry, DSR hooks
    verification/   e-mail verification tokens
    referral/       codes, capture, attribution, confirmed edge counts
    partner/        partner kinds, application, review, dashboard, notification mail, digest
    giveaway/       Giveaway 1 entries, rules, draw, award
    leaderboard/    snapshots and the public leaderboard
    comparison/     the comparison engine (E4-11)                    — new
    export/         the main-platform contract and export (E6)       — new
    email/          templates, queue, providers, suppression, weekly update
    fraud/          signals and review (humans decide)
    analytics/      the cookieless event registry
    admin/          admin CLI and health
    admin-auth/, audit/, cache/, dsr/, flags/, ratelimit/, turnstile/, verification-rate/, source-report/
    db/             SQL, migrations
    config.ts       boot validation for environment and campaign settings
config/             campaign.json (settings), comparison.json (data), utm-convention.json, partner-code-blocklist.json
infra/              compose, backups, deploy, firewall, monitoring, cloudflare (renamed, E1-01, E1-03)
scripts/            CLI tools and CI checks
test/               node:test suites
```

Removed by E2 (and never re-added): `packages/price-index/`, `src/server/prices/`, `src/server/trust-ledger/`, `src/server/survey/`, `src/server/languages/` (PL-OQ-04: English only), `src/server/e1-11/` slice leftovers if unused, the theme toggle island, and the price and trust layouts. E2-02 moves the three legal routes to `src/layouts/legal-page.astro`. E2-06 removes the survey route, flag and all live consumers of survey answers.

At boot, `src/server/config.ts` calls `getCampaignSettings()` from `src/server/settings/index.ts`. The settings module reads `config/campaign.json` from the application root, validates the entire file, and caches the typed settings for the process. See the [settings registry](../config/settings-registry.md).

The config command also runs the boot report in `src/server/flags/boot-report.ts` once after configuration validation. It calls `CampaignFlagRepository.listUnregistered(registeredKeys, limit)` through `database.list`, which returns only unregistered key names in database order. The report caps the read at 100. It names lowercase, dot-separated flag keys of at most 64 characters and counts the other rows. Each segment starts with a letter and holds at most 31 letters, digits and underscores.

The report opens a separate pool. The optional second argument to `createPool` sets PostgreSQL's `statement_timeout` and pg's `query_timeout`, both to 5,000 ms for this pool. One five-second deadline covers connection, read and close. On failure or expiry the report releases the connection, emits a single notice without error detail, and lets startup continue.

## Dependency rules

| From | May import |
|---|---|
| `pages/`, `islands/` | `server/<module>/index.ts`, `copy/`, `components/`, `layouts/` |
| `server/<module>/` | `server/db/`, `server/settings/`, `server/flags/`, other modules' `index.ts` |
| `server/db/` | `pg` only |
| `server/steam/`, `server/discord/provider.ts`, `server/email/providers/`, `server/turnstile/`, `server/giveaway/beacon.ts` | their vendor's HTTP API — the only places that call a third party |

The copied lint rules that enforce these (vendor SDKs, SQL outside `db`) stay and are extended to the new modules.

## Module documents

[`../modules/`](../modules/): `identity.md` (steam, session, subscriber, verification), `referral.md`, `partner.md`, `giveaway.md`, `campaigns.md` (leaderboard, Giveaway 2, competition), `comparison.md`, `email.md`, `admin.md` (admin, fraud, audit), `platform.md` (settings, flags, analytics, db, export pointers).
