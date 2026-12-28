# API surface

Status: authoritative for the **target** routes after the plan. Routes not listed are removed by their E2 ticket.

## Rules that bind every route

1. Validate input with Zod at the boundary; call one server module; shape the response. No SQL and no campaign logic in a route.
2. Public unauthenticated writes verify Turnstile server-side **first**; session-authenticated writes check the session and its CSRF token; token-authenticated writes consume the single-use token first. Every write is rate-limited.
3. No response carries another person's data (the Steam profile names on the public leaderboard excepted, OQ-19), a position that leaks membership, a token, a full IP, or a vendor error body.
4. Errors use the envelope `{ "error": { "code": "<code>", "message": "<copy-layer text>" } }` and the closed code set below.

Responses use English. A legacy submission field named `language` or the retired `X-Valstara-Language` request header has no effect on the response.

## Closed code set

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_input` | 400 | Failed validation |
| `invalid_email` | 400 | Not a deliverable address shape, or no MX |
| `blocked_domain` | 400 | Disposable-domain blocklist |
| `challenge_failed` | 400 | Turnstile token missing, invalid or replayed |
| `token_invalid` | 400 | Signature, purpose or subject mismatch |
| `token_expired` | 410 | Past its expiry |
| `openid_failed` | 400 | The Steam OpenID response did not verify (forged, replayed, wrong return URL, Steam said invalid) — new, E4-01 |
| `session_required` | 401 | No valid member session for a member route — new, E4-01 |
| `csrf_failed` | 403 | Session write without a valid CSRF token — new, E4-01 |
| `rate_limited` | 429 | Window exceeded; `Retry-After` set |
| `suppressed` | 200 | Address unsubscribed or bounced; no send |
| `unavailable` | 503 | A dependency the route cannot proceed without (PostgreSQL, Steam during sign-in) |
| `internal` | 500 | Everything else; never carries detail |
| `unauthorized` | 401 | Admin credential or TOTP missing or invalid, or a Discord interaction signature; never says which |

**An unmapped error fails a test.** Adding a code means adding it here in the same change. The three new codes are added by E4-01.

## Public and member routes

| Route | Auth | Purpose | Ticket |
|---|---|---|---|
| `POST /auth/steam/start` | Same-origin form guard (ends any existing session; no Turnstile) | Redirects `303` to Steam with the OpenID request below. While `referral.enabled` is on, reads `referral_capture`, `referral_code` and `referral_prefill` from the form and carries the accepted capture and the submitted referral in the signed state; off, it carries neither. With `steam_limited_ack=yes` (the limited-account step's "continue"), it carries the current session's SteamID64 as the acknowledgement (FOUNDER-INPUT P-027) | E4-01, E4-05, E4-03 |
| `GET /auth/steam/callback` | OpenID verification and browser binding | Creates the member on first sign-in in the nonce and session transaction. In that transaction, while `referral.enabled` is on, writes the first-touch referral edge for a member this sign-in created; a code for an existing member is ignored. After the joining gate, successful partner linking consumes the sign-up link in the same transaction. The callback redirects `303` to `/partners/dashboard` after that transaction commits. For other successful sign-ins, it redirects `303` to `/` for signed-in or pending members and `/me` for verified, left or disqualified members. A pending erasure creates no session and redirects to `/?join=error-failed`. While `steam.profile` is on, a SteamID64 with no member passes the joining gate first (`docs/modules/identity.md`): no community profile consumes the nonce only, clears the pre-authentication cookie and redirects to `/?join=steam-no-profile`; a limited account without a matching acknowledgement gets a session with no member and `/?join=steam-limited`; anything else creates the member with the check's result From the freeze on, a SteamID64 with no member gets none, and no session: `/?join=error-closed` (E6-03). | E4-01, E4-02, E4-05, E4-03, E4-06 |
| `POST /auth/sign-out` | Rate limit, session, then CSRF | Ends the session and redirects `303` to `/me` | E4-01 |
| `POST /api/signup` (the e-mail step) | Session + CSRF + Turnstile | Waiting room, Turnstile, session, CSRF, flag, IP-prefix limit, member state, then e-mail processing. The flag-off result is paused and uses no rate-limit bucket. Accepted submissions return `200` with the masked pending address, including an address another member verified, which receives no mail. A pending repeat keeps the stored address and changes nothing. Verified members receive the accepted body without `maskedEmail`. `maskedEmail` is the one personal field a public response may carry: on this route only, and only the requester's own masked pending address (`test/e11-05-route-shapes.test.mjs`). Left or disqualified members receive `400 invalid_input`. Those state checks precede parsing or looking up the posted address. From the freeze on it answers paused (E6-03). | E4-02 |
| `GET /verify`, `POST /verify` | Token | GET renders without confirming. The same-origin page script submits the POST once, with a native button when JavaScript is off. A replay returns success. Invalid or expired cards link to `/#join`. From the freeze on, an unused link confirms nothing and the page says that sign-ups are closed (E6-03). | E4-02 |
| `POST /api/resend-verification` | Session + CSRF + Turnstile | Waiting room, Turnstile, session, CSRF and IP-prefix limit precede the member check. A member with a pending address has a visible member-and-address limit and a silent shared address cap. Left or disqualified members receive the e-mail step's `400 invalid_input` message. Signed-in or verified members with no pending address receive the ordinary accepted answer and use neither address bucket. From the freeze on it answers paused (E6-03). | E4-02 |
| `GET /me` | Session (signed-out state without) | Member page: the member's own e-mail status (with a link to `/#join` while no e-mail is confirmed), referral link and completed referrals, marketing preference, leave with a confirmation step, data-request links and sign-out. Reads only the query values `marketing=saved`, `marketing=error`, `leave=confirm` and `leave=error`, and ignores any other. With `member.dashboard` off a session sees the unavailable state and the page reads no member data. No Turnstile. | E5-14 |
| `POST /api/me/marketing`, `POST /api/me/leave` | Session + CSRF | After CSRF, a session whose SteamID64 has no subscriber row receives the same `401 session_required` answer as a request without a session. The check precedes input validation, flag reads and rate limits, and writes nothing. Leave requires a confirmed e-mail. A signed-in or pending member receives `400 invalid_input` with no changes and can request erasure on `/dsr`. With `member.dashboard` off both answer `503 unavailable` and write nothing. A request whose `Accept` header contains `text/html` gets a native `303` (below). | E4-01, E4-02, E5-14 |
| `POST /api/me/steam-recheck` | Session + CSRF | The limited member's re-check (E4-03 decision 3). A session with no member answers `401 session_required`; a member whose `steam_limited` is not `true` gets `400 invalid_input`. Each press counts against the member's `steam.recheckCooldownMinutes` window; within it the answer is `429 rate_limited` with `Retry-After`, and a store failure is `503 unavailable` (fails closed). Steam saying 0 sets `steam_limited = false` and `steam_rechecked_at` and, with `giveaway.open` on, credits the member's Giveaway 1 entries in the same transaction (E4-07): `200 {"status":"lifted"}`; if that accrual fails, nothing changes and the answer is `503 unavailable`. Still limited: `200 {"status":"still_limited"}`, nothing changes. A failed check: `503 unavailable`, nothing changes. With `steam.profile` off: `503 unavailable`. A request whose `Accept` header contains `text/html` gets a native `303` (below) | E4-03 |
| `GET /images/avatar/{hash}` | Session | The session member's own stored Steam avatar (40-hex `avatarhash`), `image/jpeg`, `Cache-Control: private, max-age=86400`. Every other request (no session, another member, a member who left, an unknown or malformed hash, `steam.profile` off) gets the same empty `404` with `Cache-Control: private, no-store` | E4-03 |
| `POST /api/me/giveaway` | Session + CSRF | X post link (`entry=x`, `link`) and Discord code (`entry=discord`, `code`) submissions, granted at once as one `giveaway_entry` row each (PL-OQ-05). After `401 session_required` and `403 csrf_failed`: a session with no member is `401 session_required`; with `giveaway.social_entries` off, `503 unavailable`, writing nothing and using no rate-limit bucket. Then one hit in `giveaway:social:subscriber:<subscriber id>`, at most 5 per 15 minutes, before the link or code is parsed or looked up; over it, `429 rate_limited` with `Retry-After`. Refusals are `400 invalid_input`, each with its own message: a member whom E4-07's accrual would refuse (not verified, `steam_limited = true`, `giveaway.open` off, outside the entry period, or the kind's setting not `1`), a malformed X link, an unknown, used or expired code, an entry the member already has (checked before the code lookup), a Discord user linked to another member, and a member at `campaign.giveaway1.entries.cap`; nothing is stored and no code is used up. Granted: `200 {"status":"accepted"}`. A store failure is `503 unavailable`. A request whose `Accept` header contains `text/html` gets a native `303` (below) | E4-08 |
| `POST /api/discord/interactions` | Discord Ed25519 signature | The bot's command "Verification for giveaway entry" (VF-03). Before the body is used: `X-Signature-Timestamp` must be present, all digits and within 300 seconds of the server clock either way, and `X-Signature-Ed25519` a valid signature over the timestamp and the raw body by `DISCORD_PUBLIC_KEY`; otherwise `401 unauthorized`, storing nothing. With `DISCORD_PUBLIC_KEY` unset: `503 unavailable`. A malformed body or another interaction type: `400 invalid_input`. PING (type 1): `{"type":1}`, whatever the flag. The command: `200` with type 4 and flags 64 (seen only by the person who ran it), carrying a one-time code tied to `member.user.id` and `member.joined_at` (never `data.target_id`), valid for `giveaway.discordCodeTtlMinutes` and replacing that user's earlier code; or, with no code issued, a reply saying why: `giveaway.social_entries` off, another server or `DISCORD_GUILD_ID` unset, no `member.joined_at`, over one hit in `giveaway:discord:user:<user ID hashed with the server-side pepper>` (at most 5 per 60 minutes), or a store failure | E4-08 |
| `GET /r/{CODE}` | — | Partner short link. While `partners.enabled` is on, a live partner code (matched without regard to case) redirects `302` to `/?ref=<CODE>`. Any other code, the flag off or PostgreSQL unavailable redirects `302` to `/`. The route signs nothing: while `referral.enabled` is on, the landing page signs the `?ref=` capture and `POST /auth/steam/start` carries it in the signed state. A member's own referral link is `/?ref=<CODE>` itself | E4-05 |
| `GET /api/leaderboard` | — | Public snapshot: rank, public name, count | E4-12 |
| `GET /api/comparison?price=&competitor=` | — | Comparison figures (if E4-11 chooses the API form) | E4-11 |
| `GET /unsubscribe`, `POST /api/unsubscribe` | Token | One-click unsubscribe | kept |
| `GET\|POST /partners/apply` | Same-origin form and Turnstile for applications. E-mail confirmation uses its token. | The PL-OQ-17 fields, including the required contact method and no-gambling confirmation. Non-e-mail applications retain typed values and return `503 unavailable` when Turnstile times out. E-mail applications keep the stricter limit and fraud flag during an outage. | E4-06 |
| `GET\|POST /partners/signup?t={token}` | Single-use partner link, then verified Steam sign-in | GET displays a private native form. POST begins Steam sign-in. The callback consumes the link only when it binds the partner, once. | E4-06 |
| `GET\|POST /partners/dashboard` | Linked Steam session and CSRF for writes | The partner's own dashboard and the published partner ranking. The signed-out page offers one native Steam sign-in form. All responses use `Referrer-Policy: same-origin`. | E4-06 |
| `GET /giveaway/rules`, `/giveaway/rules/{version}` | — | Published rules | E5-16 |
| `GET /rules` | — | `302` to `/giveaway/rules` with an empty body and no `Set-Cookie` | E5-16 |
| `GET /giveaway/award` | Status token | The winner's read-only status page: the award's state (notified, confirmed, delivered or replaced); no form, nothing collected (FOUNDER-INPUT P-050). `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer` | E4-09 |
| `GET /giveaway/draw` | — | The draw proof: the public evidence of each published draw only (FOUNDER-INPUT P-049); `Cache-Control: no-store` | E4-09 |
| `POST /api/dsr/export`, `POST /api/dsr/delete` | Session + CSRF, or a mailbox link requested with Turnstile | A session acts on its own Steam member, including data held before e-mail verification, and any partner directly linked to that SteamID64 (P-029). An export includes member-specific resend counters only for the subject who used them. A mailbox link binds the confirmed Steam and e-mail-only records present at issuance. Redemption rechecks each bound record against the primary's address and skips those that are no longer live and verified. Pending addresses confer no mailbox access. Fulfilment purges the primary's own tokens and address. Purged export links receive `400 invalid_input`. A delete link that acts on no subject receives the ordinary `200` pending answer. The surviving owner can request a new link. | E4-02 |
| `POST /api/webhooks/{provider}` | Provider signature | E-mail provider events | kept |
| `GET /images/og/{key}.png`, `GET /images/avatar/{id}` | — | Social cards; proxied avatars (E4-03) | E9-02, E4-03 |

