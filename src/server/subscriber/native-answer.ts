const errorLocation = {
  challenge_failed: '/?join=error-challenge',
  csrf_failed: '/?join=error-challenge',
  invalid_input: '/?join=error-rejected',
  invalid_email: '/?join=error-rejected',
  blocked_domain: '/?join=error-rejected',
  rate_limited: '/?join=error-rate-limited',
  unavailable: '/?join=error-unavailable',
  internal: '/?join=error-unavailable',
  session_required: '/',
} as const;

export function emailStepAnswer(
  request: Request,
  response: Response,
  error?: keyof typeof errorLocation,
): Response {
  if (!request.headers.get('Accept')?.toLowerCase().includes('text/html'))
    return response;
  const headers = new Headers({
    Location: error === undefined ? '/' : errorLocation[error],
    'Cache-Control': 'no-store',
  });
  const retryAfter = response.headers.get('Retry-After');
  if (error === 'rate_limited' && retryAfter !== null)
    headers.set('Retry-After', retryAfter);
  return new Response(null, { status: 303, headers });
}
