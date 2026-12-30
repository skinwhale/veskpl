import type { FlagService } from '../flags/types.ts';

/**
 * Whether the leaderboard may store and serve Steam profile names (OQ-19).
 * The snapshot refresh and the public route both ask here, and nowhere else.
 *
 * While `steam.profile` is off, no snapshot stores a Steam name and the route
 * serves every entry by its anonymous handle, even if the served snapshot
 * holds names (founder decision 2026-12-29, P-045; OQ-19).
 */
export function leaderboardShowsNames(
  flags: Pick<FlagService, 'isEnabled'>,
): Promise<boolean> {
  return flags.isEnabled('steam.profile');
}
