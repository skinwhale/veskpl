# AGENTS.md — `src/server/export`

Module rules. Spec: [`docs/data/export-contract.md`](../../../docs/data/export-contract.md), [ADR-012](../../../docs/architecture/adr/012-export-contract.md). Human review required.

1. `contract.ts` holds the main platform's `PrelaunchPartnerLine` and `PrelaunchAttributionLine` character for character. Never reformat or edit them (they carry `// prettier-ignore`); they change only with a refreshed main-platform snapshot, its SHA-256 in the header comment and in `docs/data/export-contract.md`, in the same change.
2. `SteamId64Schema` is a plain string matching `^[0-9]{17}$` (PL-OQ-09 g); a SteamID64 is never a JS `number`.
3. The validator checks every line and reports every invalid one by file and 1-based line number, with `invalid_input` from the closed code set. Its messages name the field and the rule, never the value.
4. Files are read as streams, one line at a time; nothing loads a whole export into memory.
5. This module issues no SQL (reads for an export go through `src/server/db/export.ts`) and writes nothing into the main platform.
6. Fixtures use fake SteamID64s below the real account range (`76561197960265728`) and invented names; no real person's data.
7. The site's own lines (`site-lines.ts`, E6-02) are strict schemas documented in `docs/data/export-contract.md`; a field is added only with that document, in the same change. Every line is checked against its schema before it is written, and the written files are validated after; a failure removes the export.
8. The export reads one `REPEATABLE READ`, read-only snapshot in pages of at most `exportBatchSize`, sorts each file by byte order of its key and serialises a fixed key order, so two runs on the same data are byte-identical.
9. Which rows are exported are registered stand-ins (`FOUNDER-INPUT P-038` to `P-041`, `P-044`): change them only where they are marked, with their row in `docs/open-questions.md` §6. The member line's `marketingConsent` and the partner-status line's `contactMethod` and `contactValue` are the founder's answers of 2026-12-29 (E6-04): consent only while in force, contact only for `active` and `paused`, unpurged partners.
