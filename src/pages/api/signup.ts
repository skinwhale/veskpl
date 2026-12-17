import type { APIRoute } from 'astro';
import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { setTimeout as systemSleep } from 'node:timers/promises';

import {
  marketingOptInVersionsByAgePolicy,
  marketingOptInWordingByVersion,
} from '../../copy/marketing.ts';
import { sourceBucket } from '../../server/analytics/funnel.ts';
import { createAnalyticsService } from '../../server/analytics/service.ts';
import { signupCopy as englishSignupCopy } from '../../copy/signup.ts';
import { pageCopy } from '../../server/languages/copy.ts';
import {
  readFormLanguage,
  readFormLanguageWithoutFlags,
} from '../../server/languages/form-copy.ts';
import type { PageLanguage } from '../../server/languages/routes.ts';
import { getConfig } from '../../server/config.ts';
import { DatabaseUnavailableError } from '../../server/db/errors.ts';
import { createFraudFlagRepository } from '../../server/db/fraud-flag.ts';
import { createPool, type DatabasePool } from '../../server/db/pool.ts';
import { getFlagService } from '../../server/flags/app-service.ts';
import {
  currentAgePolicy,
  isAgePolicy,
  type AgePolicy,
} from '../../server/giveaway/age-policy.ts';
import {
  createFraudService,
  type FraudService,
} from '../../server/fraud/service.ts';
import {
  createReferralCaptureService,
  submittedReferral,
  type ReferralCapture,
} from '../../server/referral/capture.ts';
import { createReferralService } from '../../server/referral/service.ts';
import {
  type AdmissionGate,
  type AdmissionRelease,
  createAdmissionGate,
  createTurnedAwayLog,
  signupAdmission,
} from '../../server/ratelimit/admission.ts';
import { consumeRateLimitWithWindow } from '../../server/ratelimit/consume.ts';
import {
  createSignupService,
  type SignupInput,
  type SignupOutcome,
} from '../../server/subscriber/signup.ts';
import {
  verifyTurnstileToken,
  type TurnstileOutcome,
} from '../../server/turnstile/verify.ts';

const ipRateLimitWindowMs = 15 * 60 * 1_000;
const ipRateLimitMaxAttempts = 5;
// The Turnstile provider-timeout path cannot confirm the challenge, so it falls
// through to a stricter per-prefix limit than a confirmed request (ADR-006,
// fallbacks.md "Turnstile unavailable"). Its own bucket, so it does not share a
// counter with confirmed signups from the same prefix.
const strictIpRateLimitMaxAttempts = 2;
const maxEmailLength = 254;
export const signupResponseTargetMs = 500;

/**
 * The closed error-code set this route can return, each with its HTTP status.
 * Every entry is a code from `docs/api/README.md#closed-code-set`; a test
 * reconciles this catalogue against that table, so an unmapped code — one added
 * here but not documented, or a status that disagrees — fails CI.
 */
export const signupErrorCatalogue = {
  blocked_domain: 400,
  invalid_input: 400,
  invalid_email: 400,
  challenge_failed: 400,
  rate_limited: 429,
  unavailable: 503,
  internal: 500,
} as const;

export type SignupErrorCode = keyof typeof signupErrorCatalogue;

function errorMessages(
  signupCopy: typeof englishSignupCopy,
): Record<SignupErrorCode, string> {
  return {
    blocked_domain: signupCopy.blockedDomain,
    invalid_input: signupCopy.invalidInput,
    invalid_email: signupCopy.invalidEmail,
    challenge_failed: signupCopy.challengeFailed,
    rate_limited: signupCopy.rateLimited,
    unavailable: signupCopy.unavailable,
    internal: signupCopy.internal,
  };
}

