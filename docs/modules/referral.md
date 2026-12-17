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

## Removed

Tiers, milestones, coupons, welcome discounts, retained entitlements, reward gating, access windows (E2-03).
