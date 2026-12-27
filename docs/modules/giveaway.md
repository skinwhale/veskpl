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

## Accrual (E4-07)

- **One accrual path** (`src/server/giveaway/accrue.ts`, SQL in `src/server/db/giveaway-entry.ts`) serves verification, the reconciliation and the re-check. Under the member's row lock it credits an entry only to a verified member whose `steam_limited` is `false` or `null`, inside the entry period, while the kind's setting is `1`, below `referralMax` credited friends for a referral and below `cap` entry rows. The unique key on (member, kind, source) keeps it idempotent; each credited entry fires `giveaway_entered` once with its `method`, after the commit, and stamps the rules version and hash in force. E4-07 adds no migration: migration 0026's one-unit rows and the existing unique keys are its constraints.
- **Entry settings.** `campaign.giveaway1.entries.join` and `campaign.giveaway1.entries.referralPerFriend` accept only `0` or `1` (`src/server/settings/schema.ts`): an entry row is one unit (migration 0026), so the value only switches the kind on or off. `referralMax` counts credited friends, and `cap` counts a member's entry rows; the draw counts one ticket per row.
- **Counting towards the limits** (FOUNDER-INPUT P-034): every `giveaway_entry` row counts towards `referralMax` and `cap`, voided or not, so a void (a referral void or an erasure) frees no place and an un-void never takes a member above either limit. The counting is one SQL fragment in `src/server/db/giveaway-entry.ts`, used by accrual and `missingEntitlements` alike. The JoinBlock count, the receipt e-mail's count and the draw count only rows whose `voided_at` is null. Whether a friend's entry cancelled as fake should free its place is the founder's to decide (PL-OQ-06 (g), `docs/open-questions.md` §6).
- **The re-check** (PL-OQ-12, E4-03 decision 3): when `POST /api/me/steam-recheck` lifts a limit, `accrueForRecheck` runs in the lift's own transaction. With `giveaway.open` on it locks the member's row and credits the joining entry and one referral entry for each friend who had already become a verified member through the member's link, oldest first, within `referralMax` and `cap`. With the flag off it credits nothing, and the reconciliation credits the entries once the flag is on. If the accrual fails, the lift rolls back with it: the member stays limited and the route answers `503 unavailable`.
- **Reconciliation mirrors accrual.** `missingEntitlements(start, end, limit, entries)` takes the loaded `campaign.giveaway1.entries` and returns no candidate that accrual would refuse: none for a limited member, for a kind set to `0`, beyond `referralMax` friends or at `cap`. So the `giveaway.open` enable loop ends and the draw gate ("Unreconciled giveaway entries remain.") is not held open by a refused candidate.
- **The JoinBlock's Verified state** shows the member's own entries that are not voided, only while `giveaway.open` is on (design spec §4.4).

## Not this module

Giveaway 2 and the referral competition are announced here but run on the main platform after launch ([`campaigns.md`](campaigns.md)).
