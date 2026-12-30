import type { APIRoute } from 'astro';
import { z } from 'zod';

import {
  giveawayEntryStepCopy,
  giveawaySocialCopy,
} from '../../../copy/giveaway.ts';
import { securityCopy } from '../../../copy/security.ts';
import { createAnalyticsService } from '../../../server/analytics/service.ts';
import { DatabaseUnavailableError } from '../../../server/db/errors.ts';
import { getFlagService } from '../../../server/flags/app-service.ts';
import { currentRulesFromFiles } from '../../../server/giveaway/current-rules-file.ts';
import {
  createEntryStepService,
  type EntryStepOutcome,
  type EntryStepService,
} from '../../../server/giveaway/member-entry.ts';
import { getSocialEntryService } from '../../../server/giveaway/social-entry-runtime.ts';
import type {
  SocialEntryKind,
  SocialEntryOutcome,
  SocialEntryRefusal,
} from '../../../server/giveaway/social-entry.ts';
import { verifySessionCsrf } from '../../../server/session/index.ts';
import {
  getSessionDatabase,
  resolvePageSession,
} from '../../../server/session/runtime.ts';

/**
 * `POST /api/me/giveaway` (E4-08): the member's X post link from the dialog
 * on `/me`, granted at once. Session, CSRF, member and flag
 * first; then the service limits, parses and decides. A request whose
 * `Accept` header contains `text/html` gets a native `303` back to `/me`
 * with one closed `giveaway` value; every other request gets JSON.
 *
 * E4-14: with `entry=country`, the "Enter the giveaway" step: the member's
 * country of residence, stored once (`createEntryStepService`). The country
 * is never logged or echoed back.
 */
export interface GiveawayRouteDependencies {
  readonly resolveSession?: typeof resolvePageSession;
  readonly submit: (input: {
    readonly steamId64: string;
    readonly entry: SocialEntryKind;
    readonly value: unknown;
  }) => Promise<SocialEntryOutcome>;
  /** The entry step (E4-14); defaults to the app's service. */
  readonly enter?: EntryStepService['enter'];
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
  already_entered: 'already-entered',
  cap_reached: 'cap-reached',
};

const refusalMessages: Record<SocialEntryRefusal, string> = {
  not_eligible: giveawaySocialCopy.results.notEligible,
  invalid_link: giveawaySocialCopy.results.invalidLink,
  already_entered: giveawaySocialCopy.results.alreadyEntered,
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

const form = z.object({
  entry: z.literal('x'),
  link: z.string().max(2_048),
});

const countryForm = z.object({
  entry: z.literal('country'),
  country: z.string().max(8),
});

/** The `/me?giveaway=` value of each entry-step answer (E4-14). */
const entryStepStates = {
  entered: 'entered',
  countryNotOpen: 'country-not-open',
  alreadyAnswered: 'already-answered',
  notEligible: 'enter-not-eligible',
  invalidCountry: 'invalid-country',
  rateLimited: 'enter-rate-limited',
  unavailable: 'enter-unavailable',
  error: 'enter-error',
} as const;

let entryStep: EntryStepService | undefined;

/** The app's entry step, on the shared pool and the app's flags. */
function appEntryStep(): EntryStepService {
  if (entryStep === undefined) {
    const analytics = createAnalyticsService();
    entryStep = createEntryStepService(getSessionDatabase(), {
      flags: getFlagService(),
      currentRules: () => currentRulesFromFiles(),
      onEntry: (method) => {
        void analytics.track('giveaway_entered', { method }).catch(() => {});
      },
    });
  }
  return entryStep;
}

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
    if (fields?.get('entry') === 'country') {
      if (!verifySessionCsrf(session.csrf, fields.get('csrf')))
        return reject(
          'csrf_failed',
          securityCopy.csrfFailed,
          entryStepStates.error,
        );
      return enterGiveaway(
        request,
        session.steamId64,
        fields,
        dependencies.enter ?? ((input) => appEntryStep().enter(input)),
      );
    }
    if (!verifySessionCsrf(session.csrf, fields?.get('csrf')))
      return reject('csrf_failed', securityCopy.csrfFailed, 'error');
    const parsed = form.safeParse({
      entry: fields?.get('entry') ?? undefined,
      link: fields?.get('link') ?? undefined,
    });
    let outcome: SocialEntryOutcome;
    try {
      outcome = await dependencies.submit({
        steamId64: session.steamId64,
        entry: 'x_share',
        // A missing or unexpected field is refused by the service after the
        // member, flag and rate-limit checks, as a malformed one is.
        value: parsed.success ? parsed.data.link : null,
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
            message: giveawaySocialCopy.results.xGranted,
          }),
          'x-granted',
        );
    }
  };
}

export const POST: APIRoute = (context) =>
  createGiveawayRoute({
    submit: (input) => getSocialEntryService().submit(input),
  })(context);

/** The entry step's answer, in JSON or as a native `303` to `/me` (E4-14). */
async function enterGiveaway(
  request: Request,
  steamId64: string,
  fields: FormData,
  enter: EntryStepService['enter'],
): Promise<Response> {
  const copy = giveawayEntryStepCopy.results;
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
  const parsed = countryForm.safeParse({
    entry: fields.get('entry') ?? undefined,
    country: fields.get('country') ?? undefined,
  });
  let outcome: EntryStepOutcome;
  try {
    outcome = await enter({
      steamId64,
      // A missing or unknown country is refused by the service after the
      // member, flag and rate-limit checks.
      country: parsed.success ? parsed.data.country : null,
    });
  } catch (error) {
    return error instanceof DatabaseUnavailableError
      ? reject('unavailable', copy.error, entryStepStates.error)
      : reject('internal', copy.error, entryStepStates.error);
  }
  switch (outcome.kind) {
    case 'no_member':
      return reject('session_required', securityCopy.sessionRequired, null);
    case 'disabled':
      return reject(
        'unavailable',
        copy.unavailable,
        entryStepStates.unavailable,
      );
    case 'rate_limited':
      return reject(
        'rate_limited',
        copy.rateLimited,
        entryStepStates.rateLimited,
        { 'Retry-After': String(outcome.retryAfterSeconds) },
      );
    case 'refused':
      return outcome.reason === 'invalid_country'
        ? reject(
            'invalid_input',
            copy.invalidCountry,
            entryStepStates.invalidCountry,
          )
        : reject(
            'invalid_input',
            copy.notEligible,
            entryStepStates.notEligible,
          );
    case 'already_answered':
      return reject(
        'invalid_input',
        copy.alreadyAnswered,
        entryStepStates.alreadyAnswered,
      );
    case 'country_not_open':
      return nativeAnswer(
        request,
        json(200, { status: 'not_open', message: copy.countryNotOpen }),
        entryStepStates.countryNotOpen,
      );
    case 'entered':
      return nativeAnswer(
        request,
        json(200, { status: 'entered', message: copy.entered }),
        entryStepStates.entered,
      );
  }
}
