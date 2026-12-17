# ADR-011 — Comparison from a dated, sourced data file, computed on the server

**Status:** Accepted · **Date:** 2026-12-15

**Context.** The founder wants a compact comparison of net payouts with one competitor at a time and a user-set price, because fee tiers change with price. BG §7.5 and BP §8.6 require figures checked on the competitor's site on the day of publishing, best-case, with date and source, and factual tone; BG §1.3 forbids "cheapest" without a dated, sourced comparison. The copied price index is unrelated and removed.

**Decision.** Competitor data lives in `config/comparison.json`, validated at boot: per marketplace the fee tiers by price band, withdrawal or cash-out cost, conversion cost, `checkedOn`, `sourceUrl`, `sourceLabel`. The engine (`src/server/comparison/`) computes in bigint minor units with a documented rounding rule. Velskins' figures come from `fees.*` and are labelled targets until OQ-04. A marketplace whose `checkedOn` is older than `comparison.maxAgeDays` is not shown. The server never fetches a competitor's site. The feature is behind `comparison.enabled` (off until the founder enters verified data).

**Consequences.** E4-11 (engine), E5-06 (section), E5-02 (hero receipt card).

**Sources.** Founder note · BP §2.3, §5, §8.6 · BG §1.3, §4.4, §7.5.
**Open parts.** The data itself and how ranges and currencies are shown: PL-OQ-10; display currency: OQ-49.
