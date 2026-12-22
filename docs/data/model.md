# Data model — Velskins changes

Status: authoritative for the **changes** the plan makes to the copied schema. The copied schema (78 migrations in `src/server/db/migrations/`, tables listed in `../00-valstara-prelaunch-review.md` §3) is the baseline; columns not named here are unchanged. Rows in [`../change-inventory.md`](../change-inventory.md) §1.15.

## Conventions

- SteamID64: `text` with check `steam_id64 ~ '^[0-9]{17}$'`; never a numeric type, never a JS `number`.
- Money: `bigint` minor units with a currency column where money is stored (only settings hold money on this site).
- Tokens: stored as SHA-256 hashes (`bytea`), never in clear.
- Timestamps: `timestamptz`, UTC.
- IDs: as copied (UUIDs generated in application code).
- Every table that a standing rule governs gets its constraint, grant or trigger in the same migration (plan §4 rule 20).

## Migrations

Forward-only, additive first, never edited after they have run anywhere. **One exception, once:** the copied migrations have never run against a Velskins database, so E1-01 renames role and object names inside them in place (for example `valstara_app` → `velskins_app`). From E1-01's merge on, the rule applies without exception: removals are new `drop` migrations.

## Changes by table

| Table | Change | Ticket |
|---|---|---|
| `subscriber` | Add `steam_id64 text unique` (required for new members), `steam_persona text`, `steam_avatar_ref text`, `steam_limited boolean` (the limited-account result at joining; only the member's re-check changes it, from `true` to `false`, PL-OQ-12 and E4-03 decision 3; `null` when the check could not run, which counts as eligible), `steam_limited_ack_at timestamptz` (the member confirmed joining as a limited account), `steam_bans jsonb` (the `GetPlayerBans` flags, recorded only), `steam_checked_at timestamptz`, `steam_rechecked_at timestamptz` (the member's last re-check); `email`/`email_normalised` nullable until the e-mail step; unique index on `email_normalised` where verified; drop the age-policy columns (PL-OQ-13 answered 2026-12-20: no age question; E2-05); migration `0079-drop-subslush-customer.sql` drops the legacy customer marker and restores the erased-field check and erasure function; migration `0082-remove-survey.sql` drops `category_preference`, which only the survey wrote, and restores the erased-field check and erasure function without it | E4-02, E4-03, E2-05, E2-08, E2-06 |
| `member_session` (new) | `id`, `token_hash bytea unique`, `steam_id64 text`, `created_at`, `last_seen_at`, `expires_at`, `rotated_from`; index on `steam_id64`; purge sweep | E4-01 |
| `openid_nonce` (new) | `nonce text primary key`, `seen_at`, `expires_at`; purge sweep | E4-01 |
| `steam_openid_outage` | One non-personal row with last observation, outage start, and P2 and P1 claim timestamps. The app can update these timestamps and cannot add or delete the row. | E4-01 |
| `purge_job_run` | Records hourly `member_session_purge` and `openid_nonce_purge` runs in addition to existing jobs | E4-01 |
| `verification_token` | Unchanged | — |
| `referral_code` | Migration `0084-referral-code-format.sql` rewrites out-of-format registry codes and their `subscriber.referral_code` mirrors. The validated `referral_code_format` check enforces `^[A-HJ-NP-Z2-9]{6,16}$` for all registry rows. Registry ownership, status, creation times and referral edges are preserved. `partner.requested_code` remains application history | E4-04 |
| `referral_edge` | Referred identity is the member with `steam_id64`; unique on the referred member; `attributed_at` = first Steam sign-in; `confirmed_at` when verified; self-referral check by SteamID64 | E4-05 |
| `milestone_award`, `referral_coupon`, `retained_partner_entitlement` | Dropped | E2-03 |
| `partner` | Migration `0081-remove-student-ambassadors.sql` retains types `standard` and `creator`. E4-06 applies `creator \| community \| vendor` (set by the founder at approval) and adds `steam_id64 text` (linked through the partner's sign-up link); the code is set by the founder and unique without regard to case; new `partner_signup_link` (`token_hash`, `partner_id`, `expires_at`, `used_at`, `replaced_at`) (PL-OQ-17, answered 2026-12-20) | E2-04, E4-06 |
| `partner_form_intake` | The answered fields (PL-OQ-17, 2026-12-20): handles, platforms active on, platforms to promote on, follower range, contact method and its value, optional note, the no-gambling confirmation; no country, kind or age | E4-06 |
| `partner_leaderboard_snapshot`, `partner_leaderboard_rank`, `leaderboard_snapshot`, `leaderboard_served_snapshot` | One leaderboard per PL-OQ-07; public name per OQ-19 | E4-12 |
| `giveaway_entry` | Kinds `join`, `referral`, `x_share`, `discord_join`; unique per (member, kind, source) | E4-07, E4-08 |
| `giveaway_draw`, `giveaway_award`, `top_twenty_review*` | Award as a skin; store-credit columns dropped | E4-09 |
| `survey_response` | Dropped by `0082-remove-survey.sql`, along with the first-answer trigger and its function | E2-06 |
| Trust-ledger tables | The checked-in schema has no Trust Ledger table. E2-02 drops no database objects. | E2-02 |
| `audit_log` | Retire six legacy export and freeze actions. Existing rows, append-only permissions and `handoff.final_reminders_queued` are retained. | E2-08 |
| `fraud_flag` | Signals keyed by SteamID64 per OQ-33 | E8-02 |
| DSR structures | Include `member_session` and Steam columns (E4-02's Scope in; E4-01 item 3) | E4-02 |

### Referral reward removal

Migration `0080-remove-referral-rewards.sql` also drops `referral_edge.reward_state` and `referral_edge.welcome_discount_pct`, and `subscriber.referral_tier`, `subscriber.access_window` and `subscriber.verification_order_window`. It retains all attribution rows, replaces the discount-pair check with a partner-edge endpoint check, preserves the write-once attribution trigger, and rebuilds the subscriber erasure guard and function for the remaining fields.

Existing `milestone_reached` mail history stays in `email_send`. Queued rows become failed with `legacy_unrecoverable` before submission and `provider_outcome_uncertain` when a submission marker exists.

Migration `0083-reject-retired-mail-tier.sql` preserves retained payloads. Its trigger rejects inserts and payload changes that carry `tier`. State, error and timestamp updates can still proceed with the existing payload. The `email_send_payload_references_only` constraint still applies.

### Partner application removal

Migration `0081-remove-student-ambassadors.sql` converts the retired type to `standard`, drops `university` and `student_email`, and restores the personal-data purge check for the remaining columns. It removes `campus_offline` from stored channels, uses `other` when that was the only channel and keeps NULL for purged rows. The type and channel checks reject unexpected values.

## Retention

| Data | Kept until | Ticket |
|---|---|---|
| Sessions | Expiry at the earlier idle or absolute deadline. The hourly `member_session_purge` deletes an expired batch. | E4-01 |
| OpenID nonces | Until past the five-minute replay window. The hourly `openid_nonce_purge` deletes an expired batch. | E4-01 |
| Steam persona and avatar | Membership; refreshed at most every `steam.profileRefreshHours` | E4-03 |
| Unverified addresses | The copied expiry ladder. Expiry returns the member to `signed_in`, clears the address and pending marketing consent, and keeps the admission policy and giveaway tick (FOUNDER-INPUT P-016). | E4-02 |
| Steam-only members (`signed_in`) | Until they give an e-mail, leave or are erased, at the latest when the pre-launch database is deleted (PL-OQ-15 (d)); no expiry job. Stand-in FOUNDER-INPUT P-015 | E4-02 |
| Everything after launch | Deleted once PL-OQ-15 (d)'s conditions hold (answered 2026-12-20) | E6-03 |

## IP handling

Unchanged from the copy: a full IP address is never stored, logged or returned; prefixes are truncated and hashed with the server-side pepper.
