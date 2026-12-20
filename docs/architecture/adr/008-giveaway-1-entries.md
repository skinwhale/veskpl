# ADR-008 — Giveaway 1 entry model

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara entries came from verification and referral tiers under its own rules. BP §8.4 defines Giveaway 1: about $1,500 skin funded by Velskins; 1 entry for joining (Steam sign-in and verified e-mail); 1 per referred friend who joins and verifies, maximum 3; 1 for sharing on X; 1 for joining Discord; maximum about 10; drawn a few weeks after launch; activity and linked-account checks; winners verified; 37-day prize hold. BG §7.4: non-limited Steam account and verified e-mail; no Instagram, TikTok or YouTube entries; audited draw.

**Decision.** Entry kinds `join`, `referral`, `x_share`, `discord_join`, valued and capped by `campaign.giveaway1.entries.*`. Entries accrue only to verified members with a non-limited account, are idempotent per (member, kind, source), and stamp the rules version and hash. The copied drand-based draw is kept for the audited, reproducible draw.

**Consequences.** E4-07, E4-08, E4-09.

**Sources.** BP §8.4 · BG §4.5, §7.4.
**Open parts.** X/Discord verification (PL-OQ-05, answered in part 2026-12-20: instant entries, checked for a drawn winner), prize, date and procedure details (PL-OQ-06), activity check (OQ-18), KYC (OQ-03), fulfilment (OQ-42).
