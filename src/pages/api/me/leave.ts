import type { APIRoute } from 'astro';
import { securityCopy } from '../../../copy/security.ts';
import { resolvePageSession } from '../../../server/session/runtime.ts';
import { verifySessionCsrf } from '../../../server/session/index.ts';

import { memberStatusCopy } from '../../../copy/member-status.ts';
import { createAnalyticsService } from '../../../server/analytics/service.ts';
import { getConfig, getP1AlertConfiguration } from '../../../server/config.ts';
import { createPool, type DatabasePool } from '../../../server/db/pool.ts';
import {
  createUnsubscribeService,
  hasLeaveMember,
} from '../../../server/email/unsubscribe.ts';
import { getFlagService } from '../../../server/flags/app-service.ts';
import { hashedIpPrefix } from '../../../server/ratelimit/ip-prefix.ts';
import {
  meAnswer,
  type MeAnswerCode,
} from '../../../server/subscriber/me-answer.ts';
import { createUnsubscribeOperatorTaskTransport } from '../../../server/verification-rate/p1-webhook.ts';

export interface LeaveRouteDependencies {
  readonly resolveSession?: typeof resolvePageSession;
  readonly hasMember: (steamId64: string) => Promise<boolean>;
  readonly isEnabled: () => Promise<boolean>;
  readonly apply: ReturnType<
    typeof createUnsubscribeService
  >['leaveWithSession'];
  readonly ipPrefixPepper: string;
}

let database: DatabasePool | undefined;
function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

export function createLeaveRoute(
  dependencies: LeaveRouteDependencies,
): APIRoute {
  // E5-14: a native form submission gets its 303 back to /me; JSON answers
  // are unchanged.
  return async (context) => {
    const response = await answer(context);
    const code = response.ok
      ? undefined
      : ((
          (await response
            .clone()
            .json()
            .catch(() => null)) as { error?: { code?: MeAnswerCode } } | null
        )?.error?.code ?? 'internal');
    return meAnswer('leave', context.request, response, code);
  };

  async function answer({
    clientAddress,
    request,
    cookies,
  }: Parameters<APIRoute>[0]): Promise<Response> {
    let session;
    try {
      session = await (dependencies.resolveSession ?? resolvePageSession)(
        cookies,
        false,
      );
    } catch {
      return unavailable();
    }
    if (session === null) return sessionRequired();
    const form = await request.formData().catch(() => null);
    if (!verifySessionCsrf(session.csrf, form?.get('csrf')))
      return json(403, {
        error: { code: 'csrf_failed', message: securityCopy.csrfFailed },
      });
    try {
      if (!(await dependencies.hasMember(session.steamId64)))
        return sessionRequired();
      if (!(await dependencies.isEnabled()))
        return json(503, {
          error: {
            code: 'unavailable',
            message: memberStatusCopy.leave.unavailable,
          },
        });
      const outcome = await dependencies.apply({
        steamId64: session.steamId64,
        ipPrefixHash:
          hashedIpPrefix(clientAddress, dependencies.ipPrefixPepper) ?? '',
        requestId: request.headers.get('x-request-id') ?? undefined,
      });
      if (outcome === 'rate_limited')
        return json(429, {
          error: {
            code: 'rate_limited',
            message: memberStatusCopy.leave.rateLimited,
          },
        });
      if (outcome === 'unconfirmed')
        return json(400, {
          error: {
            code: 'invalid_input',
            message: memberStatusCopy.leave.needsVerifiedEmail,
          },
        });
      return json(200, {
        status: 'accepted',
        message: memberStatusCopy.leave.saved,
      });
    } catch {
      return unavailable();
    }
  }
}

function unavailable(): Response {
  return json(503, {
    error: {
      code: 'unavailable',
      message: memberStatusCopy.leave.unavailable,
    },
  });
}

function sessionRequired(): Response {
  return json(401, {
    error: {
      code: 'session_required',
      message: securityCopy.sessionRequired,
    },
  });
}

function defaultDependencies(): LeaveRouteDependencies {
  const config = getConfig();
  const analytics = createAnalyticsService();
  return {
    hasMember: (steamId64) => hasLeaveMember(getDatabase(), steamId64),
    isEnabled: () => getFlagService().isEnabled('member.dashboard'),
    ipPrefixPepper: config.ipPrefixPepper,
    apply: (input) => {
      const alerts = createUnsubscribeOperatorTaskTransport(
        getP1AlertConfiguration(),
      );
      return createUnsubscribeService(getDatabase(), {
        onEffectiveChange: () => {
          void analytics
            .track('unsubscribed', {
              source_template: 'member_status',
            })
            .catch(() => {});
        },
        tokenSecret: config.emailTokenSecret,
        onFailure: ({
          unsubscribeTokenId,
          emailSendId,
          tokenSha256,
          requestedAction,
          occurredAt,
        }) =>
          alerts.send({
            kind: 'operator_task',
            task: 'unsubscribe_apply_failed',
            unsubscribe_token_id: unsubscribeTokenId,
            email_send_id: emailSendId,
            token_sha256: tokenSha256,
            requested_action: requestedAction,
            occurred_at: occurredAt.toISOString(),
          }),
      }).leaveWithSession(input);
    },
  };
}

export const POST: APIRoute = (context) =>
  createLeaveRoute(defaultDependencies())(context);
