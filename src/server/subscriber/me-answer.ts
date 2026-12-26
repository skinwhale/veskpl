/**
 * The native answer of `POST /api/me/marketing` and `POST /api/me/leave`
 * (E5-14, founder decision 4 of 2026-12-26), modelled on `emailStepAnswer`.
 * A request whose `Accept` header contains `text/html` gets a `303` back to
 * `/me` with one closed status key; every other request keeps the route's JSON
 * answer unchanged. No answer carries any other parameter or member data.
 */
export type MeAnswerCode =
  | 'invalid_input'
  | 'session_required'
  | 'csrf_failed'
  | 'rate_limited'
  | 'unavailable'
  | 'internal';

const locations = {
  marketing: { success: '/me?marketing=saved', error: '/me?marketing=error' },
  leave: { success: '/me', error: '/me?leave=error' },
} as const;

/** The re-check's outcomes on `/me` (E4-03 decision 8). */
export type SteamRecheckNotice = 'lifted' | 'limited' | 'failed' | 'cooldown';

/**
 * The native answer of `POST /api/me/steam-recheck` (E4-03): a `303` to
 * `/me?steam=<outcome>` when the check ran or the cooldown refused it, and
 * `/me` for every other refusal. Every other request
 * keeps the route's JSON answer.
 */
export function steamRecheckAnswer(
  request: Request,
  response: Response,
  notice: SteamRecheckNotice | null,
): Response {
  if (!request.headers.get('Accept')?.toLowerCase().includes('text/html'))
    return response;
  const headers = new Headers({
    Location: notice === null ? '/me' : `/me?steam=${notice}`,
    'Cache-Control': 'no-store',
  });
  const retryAfter = response.headers.get('Retry-After');
  if (notice === 'cooldown' && retryAfter !== null)
    headers.set('Retry-After', retryAfter);
  return new Response(null, { status: 303, headers });
}

export function meAnswer(
  action: keyof typeof locations,
  request: Request,
  response: Response,
  error?: MeAnswerCode,
): Response {
  if (!request.headers.get('Accept')?.toLowerCase().includes('text/html'))
    return response;
  const location =
    error === undefined
      ? locations[action].success
      : error === 'session_required'
        ? '/me'
        : locations[action].error;
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
  });
  const retryAfter = response.headers.get('Retry-After');
  if (error === 'rate_limited' && retryAfter !== null)
    headers.set('Retry-After', retryAfter);
  return new Response(null, { status: 303, headers });
}
