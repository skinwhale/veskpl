/**
 * A bounded waiting room for a route's expensive work (E12-06; founder
 * decision 2026-12-11).
 *
 * The capacity run on the production host collapsed under 20 signups a
 * second: every request was let in at once, all of them slowed down together
 * and almost all ran out the database pool's wait. The gate lets a fixed
 * number of requests work at once. The rest wait their turn in arrival order,
 * holding their own request open, for at most `maxWaitMs`; past that, or when
 * `maxWaiting` are already waiting, the caller is turned away and answers
 * honestly that it is busy. Nothing is accepted on a promise: a request that
 * gets in does its whole work before it answers.
 *
 * The gate is per process and holds no visitor data, only counts and timers.
 */

/** A slot in the gate. Calling it more than once frees the slot once. */
export type AdmissionRelease = () => void;

export interface AdmissionTimers {
  readonly schedule: (callback: () => void, ms: number) => unknown;
  readonly cancel: (handle: unknown) => void;
}

export interface AdmissionOptions {
  /** How many requests may do their work at the same time. */
  readonly concurrency: number;
  /** How long a request may wait for a slot before it is turned away. */
  readonly maxWaitMs: number;
  /** How many requests may wait at once; the next is turned away at once. */
  readonly maxWaiting: number;
  readonly timers?: AdmissionTimers;
  /** Told each time a request is turned away. */
  readonly onTurnedAway?: () => void;
}

export interface AdmissionGate {
  /** A slot, or null when the request is turned away. */
  readonly enter: () => Promise<AdmissionRelease | null>;
  readonly active: () => number;
  readonly waiting: () => number;
}

const systemTimers: AdmissionTimers = {
  schedule: (callback, ms) => globalThis.setTimeout(callback, ms),
  cancel: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

interface Waiter {
  readonly admit: (release: AdmissionRelease) => void;
  readonly handle: unknown;
}

export function createAdmissionGate(options: AdmissionOptions): AdmissionGate {
  for (const [name, value] of [
    ['concurrency', options.concurrency],
    ['maxWaiting', options.maxWaiting],
  ] as const) {
    if (!Number.isInteger(value) || value < 1)
      throw new RangeError(`${name} must be a positive integer.`);
  }
  if (!Number.isFinite(options.maxWaitMs) || options.maxWaitMs < 0)
    throw new RangeError('maxWaitMs must be a non-negative number.');
  const timers = options.timers ?? systemTimers;
  const queue: Waiter[] = [];
  let active = 0;

  function turnAway(): null {
    try {
      options.onTurnedAway?.();
    } catch {
      // Reporting never changes the answer.
    }
    return null;
  }

  function slot(): AdmissionRelease {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = queue.shift();
      if (next === undefined) {
        active -= 1;
        return;
      }
      // The slot passes straight to the longest waiter; `active` is unchanged.
      timers.cancel(next.handle);
      next.admit(slot());
    };
  }

  return {
    enter() {
      if (active < options.concurrency && queue.length === 0) {
        active += 1;
        return Promise.resolve(slot());
      }
      if (queue.length >= options.maxWaiting)
        return Promise.resolve(turnAway());
      return new Promise((resolve) => {
        const waiter: Waiter = {
          admit: resolve,
          handle: timers.schedule(() => {
            const index = queue.indexOf(waiter);
            if (index === -1) return;
            queue.splice(index, 1);
            resolve(turnAway());
          }, options.maxWaitMs),
        };
        queue.push(waiter);
      });
    },
    active: () => active,
    waiting: () => queue.length,
  };
}

/**
 * The signup route's gate (founder decision 2026-12-11): a request waits at
 * most 15 seconds for one of eight working slots, and is then told to try
 * again in a few minutes, so that people turned away do not crowd straight
 * back. Eight was measured on the production host at 20 signups a second
 * (`docs/testing/e12-06-chaos-and-capacity.md`): four sat at the edge and
 * once tipped over, and twelve was slower than eight, being more than the
 * database pool's ten connections. Keep it below the pool size, so page
 * requests always find a connection.
 */
export const signupAdmission = {
  concurrency: 8,
  maxWaitMs: 15_000,
  maxWaiting: 500,
  retryAfterSeconds: 180,
} as const;

/**
 * Writes one sanitized log line per minute at most while requests are being
 * turned away, carrying only the count since the last line.
 */
export function createTurnedAwayLog(
  writeLog: (line: string) => void,
  monotonicMs: () => number,
  event: string,
  intervalMs = 60_000,
): () => void {
  let pending = 0;
  let lastWrittenAt: number | undefined;
  return () => {
    pending += 1;
    const now = monotonicMs();
    if (lastWrittenAt !== undefined && now - lastWrittenAt < intervalMs) return;
    try {
      writeLog(`${JSON.stringify({ event, turned_away: pending })}\n`);
    } catch {
      return;
    }
    lastWrittenAt = now;
    pending = 0;
  };
}