export interface SignupRouteDependencies {
  readonly language?: (form: FormData) => Promise<PageLanguage | undefined>;
  /**
   * E12-06: the language of a request turned away by the waiting room. It
   * runs before Turnstile, so it must not read the flag store; `language`
   * checks the `site.languages` flag and is used only after Turnstile.
   */
  readonly turnedAwayLanguage?: (
    form: FormData,
  ) => Promise<PageLanguage | undefined>;
  readonly onRejected?: (reason: SignupErrorCode) => void;
  readonly isSignupEnabled: () => Promise<boolean>;
  /**
   * E11.8-06: the age policy in force (`waitlist.age_13`). Absent, the 18+
   * policy, which is the flag's fail-safe default.
   */
  readonly currentAgePolicy?: () => Promise<AgePolicy>;
  readonly verifyTurnstile: (token: string) => Promise<TurnstileOutcome>;
  /**
   * E12-06: the waiting room. A slot to do the signup's work in, or null when
   * the request waited too long or too many are waiting. Absent, the
   * process's shared signup gate, so no wiring can leave the route ungated.
   */
  readonly admit?: () => Promise<AdmissionRelease | null>;
  readonly consumeIpRateLimit: (
    prefixHash: string,
    now: Date,
    strict: boolean,
  ) => Promise<'ok' | { readonly retryAfterSeconds: number }>;
  readonly signup: (input: SignupInput) => Promise<SignupOutcome>;
  readonly verifyReferralCapture?: (
    signed: string | null,
  ) => ReferralCapture | null;
  readonly flagChallengeTimeout: (subscriberId: string) => Promise<void>;
  readonly ipPrefixPepper: string;
  readonly clock?: () => Date;
  readonly monotonicClock?: () => number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
}

let database: DatabasePool | undefined;
let fraudService: FraudService | undefined;

function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

function getFraudService(): FraudService {
  fraudService ??= createFraudService(getDatabase());
  return fraudService;
}

/**
 * The raw client address is confined to this route boundary. It is reduced to
 * an IPv4 /24 or IPv6 /64 before HMACing, and only the hash may leave here.
 */
export function hashIpPrefix(
  clientAddress: string | undefined,
  pepper: string,
): Buffer | null {
  const address = clientAddress?.split('%', 1)[0] ?? '';
  if (isIP(address) === 4) {
    const prefix = `${address.split('.').slice(0, 3).join('.')}.0/24`;
    return createHmac('sha256', pepper).update(prefix).digest();
  }
  if (isIP(address) !== 6) return null;

  const [left = '', right = ''] = address.toLowerCase().split('::');
  const leftParts = left === '' ? [] : left.split(':');
  const rightParts = right === '' ? [] : right.split(':');
  const missingParts = 8 - leftParts.length - rightParts.length;
  const prefix = `${[
    ...leftParts,
    ...Array.from({ length: missingParts }, () => '0'),
    ...rightParts,
  ]
    .slice(0, 4)
    .map((part) => Number.parseInt(part, 16).toString(16))
    .join(':')}::/64`;
  return createHmac('sha256', pepper).update(prefix).digest();
}

