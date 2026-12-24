// The main platform's pre-launch import contract (ADR-012), copied character
// for character from the main specification `specs/referrals-partners-campaigns.md`
// §2.1 (`packages/contracts/src/admin/referral-import.ts` on the main platform).
// Source snapshot: docs/sources/main-platform/referrals-partners-campaigns.md §2.1
// Source SHA-256: 525c0e4a5683f365ccf731bd2184e7b9d3828ec88f505df78703a334490cfb54
// `test/export-contract.test.ts` compares the two declarations below against
// docs/data/export-contract.md everywhere, and against the snapshot wherever it
// exists. Change them only together with a refreshed snapshot.
import { z } from 'zod';

// The main documents use `SteamId64Schema` without defining it; the main
// glossary describes a 17-digit string (docs/data/export-contract.md,
// PL-OQ-09 (g)).
export const SteamId64Schema = z.string().regex(/^[0-9]{17}$/);

// Copied verbatim: Prettier must not reflow the main spec's text.
// prettier-ignore
export const PrelaunchPartnerLine = z.object({
  externalPartnerId: z.string().min(1).max(64),
  kind: z.enum(['creator', 'vendor', 'community', 'user']),
  displayName: z.string().min(1).max(64),
  steamId64: SteamId64Schema.optional(),
  referralCode: z.string().regex(/^[A-HJ-NP-Z2-9]{6,16}$/i),
  approvedAt: z.string().datetime(),
}).strict();
// prettier-ignore
export const PrelaunchAttributionLine = z.object({
  referredSteamId64: SteamId64Schema,
  externalPartnerId: z.string().min(1).max(64),
  attributedAt: z.string().datetime(),
}).strict();

export type PrelaunchPartnerLine = z.infer<typeof PrelaunchPartnerLine>;
export type PrelaunchAttributionLine = z.infer<typeof PrelaunchAttributionLine>;