Start redirects to `https://steamcommunity.com/openid/login` with exactly `openid.ns=http://specs.openid.net/auth/2.0`, `openid.mode=checkid_setup`, `openid.realm` set to the site origin, `openid.return_to` set to that origin plus `/auth/steam/callback?state=<signed state>`, and `openid.identity` and `openid.claimed_id` both set to `http://specs.openid.net/auth/2.0/identifier_select`.

After the same-origin guard, start and callback check `auth.steam` first and the route's rate limit second. Their failure responses are all `303` redirects with exactly one query parameter.

| Location | Meaning |
|---|---|
| `/?join=error-paused` | Steam sign-in is switched off |
| `/?join=error-rate-limited` | The route's rate limit was exceeded |
| `/?join=error-failed` | `openid_failed` |
| `/?join=error-unavailable` | `unavailable` |
| `/?join=error-challenge` | E-mail step or resend `challenge_failed` or `csrf_failed` |
| `/?join=error-rejected` | E-mail step or resend `invalid_input`, `invalid_email` or `blocked_domain` |

Partner application Turnstile timeouts return 503 with the typed values for Discord, WhatsApp and Telegram. No application, subscriber, fraud flag or event is recorded. E-mail uses the existing stricter limit and challenge-timeout signal.

For signup and resend, an `Accept` header containing `text/html` selects a native `303`. Accepted, paused and `session_required` answers go to `/`. Rate-limited answers go to `/?join=error-rate-limited` with `Retry-After`. Both `unavailable` and `internal` go to `/?join=error-unavailable`. Other errors use the locations above. Requests without `text/html` receive the route's JSON status and body. Both formats perform the same work.

