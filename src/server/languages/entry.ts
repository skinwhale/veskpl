import type { APIRoute } from 'astro';

// Ask the pinned Astro adapter to stream its prerendered 404 from disk.
export const ALL: APIRoute = () =>
  new Response(null, {
    status: 404,
    headers: { 'X-Astro-Error': 'true' },
  });
