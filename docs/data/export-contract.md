# Export contract — the hand-over to the main platform

Status: authoritative. Source: the main platform's [`../sources/main-platform/referrals-partners-campaigns.md`](../sources/main-platform/referrals-partners-campaigns.md) §1 and §2.1 (snapshot 2026-12-15). **If the snapshot and this file differ, the snapshot wins**, and a change to the main spec is copied here in the same change that refreshes the snapshot. Tickets E6-01, E6-02, E6-03, E6-04; [ADR-012](../architecture/adr/012-export-contract.md).

## Files

Five UTF-8 files, one JSON object per line, `\n` line ends, no trailing blank line, each sorted by byte order of its key. The first two are the main contract's; the other three are the site's own lines (PL-OQ-09, below).

- `partners.jsonl` — one `PrelaunchPartnerLine` per exported partner, including kind `user` for member referrers (PL-OQ-09 d), sorted by `externalPartnerId`.
- `attributions.jsonl` — one `PrelaunchAttributionLine` per credited referral, sorted by `referredSteamId64`.
- `members.jsonl` — one `PrelaunchMemberLine` per exported member, sorted by `steamId64`.
- `partner-statuses.jsonl` — one `PrelaunchPartnerStatusLine` per partner row, every status, sorted by `externalPartnerId`.
- `referrals.jsonl` — one `PrelaunchReferralLine` per referral edge whose friend is still linked, sorted by `referredSteamId64`.

**Beyond the contract (PL-OQ-09, answered 2026-12-20).** The export also carries the site's own lines: every member (Steam-only sign-ins too, with the e-mail when verified), every partner's status, both timestamps of each referral (the Steam sign-in with the code, and the e-mail completion) and voided referrals marked as voided. A voided referral never becomes an attribution. A partner row with no kind, code or approval time yet (an application not approved) is not a `partners.jsonl` line: it appears only on the partner-status line, with its status and those three fields absent (plan E6-02, Build). E6-02 defines their schemas below. The main platform adds support for them when its development starts; nothing here waits for it.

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

## The site's own lines (E6-02)

Strict Zod objects in `src/server/export/site-lines.ts`. An optional field is left out, never `null`, while the site holds no value. Timestamps are ISO 8601 in UTC to the microsecond (`2026-11-01T10:00:00.000000Z`); IDs are the site's UUIDs. Which members and referrals each line holds is the founder's decision of 2026-12-29 (P-041, P-044); the fields of the member and partner-status lines are the founder's answers of 2026-12-29 (E6-04).

```ts
// members.jsonl (P-041 and fields: founder, 2026-12-29)
PrelaunchMemberLine = z.object({
  memberId: z.guid(),                       // subscriber.id
  steamId64: SteamId64Schema,
  steamName: z.string().min(1).max(128).optional(),  // steam_persona, when stored
  status: z.enum(['signed_in', 'pending', 'verified', 'expired', 'bounced', 'disqualified']),
  firstSignInAt: z.iso.datetime(),     // created_at: the first Steam sign-in
  email: z.string().min(3).max(320).regex(/^[^@\s]+@[^@\s]+$/u).optional(),
  emailVerifiedAt: z.iso.datetime().optional(),  // verified_at
  marketingConsent: z.object({              // only while the news consent is in force
    givenAt: z.iso.datetime(),              // marketing_consent_at
    version: z.enum(['v4']),                // marketing_consent_version: a wording below
  }).strict().optional(),
}).strict();  // email and emailVerifiedAt only together, only when verified_at is set

// partner-statuses.jsonl (fields: founder, 2026-12-29)
PrelaunchPartnerStatusLine = z.object({
  externalPartnerId: z.guid(),              // partner.id
  status: z.enum(['unconfirmed', 'applied', 'approved', 'contract_sent',
    'active', 'paused', 'terminated', 'rejected']),
  statusChangedAt: z.iso.datetime(),
  submittedAt: z.iso.datetime(),
  appliedAt: z.iso.datetime().optional(),
  kind: z.enum(['creator', 'community', 'vendor']).optional(),
  referralCode: z.string().regex(/^[A-HJ-NP-Z2-9]{6,16}$/u).optional(),
  approvedAt: z.iso.datetime().optional(),
  steamId64: SteamId64Schema.optional(),
  displayName: z.string().min(1).max(200).optional(),  // the partner's own name, in full
  contactMethod: z.enum(['email', 'discord', 'whatsapp', 'telegram']).optional(),  // active and paused only
  contactValue: z.string().min(1).max(100).optional(),  // exactly for discord, whatsapp, telegram
}).strict();

// referrals.jsonl (P-044: founder, 2026-12-29)
PrelaunchReferralLine = z.object({
  referredSteamId64: SteamId64Schema,
  referrerId: z.guid().optional(),          // the referrer's subscriber.id, unless erased
  partnerId: z.guid().optional(),
  state: z.enum(['attributed', 'confirmed', 'rejected']),
  rejectedReason: z.enum(['self_referral', 'duplicate_identity',
    'referrer_disqualified', 'manual']).optional(),
  attributedAt: z.iso.datetime(),      // created_at: the Steam sign-in with the code
  confirmedAt: z.iso.datetime().optional(),  // the e-mail completion
  voided: z.boolean(),
  voidedAt: z.iso.datetime().optional(),  // present exactly when voided
}).strict();
```