E2-05 removes age confirmations. The e-mail step refuses `age_policy` and `giveaway_opt_in` with `invalid_input` before sending an accepted response, including on repeat submissions. Marketing changes refuse `marketing_age_affirmed`. The partner application and giveaway award checks refuse `age_confirmed`.

For `POST /api/me/marketing` and `POST /api/me/leave`, an `Accept` header containing `text/html` selects a native `303` with `Cache-Control: no-store` (`src/server/subscriber/me-answer.ts`, E5-14). Marketing: success goes to `/me?marketing=saved`, `session_required` to `/me`, and every other error to `/me?marketing=error`. Leave: success goes to `/me`, `session_required` to `/me`, and every other error to `/me?leave=error`. A `rate_limited` answer keeps its `Retry-After`. No location carries any other parameter or member data. Requests without `text/html` receive the route's JSON status and body unchanged. Both formats perform the same work.

For `POST /api/me/giveaway` the native `303` goes to `/me?giveaway=<state>`: `x-granted`, `discord-granted`, `not-eligible`, `invalid-link`, `invalid-code`, `already-entered`, `discord-taken`, `cap-reached`, `rate-limited` (with `Retry-After`), `unavailable` (flag off) or `error` (a CSRF or store failure); `session_required` goes to `/me` (E4-08).

