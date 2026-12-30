# ADR-008 — Giveaway 1 entry model

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara entries came from verification and referral tiers under its own rules. BP §8.4 defines Giveaway 1: about $1,500 skin funded by Velskins; 1 entry for joining (Steam sign-in and verified e-mail); 1 per referred friend who joins and verifies, maximum 3; 1 for sharing on X; 1 for joining Discord; maximum about 10; drawn a few weeks after launch; activity and linked-account checks; winners verified; 37-day prize hold. BG §7.4: non-limited Steam account and verified e-mail; no Instagram, TikTok or YouTube entries; audited draw.

**Decision.** Entry kinds `join`, `referral`, `x_share`, valued and capped by `campaign.giveaway1.entries.*`. Entries accrue only to verified members with a non-limited account, are idempotent per (member, kind, source), and stamp the rules version and hash. The copied drand-based draw is kept for the audited, reproducible draw.

**Consequences.** E4-07, E4-08, E4-09, E4-13, E4-14.

**No Discord entry (PL-OQ-06, amended 2026-12-29).** Joining the Discord earns no entry, and a winner need not be a Discord member. E4-13 removes the `discord_join` kind, the bot's codes and the winner's Discord check; its migration refuses while any Discord entry, draw snapshot row or award record exists.

**Entering with a country of residence (PL-OQ-06, amended 2026-12-29; E4-14, D-273).** Nobody is entered automatically. A member enters Giveaway 1 by an own action on `/me` that states the country they live in, stored once with the time and the rules version and hash in force (`giveaway_entry_country`). Only a member whose stored country is in `campaign.giveaway1.openCountries` holds entries: no entry of any kind (joining, referral or X) accrues before the member has entered, and on entering the joining entry and the friends who already count are credited by the one accrual path. Whether a country is open is judged against the current list every time it is read (accrual, the X entry, reconciliation, the draw population, the top-twenty ranking), never fixed at the answer: a country added later is credited at the next reconciliation, and a country removed later takes its members out of the draw and the ranking while their rows stay. A friend counts for the inviter as before; the friend's country is not looked at. While the list is empty, `giveaway.open` cannot be switched on (stand-in P-056). The waitlist stays open to every country, and the country is never guessed from an IP address.

**Age confirmation (PL-OQ-13, answered 2026-12-20).** Steam's own age requirement applies. E2-05 removes the copied giveaway opt-in and age checks from accrual, reconciliation, the draw and award verification.

**Sources.** BP §8.4 · BG §4.5, §7.4.
**Open parts.** Fulfilment (OQ-42). Answered 2026-12-27: the activity check (OQ-18: a file from the marketplace, checked by a person before the draw). Answered 2026-12-20: X/Discord verification (PL-OQ-05: entries at once, the Discord code checked by the site, a drawn winner checked); prize, date, procedure and winner checks (PL-OQ-06; the founder checks the winner's identity by hand in place of OQ-03's KYC); a limited member's re-check, after which their earlier referred friends count (PL-OQ-12).

**Checklist presentation (E5-07, D-264).** The landing page and member dashboard show verified members their own non-voided ledger counts by method. The published state links to the public draw proof and carries no winner identity or award state (P-054).