**Which rows.**

- **Members (P-041):** every member with a SteamID64 except `unsubscribed`, `erasure_pending` and `erased`, each with its status. Members who signed in with Steam and never verified an e-mail are included, without an e-mail. No avatar, limited-account flag, bans, UTM tags or referral hint. An e-mail-only partner contact is not a member line.
- **Marketing consent (founder, 2026-12-29; E6-04):** `marketingConsent` is on the line only while the member's news consent is in force (`marketing_consent_at` set): `givenAt` is the exact stored time it was given and `version` the version of the wording the member agreed to, listed below. A member who never gave it, or withdrew it (withdrawal clears the stored consent), has no `marketingConsent`; it is never `null`. How it was given (`marketing_consent_source`) stays on the site. The proof of consent so survives the deletion of the pre-launch database.
- **Partner statuses (founder, 2026-12-29; E6-04):** every partner row in every status, purged ones too. A purged partner has only `externalPartnerId`, `status` and its times. No handles, platforms, follower range, note or other application answer. `approvedAt` is the time of the partner's approval, recorded by its `partner.approved` audit record (`after.status_changed_at`).
- **Partner contact (founder, 2026-12-29; E6-04):** `contactMethod` and `contactValue` only for a signed partner (`active` or `paused`) that is not purged, as the partner gave them on the application. For the method `email` the site stores no separate value, so `contactValue` is left out: the address is the `email` on the linked member's line (`partner.subscriber_id`). A partner in any other status, a purged one, or a copied application with no method has no contact field.
- **Referrals (P-044):** every edge whose friend is still linked and has a SteamID64, in every state, voided ones marked `voided: true`. Edges of friends who left stay. Every detached edge, whichever end was erased, is left out of both files: erasure clears `referred_id` on the edge whether the friend or the referrer was erased (`src/server/db/dsr.ts`), so it has no friend SteamID64 to export, and it is neither a referral line nor an attribution line (plan E6-02 item 11). The friend of an erased referrer keeps their own member line. The admin's void reason and name (`void_reason`, `voided_by`) stay on the site.

**Consent wordings by version.** The exact sentence a member agreed to, for each `marketingConsent.version` (`marketingOptInWordingByVersion` in `src/copy/marketing.ts`; `test/export-contract.test.ts` checks this table against it). A version is added here in the same change that adds it there; the export refuses a stored version it cannot name.

| Version | Wording |
|---|---|
| `v4` | Yes, email me weekly updates and product news from Velskins. Unsubscribe anytime. |

**Contract lines.**

