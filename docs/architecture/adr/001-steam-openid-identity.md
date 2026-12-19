# ADR-001 — Steam OpenID identity; SteamID64 is the member key

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara identified people by e-mail. Velskins' waitlist is joined by signing in with Steam, then giving an e-mail (BP §8.4); the main platform identifies users by SteamID64 and imports pre-launch attribution by SteamID64 (TD §15, main spec §2.1).

**Decision.** A member is identified by the SteamID64 from a Steam OpenID 2.0 response the server verified: claimed ID matches `https://steamcommunity.com/openid/id/<17 digits>`, `openid.return_to` equals the expected URL, the nonce is fresh and unused, and `check_authentication` with Steam returns `is_valid:true` (TD §17). The SteamID64 is a `string` in TypeScript and `text` in PostgreSQL. The e-mail is a second, verified attribute. A **verified member** has both.

**Consequences.** A new `steam` provider module; `subscriber.steam_id64` unique; every "verified" predicate requires both; the copied e-mail-first signup becomes the e-mail step. The exact parameters are recorded by Verify-first VF-01 (E1-04) before E4-01.

**Sources.** BP §8.4 · TD §15, §17 · main spec §2.1.
**Open parts.** None. Profile data and the limited-account check were settled when main OQ-21 was answered on 2026-12-19 (E4-03 founder decisions; evidence VF-01, VF-02).
