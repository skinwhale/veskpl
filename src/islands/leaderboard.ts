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

export function snapshotAgeSeconds(asOf: string, now: Date): number {
  const snapshotTime = Date.parse(asOf);
  if (Number.isNaN(snapshotTime)) {
    return 0;
  }
  return Math.max(0, Math.floor((now.getTime() - snapshotTime) / 1_000));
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

export function leaderboardErrorMessage(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.error)) {
    return null;
  }
  return typeof value.error.message === 'string' ? value.error.message : null;
}

/**
 * Splits a copy-layer sentence around one of its figures, so the figure can
 * be set in mono without rewording the sentence: "Snapshot age: 3 minutes."
 * becomes ["Snapshot age: ", "3", " minutes."]. A sentence without the
 * figure is returned whole.
 */
export function splitOnFigure(
  text: string,
  figure: string,
): readonly [string, string, string] {
  const at = text.indexOf(figure);
  if (figure === '' || at < 0) return [text, '', ''];
  return [text.slice(0, at), figure, text.slice(at + figure.length)];
}

/** The figure snapshotAge prints: seconds below a minute, then minutes. */
export function snapshotAgeFigure(seconds: number): number {
  return seconds < 60 ? seconds : Math.floor(seconds / 60);
}
