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
5. Every waiting state expires. OpenID state and its pre-authentication cookie last 15 minutes (`Max-Age=900`). State contains only the accepted referral capture (`ref` and `utm` unchanged, or no capture), the submitted referral (`code` in the registry format and `method` `link` or `code`, under a strict schema, or none), the cookie value's SHA-256 hash, issue time and expiry. Both referral parts are carried only while `referral.enabled` is on (E4-05). FOUNDER-INPUT P-013 encrypts the contents with AES-256-GCM using a fresh 12-byte IV, then signs the encrypted envelope with HMAC-SHA256. Both 32-byte keys come from HKDF-SHA256 with `REFERRAL_SIGNING_SECRET`, an empty salt and distinct info labels: `velskins/openid-state-enc/v1` for encryption and `velskins/openid-state/v1` for signing. The callback checks the signature in constant time before decryption, validates the capture, and checks the binding hash in constant time. The pre-authentication value is never stored and cannot resolve a session. Rotation of the secret ends in-flight sign-ins. A response nonce older than five minutes is rejected and the single-use nonce remains recorded until it is past that window. Sessions expire on the earlier of their absolute or idle deadline, and unverified e-mail follows its own expiry ladder.
6. Start, callback and sign-out each have a separate 10-request bucket per hashed IP prefix per 15 minutes. Steam verification has a five-second deadline. The provider validates the direct reply with Zod using the namespace and `is_valid` fields recorded in VF-01. A valid reply with `is_valid:false` is an invalid assertion. A malformed direct reply is provider unavailability. Provider failures open an outage, with one P2 and escalation to one P1 when a failure occurs at least 15 minutes later. A verified Steam answer closes it.

## States of a member

`signed_in` (SteamID64 known, no e-mail) → `pending` (e-mail given, unverified) → `verified` → `left` (or erased by DSR). Expiry returns `pending` to `signed_in` and clears the address and pending marketing consent per the copied ladder. FOUNDER-INPUT P-016 records the admission policy on the first accepted e-mail step, including a refused address, and keeps that policy and the giveaway tick at expiry. Scheduled and final reminders deduplicate within each pending submission. After expiry, a new submission starts its own ladder.

First sign-in records the accepted capture's campaign tags and whether it held an accepted referral code. While `referral.enabled` is on, it also writes the first-touch referral edge in the same transaction (`referral.md`). Repeat sign-ins write no edge. They and e-mail submissions leave those fields intact. A pending member submitting another address sees the masked address already stored. The request changes no member fields, mail, token or fraud flag.

The landing page renders the native resend form in the E-mail sent state. After an accepted island submission, the JoinBlock activates its inert resend template before starting the existing resend timer.

Left and disqualified members keep their state at sign-in, go to `/me` and see the signed-in, no-e-mail JoinBlock on the landing page. With the e-mail step enabled, signup and resend reject their requests with `400 invalid_input`, or a native `303` to `/?join=error-rejected`. Signed-in or pending members can request erasure on `/dsr`. Leave returns `400 invalid_input` for them until they verify. Erasure begins by ending the member's sessions in the same transaction. The callback refuses to sign in a member whose erasure is pending.

FOUNDER-INPUT P-015 keeps a Steam-only member until they give an e-mail, leave after verification, are erased, or the pre-launch database is deleted (PL-OQ-15 (d)). There is no member expiry job. The session expires and signing in again returns the visitor to the same member.
