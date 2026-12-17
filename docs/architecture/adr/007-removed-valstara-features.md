# ADR-007 — Valstara features removed

**Status:** Accepted · **Date:** 2026-12-15

**Context.** The copy contains features with no basis in the Velskins sources.

**Decision.** Removed completely (code, routes, tables by forward-only migration, flags, configuration, copy, assets, scripts, tests, docs): the price index and price pages; the provider showcase; the Trust Ledger and the `/legit`, `/guarantee`, `/about` pages; early access and access windows; the referral reward ladder (milestones, tiers, coupons, welcome discounts, retained entitlements) and reward gating; student ambassadors, the flyer and the partner kit; the survey; the theme toggle; the Subslush legacy; the store hand-off export; the Taste Skill tooling. Age mechanics and languages follow PL-OQ-13 and PL-OQ-04.

**Consequences.** Epic E2. The Trust Ledger used files and a read over shared tables. E2-02 removes its code, content and file checks without a schema migration. The invariant "nothing counts an unverified member" stays; the invariant "a high-value reward never settles from verification alone" is retired with the rewards.

**Sources.** BP §1, §8.4, §8.5 (no early access, no tiers, commission not discounts) · BG §6.4 · change inventory REMOVE rows.
