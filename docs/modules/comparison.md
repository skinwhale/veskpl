# Module: comparison

Status: authoritative. Tickets E4-11, E5-06, E5-02. ADR-011.

## Data

`config/comparison.json` is a list of marketplaces, each with a unique `id`, `displayName`, `sellerFeeTiers` (`[{ fromMinor, toMinor?, bps }]`), `withdrawal` (`{ bps?, fixedMinor? }`), `conversion` (`{ bps? }` for non-EUR payouts), `checkedOn` (ISO date), `sourceUrl`, `sourceLabel` and optional `note`. Money fields are digit strings and rates are integers from 0 through 10,000 basis points. Omitted cost fields contribute zero. The file ships with an empty list for the founder to fill with verified figures (PL-OQ-10).

Boot validates the file even when `comparison.enabled` is off. It rejects duplicate properties in any JSON object, including keys that decode to the same name after JSON escaping. Tiers must be non-empty, ascending and contiguous. Both ends are inclusive, a closed tier's `toMinor` must be at least its `fromMinor`, and the following tier starts exactly one minor unit above the previous end. Only the final tier may omit its upper bound. Invalid tiers stop boot with the marketplace ID and zero-based tier index. A missing, empty or non-array tier list is reported at `sellerFeeTiers[0]`. A `checkedOn` later than the current UTC date stops boot with the marketplace ID, because a future date would never go stale. A price outside the tiers leaves that marketplace out at that price.

## Arithmetic

All money is in bigint minor units. The engine rounds the seller fee on the list price and subtracts it to get net sale proceeds. It rounds the withdrawal and conversion charges independently on those proceeds, then adds any fixed withdrawal cost. Lands in bank equals net minus both charges. `comparison.rounding` sets the three modes. The defaults are half-up for the seller fee and floor for withdrawal and conversion (OQ-13), reproducing BG §6.8's worked example €491.00 → €488.55.

## Rules

1. Best-case figure for the competitor, with the date checked and the source shown (BG §7.5).
2. The engine omits a marketplace when the current UTC date is more than `comparison.maxAgeDays` after `checkedOn`. At boot and when the engine encounters stale data, it emits a JSON P3 line on stderr at most once per marketplace per UTC day per process. The event `comparison_marketplace_stale` carries `marketplace`, `checked_on`, `max_age_days` and RFC 3339 `occurred_at`.
3. The engine computes figures from settings and never fetches competitor source URLs.
4. Velskins always returns exact figures from `fees.sellerFeeBps` and `fees.withdrawalFeeBps` with `kind: 'target'`. Competitor results carry `kind: 'estimate'` and their source and checked date. See P-009 in [open questions §6](../open-questions.md#6-placeholders-to-replace-before-go-live) for the publication condition under OQ-04.
5. A negative landed amount makes the competitor unavailable at that price (P-008). A payout of exactly zero remains available.
6. The default-off `comparison.enabled` flag gates competitor results. With the flag off, a failed flag lookup or no available competitor, the engine returns Velskins alone.

## Server interface

E4-11 chooses **pre-rendered presets**. `getComparisonEngine().presets()` computes all configured preset results in order for server-side rendering. `atPrice(priceMinor)` computes the same result shape for a typed price within the configured bounds, with `comparison.defaultPriceMinor` used when the argument is omitted. Both methods return Velskins and the eligible competitors for that price. E5-02 uses the default price for the hero receipt. E5-06 uses the presets and runs the same engine on a server-rendered form GET for a typed price.

The landing uses one Zod price parser in the section and its island. Whole euros within the configured bounds and exact two-decimal configured presets or defaults are accepted. On an invalid submission, the form retains the typed value and renders the last valid result carried in `shown`, or the configured default when `shown` is absent or invalid. Switching competitor uses the engine’s eligible results for the displayed price. The island keeps its state in the page and uses no browser storage.
