# ADR-008 — Giveaway 1 entry model

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara entries came from verification and referral tiers under its own rules. BP §8.4 defines Giveaway 1: about $1,500 skin funded by Velskins; 1 entry for joining (Steam sign-in and verified e-mail); 1 per referred friend who joins and verifies, maximum 3; 1 for sharing on X; 1 for joining Discord; maximum about 10; drawn a few weeks after launch; activity and linked-account checks; winners verified; 37-day prize hold. BG §7.4: non-limited Steam account and verified e-mail; no Instagram, TikTok or YouTube entries; audited draw.

**Decision.** Entry kinds `join`, `referral`, `x_share`, `discord_join`, valued and capped by `campaign.giveaway1.entries.*`. Entries accrue only to verified members with a non-limited account, are idempotent per (member, kind, source), and stamp the rules version and hash. The copied drand-based draw is kept for the audited, reproducible draw.

**Consequences.** E4-07, E4-08, E4-09.

**Age confirmation (PL-OQ-13, answered 2026-12-20).** Steam's own age requirement applies. E2-05 removes the copied giveaway opt-in and age checks from accrual, reconciliation, the draw and award verification.

**Sources.** BP §8.4 · BG §4.5, §7.4.
**Open parts.** Fulfilment (OQ-42). Answered 2026-12-27: the activity check (OQ-18: a file from the marketplace, checked by a person before the draw). Answered 2026-12-20: X/Discord verification (PL-OQ-05: entries at once, the Discord code checked by the site, a drawn winner checked); prize, date, procedure and winner checks (PL-OQ-06; the founder checks the winner's identity by hand in place of OQ-03's KYC); a limited member's re-check, after which their earlier referred friends count (PL-OQ-12).

**Checklist presentation (E5-07, D-264).** The landing page and member dashboard show verified members their own non-voided ledger counts by method. The published state links to the public draw proof and carries no winner identity or award state (P-054).
