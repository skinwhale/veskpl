# Architecture decision records

Status: index. Velskins ADRs are numbered from 001. Each records a decision that **differs from the copied Valstara code**, with its source. A decision the sources do not make is not an ADR here: it is an open question ([`../../open-questions.md`](../../open-questions.md)).

Template: Status (Accepted · Proposed · Superseded) · Date · Context · Decision · Consequences · Sources · Open parts.

## Velskins decisions

| ADR | Title | Status |
|---|---|---|
| [001](001-steam-openid-identity.md) | Steam OpenID identity; SteamID64 is the member key | Accepted |
| [002](002-member-session.md) | A member session cookie replaces signed status links | Accepted |
| [003](003-one-launch-date-countdown.md) | One launch date; a countdown to the real date only | Accepted |
| [004](004-islands.md) | Five islands | Accepted |
| [005](005-referral-code-format.md) | Referral codes in the main platform's format | Accepted |
| [006](006-partner-kinds.md) | Partner kinds: creator, community, vendor; no ambassadors, no discounts | Accepted (application details: PL-OQ-17, answered 2026-12-20) |
| [007](007-removed-valstara-features.md) | Valstara features removed | Accepted |
| [008](008-giveaway-1-entries.md) | Giveaway 1 entry model | Accepted (eligibility: OQ-21; PL-OQ-13 answered 2026-12-20, no age question) |
| [009](009-brand-tokens-and-copy.md) | Crimson Ledger tokens and the Velskins copy layer | Accepted |
| [010](010-dark-only.md) | Dark theme only | Accepted |
| [011](011-comparison-data.md) | Comparison from a dated, sourced data file, computed on the server | Accepted (data: PL-OQ-10) |
| [012](012-export-contract.md) | Hand-over as two JSON Lines files in the main platform's schemas | Accepted; amended 2026-12-20 by PL-OQ-09 (the site's own lines beside the contract's) |

## Inherited baseline (Valstara ADRs, not copied)

The copied code embodies Valstara's ADR-001 … ADR-034 (source: `valstara-prelaunch` at `688931c8`, `docs/architecture/adr/`). Their effect on Velskins:

| Valstara decision | Velskins |
|---|---|
| Astro + Node adapter; Astro API routes; separate repository and database; self-hosted VPS structure; Turnstile; cookieless analytics; split e-mail providers; double opt-in; no fingerprinting; portable tokens; self-hosted fonts; content files; build not buy; database read-only after cutover; campaign flags; no dark patterns; campaign configuration | **Kept** as engineering baseline (restated in `AGENTS.md`, plan §4 and the module docs) |
| Server-side signed referral attribution (no cookie) | Kept, keyed by SteamID64 (ADR-005, TD §15) |
| Three islands | Superseded by ADR-004 |
| No sessions (status links) | Superseded by ADR-002 |
| English only, then published languages | Decided by PL-OQ-04 (answered 2026-12-20): English only; E2-07 removes the language layer |
| Reward gating, Subslush migration, giveaway jurisdictions and Hong Kong law, Article 27 representatives, founder legal risk acceptance, survey taxonomy, provider marks, price-index tool | Removed (ADR-007); legal matters are PL-OQ-13, PL-OQ-14 |
| Launch cutover | Replaced by E6-03 and E10-06 (PL-OQ-15) |
