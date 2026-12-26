import type { APIRoute } from 'astro';
import { z } from 'zod';
import { securityCopy } from '../../../copy/security.ts';
import { resolvePageSession } from '../../../server/session/runtime.ts';
import { verifySessionCsrf } from '../../../server/session/index.ts';

import { memberStatusCopy } from '../../../copy/member-status.ts';
import { marketingOptInCopy } from '../../../copy/marketing.ts';
import { createAnalyticsService } from '../../../server/analytics/service.ts';
import { getConfig } from '../../../server/config.ts';
import { DatabaseUnavailableError } from '../../../server/db/errors.ts';
import { createPool, type DatabasePool } from '../../../server/db/pool.ts';
import { getFlagService } from '../../../server/flags/app-service.ts';
import { hashedIpPrefix } from '../../../server/ratelimit/ip-prefix.ts';
import {
  createMarketingService,
  type MarketingChangeInput,
  type MarketingChangeOutcome,
  hasMarketingMember,
} from '../../../server/subscriber/marketing.ts';
import { meAnswer } from '../../../server/subscriber/me-answer.ts';
export interface MarketingRouteDependencies {
  readonly resolveSession?: typeof resolvePageSession;
  readonly hasMember: (steamId64: string) => Promise<boolean>;
  readonly change: (
    input: MarketingChangeInput,
  ) => Promise<MarketingChangeOutcome>;
  readonly ipPrefixPepper: string;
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
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function errorResponse(
  code:
    | 'invalid_input'
    | 'session_required'
    | 'csrf_failed'
    | 'rate_limited'
    | 'unavailable'
    | 'internal',
): Response {
  const status =
    code === 'session_required'
      ? 401
      : code === 'csrf_failed'
        ? 403
        : code === 'rate_limited'
          ? 429
          : code === 'unavailable'
            ? 503
            : code === 'internal'
              ? 500
              : 400;
  const message =
    code === 'invalid_input'
      ? memberStatusCopy.marketing.invalidInput
      : code === 'session_required'
        ? securityCopy.sessionRequired
        : code === 'csrf_failed'
          ? securityCopy.csrfFailed
          : code === 'rate_limited'
            ? memberStatusCopy.marketing.rateLimited
            : memberStatusCopy.marketing.unavailable;
  return jsonResponse(status, { error: { code, message } });
}

export function createMarketingRoute(
  dependencies: MarketingRouteDependencies,
): APIRoute {
  return async ({ clientAddress, request, cookies }) => {
    // E5-14: a native form submission gets its 303 back to /me; JSON
    // answers are unchanged.
    const reject = (code: Parameters<typeof errorResponse>[0]) =>
      meAnswer('marketing', request, errorResponse(code), code);
    let session;
    try {
      session = await (dependencies.resolveSession ?? resolvePageSession)(
        cookies,
        false,
      );
    } catch (error) {
      return reject(
        error instanceof DatabaseUnavailableError ? 'unavailable' : 'internal',
      );
    }
    if (session === null) return reject('session_required');
    const formData = await request.formData().catch(() => null);
    if (!verifySessionCsrf(session.csrf, formData?.get('csrf')))
      return reject('csrf_failed');
    try {
      if (!(await dependencies.hasMember(session.steamId64)))
        return reject('session_required');
      const marketing = z
        .enum(['on', 'off'])
        .safeParse(formData?.get('marketing'));
      const ageAffirmation = z
        .literal('yes')
        .nullable()
        .safeParse(formData?.get('marketing_age_affirmed'));
      if (!marketing.success || !ageAffirmation.success)
        return reject('invalid_input');

      const ipPrefixHash =
        hashedIpPrefix(clientAddress, dependencies.ipPrefixPepper) ?? '';
      const outcome = await dependencies.change({
        ipPrefixHash,
        marketing: marketing.data,
        steamId64: session.steamId64,
        version: marketingOptInCopy.version,
        ageAffirmed: ageAffirmation.data === 'yes',
      });
      if (outcome === 'rate_limited') return reject('rate_limited');
      if (outcome === 'affirmation_required') {
        return meAnswer(
          'marketing',
          request,
          jsonResponse(400, {
            error: {
              code: 'invalid_input',
              message: memberStatusCopy.marketing.sixteen.required,
            },
          }),
          'invalid_input',
        );
      }
      if (outcome === 'grant_paused') {
        return meAnswer(
          'marketing',
          request,
          jsonResponse(503, {
            error: {
              code: 'unavailable',
              message: memberStatusCopy.marketing.grantPaused,
            },
          }),
          'unavailable',
        );
      }
      if (outcome === 'disabled') {
        return meAnswer(
          'marketing',
          request,
          jsonResponse(503, {
            error: {
              code: 'unavailable',
              message: memberStatusCopy.marketing.paused,
            },
          }),
          'unavailable',
        );
      }
      return meAnswer(
        'marketing',
        request,
        jsonResponse(200, {
          status: 'accepted',
          message: memberStatusCopy.marketing.saved,
        }),
      );
    } catch (error) {
      return reject(
        error instanceof DatabaseUnavailableError ? 'unavailable' : 'internal',
      );
    }
  };
}

function defaultDependencies(): MarketingRouteDependencies {
  const config = getConfig();
  const analytics = createAnalyticsService();
  return {
    hasMember: (steamId64) => hasMarketingMember(getDatabase(), steamId64),
    change: (input) =>
      createMarketingService(getDatabase(), {
        flags: getFlagService(),
        onWithdrawal: () => {
          void analytics
            .track('unsubscribed', { source_template: 'member_status' })
            .catch(() => {});
        },
      }).change(input),
    ipPrefixPepper: config.ipPrefixPepper,
  };
}

export const POST: APIRoute = (context) =>
  createMarketingRoute(defaultDependencies())(context);
