export const leaderboardPollIntervalMilliseconds = 5_000;

export interface PublicLeaderboardEntry {
  readonly confirmedReferrals: number;
  readonly displayHandle: string;
  readonly rank: number;
}

export interface PublicLeaderboardSnapshot {
  readonly asOf: string;
  readonly entries: readonly PublicLeaderboardEntry[];
  readonly presentation?: LeaderboardPresentation;
}

interface LeaderboardPresentation {
  readonly rankLabel: string;
  readonly timestamp: string;
  readonly taken: string;
  readonly age: string;
  readonly rows: readonly {
    readonly rank: string;
    readonly handle: string;
    readonly count: string;
    readonly countLabel: string;
  }[];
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

function readPresentation(value: unknown, length: number) {
  if (
    !isRecord(value) ||
    typeof value.rankLabel !== 'string' ||
    typeof value.timestamp !== 'string' ||
    typeof value.taken !== 'string' ||
    typeof value.age !== 'string' ||
    !Array.isArray(value.rows) ||
    value.rows.length !== length
  )
    return undefined;
  const rows: LeaderboardPresentation['rows'][number][] = [];
  for (const row of value.rows) {
    if (
      !isRecord(row) ||
      typeof row.rank !== 'string' ||
      typeof row.handle !== 'string' ||
      typeof row.count !== 'string' ||
      typeof row.countLabel !== 'string'
    )
      return undefined;
    rows.push({
      rank: row.rank,
      handle: row.handle,
      count: row.count,
      countLabel: row.countLabel,
    });
  }
  return {
    rankLabel: value.rankLabel,
    timestamp: value.timestamp,
    taken: value.taken,
    age: value.age,
    rows,
  };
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
      typeof candidate.display_handle !== 'string' ||
      candidate.display_handle === '' ||
      !isPositiveInteger(candidate.rank)
    ) {
      return null;
    }
    entries.push({
      confirmedReferrals: candidate.confirmed_referrals,
      displayHandle: candidate.display_handle,
      rank: candidate.rank,
    });
  }

  const presentation = readPresentation(value.presentation, entries.length);
  return Object.freeze({
    asOf: value.as_of,
    entries: Object.freeze(entries),
    ...(presentation === undefined ? {} : { presentation }),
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
