import type { APIRoute } from 'astro';
import { z } from 'zod';

import { giveawaySocialCopy } from '../../../copy/giveaway.ts';
import { securityCopy } from '../../../copy/security.ts';
import { DatabaseUnavailableError } from '../../../server/db/errors.ts';
import { getSocialEntryService } from '../../../server/giveaway/social-entry-runtime.ts';
import type {
  SocialEntryKind,
  SocialEntryOutcome,
  SocialEntryRefusal,
} from '../../../server/giveaway/social-entry.ts';
import { verifySessionCsrf } from '../../../server/session/index.ts';
import { resolvePageSession } from '../../../server/session/runtime.ts';

/**
 * `POST /api/me/giveaway` (E4-08): the member's X post link or Discord code
 * from the dialog on `/me`, granted at once. Session, CSRF, member and flag
 * first; then the service limits, parses and decides. A request whose
 * `Accept` header contains `text/html` gets a native `303` back to `/me`
 * with one closed `giveaway` value; every other request gets JSON.
 */
export interface GiveawayRouteDependencies {
  readonly resolveSession?: typeof resolvePageSession;
  readonly submit: (input: {
    readonly steamId64: string;
    readonly entry: SocialEntryKind;
    readonly value: unknown;
  }) => Promise<SocialEntryOutcome>;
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

/** The `/me?giveaway=` value of each answer (`src/pages/me.astro`). */
const refusalStates: Record<SocialEntryRefusal, string> = {
  not_eligible: 'not-eligible',
  invalid_link: 'invalid-link',
  invalid_code: 'invalid-code',
  already_entered: 'already-entered',
  discord_taken: 'discord-taken',
  cap_reached: 'cap-reached',
};

const refusalMessages: Record<SocialEntryRefusal, string> = {
  not_eligible: giveawaySocialCopy.results.notEligible,
  invalid_link: giveawaySocialCopy.results.invalidLink,
  invalid_code: giveawaySocialCopy.results.invalidCode,
  already_entered: giveawaySocialCopy.results.alreadyEntered,
  discord_taken: giveawaySocialCopy.results.discordTaken,
  cap_reached: giveawaySocialCopy.results.capReached,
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

/** `null` sends a native answer to `/me` with no value. */
function nativeAnswer(
  request: Request,
  response: Response,
  state: string | null,
): Response {
  if (!request.headers.get('Accept')?.toLowerCase().includes('text/html'))
    return response;
  const headers = new Headers({
    Location: state === null ? '/me' : `/me?giveaway=${state}`,
    'Cache-Control': 'no-store',
  });
  const retryAfter = response.headers.get('Retry-After');
  if (retryAfter !== null) headers.set('Retry-After', retryAfter);
  return new Response(null, { status: 303, headers });
}

const form = z.discriminatedUnion('entry', [
  z.object({ entry: z.literal('x'), link: z.string().max(2_048) }),
  z.object({ entry: z.literal('discord'), code: z.string().max(64) }),
]);

export function createGiveawayRoute(
  dependencies: GiveawayRouteDependencies,
): APIRoute {
  return async ({ request, cookies }) => {
    const reject = (
      code: ErrorCode,
      message: string,
      state: string | null,
      headers: Record<string, string> = {},
    ) =>
      nativeAnswer(
        request,
        json(statuses[code], { error: { code, message } }, headers),
        state,
      );
    const failed = (error: unknown) =>
      error instanceof DatabaseUnavailableError
        ? reject('unavailable', giveawaySocialCopy.results.error, 'error')
        : reject('internal', giveawaySocialCopy.results.error, 'error');
    let session;
    try {
      session = await (dependencies.resolveSession ?? resolvePageSession)(
        cookies,
        false,
      );
    } catch (error) {
      return failed(error);
    }
    if (session === null)
      return reject('session_required', securityCopy.sessionRequired, null);
    const fields = await request.formData().catch(() => null);
    if (!verifySessionCsrf(session.csrf, fields?.get('csrf')))
      return reject('csrf_failed', securityCopy.csrfFailed, 'error');
    const entry = z.enum(['x', 'discord']).safeParse(fields?.get('entry'));
    const parsed = form.safeParse({
      entry: entry.data,
      link: fields?.get('link') ?? undefined,
      code: fields?.get('code') ?? undefined,
    });
    let outcome: SocialEntryOutcome;
    try {
      outcome = await dependencies.submit({
        steamId64: session.steamId64,
        entry: entry.data === 'discord' ? 'discord_join' : 'x_share',
        // A missing or unexpected field is refused by the service after the
        // member, flag and rate-limit checks, as a malformed one is.
        value: !parsed.success
          ? null
          : parsed.data.entry === 'x'
            ? parsed.data.link
            : parsed.data.code,
      });
    } catch (error) {
      return failed(error);
    }
    switch (outcome.kind) {
      case 'no_member':
        return reject('session_required', securityCopy.sessionRequired, null);
      case 'disabled':
        return reject(
          'unavailable',
          giveawaySocialCopy.results.unavailable,
          'unavailable',
        );
      case 'rate_limited':
        return reject(
          'rate_limited',
          giveawaySocialCopy.results.rateLimited,
          'rate-limited',
          { 'Retry-After': String(outcome.retryAfterSeconds) },
        );
      case 'refused':
        return reject(
          'invalid_input',
          refusalMessages[outcome.reason],
          refusalStates[outcome.reason],
        );
      case 'granted':
        return nativeAnswer(
          request,
          json(200, {
            status: 'accepted',
            message:
              outcome.entry === 'x_share'
                ? giveawaySocialCopy.results.xGranted
                : giveawaySocialCopy.results.discordGranted,
          }),
          outcome.entry === 'x_share' ? 'x-granted' : 'discord-granted',
        );
    }
  };
}

export const POST: APIRoute = (context) =>
  createGiveawayRoute({
    submit: (input) => getSocialEntryService().submit(input),
  })(context);
