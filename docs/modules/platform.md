# Module: platform (settings, flags, analytics, db, config)

Status: authoritative for the target. Tickets E1-01, E1-05, E9-01.

- **Settings** — `src/server/settings/` loads `config/campaign.json` ([`../config/settings-registry.md`](../config/settings-registry.md)); boot fails on an invalid value.
- **Flags** — [`../features/README.md`](../features/README.md).
- **Environment** — `src/server/config.ts`, `VELSKINS_*` names, documented in `infra/ENV.md` and `.env.example`.
- **Analytics** — cookieless Umami; event registry `steam_signin_started`, `steam_signin_completed`, `email_submitted`, `email_verified`, `referral_confirmed`, `giveaway_entered`, `partner_applied`, `comparison_changed`; no personal data in any property (BP §11 metrics).
- **Database** — PostgreSQL 17, raw SQL in `src/server/db/` only; migrations per [`../data/model.md#migrations`](../data/model.md#migrations).
- **Export** — [`../data/export-contract.md`](../data/export-contract.md) (`src/server/export/`).
