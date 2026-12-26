import { randomUUID } from 'node:crypto';

import {
  createAnalyticsService,
  type AnalyticsService,
} from '../analytics/service.ts';
import { createPartnerRepository } from '../db/partner.ts';
import type { PartnerIntakeRow } from '../db/partner-intake.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { tryInSavepoint } from '../db/transaction.ts';
import { createSubscriberRepository } from '../db/subscriber.ts';
import { createEmailQueue } from '../email/queue.ts';
import type { FraudScreenFlag, ScreenResult } from '../fraud/service.ts';
import type { AgePolicy } from '../giveaway/age-policy.ts';
import type {
  PartnerCodeCheck,
  PartnerCodeRefusalReason,
} from '../referral/partner-code.ts';
import { normaliseEmail } from '../subscriber/normalise-email.ts';
import type { TurnstileOutcome } from '../turnstile/verify.ts';
import { createVerificationService } from '../verification/service.ts';
import { emailTokenSecret } from '../verification/token-derivation.ts';

import {
  partnerApplicationIpLimit,
  partnerApplicationStrictIpLimit,
} from './config.ts';
import {
  parsePartnerApplication,
  readPartnerApplicationValues,
  type PartnerApplicationField,
  type PartnerApplicationFields,
  type PartnerApplicationValues,
  type PartnerFieldError,
} from './fields.ts';
import {
  intakeResponseFloor,
  recordPartnerIntake,
  type AfterIntakeCommit,
} from './intake.ts';

/** The template and business keys of the two application emails (D-050 Q4). */
export const partnerConfirmationTemplate = 'partner_application_confirm';
export const partnerReceivedTemplate = 'partner_application_received';
export function partnerConfirmationBusinessKey(partnerId: string): string {
  return `partner-application:${partnerId}`;
}
export function partnerReceivedBusinessKey(partnerId: string): string {
  return `partner-application-received:${partnerId}`;
}

/**
 * The submit domain step's outcome. `accepted` is the one neutral answer for
 * a new, a pending and a verified member and for every address that gets no
 * mail, so the response never says whether an address is known.
 */
export type PartnerSubmitOutcome =
  | { readonly kind: 'accepted' }
  | { readonly kind: 'invalid_email' }
  | { readonly kind: 'blocked_domain' };

export interface PartnerSubmitInput {
  readonly fields: PartnerApplicationFields;
  /** The code that passed the E11.7-01 rules, upper case. */
  readonly requestedCode: string;
  readonly signupIpPrefixHash: Buffer | null;
  readonly challengeTimedOut: boolean;
  readonly challengeToken: string;
}

export interface PartnerApplicationProcessorDependencies {
  readonly clock?: () => Date;
  readonly raiseFraudFlag: (
    subscriberId: string,
    kind: FraudScreenFlag,
    detail: Readonly<Record<string, string>>,
    connection: DatabaseConnection,
  ) => Promise<void>;
  readonly flagDuplicateIdentity?: (
    subscriberId: string,
    connection: DatabaseConnection,
  ) => Promise<boolean>;
  readonly flagIpVelocity?: (
    subscriberId: string,
    prefixHash: Buffer,
    connection: DatabaseConnection,
  ) => Promise<boolean>;
  readonly flagChallengeTimeout?: (
    subscriberId: string,
    connection: DatabaseConnection,
  ) => Promise<void>;
  /**
   * E11.8-06: the age policy in force, recorded on a member the application
   * creates (founder decision 2, D-081). Absent, the 18+ policy, which is the
   * flag's fail-safe default.
   */
  readonly agePolicy?: (connection: DatabaseConnection) => Promise<AgePolicy>;
  /** Funnel events (E9-01); absent, the cookieless collector service. */
  readonly analytics?: Pick<AnalyticsService, 'track'>;
}

/** Domain screening and durable, address-limited intake are membership independent. */
export function createPartnerSubmitService(
  database: DatabasePool,
  dependencies: {
    readonly clock?: () => Date;
    readonly tokenSecret?: string;
    readonly screenEmailDomain: (domain: string) => Promise<ScreenResult>;
  },
): PartnerApplicationHandlerDependencies['submit'] {
  const clock = dependencies.clock ?? (() => new Date());
  return async (input, beginIntake) => {
    const email = normaliseEmail(input.fields.email);
    if (email === null) return { kind: 'invalid_email' };
    const screen = await dependencies.screenEmailDomain(email.domain);
    if (screen.reject !== undefined) return { kind: screen.reject };
    if (input.signupIpPrefixHash === null)
      throw new Error('Intake requires a hashed prefix.');
    beginIntake();
    await recordPartnerIntake(
      database,
      {
        kind: 'application',
        email: email.normalised,
        application: { ...input.fields, requestedCode: input.requestedCode },
        ipPrefixHash: input.signupIpPrefixHash,
        screenNoMx: screen.flags.includes('no_mx'),
        challengeTimedOut: input.challengeTimedOut,
      },
      clock(),
      dependencies.tokenSecret ?? emailTokenSecret(),
      input.challengeToken,
    );
    return { kind: 'accepted' };
  };
}