For `POST /api/me/steam-recheck` the native `303` goes to `/me?steam=lifted`, `/me?steam=limited` (still limited), `/me?steam=failed` (the check, or its store, failed) or `/me?steam=cooldown` (with `Retry-After`), and to `/me` for every other refusal (`src/server/subscriber/me-answer.ts`, E4-03).

Sign-out returns `429 rate_limited` with `Retry-After` before checking the session. A missing session returns `401 session_required` before the CSRF check. An invalid CSRF token returns `403 csrf_failed`.

## Admin routes

Credential + TOTP (kept). Members by SteamID64 or e-mail; referrals void/unvoid; partners lifecycle with the new kinds; fraud review; draw; health; source report; CSV export with SteamID64 columns. Removed: trust-ledger, coupon, price and hand-off routes. Tickets E8-01, E4-06, E8-02, E4-09.

Every admin route requires the bearer credential and the `X-Velskins-TOTP` code; a request without both answers `401 unauthorized` with `WWW-Authenticate: Bearer realm="Velskins admin"`, never saying which part failed. The site-wide same-origin guard runs first, so a cross-site form post answers `403`, and an unknown or removed `/api/admin/` path answers `404` with or without a credential (E2-02 item 9).

**Admin write limit (E8-01).** Every `/api/admin/` request other than `GET` and `HEAD`, the member lookup included, consumes one hit in the bucket `admin:write:ip:<hashed prefix>` before the credential is checked: the client address is truncated (IPv4 /24, IPv6 /64) and hashed with the server-side pepper, and the full address is never stored, logged or returned. The limit is 60 requests per 15-minute window (`adminWriteLimit` and `adminWriteWindowMs` in `src/server/admin-auth/write-limit.ts`). The 61st request in the window answers `429 rate_limited` with `Retry-After`, whatever its credential. When the client address cannot be read or truncated, the limiter is not wired, or the bucket store fails, the request answers `503 unavailable` and nothing runs. `GET` and `HEAD` admin requests use no bucket.

