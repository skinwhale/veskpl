# Module: identity (steam, session, subscriber, verification)

Status: authoritative for the target. Tickets E4-01, E4-02, E4-03, E2-05. ADR-001, ADR-002.

## Responsibilities

- `src/server/steam/` — `SteamOpenIdProvider` (build request, verify response with `check_authentication`, nonce replay, claimed-ID format per VF-01) and `SteamProfileProvider` (persona, avatar and `profilestate` from the Web API, ban flags, the limited flag from the community XML page, and its re-check when a limited member asks for one (PL-OQ-12); Velskins' own key; E4-03, VF-02).
- `src/server/session/` — create, rotate, resolve and end member sessions; CSRF tokens; purge.
- `src/server/subscriber/` — the member: created at first Steam sign-in (by E4-02; E4-01 creates only the session, plan E4-01 item 1); the e-mail step (normalise, blocklist, MX, uniqueness of verified e-mail); reminders and expiry of unverified e-mail; marketing consent; leaving; DSR hooks.
- `src/server/verification/` — e-mail verification tokens (hashed, single use, replay returns success).

## Invariants

1. A **verified member** = `steam_id64` set and e-mail verified. One predicate, `isVerifiedMember`, in `src/server/db/`; every consumer uses it.
2. The SteamID64 is only ever taken from a verified OpenID response; stored and compared as text.
3. One verified e-mail per member and per address; a second SteamID64 trying to verify a verified address gets the ordinary response and a fraud flag.
4. Session tokens, verification tokens and nonces are stored hashed or single-use; none is logged.
5. Every waiting state expires. OpenID state and its pre-authentication cookie last 15 minutes (`Max-Age=900`). State contains only the accepted referral capture (`ref` and `utm` unchanged, or no capture), the submitted referral (`code` in the registry format and `method` `link` or `code`, under a strict schema, or none), the limited-account acknowledgement (the SteamID64 of the session that pressed "continue", or none; E4-03, founder decision 2026-12-29, P-027), the partner sign-up link ID when signing in through that link (E4-06), the cookie value's SHA-256 hash, issue time and expiry. Both referral parts are carried only while `referral.enabled` is on (E4-05). The state stays hidden from Steam (founder decision 2026-12-29, P-013): it encrypts the contents with AES-256-GCM using a fresh 12-byte IV, then signs the encrypted envelope with HMAC-SHA256. Both 32-byte keys come from HKDF-SHA256 with `REFERRAL_SIGNING_SECRET`, an empty salt and distinct info labels: `velskins/openid-state-enc/v1` for encryption and `velskins/openid-state/v1` for signing. The callback checks the signature in constant time before decryption, validates the capture, and checks the binding hash in constant time. The pre-authentication value is never stored and cannot resolve a session. Rotation of the secret ends in-flight sign-ins. A response nonce older than five minutes is rejected and the single-use nonce remains recorded until it is past that window. Sessions expire on the earlier of their absolute or idle deadline, and unverified e-mail follows its own expiry ladder.
6. Start, callback and sign-out each have a separate 10-request bucket per hashed IP prefix per 15 minutes. Steam verification has a five-second deadline. The provider validates the direct reply with Zod using the namespace and `is_valid` fields recorded in VF-01. A valid reply with `is_valid:false` is an invalid assertion. A malformed direct reply is provider unavailability. Provider failures open an outage, with one P2 and escalation to one P1 when a failure occurs at least 15 minutes later. A verified Steam answer closes it.

## States of a member

`signed_in` (SteamID64 known, no e-mail) → `pending` (e-mail given, unverified) → `verified` → `left` (or erased by DSR). Expiry returns `pending` to `signed_in` and clears the address and pending marketing consent per the copied ladder. The pending marketing consent is cleared at expiry (founder decision 2026-12-29, P-016). Scheduled and final reminders deduplicate within each pending submission. After expiry, a new submission starts its own ladder.

First sign-in records the accepted capture's campaign tags and whether it held an accepted referral code. While `referral.enabled` is on, it also writes the first-touch referral edge in the same transaction (`referral.md`). Repeat sign-ins write no edge. They and e-mail submissions leave those fields intact. A pending member submitting another address sees the masked address already stored. The request changes no member fields, mail, token or fraud flag.

The landing page renders the native resend form in the E-mail sent state. After an accepted island submission, the JoinBlock activates its inert resend template before starting the existing resend timer.

Left and disqualified members keep their state at sign-in, go to `/me` and see the signed-in, no-e-mail JoinBlock on the landing page. With the e-mail step enabled, signup and resend reject their requests with `400 invalid_input`, or a native `303` to `/?join=error-rejected`. Signed-in or pending members can request erasure on `/dsr`. Leave returns `400 invalid_input` for them until they verify. Erasure begins by ending the member's sessions in the same transaction. The callback refuses to sign in a member whose erasure is pending.

Under the founder's decision of 2026-12-29 (P-029), an export through the partner application's confirmed mailbox includes that application with the linked SteamID64 redacted. A request through the linked Steam session includes the linked partner record and that session's own SteamID64. A deletion through that session purges the partner record and clears the Steam link while queuing the member's erasure.

The site keeps a Steam-only member until they give an e-mail, leave after verification, are erased, or the pre-launch database is deleted (PL-OQ-15 (d); founder decision 2026-12-29, P-015). There is no member expiry job. The session expires and signing in again returns the visitor to the same member.

## The freeze (E6-03)

From `getFreezeAt()` (`launch.at` minus 24 hours; `null` while `launch.at` is empty) no one becomes a member or a verified member, by the server's clock and whatever the flags say. Founder decision 2026-12-28, PL-OQ-15.

- `completeVerificationInTransaction` is the only place a member becomes verified. On an unused token it throws `SignupsClosedError` from the freeze on, so the transaction rolls back and the token stays unspent. A token already used still answers as success. A partner's confirmation goes through the same code and answers paused.
- The Steam callback creates no member, referral or session for a SteamID64 with no member and redirects to `/?join=error-closed`. An existing member signs in as before.
- `POST /api/signup` and `POST /api/resend-verification` answer paused; the limited-account re-check answers as switched off; verification reminders stop. The final reminder can be sent only in the 24 hours before the freeze.

## Steam profile and the joining gate (E4-03)

Behind `steam.profile` (default off). `SteamProfileProvider` (`src/server/steam/profile.ts`, VF-02) reads persona, avatar hash and `profilestate` from `GetPlayerSummaries`, the ban flags from `GetPlayerBans`, and `isLimitedAccount` from `https://steamcommunity.com/profiles/<id>/?xml=1&nocache=<unique>`, each with a five-second deadline and a size cap. JSON answers are validated with Zod; the XML page is read strictly (one `<profile>` root, CDATA and comments removed, the SteamID64 must match, `isLimitedAccount` exactly once, `0` or `1`). Any HTTP error, timeout, unreadable answer, missing field or vanished page is "could not be checked": one sanitized P3 log line with no SteamID64, URL or key. Without `STEAM_WEB_API_KEY` every check fails, with one P2 alert per process start.

**The joining gate** runs in `GET /auth/steam/callback` for a SteamID64 with no member, before any row is written. The three calls run at once.

1. No `profilestate` → the callback consumes the nonce only. No member, no session, no capture; the pre-authentication cookie is cleared; `303` to `/?join=steam-no-profile`, where the join block asks the visitor to set up a community profile and sign in again (decisions 1 and 7).
2. `isLimitedAccount` 1 → option C, founder decision 2026-12-29 (P-027): the callback consumes the nonce and creates only the member session (no member, no pending row, no stored capture), then `303` to `/?join=steam-limited`. On `/`, a session with no member gets the limited-account step: what a limited account is, Steam's page on lifting the limit, that the member will not be eligible for giveaways, `contact.email`, "continue" and "cancel". "Continue" posts `steam_limited_ack=yes` to `POST /auth/steam/start`, which carries the session's SteamID64 in the signed state; the returning callback runs the checks again, and the acknowledgement counts only when the returning SteamID64 is the same. The member is then created with `steam_limited = true` and `steam_limited_ack_at`. "Cancel" is the existing sign-out. A referral the visitor arrived with is not kept across the step.
3. `isLimitedAccount` 0 → the member joins with `steam_limited = false`. A private profile is treated exactly like a public one.
4. Either check fails → the member joins with no message and `steam_limited = null`, which counts as eligible (decision 4).

Persona, avatar hash, ban flags and `steam_checked_at` are stored with the member. The ban flags change nothing (decision 5).

**Refresh.** When an existing member signs in and `steam_checked_at` is older than `steam.profileRefreshHours` (or unset), the callback's redirect is decided first; then persona, avatar and ban flags are fetched again from `GetPlayerSummaries` and `GetPlayerBans` only. There is no XML call and no sweep. `steam_checked_at` records the last attempt, so Steam is asked at most once per window.

**`steam_limited`** is written once at joining. A database trigger lets it change only from `true` to `false`, together with `steam_rechecked_at`, which only the member's re-check writes; `steam_limited_ack_at` is write-once.

**The re-check** (decision 3, amended 2026-12-20): a member with `steam_limited = true` sees "Not eligible for giveaways", Steam's instructions and a re-check button on `/me`. `POST /api/me/steam-recheck` (session and CSRF) counts the press against the member's cooldown in `rate_limit_bucket` (`steam-recheck:member:<id>`, `steam.recheckCooldownMinutes`, fails closed), reads the XML flag again, and sets `steam_limited = false` and `steam_rechecked_at` only when Steam says 0. The lift credits the member's Giveaway 1 entries in its own transaction, so both commit or neither does ([`giveaway.md`](giveaway.md), E4-07). Still limited, or a failed check, changes nothing, and `/me` says which. The site never re-checks by itself.

**The avatar** is fetched once per hash from `https://avatars.steamstatic.com/<hash>_full.jpg` after the sign-in's redirect is decided, checked to be a JPEG of at most 128 KiB, and kept in `steam_avatar`. `GET /images/avatar/<hash>` serves it with `Cache-Control: private` only to the session of the current member who holds that hash; every other request gets the same 404. A database trigger deletes a hash's row once no current member holds it (leaving, erasure, a changed avatar). No page hot-links Steam's image host. The header and `/me` show the persona and the stored avatar; without a persona, or with the flag off, they show "Signed in".

**With `steam.profile` off** the callback makes no Steam call and has no gate: members are created as E4-02 creates them, with `steam_limited = null`. The avatar route answers 404, the re-check button is hidden and its route answers `503 unavailable`. A member already marked limited keeps the notice without the button, and a visitor at the limited step can still continue or cancel.

Export and erasure: the seven Steam columns are part of the `subscriber` row; erasure clears them, and the subject's stored avatar is exported and deleted with them (identity rule 7).