/** The pending member, application and mail are committed with intake completion. */
export function createPartnerApplicationProcessor(
  database: DatabasePool,
  dependencies: PartnerApplicationProcessorDependencies,
) {
  const clock = dependencies.clock ?? (() => new Date());
  const analytics = dependencies.analytics ?? createAnalyticsService();
  return async (
    connection: DatabaseConnection,
    intake: PartnerIntakeRow,
  ): Promise<AfterIntakeCommit | undefined> => {
    const fields = intake.application;
    const prefix = intake.ip_prefix_hash;
    if (fields === null || prefix === null)
      throw new Error('Application intake is incomplete.');
    const email = normaliseEmail(fields.email);
    if (email === null || email.normalised !== intake.email_normalised)
      throw new Error('Application intake address is invalid.');
    const now = intake.received_at;
    const admissionAgePolicy =
      (await dependencies.agePolicy?.(connection)) ?? '18_plus';
    const subscribers = createSubscriberRepository(connection);
    const partners = createPartnerRepository(connection);
    const candidateId = randomUUID();
    const inserted = await subscribers.insertPending({
      id: candidateId,
      email: email.raw,
      emailNormalised: email.normalised,
      emailDomain: email.domain,
      marketingOptInVersion: null,
      signupIpPrefixHash: prefix,
      utm: null,
      signupHadRef: false,
      admissionAgePolicy,
      giveawayOptIn: false,
    });
    const createdSubscriber = inserted === 1;
    const subscriberId = createdSubscriber
      ? candidateId
      : (await subscribers.findByNormalised(email.normalised))?.id;
    if (subscriberId === undefined) {
      throw new Error('Conflicting subscriber row could not be read back.');
    }
    const status = await partners.lockSubscriber(subscriberId);
    if (status !== 'pending' && status !== 'verified') return undefined;
    if (await partners.hasLiveApplication(subscriberId)) return undefined;

    const issued = await createVerificationService(connection, {
      clock,
    }).issue(subscriberId, 'partner_application');
    const partnerId = randomUUID();
    await partners.insertApplication({
      id: partnerId,
      subscriberId,
      createdSubscriber,
      confirmationTokenId: issued.id,
      submittedAt: now,
      fullName: fields.fullName,
      countryOfResidence: fields.countryOfResidence,
      partnerType: fields.partnerType,
      channels: fields.channels,
      handles: fields.handles,
      audienceSize: fields.audienceSize,
      promotionPlan: fields.promotionPlan,
      requestedCode: fields.requestedCode,
      companyName: fields.companyName,
    });
    // Suppression is re-checked again at dispatch (hard rule 5).
    const queued = await createEmailQueue(database, clock).queue(
      {
        businessKey: partnerConfirmationBusinessKey(partnerId),
        subscriberId,
        template: partnerConfirmationTemplate,
        provider: 'resend',
        payload: { token_id: issued.id },
      },
      connection,
    );
    if (!queued) throw new Error('Application mail could not be queued.');
    // Keep best-effort review flags under the same subscriber lock as erasure.
    const bestEffort = async (write: () => Promise<unknown>) => {
      await tryInSavepoint(connection, async () => {
        await write();
        return true;
      });
    };
    if (intake.screen_no_mx)
      await bestEffort(() =>
        dependencies.raiseFraudFlag(
          subscriberId,
          'no_mx',
          {
            domain: email.domain,
            reason: 'mx_lookup_timeout',
          },
          connection,
        ),
      );
    if (createdSubscriber && dependencies.flagDuplicateIdentity) {
      const flag = dependencies.flagDuplicateIdentity;
      await bestEffort(() => flag(subscriberId, connection));
    }
    if (createdSubscriber && dependencies.flagIpVelocity) {
      const flag = dependencies.flagIpVelocity;
      await bestEffort(() => flag(subscriberId, prefix, connection));
    }
    if (intake.challenge_timed_out && dependencies.flagChallengeTimeout) {
      const flag = dependencies.flagChallengeTimeout;
      await bestEffort(() => flag(subscriberId, connection));
    }
    // E9-01: one `partner_applied` per recorded application, and only once
    // the intake transaction that recorded it has committed.
    return () => {
      void analytics.track('partner_applied', {}).catch(() => {});
    };
  };
}

/** Why a field is refused on the page: the field rules, plus email and code. */
export type PartnerFormError =
  PartnerFieldError | 'blocked_domain' | PartnerCodeRefusalReason;

/** The page's outcome for a submitted application. */
export type PartnerApplicationOutcome =
  | { readonly kind: 'paused' }
  | { readonly kind: 'accepted' }
  | {
      readonly kind: 'refused';
      readonly values: PartnerApplicationValues;
      readonly errors: Readonly<
        Partial<Record<PartnerApplicationField, PartnerFormError>>
      >;
      /** Up to three available codes, when the requested code was refused. */
      readonly alternatives: readonly string[];
    }
  | {
      readonly kind: 'challenge_failed' | 'rate_limited' | 'unavailable';
      readonly values: PartnerApplicationValues;
    };

