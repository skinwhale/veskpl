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
5. Every waiting state expires: OpenID state (minutes), nonces, sessions, unverified e-mail.

## States of a member

`signed_in` (SteamID64 known, no e-mail) → `pending` (e-mail given, unverified) → `verified` → `left` (or erased by DSR). Expiry returns `pending` to `signed_in` (the e-mail is cleared) per the copied ladder.
