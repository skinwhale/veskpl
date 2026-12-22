# Module: referral

Status: authoritative for the target. Tickets E2-03, E4-04, E4-05, E8-01. ADR-005.

## Responsibilities

Referral codes (generation, chosen codes, blocklist), capture from `/r/{CODE}` and typed codes into signed OpenID `state`, attribution edges, confirmation, derived counts, void/unvoid by admin, attribution-health monitoring.

## Invariants

1. Codes match `^[A-HJ-NP-Z2-9]{6,16}$` (generated: 12 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`); a check constraint enforces it.
2. One edge per referred member (SteamID64), first touch, written once; never updated to another referrer.
3. Self-referral by SteamID64 produces no edge.
4. An edge counts (confirmed) only when the referred member is verified.
5. Counts are derived from edges, never incremented in two places.
6. No cookie and no client-side code takes part in attribution.

## Code format

Member generation uses Node's cryptographic random source and creates 12-character codes. Partner applications and approvals accept 6 to 16 characters from A-H, J-N, P-Z and 2-9, ignore surrounding spaces and store upper-case codes. The partner rules check the format, the blocklist and availability in that order. Alternatives pass all three checks. The format applies with `referral.enabled` on or off.

Migration `0084-referral-code-format.sql` replaces each issued code outside the format with a unique, randomly generated 12-character code and updates the member mirror. It preserves registry owners, active states, creation times and attribution edges. Replaced links stop resolving. Requested partner codes remain application history and must pass the current rules at approval.
The migration takes its locks without waiting and is rerun if a concurrent write holds a conflicting lock.

## Removed

Tiers, milestones, coupons, welcome discounts, retained entitlements, reward gating, access windows (E2-03).

E2-03 keeps the existing confirmed, non-voided edge predicate for `/me` and admin counts. Confirmation and void/unvoid recalculate the cached count while holding the referrer lock. Fresh verification retains its transaction lock while it confirms referrals and accrues giveaway entries. The bounded repair job derives counts from the same edges. From E4-02, confirmation and these counts use `isVerifiedMember` (Steam and e-mail eligibility), so no count includes a row that is not a verified member (E4-02 item 42). E4-05 keeps that condition when it rewrites attribution and confirmation for the Steam sign-in.

When the verification page or the stranded-referral reconciliation job confirms an edge, that caller tracks one `referral_confirmed` event with an empty payload after the transaction commits.

For a confirmed, non-voided edge, erasure can retain credit through `referred_verified_on_detachment`. The write-once `dsr_erasure.verified_member_at_request` records eligibility when erasure begins. Pending erasure removes credit until fulfilment detaches an eligible friend. The E4-02 migration clears legacy detachment flags before recounting stored totals. Leave, erasure begin and detachment recompute the affected referrers' stored counts in their own transactions.