interface AdmittedResult {
  readonly response: Response;
  /** When set, the response waits until the floor has passed from here. */
  readonly floorFrom?: number;
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function errorResponse(
  code: SignupErrorCode,
  retryAfterSeconds: number | undefined,
  signupCopy: typeof englishSignupCopy,
): Response {
  const message =
    code === 'rate_limited' && retryAfterSeconds !== undefined
      ? signupCopy.rateLimitedWait(Math.ceil(retryAfterSeconds / 60))
      : errorMessages(signupCopy)[code];
  const response = jsonResponse(signupErrorCatalogue[code], {
    error: { code, message },
  });
  if (retryAfterSeconds !== undefined) {
    response.headers.set('Retry-After', String(retryAfterSeconds));
  }
  return response;
}

interface ValidBody {
  readonly email: string;
  readonly marketingOptInVersion: string | null;
  /**
   * The age policy the form was rendered under (E11.8-06, D-083). The 13+
   * form carries it as `age_policy`; a form without the field is the 18+
   * form every flag-off page renders.
   */
  readonly formAgePolicy: AgePolicy;
  readonly giveawayOptIn: boolean;
}

function validateBody(formData: FormData): ValidBody | null {
  const rawEmail = formData.get('email');
  if (
    typeof rawEmail !== 'string' ||
    rawEmail === '' ||
    rawEmail.length > maxEmailLength
  ) {
    return null;
  }

  const marketingOptIn = formData.get('marketing_opt_in');
  if (
    marketingOptIn !== null &&
    (typeof marketingOptIn !== 'string' ||
      !Object.hasOwn(marketingOptInWordingByVersion, marketingOptIn))
  ) {
    return null;
  }

  const agePolicy = formData.get('age_policy');
  if (agePolicy !== null && !isAgePolicy(agePolicy)) return null;
  const giveawayOptIn = formData.get('giveaway_opt_in');
  if (giveawayOptIn !== null && giveawayOptIn !== 'yes') return null;

  // The raw email keeps its exact form for normalisation (which rejects
  // surrounding whitespace as a malformed address → invalid_email).
  return {
    email: rawEmail,
    marketingOptInVersion: marketingOptIn,
    formAgePolicy: agePolicy ?? '18_plus',
    giveawayOptIn: giveawayOptIn === 'yes',
  };
}

/**
 * Whether a body rendered under the current age policy carries only that
 * form's choices: a marketing version shown under the policy (retained
 * versions included), and the giveaway box only on the 13+ form.
 */
function fitsAgePolicy(body: ValidBody, policy: AgePolicy): boolean {
  const versions: readonly string[] = marketingOptInVersionsByAgePolicy[policy];
  return (
    (body.marketingOptInVersion === null ||
      versions.includes(body.marketingOptInVersion)) &&
    (!body.giveawayOptIn || policy === '13_plus')
  );
}

export function createSignupRoute(
  dependencies: SignupRouteDependencies,
): APIRoute {
  const clock = dependencies.clock ?? (() => new Date());
  const monotonicClock =
    dependencies.monotonicClock ??
    (() => Number(process.hrtime.bigint() / 1_000_000n));
  const sleep = dependencies.sleep ?? systemSleep;
  return async ({ clientAddress, request }) => {
    let signupCopy = englishSignupCopy;
    const rejected = (reason: SignupErrorCode, retryAfterSeconds?: number) => {
      try {
        dependencies.onRejected?.(reason);
      } catch {
        /* Analytics is best-effort. */
      }
      return errorResponse(reason, retryAfterSeconds, signupCopy);
    };
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return rejected('invalid_input');
    }

    // 0. E12-06: wait for a working slot (founder decision 2026-12-11). This
    // comes before Turnstile, so a visitor turned away keeps an unused token,
    // and a spike costs the box a waiting request, not a provider call.
    // Turned away, the visitor is told to come back in a few minutes rather
    // than seconds, so the crowd does not come straight back.
    const release = await (
      dependencies.admit ?? (() => signupAdmissionGate().enter())
    )();
    if (release === null) {
      signupCopy = pageCopy(
        await dependencies.turnedAwayLanguage?.(formData),
        'signup',
        { signupCopy: englishSignupCopy },
      ).signupCopy;
      return rejected('unavailable', signupAdmission.retryAfterSeconds);
    }
    let admitted: AdmittedResult;
    try {
      admitted = await admittedWork(formData, clientAddress, request);
    } finally {
      release();
    }
    // The slot is free before the response floor, which only waits.
    if (admitted.floorFrom !== undefined) {
      const remaining =
        signupResponseTargetMs - (monotonicClock() - admitted.floorFrom);
      if (remaining > 0) {
        await sleep(remaining);
      }
    }
    return admitted.response;
  };

