import type { APIRoute } from 'astro';

import { getSteamSignIn, steamRedirect } from '../../../server/steam/index.ts';

export const GET: APIRoute = async (context) =>
  steamRedirect(await getSteamSignIn().callback(context));
