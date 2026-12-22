import type { APIRoute } from 'astro';

import { securityCopy } from '../../../copy/security.ts';

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export const POST: APIRoute = () =>
  json(401, {
    error: { code: 'session_required', message: securityCopy.sessionRequired },
  });