  async function admittedWork(
    formData: FormData,
    clientAddress: string | undefined,
    request: Request,
  ): Promise<AdmittedResult> {
    let signupCopy = englishSignupCopy;
    const rejected = (
      reason: SignupErrorCode,
      retryAfterSeconds?: number,
    ): AdmittedResult => {
      try {
        dependencies.onRejected?.(reason);
      } catch {
        /* Analytics is best-effort. */
      }
      return {
        response: errorResponse(reason, retryAfterSeconds, signupCopy),
      };
    };
    const dependencyRejection = (error: unknown): AdmittedResult =>
      rejected(
        error instanceof DatabaseUnavailableError ? 'unavailable' : 'internal',
      );

    // 1. Turnstile, server-side, before any other work. A missing token is a
    // failed challenge; a rejected verdict fails closed. A provider timeout
    // does not reject a real person — it accepts under strict limits and flags
    // the row further down (ADR-006).
    const turnstileToken = formData.get('turnstile_token');
    const challenge =
      typeof turnstileToken === 'string' && turnstileToken !== ''
        ? await dependencies.verifyTurnstile(turnstileToken)
        : 'rejected';
    const language = await dependencies.language?.(formData);
    signupCopy = pageCopy(language, 'signup', {
      signupCopy: englishSignupCopy,
    }).signupCopy;
    if (challenge === 'rejected') {
      return rejected('challenge_failed');
    }
    const challengeTimedOut = challenge === 'unavailable';

    // The flag lookup is deliberately after Turnstile: it can touch the flag
    // store, so doing it first would violate the challenge boundary on this
    // public write route. A disabled route returns honest paused copy before
    // rate limiting or signup work.
    let signupEnabled: boolean;
    try {
      signupEnabled = await dependencies.isSignupEnabled();
    } catch (error) {
      return dependencyRejection(error);
    }
    if (!signupEnabled) {
      return {
        response: jsonResponse(200, {
          status: 'paused',
          message: signupCopy.paused,
        }),
      };
    }

    // 2. Rate-limit per hashed IP prefix — the strict window when the challenge
    // could not be confirmed.
    const prefixHash = hashIpPrefix(clientAddress, dependencies.ipPrefixPepper);
    if (prefixHash === null) return rejected('rate_limited');
    const now = clock();
    try {
      const limit = await dependencies.consumeIpRateLimit(
        prefixHash.toString('hex'),
        now,
        challengeTimedOut,
      );
      if (limit !== 'ok') {
        return rejected('rate_limited', limit.retryAfterSeconds);
      }
    } catch (error) {
      return dependencyRejection(error);
    }

    // 3. Validate the body shape.
    const body = validateBody(formData);
    if (body === null) {
      return rejected('invalid_input');
    }

    // 4. E11.8-06 (D-083): a form rendered under the other age policy, in
    // either direction, never joins. The visitor loads the current form and
    // its age statement and boxes. Nothing has touched the subscriber yet, so
    // the answer is the same whatever the address.
    let agePolicy: AgePolicy;
    try {
      agePolicy = (await dependencies.currentAgePolicy?.()) ?? '18_plus';
    } catch (error) {
      return dependencyRejection(error);
    }
    if (body.formAgePolicy !== agePolicy) {
      try {
        dependencies.onRejected?.('invalid_input');
      } catch {
        /* Analytics is best-effort. */
      }
      return {
        response: jsonResponse(signupErrorCatalogue.invalid_input, {
          error: { code: 'invalid_input', message: signupCopy.formChanged },
        }),
      };
    }
    if (!fitsAgePolicy(body, agePolicy)) {
      return rejected('invalid_input');
    }
    // Bad attribution is deliberately equivalent to no attribution; it never
    // costs the underlying signup.
    const rawReferralCapture = formData.get('referral_capture');
    const referralCapture =
      dependencies.verifyReferralCapture?.(
        typeof rawReferralCapture === 'string' ? rawReferralCapture : null,
      ) ?? null;
    const referral = submittedReferral(formData, referralCapture);

    // Every syntactically valid request that can reveal subscriber membership
    // shares the same minimum response boundary. Unknown, pending, and verified
    // addresses therefore do not expose their different database/mail paths as
    // a useful timing signal.
    const membershipWorkStartedAt = monotonicClock();

    // 5. Normalise + blocklist/MX screen + upsert + referral attribution +
    // fraud signals + queue the verification mail (in the module).
    let outcome: SignupOutcome;
    try {
      outcome = await dependencies.signup({
        email: body.email,
        ...(language === undefined ? {} : { language: language.language }),
        marketingOptInVersion: body.marketingOptInVersion,
        referralCode: referral.code,
        referralMethod: referral.method,
        hadSignedReferral: referralCapture?.ref != null,
        signupIpPrefixHash: prefixHash,
        agePolicy,
        giveawayOptIn: body.giveawayOptIn,
        utm: referralCapture?.utm ?? null,
        verificationUrl: (token) => {
          const verificationUrl = new URL('/verify', request.url);
          verificationUrl.searchParams.set('token', token);
          return verificationUrl.toString();
        },
      });
    } catch (error) {
      return dependencyRejection(error);
    }

    if (outcome.kind === 'invalid_email') {
      return rejected('invalid_email');
    }
    if (outcome.kind === 'blocked_domain') {
      return rejected('blocked_domain');
    }

    // 6. Flag the row for review when the challenge timed out — the subscriber
    // now exists (created, or an existing pending row). Best-effort: the row is
    // already committed and safe, so a failed flag write never turns a real
    // signup into an error (fallbacks.md — "a signup that reached PostgreSQL is
    // safe").
    if (challengeTimedOut && outcome.kind !== 'already_verified') {
      try {
        await dependencies.flagChallengeTimeout(outcome.subscriber.id);
      } catch {
        // The review flag is metadata; losing it degrades the queue, it never
        // touches the committed subscriber row.
      }
    }

    // Created, existing pending, and already verified all receive the same
    // accepted response, after the same response floor. Whether an address is
    // on the list is disclosed only by email to that address, never through
    // this public route.
    return {
      response: jsonResponse(200, {
        status: 'pending',
        message: outcome.referralUnavailable
          ? signupCopy.referralUnavailable
          : signupCopy.pending,
      }),
      floorFrom: membershipWorkStartedAt,
    };
  }
}

