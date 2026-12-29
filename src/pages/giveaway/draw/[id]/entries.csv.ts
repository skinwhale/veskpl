import type { APIRoute } from 'astro';

import { getFlagService } from '../../../../server/flags/app-service.ts';
import {
  entryListDrawId,
  entryListFileName,
  publishedEntryList,
} from '../../../../server/giveaway/draw-proof.ts';
import { getSessionDatabase } from '../../../../server/session/runtime.ts';

/**
 * `GET /giveaway/draw/{draw ID}/entries.csv` (E8-05, D-271 item 4, D-272
 * item 2): the anonymous entry list of a published draw, whose SHA-256 is the
 * draw's snapshot hash. While `giveaway.visible` is off the middleware answers
 * first with the site's 404 page; the route checks it again itself. An ID
 * that is not a UUID, an unknown or unpublished draw, or `giveaway.visible`
 * or `giveaway.open` off gives an empty 404.
 */
export interface EntryListRouteDependencies {
  readonly isEnabled: (
    key: 'giveaway.visible' | 'giveaway.open',
  ) => Promise<boolean>;
  readonly entryList: (
    drawId: string,
  ) => Promise<ReadableStream<Uint8Array> | null>;
}

function notFound(): Response {
  return new Response(null, {
    status: 404,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export function createEntryListRoute(
  dependencies: EntryListRouteDependencies,
): APIRoute {
  return async ({ params }) => {
    const drawId = entryListDrawId(params.id);
    if (drawId === null) return notFound();
    if (
      !(await dependencies.isEnabled('giveaway.visible')) ||
      !(await dependencies.isEnabled('giveaway.open'))
    )
      return notFound();
    const body = await dependencies.entryList(drawId);
    if (body === null) return notFound();
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${entryListFileName(drawId)}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  };
}

export const GET: APIRoute = (context) =>
  createEntryListRoute({
    isEnabled: (key) => getFlagService().isEnabled(key),
    entryList: (drawId) => publishedEntryList(getSessionDatabase(), drawId),
  })(context);
