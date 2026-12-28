import { stubSteamFetch } from '../chaos/steam-stub.mjs';

const localFetch = globalThis.fetch;
globalThis.fetch = stubSteamFetch(async (input, init) => {
  const url = new URL(
    input instanceof globalThis.Request ? input.url : String(input),
  );
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    return globalThis.Response.json({ success: true });
  if (url.protocol === 'http:' && ['127.0.0.1', 'umami'].includes(url.hostname))
    return localFetch(input, init);
  throw new Error('Unexpected outbound request in the load exercise');
});
