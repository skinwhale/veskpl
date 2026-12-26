import type { APIRoute } from 'astro';

import { getFlagService } from '../../../server/flags/app-service.ts';
import {
  getSessionDatabase,
  resolvePageSession,
} from '../../../server/session/runtime.ts';
import { readMemberAvatar } from '../../../server/steam/profile.ts';

/**
 * `GET /images/avatar/{hash}` (E4-03 decision 10): the member's own Steam
 * avatar, served from the origin to that member's session only, with
 * `Cache-Control: private`. Every other request gets the same 404.
 */
export interface AvatarRouteDependencies {
  readonly profileEnabled: () => Promise<boolean>;
  readonly resolveSession?: typeof resolvePageSession;
  readonly read: (hash: string, steamId64: string) => Promise<Buffer | null>;
}

function notFound(): Response {
  return new Response(null, {
    status: 404,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  });
}

export function createAvatarRoute(
  dependencies: AvatarRouteDependencies,
): APIRoute {
  return async ({ params, cookies }) => {
    try {
      const hash = params.id ?? '';
      if (!/^[0-9a-f]{40}$/u.test(hash)) return notFound();
      if (!(await dependencies.profileEnabled())) return notFound();
      const session = await (dependencies.resolveSession ?? resolvePageSession)(
        cookies,
        false,
      );
      if (session === null) return notFound();
      const image = await dependencies.read(hash, session.steamId64);
      if (image === null) return notFound();
      return new Response(new Uint8Array(image), {
        status: 200,
        headers: {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(image.length),
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
          Vary: 'Cookie',
        },
      });
    } catch {
      return notFound();
    }
  };
}

export const GET: APIRoute = (context) =>
  createAvatarRoute({
    profileEnabled: () => getFlagService().isEnabled('steam.profile'),
    read: (hash, steamId64) =>
      readMemberAvatar(getSessionDatabase(), hash, steamId64),
  })(context);
