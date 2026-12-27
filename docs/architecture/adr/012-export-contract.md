# ADR-012 — Hand-over as two JSON Lines files in the main platform's schemas

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara exported one JSON document and four CSVs for its storefront, plus a hand-off of verified subscribers. The Velskins main platform imports `partners.jsonl` (`PrelaunchPartnerLine`) and `attributions.jsonl` (`PrelaunchAttributionLine`), both `.strict()` Zod objects, before launch (main spec §2.1, main plan P11, M6-01).

**Decision.** The site produces exactly those two files. The schemas are copied character for character into `src/server/export/contract.ts` and tested against the snapshot in `docs/sources/main-platform/`. Output is deterministic and byte-identical on re-runs. The Valstara exports are removed. No member list is handed over beyond the contract.

**Consequences.** E2-08 removes both legacy exports and their rehearsal and freeze tooling. The final-reminder audit action stays with the reminder. E6-01, E6-02 and E6-03 build the contract, export and launch procedure. A change to the main spec is a change here, tracked by the snapshot hash.

**Sources.** Main spec §1, §2.1 · TD §15.
**Amended (founder, 2026-12-20, PL-OQ-09).** The site exports everything it holds that the marketplace may need: the two contract files unchanged, plus its own documented lines for members, partner statuses, both timestamps and voided referrals. "No member list is handed over beyond the contract" no longer holds. The main platform adds support for the extra lines when its development starts; nothing here waits for it.
**Open parts.** None. (`displayName`: OQ-19 answered 2026-12-27; PL-OQ-09 and PL-OQ-15 answered 2026-12-20.)