| Route | Body or query | Answer | Ticket |
|---|---|---|---|
| `POST /api/admin/members/lookup` | JSON with exactly one of `steam_id64` (a 17-digit string, never a number) or `email`; both, neither, another field or a malformed value answer `400 invalid_input` | `200 { "member": { "steam_id64", "status", "email" } }`, where `email` is the verified address or `null`; no match answers `200 { "member": null }` | E8-01 |
| `POST /api/admin/referrals/void`, `POST /api/admin/referrals/unvoid` | `{ "steam_id64", "reason" }`: the referred member's SteamID64 (a 17-digit string) and a one-line reason of 1 to 200 characters with no e-mail or IP address | The referral, the referrer's confirmed count and the giveaway entry outcome. A SteamID64 that names no member answers `400 invalid_input` as an unknown subscriber does | E11.7-02, E8-01 |
| `GET /api/admin/partners/{id}` | — | The partner, its referral counts and its `flagged_referrals`; each entry carries `referred_id`, `referred_steam_id64` (the referred member's SteamID64 as a string, or `null` when the referred subscriber has none), `state`, `voided` and `flag_kinds`, never an e-mail | E11.7-06, E8-01 |
| `POST /api/admin/partners/{id}/approve` | `{ "type", "code" }` | Approves with a founder-chosen kind and inactive code. Missing, malformed, reserved or taken values and old-form applications receive `400 invalid_input`. | E4-06 |
| `POST /api/admin/partners/{id}/signup-link` | Empty body or empty JSON object | `200 { "signup_url" }` with `Cache-Control: no-store` for an eligible, unlinked partner with a signed contract. A linked partner receives `400 invalid_input`, without a write or issuance audit row. | E4-06 |
| `POST /api/admin/partners/{id}/code` | `{ "code" }` | Replaces the code, retires its old registry row permanently, and preserves attribution. The new code uses the normal activation path. A partner without a current code, or a malformed, reserved or case-insensitively registered code, receives `400 invalid_input` without any registry or audit write. | E4-06 |
| `POST /api/admin/giveaway/activity-check` | Empty body or `{}` | `200 { "activity_check": { "completed": true } }`; writes `giveaway.activity_check_completed` with the actor. Already recorded answers `400 invalid_input`; `giveaway.open` off answers `503 unavailable` | E4-09 |
| `POST /api/admin/giveaway/entries/{id}/review` | `{ "decision": "kept" }` or `{ "decision": "excluded", "reason" }`; the reason is one line of 1 to 200 characters with no e-mail or IP address, required for an exclusion | `200 { "entry_review": { "entry_id", "decision" } }`; writes `giveaway.entry_kept` or `giveaway.entry_excluded` with the actor. An unknown entry, an entry that is not a referral entry, one already reviewed, or a review after the activity check or a draw snapshot answers `400 invalid_input` | E4-09 |
| `POST /api/admin/giveaway/awards/{id}/check` | `{ "check", "outcome" }`: `check` is `identity` or `trade`, `outcome` is `passed` or `failed` | `200 { "award_check": { "award_id", "check", "outcome" } }`; writes `giveaway.award_checked` with the actor. A passed identity check confirms the award. A check already recorded, an identity check on an award that is not notified, a trade check on an award that is not confirmed, or a trade check before the hold ends answers `400 invalid_input` | E4-09 |
| `POST /api/admin/giveaway/awards/{id}/replace` | `{ "reason" }`: one of `identity`, `x_entry`, `discord_entry`, `trade` | `200 { "award_replacement": { "award_id", "reason" } }`; records the candidate as replaced with the reason and actor and writes `giveaway.award_replaced`; the prize is then drawn again through `POST /api/admin/draw`. `identity` and `trade` need that check recorded as failed first; an award that is not notified or confirmed answers `400 invalid_input` | E4-09 |
| `POST /api/admin/giveaway/activity-import` | A `text/csv` body: the activity file ([format](../modules/giveaway.md#rules-close-and-draw-e4-09)), at most 8 MiB and 100,000 data rows | `200 { "activity_import": { "rows", "listed", "unchanged" } }`. A new file replaces the list and writes `giveaway.activity_imported` with the actor; the same file as the latest import answers `unchanged: true` and writes nothing. Any refusal answers `400 invalid_input`, its `message` naming the failing line and nothing from the file: a malformed file, another content type, a file too large, before the close of entries, or after the activity check or a draw snapshot. `giveaway.open` off answers `503 unavailable` | E8-03 |
| `GET /api/admin/giveaway/activity-import` | Optional `cursor`: the previous page's `next_cursor` | `200 { "activity_list": { "imported_at", "entries": [{ "entry_id", "referred_steam_id64", "decision" }], "next_cursor" } }`, 500 entries a page in entry order; `referred_steam_id64` is read through the entry's referral (a string, or `null`), `decision` is `kept`, `excluded` or `null`. Read-only. Another query answers `400 invalid_input`; `giveaway.open` off answers `503 unavailable` | E8-03 |
| `GET /api/admin/giveaway/awards/{id}` | — | `200 { "award_review": { "award_id", "x_post_url", "discord", "x_post_outcome" } }`: E4-08's stored X link or `null`; the draw check's `member`, `not_member`, `unknown` or `not_linked`; `passed`, `failed` or `null`. Read-only. An unknown award answers `400 invalid_input`; `giveaway.open` off answers `503 unavailable` | E8-03 |
| `POST /api/admin/giveaway/awards/{id}/x-post` | `{ "outcome" }`: `passed` or `failed` | `200 { "x_post_check": { "award_id", "outcome" } }`; writes `giveaway.award_checked` with detail `{ "check": "x_post", "outcome" }` and the actor. An award that is not notified or confirmed, or one with an outcome already recorded, answers `400 invalid_input`; `giveaway.open` off answers `503 unavailable` | E8-03 |
| `GET /api/admin/export.csv` | — | The admin CSV below, `attachment; filename="velskins-waitlist.csv"` | E10-04, E8-01 |

Sign-up link issuance is the sole token exception in admin responses. The issue response returns the newly issued URL once. The server stores only the token hash and records `partner.signup_link_issued` with the actor, partner and time, with empty detail. Replacing a link invalidates the prior one. A link cannot be read back or used to rebind a partner.

The member lookup matches a SteamID64 to the Steam member with exactly that `steam_id64`, whatever its status. An e-mail is normalised first and matches only the Steam member whose address is verified (`verified_at` set; at most one, by `uq_subscriber_steam_verified_address`); a pending, unconfirmed or historical holder of the address is never returned. The answer never carries a token, an IP, a pending address or any other column. Every lookup writes one `subscriber.looked_up` audit row with the actor, `subject_type` `subscriber` and `subject_id` the matched subscriber's id or `unknown`, and a detail holding only `identifier` (`steam_id64` or `email`) and `matched`; the submitted SteamID64 or e-mail is never written to the audit log, a log or a URL. The command line's `members lookup <steam-id64|email>` posts the same body.

### Admin CSV

`GET /api/admin/export.csv` streams the verified, unsuppressed members, ordered by internal id, in pages of at most 500 rows from one read-only snapshot, and audits the run as `export.run` with the row count. The header is `email,email_normalised,referral_code,confirmed_referrals,source,marketing_consent_at,marketing_consent_version,marketing_consent_source,steam_id64`.

**Per-row payload:**

| Field | Value |
|---|---|
| `email` (raw) | The verified address as submitted |
| `email_normalised` | The normalised address |
| `referral_code` | The member's referral code, or empty |
| `confirmed_referrals` | The member's confirmed referral count |
| `source` | The signup source, or empty |
| `marketing_consent_at` | ISO 8601 time of marketing consent, or empty |
| `marketing_consent_version` | The consent text version, or empty |
| `marketing_consent_source` | Where consent was given, or empty |
| `steam_id64` (text) | The member's own SteamID64, written as text, never a number |

**Admin CSV encoding.** UTF-8, CRLF line endings, one header row. A `null` value is an empty field; a field containing a comma, a double quote, a CR or an LF is wrapped in double quotes, with each double quote doubled. No IP, token or country column exists.

## What is not built

A public API; any write into the main platform; any endpoint that returns a member count, position or rank to someone other than that member (the public leaderboard excepted).
