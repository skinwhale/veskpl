import { z } from 'zod';

import { SteamId64Schema } from './contract.ts';

// E6-02: the site's own export lines beyond the main contract (PL-OQ-09,
// answered 2026-12-20; docs/data/export-contract.md, "The site's own lines").
// Each is a strict object: a line carries exactly the documented fields, and
// an optional field is left out, never `null`, while the site holds no value.

const id = z.guid();
const timestamp = z.iso.datetime();

// FOUNDER-INPUT P-042: the member line carries exactly these details; no
// avatar, limited-account flag, bans, UTM tags, referral hint or marketing
// consent. The e-mail is present, with its verification time, only once
// `verified_at` is set.
export const PrelaunchMemberLine = z
  .object({
    memberId: id,
    steamId64: SteamId64Schema,
    steamName: z.string().min(1).max(128).optional(),
    status: z.enum([
      'signed_in',
      'pending',
      'verified',
      'expired',
      'bounced',
      'disqualified',
    ]),
    firstSignInAt: timestamp,
    email: z
      .string()
      .min(3)
      .max(320)
      .regex(/^[^@\s]+@[^@\s]+$/u)
      .optional(),
    emailVerifiedAt: timestamp.optional(),
  })
  .strict()
  .refine(
    (line) =>
      (line.email === undefined) === (line.emailVerifiedAt === undefined),
    { message: 'email and emailVerifiedAt are present together' },
  );

// FOUNDER-INPUT P-043: the partner-status line carries the status, the times
// and the programme data; no handles, follower range, contact method or
// value, application note or other application answer. A purged partner has
// only its id, status and times.
export const PrelaunchPartnerStatusLine = z
  .object({
    externalPartnerId: id,
    status: z.enum([
      'unconfirmed',
      'applied',
      'approved',
      'contract_sent',
      'active',
      'paused',
      'terminated',
      'rejected',
    ]),
    statusChangedAt: timestamp,
    submittedAt: timestamp,
    appliedAt: timestamp.optional(),
    kind: z.enum(['creator', 'community', 'vendor']).optional(),
    referralCode: z
      .string()
      .regex(/^[A-HJ-NP-Z2-9]{6,16}$/u)
      .optional(),
    approvedAt: timestamp.optional(),
    steamId64: SteamId64Schema.optional(),
    displayName: z.string().min(1).max(200).optional(),
  })
  .strict();

// FOUNDER-INPUT P-044: the referral line carries both timestamps and the void
// marker, without the admin's void reason or who voided it.
export const PrelaunchReferralLine = z
  .object({
    referredSteamId64: SteamId64Schema,
    referrerId: id.optional(),
    partnerId: id.optional(),
    state: z.enum(['attributed', 'confirmed', 'rejected']),
    rejectedReason: z
      .enum([
        'self_referral',
        'duplicate_identity',
        'referrer_disqualified',
        'manual',
      ])
      .optional(),
    attributedAt: timestamp,
    confirmedAt: timestamp.optional(),
    voided: z.boolean(),
    voidedAt: timestamp.optional(),
  })
  .strict()
  .refine((line) => line.voided === (line.voidedAt !== undefined), {
    message: 'voidedAt is present exactly when voided',
  });

export type PrelaunchMemberLine = z.infer<typeof PrelaunchMemberLine>;
export type PrelaunchPartnerStatusLine = z.infer<
  typeof PrelaunchPartnerStatusLine
>;
export type PrelaunchReferralLine = z.infer<typeof PrelaunchReferralLine>;
