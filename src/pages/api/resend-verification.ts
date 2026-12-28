import type { APIRoute, AstroCookies } from 'astro';
import { setTimeout as systemSleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';

import { signupCopy } from '../../copy/join.ts';
import { securityCopy } from '../../copy/security.ts';
import { signupAdmissionGate } from './signup.ts';
import {
  signupAdmission,
  type AdmissionRelease,
} from '../../server/ratelimit/admission.ts';
import {
  createSubscriberRepository,
  type SteamMember,
} from '../../server/db/subscriber.ts';
import { verifySessionCsrf } from '../../server/session/index.ts';
import { resolvePageSession } from '../../server/session/runtime.ts';
import { rejectsEmailStep } from '../../server/subscriber/member-email.ts';
import { isFrozen } from '../../server/settings/index.ts';
import { emailStepAnswer } from '../../server/subscriber/native-answer.ts';
import { resendVerificationCopy } from '../../copy/resend-verification.ts';
import { getConfig } from '../../server/config.ts';
import { createFraudFlagRepository } from '../../server/db/fraud-flag.ts';
import { createPool, type DatabasePool } from '../../server/db/pool.ts';
import { consumeRateLimit } from '../../server/ratelimit/consume.ts';
import { hashedIpPrefix } from '../../server/ratelimit/ip-prefix.ts';
import {
  createResendVerificationService,
  type ResendVerificationInput,
  type ResendVerificationOutcome,
} from '../../server/subscriber/resend-verification.ts';
import {
  verifyTurnstileToken,
  type TurnstileOutcome,
} from '../../server/turnstile/verify.ts';

export const resendVerificationRateLimitWindowMs = 15 * 60 * 1_000;
export const resendVerificationAddressLimit = 1;
export const resendVerificationIpPrefixLimit = 5;
export const resendVerificationStrictIpPrefixLimit = 2;
export const resendVerificationMinimumResponseMs = 250;
export const resendVerificationResponseTargetMs = 500;

export interface ResendVerificationRouteDependencies {
  readonly verifyTurnstile: (token: string) => Promise<TurnstileOutcome>;
  readonly admit?: () => Promise<AdmissionRelease | null>;
  readonly resolveSession?: (
    cookies: AstroCookies,
  ) => ReturnType<typeof resolvePageSession>;
  readonly findMember: (steamId64: string) => Promise<SteamMember | null>;
  readonly consumeMemberAddressRateLimit: (
    memberId: string,
    emailNormalised: string,
    now: Date,
  ) => Promise<'ok' | 'rate_limited'>;
  readonly consumeAddressRateLimit: (
    emailNormalised: string,
    now: Date,
  ) => Promise<'ok' | 'rate_limited'>;
  readonly consumeIpRateLimit: (
    ipAddress: string,
    now: Date,
    strict: boolean,
  ) => Promise<'ok' | 'rate_limited'>;
  readonly resendVerification: (
    input: ResendVerificationInput,
  ) => Promise<ResendVerificationOutcome>;
  readonly flagChallengeTimeout: (subscriberId: string) => Promise<void>;
  readonly clock?: () => Date;
  /** The freeze (E6-03); absent, 24 hours before `launch.at`. */
  readonly freezeAt?: Date | null;
  readonly monotonicClock?: () => number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
}

let database: DatabasePool | undefined;

function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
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

function acceptedResponse(): Response {
  return jsonResponse(200, {
    status: 'pending',
    message: resendVerificationCopy.accepted,
  });
}

const errors = {
  challenge_failed: [400, resendVerificationCopy.challengeFailed],
  rate_limited: [429, resendVerificationCopy.rateLimited],
  unavailable: [503, resendVerificationCopy.unavailable],
  session_required: [401, securityCopy.sessionRequired],
  csrf_failed: [403, securityCopy.csrfFailed],
  invalid_input: [400, signupCopy.invalidInput],
} as const;

function errorResponse(
  code: keyof typeof errors,
  retryAfter?: number,
): Response {
  const [status, message] = errors[code];
  const response = jsonResponse(status, { error: { code, message } });
  if (retryAfter !== undefined)
    response.headers.set('Retry-After', String(retryAfter));
  return response;
}

export function createResendVerificationRoute(
  dependencies: ResendVerificationRouteDependencies,
): APIRoute {
  const clock = dependencies.clock ?? (() => new Date());
  const monotonicClock =
    dependencies.monotonicClock ??
    (() => Number(process.hrtime.bigint()) / 1_000_000);
  const sleep = dependencies.sleep ?? systemSleep;

  return async ({ clientAddress, request, cookies }) => {
    const reject = (code: keyof typeof errors, retryAfter?: number) =>
      emailStepAnswer(request, errorResponse(code, retryAfter), code);
    const accept = () => emailStepAnswer(request, acceptedResponse());
    const release = await (
      dependencies.admit ?? (() => signupAdmissionGate().enter())
    )();
    if (release === null)
      return reject('unavailable', signupAdmission.retryAfterSeconds);
    try {
      return await admitted();
    } finally {
      release();
    }

    async function admitted() {
      const formData = await request.formData().catch(() => null);
      const turnstileToken = formData?.get('turnstile_token');
      const challenge =
        typeof turnstileToken === 'string' && turnstileToken !== ''
          ? await dependencies.verifyTurnstile(turnstileToken)
          : 'rejected';
      if (challenge === 'rejected') return reject('challenge_failed');
      const challengeTimedOut = challenge === 'unavailable';

      const startedAt = monotonicClock();
      const now = clock();
      try {
        const session = await (
          dependencies.resolveSession ??
          ((jar) => resolvePageSession(jar, false))
        )(cookies);
        if (session === null) return reject('session_required');
        if (!verifySessionCsrf(session.csrf, formData?.get('csrf')))
          return reject('csrf_failed');
        // E6-03: a link sent from the freeze on could not be used.
        if (isFrozen(now, dependencies.freezeAt))
          return emailStepAnswer(
            request,
            jsonResponse(200, {
              status: 'paused',
              message: signupCopy.closed,
            }),
          );
        if (
          (await dependencies.consumeIpRateLimit(
            clientAddress,
            now,
            challengeTimedOut,
          )) !== 'ok'
        ) {
          return reject(
            'rate_limited',
            resendVerificationRateLimitWindowMs / 1_000,
          );
        }
        const member = await dependencies.findMember(session.steamId64);
        if (member === null) return reject('session_required');
        if (rejectsEmailStep(member)) return reject('invalid_input');
        const address =
          member.status === 'pending' ? member.email_normalised : null;
        if (
          address !== null &&
          (await dependencies.consumeMemberAddressRateLimit(
            member.id,
            address,
            now,
          )) !== 'ok'
        ) {
          return reject(
            'rate_limited',
            resendVerificationRateLimitWindowMs / 1_000,
          );
        }

        const resendWork = (async () => {
          if (
            address === null ||
            (await dependencies.consumeAddressRateLimit(address, now)) !== 'ok'
          )
            return;
          const outcome = await dependencies.resendVerification({
            member: { ...member, email_normalised: address },
            now,
            verificationUrl: (token) => {
              const verificationUrl = new URL('/verify', request.url);
              verificationUrl.searchParams.set('token', token);
              return verificationUrl.toString();
            },
          });
          if (challengeTimedOut && outcome.pendingSubscriberId !== null) {
            // The resend path may know the pending subscriber, but that fact
            // never reaches the response. Preserve the established
            // timeout-review signal.
            try {
              await dependencies.flagChallengeTimeout(
                outcome.pendingSubscriberId,
              );
            } catch {
              // The resend work is committed; a failed review marker must not
              // turn a real person's retry into a false failure.
            }
          }
        })();

        const deadline = startedAt + resendVerificationResponseTargetMs;
        const remaining = deadline - monotonicClock();
        if (remaining <= 0) {
          // A known-address operation must never make this route take longer
          // than the public response deadline. Its outcome remains private and
          // any later rejection is deliberately consumed.
          void resendWork.catch(() => undefined);
          return accept();
        }

        const responseDeadline = (async () => {
          // Timers can wake before a fractional deadline. Check the monotonic
          // clock again so both known and unknown addresses keep the same floor.
          for (
            let delay = remaining;
            delay > 0;
            delay = deadline - monotonicClock()
          ) {
            await sleep(Math.ceil(delay));
          }
        })();
        const finishedBeforeDeadline = await Promise.race([
          resendWork.then(
            () => true,
            // Resend work is intentionally private: its failure cannot expose
            // address membership through the public response.
            () => true,
          ),
          responseDeadline.then(() => false),
        ]);
        if (!finishedBeforeDeadline) {
          // The same accepted response is returned at the deadline whether the
          // address is known or unknown. The already-started database work can
          // finish without leaking its outcome through request timing.
          void resendWork.catch(() => undefined);
          return accept();
        }

        // Reuse the deadline promise rather than starting a second timer: all
        // successful post-rate-limit paths finish their response window here.
        await responseDeadline;
      } catch {
        return reject('unavailable');
      }

      return accept();
    }
  };
}

export function createResendVerificationRateLimits(
  database: DatabasePool,
  ipPrefixPepper: string,
): Pick<
  ResendVerificationRouteDependencies,
  | 'consumeAddressRateLimit'
  | 'consumeIpRateLimit'
  | 'consumeMemberAddressRateLimit'
> {
  return {
    async consumeMemberAddressRateLimit(memberId, emailNormalised, now) {
      const count = await consumeRateLimit(
        database,
        `resend-verification:member:${memberId}:${emailNormalised}`,
        resendVerificationRateLimitWindowMs,
        now,
      );
      return count > resendVerificationAddressLimit ? 'rate_limited' : 'ok';
    },
    async consumeAddressRateLimit(emailNormalised, now) {
      const count = await consumeRateLimit(
        database,
        `resend-verification:address:${emailNormalised}`,
        resendVerificationRateLimitWindowMs,
        now,
      );
      return count > resendVerificationAddressLimit ? 'rate_limited' : 'ok';
    },
    async consumeIpRateLimit(ipAddress, now, strict) {
      const prefixHash = hashedIpPrefix(ipAddress, ipPrefixPepper);
      if (prefixHash === null) {
        return 'rate_limited';
      }
      const count = await consumeRateLimit(
        database,
        `resend-verification:ip:${prefixHash}`,
        resendVerificationRateLimitWindowMs,
        now,
      );
      const limit = strict
        ? resendVerificationStrictIpPrefixLimit
        : resendVerificationIpPrefixLimit;
      return count > limit ? 'rate_limited' : 'ok';
    },
  };
}

function defaultDependencies(): ResendVerificationRouteDependencies {
  const config = getConfig();
  const rateLimits = createResendVerificationRateLimits(
    getDatabase(),
    config.ipPrefixPepper,
  );
  return {
    verifyTurnstile: (token) => verifyTurnstileToken(token),
    ...rateLimits,
    findMember: (steamId64) =>
      createSubscriberRepository(getDatabase()).findSteamMember(steamId64),
    resendVerification: createResendVerificationService(getDatabase()),
    async flagChallengeTimeout(subscriberId) {
      await createFraudFlagRepository(getDatabase()).insertChallengeTimeoutFlag(
        { id: randomUUID(), subscriberId },
      );
    },
  };
}

export const POST: APIRoute = (context) =>
  createResendVerificationRoute(defaultDependencies())(context);
