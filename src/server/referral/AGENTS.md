# AGENTS.md — `src/server/referral`

Module rules. Spec: [`docs/modules/referral.md`](../../../docs/modules/referral.md), ADR-005. Human review required.

1. Codes match `^[A-HJ-NP-Z2-9]{6,16}$`; generated codes are 12 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, from a CSPRNG.
2. Attribution is server-side, signed, first touch and immutable: one edge per referred SteamID64, never updated to another referrer.
3. Self-referral by SteamID64 produces no edge.
4. An edge counts only once the referred member is verified; counts are derived from edges.
5. No cookie and no client code takes part in attribution.
6. No tiers, milestones, coupons, discounts or access windows (ADR-007).