export interface PartnerApplicationHandlerDependencies {
  readonly verifyTurnstile: (token: string) => Promise<TurnstileOutcome>;
  readonly isEnabled: () => Promise<boolean>;
  readonly consumeIpRateLimit: (
    prefixHash: string,
    now: Date,
    strict: boolean,
  ) => Promise<number>;
  readonly checkCode: (requested: string) => Promise<PartnerCodeCheck>;
  readonly submit: (
    input: PartnerSubmitInput,
    beginIntake: () => void,
  ) => Promise<PartnerSubmitOutcome>;
  readonly hashIpPrefix: (clientAddress: string) => Buffer | null;
  readonly clock?: () => Date;
  readonly monotonicClock?: () => number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
}

/** The strict window applies when Turnstile could not be confirmed. */
export function partnerApplicationIpAllowance(strict: boolean): number {
  return strict ? partnerApplicationStrictIpLimit : partnerApplicationIpLimit;
}

/**
 * `/partners/apply`'s POST (E11.7-05). Turnstile is verified server-side
 * before any other work, then the flag, then the hashed-prefix rate limit
 * (ADR-006). A refused field or code returns the form with what was typed and
 * the code's alternatives, rendered by the server with no JavaScript.
 */
export function createPartnerApplicationHandler(
  dependencies: PartnerApplicationHandlerDependencies,
): (
  form: FormData,
  clientAddress: string,
) => Promise<PartnerApplicationOutcome> {
  const clock = dependencies.clock ?? (() => new Date());

  return async (form, clientAddress) => {
    // 1. Turnstile, before anything else. A missing token is a failed
    // challenge; a provider outage accepts under the strict limit and flags.
    const turnstileToken = form.get('turnstile_token');
    const values = readPartnerApplicationValues(form);
    if (typeof turnstileToken !== 'string' || turnstileToken === '') {
      return { kind: 'challenge_failed', values };
    }
    let challenge: TurnstileOutcome;
    try {
      challenge = await dependencies.verifyTurnstile(turnstileToken);
    } catch {
      challenge = 'unavailable';
    }
    if (challenge === 'rejected') return { kind: 'challenge_failed', values };
    const challengeTimedOut = challenge === 'unavailable';

    // 2. The flag, after Turnstile because it reads the flag store.
    try {
      if (!(await dependencies.isEnabled())) return { kind: 'paused' };
    } catch {
      return { kind: 'unavailable', values };
    }

    // 3. The hashed IP prefix limit. An unattributable address is limited.
    const prefixHash = dependencies.hashIpPrefix(clientAddress);
    if (prefixHash === null) return { kind: 'rate_limited', values };
    try {
      const count = await dependencies.consumeIpRateLimit(
        prefixHash.toString('hex'),
        clock(),
        challengeTimedOut,
      );
      if (count > partnerApplicationIpAllowance(challengeTimedOut)) {
        return { kind: 'rate_limited', values };
      }
    } catch {
      return { kind: 'unavailable', values };
    }

    // 4. The fields, then the code rules (E11.7-01). Both report together.
    const parsed = parsePartnerApplication(values);
    const errors: Partial<Record<PartnerApplicationField, PartnerFormError>> =
      parsed.ok ? {} : { ...parsed.errors };
    let alternatives: readonly string[] = [];
    let requestedCode: string | null = null;
    if (values.requestedCode.trim() !== '') {
      let check: PartnerCodeCheck;
      try {
        check = await dependencies.checkCode(values.requestedCode.trim());
      } catch {
        return { kind: 'unavailable', values };
      }
      if (check.outcome === 'refused') {
        errors.requested_code = check.reason;
        alternatives = check.alternatives;
      } else {
        requestedCode = check.code;
      }
    }
    if (!parsed.ok || requestedCode === null) {
      return { kind: 'refused', values, errors, alternatives };
    }

    // 5. Durable intake, with no membership lookup before responding.
    let waitForFloor: (() => Promise<void>) | undefined;
    let outcome: PartnerSubmitOutcome;
    try {
      outcome = await dependencies.submit(
        {
          fields: parsed.fields,
          requestedCode,
          signupIpPrefixHash: prefixHash,
          challengeTimedOut,
          challengeToken: turnstileToken,
        },
        () => {
          waitForFloor = intakeResponseFloor(
            dependencies.monotonicClock,
            dependencies.sleep,
          );
        },
      );
    } catch {
      await waitForFloor?.();
      return { kind: 'unavailable', values };
    }
    if (outcome.kind === 'invalid_email') {
      return {
        kind: 'refused',
        values,
        errors: { email_address: 'invalid' },
        alternatives: [],
      };
    }
    if (outcome.kind === 'blocked_domain') {
      return {
        kind: 'refused',
        values,
        errors: { email_address: 'blocked_domain' },
        alternatives: [],
      };
    }
    await waitForFloor?.();
    return { kind: 'accepted' };
  };
}
