import { createHmac } from 'node:crypto';

import { getConfig } from '../config.ts';
import type { DatabasePool } from '../db/pool.ts';
import {
  createSubscriberRepository,
  type SteamMember,
} from '../db/subscriber.ts';
import { withTransaction } from '../db/transaction.ts';
import {
  flagVerifiedAddressConflict,
  hasOtherVerifiedOwner,
  lockVerifiedAddress,
} from '../db/verified-address.ts';
import { isVerifiedMember } from '../db/verified-member.ts';
import type { AgePolicy } from '../giveaway/age-policy.ts';
import type { UtmParameters } from '../referral/capture.ts';
import type { FraudScreenFlag, ScreenResult } from '../fraud/service.ts';
import { consumeRateLimit } from '../ratelimit/consume.ts';

import { rejectsEmailStep } from './member-email.ts';
import { normaliseEmail } from './normalise-email.ts';
import {
  queueVerificationMail,
  type VerificationMailSender,
} from './verification-mail.ts';

export const verificationSendWindowMs = 15 * 60 * 1_000;
export const verificationSendLimit = 1;

export type SignupOutcome =
  | { readonly kind: 'created' | 'existing'; readonly subscriber: SteamMember }
  | { readonly kind: 'already_verified' | 'invalid_input' | 'session_required' }
  | { readonly kind: 'invalid_email' | 'blocked_domain' };

export interface SignupInput {
  readonly steamId64: string;
  readonly email: string;
  readonly marketingOptInVersion?: string | null;
  readonly signupIpPrefixHash?: Buffer | null;
  readonly verificationUrl: (token: string) => string;
  readonly agePolicy?: AgePolicy;
  readonly giveawayOptIn?: boolean;
}

export interface SignupServiceDependencies {
  readonly clock?: () => Date;
  readonly addressPepper?: string;
  readonly onCreated?: (facts: {
    readonly utm: UtmParameters | null;
    readonly hasValidRef: boolean;
    readonly marketingOptIn: boolean;
  }) => void;
  readonly flagDuplicateIdentity?: (subscriberId: string) => Promise<boolean>;
  readonly flagIpVelocity?: (
    subscriberId: string,
    prefixHash: Buffer,
  ) => Promise<boolean>;
  readonly raiseFraudFlag: (
    subscriberId: string,
    kind: FraudScreenFlag,
    detail: Readonly<Record<string, string>>,
  ) => Promise<void>;
  readonly screenEmailDomain: (domain: string) => Promise<ScreenResult>;
  readonly sendVerificationMail: VerificationMailSender;
}

export function existingSignup(
  member: SteamMember | null,
): SignupOutcome | null {
  if (member === null) return { kind: 'session_required' };
  if (rejectsEmailStep(member)) return { kind: 'invalid_input' };
  if (isVerifiedMember(member)) return { kind: 'already_verified' };
  if (member.status === 'pending' && member.email !== null)
    return { kind: 'existing', subscriber: member };
  return member.status === 'signed_in' ? null : { kind: 'invalid_input' };
}

export function verifiedAddressHash(
  address: string,
  pepper = getConfig().ipPrefixPepper,
) {
  return createHmac('sha256', pepper)
    .update('velskins:verified-address-conflict:')
    .update(address)
    .digest('hex');
}

export function createSignupService(
  database: DatabasePool,
  dependencies: SignupServiceDependencies,
): (input: SignupInput) => Promise<SignupOutcome> {
  const clock = dependencies.clock ?? (() => new Date());

  return async (input) => {
    const normalised = normaliseEmail(input.email);
    if (normalised === null) return { kind: 'invalid_email' };
    const screen = await dependencies.screenEmailDomain(normalised.domain);
    if (screen.reject !== undefined) return { kind: screen.reject };

    const now = clock();
    const agePolicy = input.agePolicy ?? '18_plus';
    // FOUNDER-INPUT P-016: write the policy alongside the first pending address.
    const accepted = await withTransaction(database, async (connection) => {
      await lockVerifiedAddress(connection, normalised.normalised);
      const repository = createSubscriberRepository(connection);
      const member = await repository.findSteamMember(input.steamId64, true);
      const existing = existingSignup(member);
      if (existing !== null || member === null)
        return {
          outcome: existing ?? { kind: 'session_required' as const },
          canMail: false,
        };
      const marketingVersion =
        member.admission_age_policy === '13_plus' && agePolicy === '18_plus'
          ? null
          : (input.marketingOptInVersion ?? null);
      await repository.acceptEmail(member, {
        email: normalised.raw,
        emailNormalised: normalised.normalised,
        emailDomain: normalised.domain,
        prefixHash: input.signupIpPrefixHash ?? null,
        now,
        agePolicy,
        marketingVersion,
        giveawayOptIn: agePolicy === '13_plus' && input.giveawayOptIn === true,
      });
      const refused = await hasOtherVerifiedOwner(
        connection,
        member.id,
        normalised.normalised,
      );
      if (refused) {
        await flagVerifiedAddressConflict(
          connection,
          member.id,
          verifiedAddressHash(
            normalised.normalised,
            dependencies.addressPepper,
          ),
        );
      }
      return {
        outcome: {
          kind: 'created' as const,
          subscriber: {
            ...member,
            status: 'pending',
            email: normalised.raw,
            email_normalised: normalised.normalised,
          },
        },
        canMail: !refused,
        marketingVersion,
      };
    });
    if (accepted.outcome.kind !== 'created') return accepted.outcome;

    const { subscriber } = accepted.outcome;
    try {
      dependencies.onCreated?.({
        utm: subscriber.utm,
        hasValidRef: subscriber.signup_had_ref,
        marketingOptIn: accepted.marketingVersion != null,
      });
    } catch {
      // The address was committed before publishing analytics.
    }
    for (const kind of screen.flags) {
      await dependencies
        .raiseFraudFlag(subscriber.id, kind, {
          domain: normalised.domain,
          reason: 'mx_lookup_timeout',
        })
        .catch(() => {});
    }
    await dependencies.flagDuplicateIdentity?.(subscriber.id).catch(() => {});
    if (input.signupIpPrefixHash != null) {
      await dependencies
        .flagIpVelocity?.(subscriber.id, input.signupIpPrefixHash)
        .catch(() => {});
    }

    if (
      accepted.canMail &&
      (await consumeRateLimit(
        database,
        `signup:verify:${normalised.normalised}`,
        verificationSendWindowMs,
        now,
      )) <= verificationSendLimit
    ) {
      const mail = await queueVerificationMail(
        database,
        subscriber.id,
        input.verificationUrl,
        now,
        normalised.normalised,
      );
      if (mail !== null)
        await dependencies.sendVerificationMail(mail).catch(() => {});
    }
    return accepted.outcome;
  };
}
