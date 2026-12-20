# ADR-007 — Valstara features removed

**Status:** Accepted · **Date:** 2026-12-15

**Context.** The copy contains features with no basis in the Velskins sources.

**Decision.** Removed completely (code, routes, tables by forward-only migration, flags, configuration, copy, assets, scripts, tests, docs): the price index and price pages; the provider showcase; the Trust Ledger and the `/legit`, `/guarantee`, `/about` pages; early access and access windows; the referral reward ladder (milestones, tiers, coupons, welcome discounts, retained entitlements) and reward gating; student ambassadors, the flyer and the partner kit; the survey; the theme toggle; the Subslush legacy; the store hand-off export. The copied age mechanics are removed too: PL-OQ-13 was answered on 2026-12-20 with no age question (E2-05). The language layer is removed too: PL-OQ-04 was answered English only on 2026-12-20 (E2-07).

**Consequences.** Epic E2. The Trust Ledger used files and a read over shared tables. E2-02 removes its code, content and file checks without a schema migration. The invariant "nothing counts an unverified member" stays; the invariant "a high-value reward never settles from verification alone" is retired with the rewards.

**Sources.** BP §1, §8.4, §8.5 (no early access, no tiers, commission not discounts) · BG §6.4 · change inventory REMOVE rows.

E2-03 applies the referral reward removal in migration `0080-remove-referral-rewards.sql`. Attribution edges keep their identity and write-once protections, including both endpoints on partner edges. The existing confirmed-edge count and giveaway paths remain in service.
