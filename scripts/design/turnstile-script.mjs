// Layout and navigation probes need the document load event, even when
// Cloudflare is slow. Behaviour and privacy suites keep their own responses.
export function stubTurnstileScript(target) {
  return target.route(
    /^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js(?:\?.*)?$/u,
    (route) =>
      route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
}
