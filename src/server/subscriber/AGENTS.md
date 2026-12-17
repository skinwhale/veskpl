# AGENTS.md — `src/server/subscriber`

Module rules, stricter than the root `AGENTS.md`. Spec: [`docs/modules/identity.md`](../../../docs/modules/identity.md). Human review required.

1. A member is created only from a verified Steam OpenID response (`src/server/steam/`, after E4-01). The SteamID64 is a `string`; never parse it to a number.
2. **Verified member = SteamID64 set and e-mail verified.** Use the single `isVerifiedMember` predicate from `src/server/db/`; never write your own.
3. Normalise the e-mail before any uniqueness check. One verified e-mail per member and per normalised address; a conflicting attempt gets the ordinary response and a fraud flag.
4. No response reveals whether an e-mail or a SteamID64 is known.
5. Marketing consent is separate from giveaway entry; entry never depends on it.
6. Every waiting state expires (the copied reminder and expiry ladder).
7. DSR export and erasure cover Steam data and sessions.