- **Attributions (P-038):** an edge is an `attributions.jsonl` line only when it meets `confirmedReferralCredit` (confirmed, not voided, the friend a verified member), its friend is still linked (`referred_id` set) and its referrer has a `partners.jsonl` line in the same export. `attributedAt` is the edge's `created_at`. Every other edge (attributed but not confirmed, rejected, voided, a friend who left or is no longer verified, a referrer not exported) is only on the referral line; a detached edge (a referrer or friend erased) is on neither file. Every `externalPartnerId` in `attributions.jsonl` is in `partners.jsonl`.
- **Partners (P-040):** only `active` and `paused` partners that are not purged and have a kind, a registered code, an approval time and a name. Every other status is only on the partner-status line, and its partner edges only on the referral line.
- **Users:** one `user` line for each still-verified member (Steam sign-in and confirmed e-mail) who is the referrer, on an edge with no partner, of at least one attribution line, and who has a Steam name.
- **`displayName` (P-039):** one function, `exportDisplayName`. It is the partner's own display name, else its linked member's Steam name; for a `user`, the member's Steam name (OQ-19). It is shortened to at most 64 UTF-16 code units without splitting a surrogate pair. With no name there is no `partners.jsonl` line, and the row's edges are only on the referral line.
- **SteamID64 once (item 3):** a `user` line whose member is the linked member of an exported partner leaves out `steamId64`, so no SteamID64 appears twice in `partners.jsonl`. That member's edges with no partner stay under the `user` line.

## Validator

`npm run export:validate -- <dir>` (`scripts/validate-export.ts`, `src/server/export/validate.ts`, E6-01) checks `partners.jsonl` against `PrelaunchPartnerLine` and `attributions.jsonl` against `PrelaunchAttributionLine`, every line, reading each file as a stream. A line is invalid when it is blank, ends with `\r\n`, is not UTF-8 (or the file starts with a byte order mark), is not JSON, or fails its schema; the last line must end with `\n`; a missing file is invalid. Each problem is printed to standard error as `invalid_input <file>:<line>: <field>: <rule>`, naming the field and rule, never the value. Exit 0: every line valid; 1: at least one invalid line; 2: usage. `validateExportDirectory(directory, prelaunchExportFiles)` checks all five files the same way, each against its schema; the export runs it on what it wrote (E6-02). Fixtures: `test/fixtures/export/` (fake SteamID64s below the real account range).

## Mapping from this site

| Field | From | Status |
|---|---|---|
| `externalPartnerId` | `partner.id` (UUID); for `user`, the member's `subscriber.id` | Decided (E6-02 item 2) |
| `kind` | partner kind; `user` for a member referrer | Decided by ADR-006; `user` rows per PL-OQ-09 (d) |
| `displayName` | partner's own name, else its linked member's Steam name; for `user`, the Steam profile name; at most 64 UTF-16 code units | OQ-19, answered 2026-12-27; founder decision 2026-12-29, P-039 |
| `steamId64` | partner's linked SteamID64; for `user`, the member's, unless the member is an exported partner's linked member | PL-OQ-09 (f), E6-02 item 3 |
| `referralCode` | the partner's registered code, or the member's own code (ADR-005 format) | Decided |
| `approvedAt` | partner approval time (its `partner.approved` audit record); for `user`, the member's `verified_at` | Decided (E6-02 item 2) |
| `referredSteamId64` | the referred member's SteamID64 | Decided (TD §15) |
| `attributedAt` | the edge's `created_at`: first Steam sign-in with the code | Founder decision 2026-12-29, P-038 (PL-OQ-09 b) |
| Which rows | credited referrals of verified friends; `active` and `paused` partners; still-verified member referrers | Founder decision 2026-12-29, P-038, P-040 (PL-OQ-09 a, c, e) |

The gap analysis against the copied Valstara export is in [`../change-inventory.md`](../change-inventory.md) §4.

## Run

`scripts/export-prelaunch.ts --output=<new directory> [--rehearsal]` (E6-02) reads one database snapshot (`REPEATABLE READ`, read only) in pages of at most 1,000 rows (`exportBatchSize`), checks every line against its schema before writing it, writes the five files into a new directory (mode 0700, files 0600), then validates all five. It refuses an existing directory and one inside the repository (the web root and anything that could be committed). A failure removes the directory. It prints each file's line count. Two runs on the same data are byte-identical. Files are never committed.

**The final export checks the freeze (E6-03).** Without `--rehearsal`, the run refuses, names every reason and leaves no files while `launch.at` is empty, before the freeze (`launch.at` minus 24 hours), while `signup.enabled` or `referral.enabled` is on, or when the data holds a member or a referral made after the freeze. The checks read the same snapshot as the export (`src/server/export/freeze.ts`). `--rehearsal` skips them; its files are never handed over. Freeze, export, validate, hash and hand over: [`../ops/export-runbook.md`](../ops/export-runbook.md).
