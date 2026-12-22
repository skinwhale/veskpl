import type { APIRoute } from 'astro';

import { getSteamSignIn, steamRedirect } from '../../../server/steam/index.ts';

export const POST: APIRoute = async (context) =>
  steamRedirect(await getSteamSignIn().start(context));
