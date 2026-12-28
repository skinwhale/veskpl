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
| `subscriber` | Add `steam_id64 text unique` (required for new members), `steam_persona text`, `steam_avatar_ref text`, `steam_limited boolean` (the limited-account result at joining; only the member's re-check changes it, from `true` to `false`, PL-OQ-12 and E4-03 decision 3; `null` when the check could not run, which counts as eligible), `steam_limited_ack_at timestamptz` (the member confirmed joining as a limited account), `steam_bans jsonb` (the `GetPlayerBans` flags, recorded only), `steam_checked_at timestamptz`, `steam_rechecked_at timestamptz` (when the member's re-check lifted the limit). Migration `0089-steam-profile.sql` adds the seven Steam columns (E4-03): `steam_persona` (1 to 128 characters), `steam_avatar_ref` (40 lowercase hex), `steam_bans` (a JSON object), and checks that only a Steam member carries them, that an acknowledgement implies a recorded result and that `steam_rechecked_at` implies `steam_limited = false`; the `protect_subscriber_steam_profile` trigger keeps `steam_limited` write-once except the re-check's `true` → `false` with `steam_rechecked_at`, keeps `steam_limited_ack_at` write-once, and clears all seven at erasure. `steam_checked_at` is the last profile fetch attempt; `email`/`email_normalised` nullable until the e-mail step; a partial unique index on `email_normalised` for rows with both `steam_id64` and `verified_at`, and a second partial unique index for rows without `steam_id64` (the partner intake inserts into and looks up only the latter rows). First Steam sign-in stores accepted UTM tags and the referral hint in `utm` and `signup_had_ref`. Leave, erasure begin and detachment recalculate affected referrers' `confirmed_referrals` before commit; migration `0090-remove-age-mechanics.sql` drops the age-policy columns `admission_age_policy`, `giveaway_opt_in_at` and `giveaway_opt_in_source` with their checks, the `subscriber_age_admission_write_once` trigger and its function, and the age answers stored in them (PL-OQ-13 answered 2026-12-20: no age question; E2-05); migration `0079-drop-subslush-customer.sql` drops the legacy customer marker and restores the erased-field check and erasure function; migration `0082-remove-survey.sql` drops `category_preference`, which only the survey wrote, and restores the erased-field check and erasure function without it | E4-02, E4-03, E2-05, E2-08, E2-06 |
| `member_session` (new) | `id`, `token_hash bytea unique`, `steam_id64 text`, `created_at`, `last_seen_at`, `expires_at`, `rotated_from`; index on `steam_id64`; purge sweep. A session whose SteamID64 has no member is a limited visitor at the limited-account step (E4-03, FOUNDER-INPUT P-027) | E4-01, E4-03 |
| `steam_avatar` (new, migration `0089-steam-profile.sql`) | `avatar_hash text primary key` (40 lowercase hex, Steam's `avatarhash`), `image bytea` (a JPEG of 4 bytes to 128 KiB, starting `FF D8 FF`), `fetched_at`. One row per hash, fetched from Steam once; no member link. The `release_steam_avatar` trigger on `subscriber` deletes a hash's row once no current member (status other than `unsubscribed`, `erasure_pending`, `erased`) holds it: leaving, erasure and a changed avatar. `velskins_app` has `SELECT`, `INSERT`, `DELETE`. Exported with the subject whose `steam_avatar_ref` names it (E4-03 decisions 10 and 17) | E4-03 |
| `openid_nonce` (new) | `nonce text primary key`, `seen_at`, `expires_at`; purge sweep | E4-01 |
| `steam_openid_outage` | One non-personal row with last observation, outage start, and P2 and P1 claim timestamps. The app can update these timestamps and cannot add or delete the row. | E4-01 |
| `purge_job_run` | Records hourly `member_session_purge` and `openid_nonce_purge` runs in addition to existing jobs | E4-01 |
| `verification_token` | Nullable `dsr_co_subject_id` references `subscriber(id)`, differs from `subscriber_id` and is allowed only for `dsr_export` and `dsr_delete`. The app can set it at insert. Redemption rechecks both bound subjects while the token exists. Fulfilment still deletes a primary's tokens and clears its address, so the surviving owner needs a new link. A token that only names an erased record as co-subject remains valid for its eligible primary. | E4-02 |
| `referral_code` | Migration `0084-referral-code-format.sql` rewrites out-of-format registry codes and their `subscriber.referral_code` mirrors. The validated `referral_code_format` check enforces `^[A-HJ-NP-Z2-9]{6,16}$` for all registry rows. Registry ownership, status, creation times and referral edges are preserved. `partner.requested_code` remains application history | E4-04 |
| `referral_edge` | Referred identity is the member with `steam_id64`; unique on the referred member; `attributed_at` = first Steam sign-in; `confirmed_at` when verified; self-referral by SteamID64 is rejected by the referral service, which writes no edge and raises the `self_referral` fraud flag (no database check). Written once in the Steam callback's transaction, only for a member that sign-in created, and only while `referral.enabled` is on; `created_at` records the attribution. Migration `0087-referral-edge-write-once.sql` makes `referrer_id` and `referred_id` write-once except for erasure's detachment to NULL. Credit requires `state = 'confirmed'` and `voided_at IS NULL` plus a verified referred member or a detached edge with `referred_verified_on_detachment`. Detachment reads the write-once eligibility recorded at erasure begin. E4-02 clears legacy detachment flags before the one-time recount, leaving other edge fields and audit rows intact. | E4-02, E4-05 |
| `milestone_award`, `referral_coupon`, `retained_partner_entitlement` | Dropped | E2-03 |
| `partner` | Migration `0091-partner-steam-link.sql` adds the answered application fields, a legacy marker and a unique, nullable `steam_id64 text`. The founder sets `creator`, `community` or `vendor` at approval. Old application fields stay under the existing purge. The migration refuses to run while a `standard` partner exists. A linked SteamID64 cannot be changed to another SteamID64. New partner referral edges name the linked verified member as referrer. | E4-06 |
| `partner_signup_link` | One row per partner with a random ID, unique token hash, issuance time, expiry and consumption time. Issuance replaces the row's token hash and ID. The successful linking transaction consumes the link. | E4-06 |
| `partner_form_intake` | The answered fields (PL-OQ-17, 2026-12-20): handles, platforms active on, platforms to promote on, follower range, contact method and its value, optional note, the no-gambling confirmation; no country, kind or age | E4-06 |
| `partner_leaderboard_snapshot`, `partner_leaderboard_rank`, `leaderboard_snapshot`, `leaderboard_served_snapshot` | One public leaderboard per PL-OQ-07: `leaderboard_snapshot` holds the member ranking, which ranks each partner through its linked verified member. Each row keeps its anonymous `display_handle` (erasure and the data-request export find rows by it) and an optional `public_name`, the Steam profile name (OQ-19, answered 2026-12-27), of 1 to 128 characters; at most 10 rows. The partner tables stay, unpublished, for the partner dashboard and the partner digest | E4-12 |
| `giveaway_entry` | Kinds `join`, `referral`, `x_share`, `discord_join`; unique per (member, kind, source) | E4-07, E4-08 |
| `giveaway_draw`, `giveaway_award`, `top_twenty_review*` | Award as a skin; store-credit columns dropped | E4-09 |
| `survey_response` | Dropped by `0082-remove-survey.sql`, along with the first-answer trigger and its function | E2-06 |
| `giveaway_award`, `giveaway_award_candidate`, `partner` (age parts) | Migration `0090-remove-age-mechanics.sql` drops `giveaway_award.age_confirmed` and `partner.age_confirmed` with their stored answers, and re-creates `giveaway_award_confirmed_checks`, `partner_required_fields` and `partner_purged_fields` without them, otherwise unchanged. `giveaway_award_candidate.reason` becomes one of `sanctions`, `skill`, `deadline`, `erasure`; the migration first refuses, rewriting and deleting nothing, while any candidate row has reason `age` (E2-05 decision 4) | E2-05 |
| Trust-ledger tables | The checked-in schema has no Trust Ledger table. E2-02 drops no database objects. | E2-02 |
| `audit_log` | Retire six legacy export and freeze actions. Existing rows, append-only permissions and `handoff.final_reminders_queued` are retained. | E2-08 |
| `fraud_flag` | The `verified_address_conflict` reason records one flag per submitting member and normalised address hash, enforced by a partial unique index. Migration `0093-fraud-flag-linked-ip-range.sql` adds the kind `linked_ip_range` to `fraud_flag_kind_check` and the partial unique index `uq_fraud_flag_linked_ip_range` on `(subscriber_id) WHERE kind = 'linked_ip_range'`. The flag sits on the referred member; its `detail` is `{ rule: 'linked_ip_range', rule_version: 1, referrer_subscriber_id }`, UUIDs only, with no hash, IP, SteamID64 or device key. Because `referral_edge` is written once per referred member, the index means one flag per pair whatever its review state, and the insert is `ON CONFLICT DO NOTHING`. Signals keyed by SteamID64; no device signal (OQ-33, answered 2026-12-27). | E4-02, E8-02 |
| `brevo_contact_sync` | `subscriber_id uuid NOT NULL REFERENCES subscriber(id)` replaces the address primary key and address foreign key after a one-to-one backfill. `email` and `email_normalised` remain plain columns. The app can select, insert and update non-key fields. Sync lists eligible verified Steam members. When reconciling a migrated e-mail-only listing, sync removes the provider contact if no eligible Steam owner holds the address, then discards the e-mail-only cache row. If a shared address has an eligible Steam owner, keep the provider contact and let the Steam owner’s cache row track it. | E4-02 |
| `email_send` | Migration `0088-launch-announcement-lapse-alert.sql` adds `lapse_alerted_at timestamptz`, the maintenance claim on a launch announcement that lapsed unsent (stand-in P-023). Its check allows it only on a `launch_announcement` row in state `failed` with `last_error = 'send_window_expired'`; a partial index covers those rows; the app may read and update the column. | GATE-3 (E7-04, D-199 item 1) |
| `dsr_erasure` | Includes Steam data and ends member sessions at erasure begin. `verified_member_at_request boolean NOT NULL DEFAULT false` is set at request insertion from `isVerifiedMember` and protected against later changes by a trigger. Existing requests keep false. | E4-02 |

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
| Unverified addresses | The copied expiry ladder. Expiry returns the member to `signed_in` and clears the address and the pending marketing consent (FOUNDER-INPUT P-016 on the pending-marketing clearing). | E4-02, E2-05 |
| Steam-only members (`signed_in`) | Until they give an e-mail, leave or are erased, at the latest when the pre-launch database is deleted (PL-OQ-15 (d)); no expiry job. Stand-in FOUNDER-INPUT P-015 | E4-02 |
| Everything after launch | Deleted once PL-OQ-15 (d)'s conditions hold (answered 2026-12-20) | E6-03 |

## IP handling

Unchanged from the copy: a full IP address is never stored, logged or returned; prefixes are truncated and hashed with the server-side pepper.
