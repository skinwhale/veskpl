# Module: giveaway (Giveaway 1)

Status: authoritative for the target; open parts in ADR-008. Tickets E2-05, E4-07, E4-08, E4-09, E5-07, E8-03.

## Responsibilities

Entry accrual (`join`, `referral` up to 3, `x_share`, `discord_join`, cap 10 — values from settings; the X and Discord entries granted at once from the member's dialog, the Discord code checked by the site, a drawn winner's X post and server membership checked at the draw: PL-OQ-05, E4-08), eligibility (verified member, Steam account not limited when it joined or at the member's later re-check (E4-03, PL-OQ-12; `steam_limited` `false` or `null`; after the re-check the member's earlier referred friends count, up to the cap), no age condition (PL-OQ-13, answered 2026-12-20; E2-05 removed the copied age policy, the 18+ giveaway box and the winner's age confirmation, so accrual, reconciliation, the draw and the award checks read no age field, and a replaced candidate's reason is one of `sanctions`, `skill`, `deadline`, `erasure`)), rules versions and hashes, the audited draw (drand beacon, snapshot hash, reproducible), top-twenty review, winner verification and the 37-day hold, the award flow, the draw proof.

## Invariants

1. No entry for an unverified member or one with `steam_limited = true`; no double credit under concurrency (unique per member, kind, source).
2. Every entry stamps the rules version and hash in force.
3. Entry never depends on marketing consent.
4. A draw is published only when it reproduces from its seed and snapshot hash.
5. No code path sets `disqualified` without a recorded human actor.
6. Rules are published before entries open and never changed; a change is a new version (BG §4.5).

## Not this module

Giveaway 2 and the referral competition are announced here but run on the main platform after launch ([`campaigns.md`](campaigns.md)).
