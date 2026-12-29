# Module: admin (admin, admin-auth, fraud, audit)

Status: authoritative for the target. Tickets E8-01, E8-02, E8-03, E4-06, E4-09.

## Responsibilities

Admin authentication (credential + TOTP, kept); CLI and routes for members (by SteamID64 or e-mail), referrals (void/unvoid), partners (lifecycle with the new kinds), fraud review, giveaway draw and award (the activity check and its per-entry decisions, the winner's identity and trade checks and replacements, E4-09), source report, health; CSV export with SteamID64 columns; the append-only audit log.

## Invariants

1. Every admin write is audited with the actor.
2. Fraud signals flag; humans decide. No `disqualified` without a recorded human actor.
3. Signals: self-referral and linked IP ranges. No device signal and no fingerprinting (OQ-33, answered 2026-12-27).
4. Admin responses never include tokens or full IPs.

## Authentication and the write limit (E8-01)

- The admin client sends `Authorization: Bearer <credential>` and `X-Velskins-TOTP: <six digits>`. A missing or wrong part answers `401 unauthorized` with `WWW-Authenticate: Bearer realm="Velskins admin"`, never saying which (`src/server/admin-auth/`).
- `createAdminAuthMiddleware(authenticate, { limiter, clientAddress })` limits every `/api/admin/` request other than `GET` and `HEAD` **before** authentication: one hit in `admin:write:ip:<hashed prefix>` (the truncate-then-hash helper and the shared bucket store), at most `adminWriteLimit` = 60 per `adminWriteWindowMs` = 15 minutes (`src/server/admin-auth/write-limit.ts`). The 61st answers `429 rate_limited` with `Retry-After`, whatever its credential.
- The limit fails closed. The second argument is optional, but when the limiter or the client address is missing, the address is empty, unparseable or throws when read, or the bucket store fails, an admin write answers `503 unavailable` and nothing runs, so missing wiring never means unlimited. `src/middleware.ts` passes the real limiter (`write-limit-runtime.ts`) and Astro's `clientAddress` without reordering its pipeline. The full IP is never stored, logged or returned.
- The pipeline order is unchanged: the site-wide same-origin guard answers a cross-site form post `403` first, and an unmatched `/api/admin/` path answers `404` with or without a credential, because the prerendered 404 page is served without middleware. That a caller without a credential can tell a registered admin path (`401`) from an unknown one (`404`) is known and unchanged.

## Members, referrals and the CSV (E8-01)

- **Member lookup.** `POST /api/admin/members/lookup` and `members lookup <steam-id64|email>` take exactly one identifier. A SteamID64 matches that Steam member whatever its status; an e-mail is normalised first and matches only the Steam member who verified it. The answer is `steam_id64`, `status` and the verified e-mail (or `null`); no match is `{ "member": null }`. Each lookup writes one `subscriber.looked_up` audit row in the same transaction: `subject_type` `subscriber`, `subject_id` the matched subscriber's id or the text `unknown` when nothing matched (as `dsr.requested` records an unmatched requester), and a detail of only `identifier` (`steam_id64` or `email`) and `matched`. The submitted identifier is never written to the audit log, a log or a URL (`src/server/admin/member-lookup.ts`, `src/server/db/member-lookup.ts`).
- **Referral void and unvoid** take the referred member's SteamID64 (`referrals void|unvoid <steam-id64> --reason "<why>"`); the route resolves it to the referred subscriber and runs the existing transaction and audit with the internal id. A SteamID64 that names no member answers as an unknown subscriber.
- **`partners show`** prints social handles as platform and handle pairs. It prints each flagged referral by the referred member's SteamID64, or `no SteamID64`. The route's `flagged_referrals` entries carry `referred_steam_id64`.
- **Giveaway 1 activity import and winner view** (E8-03): `POST` and `GET /api/admin/giveaway/activity-import` import the main platform's activity file and read the list of referral entries to check (a listed friend who never traded only starts a check: an exclusion names a ground, `self_referral`, `duplicate_identity` or `fake_account`, E8-04, stand-in P-057); `GET /api/admin/giveaway/awards/{id}` shows a drawn winner's X link, and `POST /api/admin/giveaway/awards/{id}/x-post` records the X post's outcome. All four are gated on `giveaway.open`; both `POST`s are audited, both `GET`s read-only ([giveaway module](giveaway.md), [API surface](../api/README.md)).
- **Admin CSV** (`GET /api/admin/export.csv`, `velskins-waitlist.csv`): the header E2-06 and E2-08 leave plus `steam_id64` as the ninth column, read and written as text ([API surface](../api/README.md#admin-csv)). There is no member CSV command on the command line.

## Fraud review signals (E8-02)

- **Linked IP range.** When a referred member becomes verified, `completeVerificationInTransaction` (`src/server/verification/complete.ts`) calls the fraud service's `flagLinkedIpRange(subscriberId, connection)` on a fresh completion only, after `referral.confirm` and in the same transaction, so `/verify` and the partner-application confirmation both run it and a failure rolls the completion back with the flag. It reads the referred member's and the edge's referrer's stored `subscriber.signup_ip_prefix_hash` through `src/server/db/ip-velocity.ts`. When both are present and equal it writes one `linked_ip_range` flag on the referred member through `src/server/db/fraud-flag.ts`, with a detail of `{ rule: 'linked_ip_range', rule_version: 1, referrer_subscriber_id }` (UUIDs only). A missing or differing hash, or no edge with a referring member, raises nothing. The partial unique index `uq_fraud_flag_linked_ip_range` keeps it to one flag per pair, also under concurrent checks; a replay raises nothing new ([data model](../data/model.md)).
- **Velocity** keeps the existing `ip_velocity` flag and its settings. **Self-referral** by SteamID64 stays rejected at attribution (E4-05), with its `self_referral` flag.
- **A flag changes nothing by itself:** no attribution, giveaway entry or status. It shows in the review queue (sorted after the other kinds; the queue order is unchanged) and in the flagged-referral views, which read flags on the referred member. Dismissing or upholding goes through the review service with its authenticated actor, and both are audited. Upholding disqualifies only the referred member (`disqualifySubscriber` in `src/server/db/fraud-review.ts`); it changes no referral edge, no referrer status and no referrer entry. Taking the referrer's credit for the pair off is the separate, audited referral void (`src/server/fraud/AGENTS.md` rule 4). An open flag keeps its member off the leaderboards like every other kind (stand-in `FOUNDER-INPUT P-047`, [open questions §6](../open-questions.md#6-placeholders-to-replace-before-go-live)).
- No device identifier is read, stored or set, and the member session cookie stays the only cookie (OQ-33).

## Command line

`npm run admin -- <command>` calls the admin API over HTTP; it never connects to the database and never writes the credential, the code or a response to disk. Its only imports are `node:readline`, `node:url` and the settings module (`src/server/settings/`, which reads `config/campaign.json` and validates it, and reaches no database). Without `ADMIN_API_ORIGIN`, the origin is `https://` followed by the `site.canonicalHost` setting, read only when the default is needed; `ADMIN_API_ORIGIN` wins and must be a bare HTTPS origin, or HTTP on loopback.
