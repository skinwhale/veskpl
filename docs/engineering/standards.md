# Coding standards

Status: authoritative. Enforced by tooling wherever possible; the rest is binding through `AGENTS.md`.

## Language and types

TypeScript strict; **no `any`** (`unknown` plus narrowing); ESM. Dates RFC 3339 UTC. **Money** (settings, comparison) is `bigint` minor units; rates are integer basis points; never a float, never a JS `number` for money. **SteamID64s** are strings (a branded `SteamId64` type), `text` in PostgreSQL. Every environment variable is validated at boot in `src/server/config.ts`; every setting in `src/server/settings/`; a missing or malformed value fails fast.

## Astro patterns

- Server-rendered by default; an island only where a person must interact. **Five islands exist** (ADR-004); a sixth needs an ADR.
- An API route validates, calls one server module, and shapes the response.
- **Only `src/server/db` issues SQL.** Vendor HTTP calls only inside their provider module (`steam/`, `email/providers/`, `turnstile/`, `giveaway/beacon.ts`).
- Islands hydrate with the narrowest directive; their key paths work without JavaScript (ADR-004).

## Data and queries

Counts derive from their source table. Every query that can return an unbounded set takes an explicit limit. Migrations are forward-only (`../data/model.md#migrations`).

## Errors

Typed errors mapping to the closed code set (`../api/README.md#closed-code-set`). Never throw strings. Never forward a vendor error body. Visitor-facing messages come from the copy layer.

## Naming and structure

Files kebab-case; types PascalCase; one exported concept per server file; layout per `../architecture/modules.md#repository-layout`.

## Logging

Structured JSON with `request_id`. Redaction per `../security/threat-model.md#3-redaction`. The audit log is the record.

## Privacy as a coding standard

One cookie (the member session, ADR-002); no storage identifier; no third-party script except Turnstile; no fingerprinting API; no personal data in analytics. Item images and avatars are served from the origin.

## Copy duty

All visitor-facing strings in `src/copy/` or `src/content/`, with source comments for facts; `../brand/copy-rules.md` is binding and scanned in CI.

## Git

`../engineering/git-workflow.md`. `main` is the only long-lived branch; `feat/<ticket-id>-<slug>`; Conventional Commits with the ticket ID; one ticket, one PR, squash-merged; merged is not deployed.

## Documentation duty

Behaviour, contract, setting or decision changes update the matching `docs/**` file, ADR and change-inventory row in the same PR; new environment variables in `infra/ENV.md` and `.env.example`.
