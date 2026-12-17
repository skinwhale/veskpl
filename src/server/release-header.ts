// Names the running release on every server response, so a deploy or a
// rollback is confirmed through the proxy by release identity rather than by
// the deploy script's own claim (E12-03, founder decision 2026-12-09). The
// value is the image's public commit SHA; it carries no personal data.

export const releaseHeaderName = 'X-Velskins-Release';

export function withReleaseHeader(
  response: Response,
  release: string | null,
): Response {
  if (release === null) return response;
  try {
    response.headers.set(releaseHeaderName, release);
    return response;
  } catch {
    // Some responses, such as Response.redirect(), have immutable headers.
    const copy = new Response(response.body, response);
    copy.headers.set(releaseHeaderName, release);
    return copy;
  }
}