// One waiting room for the whole process: every request shares its slots.
let signupGate: AdmissionGate | undefined;

/** The process's one signup waiting room, shared by every request. */
export function signupAdmissionGate(): AdmissionGate {
  signupGate ??= createAdmissionGate({
    concurrency: signupAdmission.concurrency,
    maxWaitMs: signupAdmission.maxWaitMs,
    maxWaiting: signupAdmission.maxWaiting,
    onTurnedAway: createTurnedAwayLog(
      (line) => process.stdout.write(line),
      () => Number(process.hrtime.bigint() / 1_000_000n),
      'signup_turned_away',
    ),
  });
  return signupGate;
}

function defaultDependencies(): SignupRouteDependencies {
  const config = getConfig();
  const analytics = createAnalyticsService();
  return {
    turnedAwayLanguage: readFormLanguageWithoutFlags,
    language: readFormLanguage,
    onRejected: (reason) => {
      void analytics
        .track('signup_rejected', { reason_code: reason })
        .catch(() => {});
    },
    isSignupEnabled: () => getFlagService().isEnabled('signup.enabled'),
    currentAgePolicy: () => currentAgePolicy(getFlagService()),
    // Server-side verification lives in the turnstile module, the only consumer
    // of the secret. The raw client address is not forwarded to the provider —
    // it stays in the truncate-then-hash rate-limit path (standing rule 9).
    verifyTurnstile: (token) => verifyTurnstileToken(token),
    async consumeIpRateLimit(prefixHash, now, strict) {
      const key = strict
        ? `signup:ip:strict:${prefixHash}`
        : `signup:ip:${prefixHash}`;
      const limit = strict
        ? strictIpRateLimitMaxAttempts
        : ipRateLimitMaxAttempts;
      const { count, windowStart } = await consumeRateLimitWithWindow(
        getDatabase(),
        key,
        ipRateLimitWindowMs,
        now,
      );
      return count > limit
        ? {
            retryAfterSeconds: Math.max(
              1,
              Math.ceil(
                (windowStart.getTime() + ipRateLimitWindowMs - now.getTime()) /
                  1_000,
              ),
            ),
          }
        : 'ok';
    },
    ipPrefixPepper: config.ipPrefixPepper,
    verifyReferralCapture: (signed) =>
      createReferralCaptureService(config.referralSigningSecret).verifyRef(
        signed,
      ),
    async flagChallengeTimeout(subscriberId) {
      await createFraudFlagRepository(getDatabase()).insertChallengeTimeoutFlag(
        {
          id: randomUUID(),
          subscriberId,
        },
      );
    },
    signup: (input) =>
      createSignupService(getDatabase(), {
        attributeReferral: (
          referredId,
          code,
          allowAttribution,
          method,
          connection,
        ) =>
          createReferralService(connection).attribute(
            referredId,
            code,
            allowAttribution,
            method,
          ),
        isReferralEnabled: () => getFlagService().isEnabled('referral.enabled'),
        flagDuplicateIdentity: (subscriberId) =>
          getFraudService().flagDuplicateIdentity(subscriberId),
        flagIpVelocity: (subscriberId, prefixHash) =>
          getFraudService().flagIpVelocity(
            subscriberId,
            prefixHash,
            config.ipVelocity,
          ),
        raiseFraudFlag: (subscriberId, kind, detail) =>
          getFraudService().raise(subscriberId, kind, detail),
        screenEmailDomain: (domain) => getFraudService().screen({ domain }),
        sendVerificationMail: async () => undefined,
        onCreated: ({ utm, hasValidRef, marketingOptIn }) => {
          void analytics
            .track('signup_submitted', {
              source_bucket: sourceBucket(utm, hasValidRef),
              had_ref: hasValidRef,
              marketing_opt_in: marketingOptIn,
            })
            .catch(() => {});
        },
      })(input),
  };
}

export const POST: APIRoute = (context) =>
  createSignupRoute(defaultDependencies())(context);
