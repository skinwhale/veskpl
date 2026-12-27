# Export contract — the hand-over to the main platform

Status: authoritative. Source: the main platform's [`../sources/main-platform/referrals-partners-campaigns.md`](../sources/main-platform/referrals-partners-campaigns.md) §1 and §2.1 (snapshot 2026-12-15). **If the snapshot and this file differ, the snapshot wins**, and a change to the main spec is copied here in the same change that refreshes the snapshot. Tickets E6-01, E6-02, E6-03; [ADR-012](../architecture/adr/012-export-contract.md).

## Files

Two UTF-8 files, one JSON object per line, `\n` line ends, no trailing blank line, sorted deterministically (partners by `externalPartnerId`, attributions by `referredSteamId64`):

- `partners.jsonl` — one `PrelaunchPartnerLine` per partner (including kind `user` for regular referrers, per PL-OQ-09 d).
- `attributions.jsonl` — one `PrelaunchAttributionLine` per attributed referred member.

**Beyond the contract (PL-OQ-09, answered 2026-12-20).** The export also carries the site's own lines: every member (Steam-only sign-ins too, with the e-mail when verified), every partner's status, both timestamps of each referral (the Steam sign-in with the code, and the e-mail completion) and voided referrals marked as voided. A voided referral never becomes an attribution. A partner row with no kind, code or approval time yet (an application not approved) is not a `partners.jsonl` line: it appears only on the partner-status line, with its status and those three fields absent (plan E6-02, Build). E6-02 defines their schemas and documents them in this file. The main platform adds support for them when its development starts; nothing here waits for it.

## Schemas (exactly as the main spec)

```ts
PrelaunchPartnerLine = z.object({
  externalPartnerId: z.string().min(1).max(64),
  kind: z.enum(['creator', 'vendor', 'community', 'user']),
  displayName: z.string().min(1).max(64),
  steamId64: SteamId64Schema.optional(),
  referralCode: z.string().regex(/^[A-HJ-NP-Z2-9]{6,16}$/i),
  approvedAt: z.string().datetime(),
}).strict();

PrelaunchAttributionLine = z.object({
  referredSteamId64: SteamId64Schema,
  externalPartnerId: z.string().min(1).max(64),
  attributedAt: z.string().datetime(),
}).strict();
```

`SteamId64Schema` is used but not defined in the main documents; the main glossary describes a SteamID64 as a 17-digit string. E6-01 copies the two line schemas character for character, records the snapshot's SHA-256, and defines `SteamId64Schema` as `^[0-9]{17}$` from the main glossary; PL-OQ-09 (g) asks the main platform's owner to confirm it, and E6-02 adjusts it if the answer differs.

Snapshot SHA-256: `525c0e4a5683f365ccf731bd2184e7b9d3828ec88f505df78703a334490cfb54` (`referrals-partners-campaigns.md`, 2026-12-15), recorded in the header comment of `src/server/export/contract.ts`. `test/export-contract.test.ts` compares the two declarations in `contract.ts`, and this hash, against the block above everywhere, and against the snapshot's §2.1 block and file hash wherever the local-only `docs/sources/` folder exists; in CI, where it does not, that part is reported as skipped (E6-01, D-155).

## Validator

`npm run export:validate -- <dir>` (`scripts/validate-export.ts`, `src/server/export/validate.ts`, E6-01) checks `partners.jsonl` against `PrelaunchPartnerLine` and `attributions.jsonl` against `PrelaunchAttributionLine`, every line, reading each file as a stream. A line is invalid when it is blank, ends with `\r\n`, is not UTF-8 (or the file starts with a byte order mark), is not JSON, or fails its schema; the last line must end with `\n`; a missing file is invalid. Each problem is printed to standard error as `invalid_input <file>:<line>: <field>: <rule>`, naming the field and rule, never the value. Exit 0: every line valid; 1: at least one invalid line; 2: usage. Other files in the directory are not checked until E6-02 adds its own lines' schemas. Fixtures: `test/fixtures/export/` (fake SteamID64s below the real account range).

## Mapping from this site

| Field | From | Status |
|---|---|---|
| `externalPartnerId` | `partner.id` (UUID) | Decided |
| `kind` | partner kind; `user` for a member referrer | Decided by ADR-006; `user` rows per PL-OQ-09 (d) |
| `displayName` | partner's public name; for `user`, the Steam profile name | OQ-19, answered 2026-12-27 |
| `steamId64` | partner's SteamID64 | Open (PL-OQ-17 a, PL-OQ-09 f) |
| `referralCode` | the partner's or member's code (ADR-005 format) | Decided |
| `approvedAt` | partner approval time; for `user`, membership verification time | Open (PL-OQ-09 c, d) |
| `referredSteamId64` | the referred member's SteamID64 | Decided (TD §15) |
| `attributedAt` | first Steam sign-in with the code | Open (PL-OQ-09 b) |
| Which rows | completed members; partner statuses; voided referrals | Open (PL-OQ-09 a, c, e) |

The gap analysis against the copied Valstara export is in [`../change-inventory.md`](../change-inventory.md) §4.

## Run

Freeze, export, validate (`npm run export:validate`), hash, hand over — written by E6-03 in `docs/ops/export-runbook.md`, timing per PL-OQ-15. Files are written with mode 0600 outside the web root and never committed.
