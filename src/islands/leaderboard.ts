import { leaderboardCopy } from '../copy/leaderboard.ts';

export const leaderboardPollIntervalMilliseconds = 5_000;

/**
 * A row carries exactly one name: the Steam profile name, or, while none is
 * stored or shown, the anonymous handle (D-241 Q2).
 */
export type PublicLeaderboardEntry =
  | {
      readonly confirmedReferrals: number;
      readonly displayHandle: string;
      readonly publicName?: undefined;
      readonly rank: number;
    }
  | {
      readonly confirmedReferrals: number;
      readonly displayHandle?: undefined;
      readonly publicName: string;
      readonly rank: number;
    };

const publicNameMaximumLength = 128;

export interface PublicLeaderboardSnapshot {
  readonly asOf: string;
  readonly entries: readonly PublicLeaderboardEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0;
}

function isName(value: unknown, maximumLength: number): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    [...value].length <= maximumLength
  );
}

export function parseLeaderboardSnapshot(
  value: unknown,
): PublicLeaderboardSnapshot | null {
  if (
    !isRecord(value) ||
    typeof value.as_of !== 'string' ||
    Number.isNaN(Date.parse(value.as_of)) ||
    !Array.isArray(value.entries)
  ) {
    return null;
  }

  const entries: PublicLeaderboardEntry[] = [];
  for (const candidate of value.entries) {
    if (
      !isRecord(candidate) ||
      !isNonNegativeInteger(candidate.confirmed_referrals) ||
      !isPositiveInteger(candidate.rank) ||
      // Exactly one of the two names, never both and never neither.
      'display_handle' in candidate === 'public_name' in candidate
    ) {
      return null;
    }
    if ('public_name' in candidate) {
      if (!isName(candidate.public_name, publicNameMaximumLength)) return null;
      entries.push({
        confirmedReferrals: candidate.confirmed_referrals,
        publicName: candidate.public_name,
        rank: candidate.rank,
      });
      continue;
    }
    if (!isName(candidate.display_handle, Number.POSITIVE_INFINITY)) {
      return null;
    }
    entries.push({
      confirmedReferrals: candidate.confirmed_referrals,
      displayHandle: candidate.display_handle,
      rank: candidate.rank,
    });
  }

  return Object.freeze({
    asOf: value.as_of,
    entries: Object.freeze(entries),
  });
}

export function formatSnapshotTimestamp(asOf: string): string {
  return new Intl.DateTimeFormat('en', {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    timeZone: 'UTC',
    timeZoneName: 'short',
    year: 'numeric',
  }).format(new Date(asOf));
}

/**
 * The snapshot line, "Updated {time}" (design spec §4.9), and the time in it,
 * so the island can set the time in mono without rewording the line.
 */
export function updatedLine(asOf: string): {
  readonly line: string;
  readonly time: string;
} {
  const time = formatSnapshotTimestamp(asOf);
  return { line: leaderboardCopy.updated(time), time };
}

/**
 * Design spec §3.6: an island that fetches after load shows its skeleton for
 * at most 10 s, then the error state.
 */
export const leaderboardSkeletonLimitMilliseconds = 10_000;

/**
 * How long the skeleton may still show, read from an injected clock: the
 * limit less the time since loading started, never below zero.
 */
export function skeletonRemainingMilliseconds(
  loadingSince: number,
  now: number,
): number {
  return Math.max(
    0,
    leaderboardSkeletonLimitMilliseconds - Math.max(0, now - loadingSince),
  );
}

export function leaderboardErrorMessage(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.error)) {
    return null;
  }
  return typeof value.error.message === 'string' ? value.error.message : null;
}

/**
 * Splits a copy-layer sentence around one of its figures, so the figure can
 * be set in mono without rewording the sentence: "Updated Oct 28, 2026,
 * 06:40 AM UTC" becomes ["Updated ", "Oct 28, 2026, 06:40 AM UTC", ""]. A
 * sentence without the figure is returned whole.
 */
export function splitOnFigure(
  text: string,
  figure: string,
): readonly [string, string, string] {
  const at = text.indexOf(figure);
  if (figure === '' || at < 0) return [text, '', ''];
  return [text.slice(0, at), figure, text.slice(at + figure.length)];
}
