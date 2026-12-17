# Module: comparison

Status: authoritative. Tickets E4-11, E5-06, E5-02. ADR-011.

## Data

`config/comparison.json`: a list of marketplaces, each with `id`, `displayName`, `sellerFeeTiers` (`[{ fromMinor, toMinor?, bps }]`, inclusive bounds as written), `withdrawal` (`{ bps?, fixedMinor? }`), `conversion` (`{ bps? }` for non-EUR payouts), `checkedOn` (date), `sourceUrl`, `sourceLabel`, optional `note`. Validated at boot. Empty by default; the founder enters verified figures (PL-OQ-10).

## Arithmetic

All in bigint minor units. For list price P: seller fee = round(P × bps / 10,000); net = P − fee; withdrawal = round(net × bps / 10,000) + fixed; conversion likewise; lands in bank = net − withdrawal − conversion. Rounding per main OQ-13, configurable in `comparison.rounding` (default: OQ-13's recommendation — seller fee half-up, withdrawal and conversion fees floor; this reproduces BG §6.8's worked example €491.00 → €488.55). The figures are estimates labelled as such. Velskins uses `fees.sellerFeeBps` and `fees.withdrawalFeeBps`.

## Rules

1. Best-case figure for the competitor, with the date checked and the source shown (BG §7.5).
2. A marketplace older than `comparison.maxAgeDays` is not offered.
3. No figure typed into code; no request to a competitor's site.
4. Velskins figures are labelled targets until OQ-04.
