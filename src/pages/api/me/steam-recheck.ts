import type { APIRoute } from 'astro';

import { memberStatusCopy } from '../../../copy/member-status.ts';
import { securityCopy } from '../../../copy/security.ts';
import { createAnalyticsService } from '../../../server/analytics/service.ts';
import { createTransactionalEmailProducers } from '../../../server/email/producers.ts';
import { getFlagService } from '../../../server/flags/app-service.ts';
import { accrueForRecheck } from '../../../server/giveaway/accrue.ts';
import { currentRulesFromFiles } from '../../../server/giveaway/current-rules-file.ts';
import { getCampaignSettings } from '../../../server/settings/index.ts';
import { verifySessionCsrf } from '../../../server/session/index.ts';
import {
  getSessionDatabase,
  resolvePageSession,
} from '../../../server/session/runtime.ts';
import { getSteamProfileProvider } from '../../../server/steam/index.ts';
import {
  createSteamRecheck,
  type SteamRecheckOutcome,
} from '../../../server/steam/profile.ts';
import {
  steamRecheckAnswer,
  type SteamRecheckNotice,
} from '../../../server/subscriber/me-answer.ts';

/**
 * `POST /api/me/steam-recheck` (E4-03 decision 3, amended 2026-12-20): the
 * limited member's re-check. Session and CSRF first; then the service decides.
 * A request whose `Accept` header contains `text/html` gets a native `303`
 * back to `/me` with the outcome; every other request gets JSON.
 */
export interface SteamRecheckRouteDependencies {
  readonly resolveSession?: typeof resolvePageSession;
  readonly recheck: (steamId64: string) => Promise<SteamRecheckOutcome>;
}

type ErrorCode =
  | 'invalid_input'
  | 'session_required'
  | 'csrf_failed'
  | 'rate_limited'
  | 'unavailable'
  | 'internal';

const statuses: Record<ErrorCode, number> = {
  invalid_input: 400,
  session_required: 401,
  csrf_failed: 403,
  rate_limited: 429,
  unavailable: 503,
  internal: 500,
};

function json(
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

export function createSteamRecheckRoute(
  dependencies: SteamRecheckRouteDependencies,
): APIRoute {
  return async ({ request, cookies }) => {
    const answer = (response: Response, notice: SteamRecheckNotice | null) =>
      steamRecheckAnswer(request, response, notice);
    // A native answer names an outcome only when the check was attempted or
    // refused by the cooldown; every other refusal goes back to `/me`.
    const reject = (
      code: ErrorCode,
      message: string,
      notice: SteamRecheckNotice | null = null,
      headers: Record<string, string> = {},
    ) =>
      answer(
        json(statuses[code], { error: { code, message } }, headers),
        notice,
      );
    let session;
    try {
      session = await (dependencies.resolveSession ?? resolvePageSession)(
        cookies,
        false,
      );
    } catch {
      return reject('unavailable', memberStatusCopy.steam.failed, 'failed');
    }
    if (session === null)
      return reject('session_required', securityCopy.sessionRequired);
    const form = await request.formData().catch(() => null);
    if (!verifySessionCsrf(session.csrf, form?.get('csrf')))
      return reject('csrf_failed', securityCopy.csrfFailed);
    let outcome: SteamRecheckOutcome;
    try {
      outcome = await dependencies.recheck(session.steamId64);
    } catch {
      // The cooldown fails closed: no store, no check.
      return reject('unavailable', memberStatusCopy.steam.failed, 'failed');
    }
    switch (outcome.kind) {
      case 'disabled':
        return reject('unavailable', memberStatusCopy.steam.unavailable);
      case 'no_member':
        return reject('session_required', securityCopy.sessionRequired);
      case 'not_limited':
        return reject('invalid_input', memberStatusCopy.steam.notLimited);
      case 'cooldown':
        return reject(
          'rate_limited',
          memberStatusCopy.steam.cooldown,
          'cooldown',
          { 'Retry-After': String(outcome.retryAfterSeconds) },
        );
      case 'failed':
        return reject('unavailable', memberStatusCopy.steam.failed, 'failed');
      case 'still_limited':
        return answer(
          json(200, {
            status: 'still_limited',
            message: memberStatusCopy.steam.stillLimited,
          }),
          'limited',
        );
      case 'lifted':
        return answer(
          json(200, {
            status: 'lifted',
            message: memberStatusCopy.steam.lifted,
          }),
          'lifted',
        );
    }
  };
}

function defaultDependencies(): SteamRecheckRouteDependencies {
  return {
    recheck: (steamId64) => {
      const database = getSessionDatabase();
      const flags = getFlagService();
      const analytics = createAnalyticsService();
      return createSteamRecheck({
        database,
        flags,
        provider: getSteamProfileProvider(),
        cooldownMinutes: getCampaignSettings().steam.recheckCooldownMinutes,
        // E4-07 item 2: a lifted limit credits the member's Giveaway 1
        // entries in the lift's own transaction.
        onLifted: accrueForRecheck({
          flags,
          currentRules: () => currentRulesFromFiles(),
          receipt: createTransactionalEmailProducers(database, () => new Date())
            .receipt,
          onEntry: (method) => {
            void analytics
              .track('giveaway_entered', { method })
              .catch(() => {});
          },
        }),
      }).recheck(steamId64);
    },
  };
}

export const POST: APIRoute = (context) =>
  createSteamRecheckRoute(defaultDependencies())(context);
