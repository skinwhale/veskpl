# Module: platform (settings, flags, analytics, db, config)

Status: authoritative for the target. Tickets E1-01, E1-05, E9-01.

- **Settings** — `src/server/settings/` loads `config/campaign.json` ([`../config/settings-registry.md`](../config/settings-registry.md)); boot fails on an invalid value.
- **Flags** — [`../features/README.md`](../features/README.md).
- **Environment** — `src/server/config.ts`, `VELSKINS_*` names, documented in `infra/ENV.md` and `.env.example`.
- **Analytics** — cookieless Umami; no personal data in any property (BP §11 metrics). The registry (`src/server/analytics/registry.ts`) holds exactly these events, and a property is either a finite category, a boolean or, for a client event only, public context:

  | Event | Source | Properties | Fires |
  | --- | --- | --- | --- |
  | `page_view` | client | `website`, `hostname`, `url`, `referrer`, `title`, `language` | `public/page-view.js`, once per page outside the excluded paths |
  | `steam_signin_started` | server | none | `src/server/steam/index.ts`, once per Steam redirect issued |
  | `steam_signin_completed` | server | `new_member` (boolean: the sign-in created the member) | `src/server/steam/index.ts`, once per member session cookie issued |
  | `email_submitted` | server | `source_bucket`, `had_ref`, `marketing_opt_in` | `src/pages/api/signup.ts` (`onCreated`), once per e-mail step recorded |
  | `email_verified` | server | `hours_to_verify_bucket`, `source_bucket` | `src/pages/verify.astro`, after the verification commits |
  | `referral_confirmed` | server | none | verification and the maintenance sweep, after the confirmation commits |
  | `giveaway_entered` | server | `method` (`base`, `referral`) | each join or referral entry credited (X and Discord entries fire none, E4-08) |
  | `partner_applied` | server | none (OQ-24) | `src/server/partner/application.ts`, once per recorded application, after the intake transaction commits |
  | `comparison_changed` | client | `website`, `hostname`, `url` | `src/islands/comparison.ts`, once per preset, custom price or competitor choice that changes the shown result |

  A refused, paused, rate-limited or failed attempt fires nothing. Server events go to the internal collector with `hostname` set to `site.canonicalHost` and `url` `/`. The Comparison island POSTs to the same-origin `/analytics/api/send` with `credentials: 'omit'`, `referrerPolicy: 'no-referrer'` and `keepalive`, sending only the page-view emitter's website ID, the hostname, the pathname and the event name; a page without the emitter sends nothing. There is no rejection or unsubscribe event (E9-01).
- **Database** — PostgreSQL 17, raw SQL in `src/server/db/` only; migrations per [`../data/model.md#migrations`](../data/model.md#migrations).
- **Export** — [`../data/export-contract.md`](../data/export-contract.md) (`src/server/export/`).

## Plan observations

- E10-02's privacy crawl must allow the Comparison island's same-origin `POST /analytics/api/send` (`comparison_changed`, E9-01) beside the page-view emitter's.
- `scripts/ci/seo-build-check.ts` still names `valstara-og-fonts`; that belongs to E9-02 (the OG card generator), not E9-01.
