# Verify-first records

Status: index. A Verify-first item is a fact the documents assume but nobody has checked; a ticket that needs it stops until its record exists (`AGENTS.md` §4).

| ID | Subject | Ticket | Needed by | Status |
|---|---|---|---|---|
| [VF-01](VF-01-steam-openid.md) | Steam OpenID 2.0: request and response fields, `check_authentication`, claimed-ID format, nonce | E1-04 | E4-01 | Done 2026-12-19 |
| [VF-02](VF-02-steam-profile-and-limited-accounts.md) | Steam profile data and limited-account detection with Velskins' own key | E1-04 | E4-03 (with OQ-21) | Done 2026-12-19 |
| [VF-03](VF-03-discord-interactions.md) | Discord interactions: signature, private reply, guild-member lookup | E4-08 | E4-08 | Done 2026-12-28. Historical record: E4-13 removed the Discord entry and the Discord winner condition |

Each record states, per finding, **verified**, **not verified** or **contradicts TD**, with raw responses where every personal value is replaced by a fake of the same shape. No key, token or real SteamID64 appears in a record.
