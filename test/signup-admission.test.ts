import assert from 'node:assert/strict';
import test from 'node:test';
import * as germanSignup from '../src/copy/languages/de/signup.ts';
import { signupCopy } from '../src/copy/signup.ts';
import {
  createSignupRoute,
  type SignupRouteDependencies,
  signupAdmissionGate,
} from '../src/pages/api/signup.ts';
import { readFormLanguageWithoutFlags } from '../src/server/languages/form-copy.ts';
import {
  type AdmissionRelease,
  type AdmissionTimers,
  createAdmissionGate,
  createTurnedAwayLog,
  signupAdmission,
} from '../src/server/ratelimit/admission.ts';
import type { SignupOutcome } from '../src/server/subscriber/signup.ts';

// E12-06: the signup waiting room (founder decision 2026-12-11). The gate is
// driven by a fake timer, so a test decides exactly when a wait runs out.

function fakeTimers(): AdmissionTimers & {
  fire: (ms: number) => void;
  pending: () => number;
} {
  const scheduled = new Map<number, { callback: () => void; ms: number }>();
  let next = 0;
  return {
    schedule(callback, ms) {
      next += 1;
      scheduled.set(next, { callback, ms });
      return next;
    },
    cancel(handle) {
      scheduled.delete(handle as number);
    },
    fire(ms) {
      for (const [handle, entry] of [...scheduled]) {
        if (entry.ms <= ms) {
          scheduled.delete(handle);
          entry.callback();
        }
      }
    },
    pending: () => scheduled.size,
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A slot, or a failure naming what the gate gave instead. */
function slotOf(value: unknown): AdmissionRelease {
  if (typeof value !== 'function')
    assert.fail(`expected a slot, got ${String(value)}`);
  return value as AdmissionRelease;
}

test('the gate admits up to its concurrency at once and hands each freed slot to the longest waiter', async () => {
  const timers = fakeTimers();
  const gate = createAdmissionGate({
    concurrency: 2,
    maxWaitMs: 15_000,
    maxWaiting: 10,
    timers,
  });
  const first = await gate.enter();
  const second = await gate.enter();
  assert.ok(first && second);
  assert.equal(gate.active(), 2);

  const order: string[] = [];
  const third = gate.enter().then((slot) => (order.push('third'), slot));
  const fourth = gate.enter().then((slot) => (order.push('fourth'), slot));
  await settle();
  assert.deepEqual(order, [], 'nobody gets in while both slots are taken');
  assert.equal(gate.waiting(), 2);

  first();
  const thirdSlot = slotOf(await Promise.race([third, settle()]));
  assert.deepEqual(order, ['third']);
  assert.equal(gate.active(), 2, 'the slot passed on; it was not freed');
  assert.equal(timers.pending(), 1, "the third's wait timer was cancelled");

  second();
  const fourthSlot = slotOf(await Promise.race([fourth, settle()]));
  assert.deepEqual(order, ['third', 'fourth']);

  thirdSlot();
  fourthSlot();
  assert.equal(gate.active(), 0);
  assert.equal(gate.waiting(), 0);
});

test('a request that waits past the limit is turned away and its place is given up', async () => {
  const timers = fakeTimers();
  let turnedAway = 0;
  const gate = createAdmissionGate({
    concurrency: 1,
    maxWaitMs: 15_000,
    maxWaiting: 10,
    timers,
    onTurnedAway: () => {
      turnedAway += 1;
    },
  });
  const holder = await gate.enter();
  assert.ok(holder);
  const waiter = gate.enter();

  timers.fire(14_999);
  await settle();
  assert.equal(gate.waiting(), 1, 'still waiting just under the limit');

  timers.fire(15_000);
  assert.equal(await waiter, null);
  assert.equal(turnedAway, 1);
  assert.equal(gate.waiting(), 0);

  holder();
  assert.equal(gate.active(), 0, 'the freed slot went to nobody');
});

test('when the waiting room is full the next request is turned away at once', async () => {
  const timers = fakeTimers();
  let turnedAway = 0;
  const gate = createAdmissionGate({
    concurrency: 1,
    maxWaitMs: 15_000,
    maxWaiting: 2,
    timers,
    onTurnedAway: () => {
      turnedAway += 1;
    },
  });
  await gate.enter();
  void gate.enter();
  void gate.enter();
  assert.equal(await Promise.race([gate.enter(), settle()]), null);
  assert.equal(turnedAway, 1);
  assert.equal(gate.waiting(), 2);
});

test('freeing a slot twice frees it once', async () => {
  const gate = createAdmissionGate({
    concurrency: 1,
    maxWaitMs: 15_000,
    maxWaiting: 10,
    timers: fakeTimers(),
  });
  const slot = await gate.enter();
  assert.ok(slot);
  const waiter = gate.enter();
  slot();
  const passed = await waiter;
  assert.ok(passed);
  slot();
  assert.equal(gate.active(), 1, 'the second call did not free the new holder');
  assert.equal(await Promise.race([gate.enter(), settle()]), undefined);
});

test('the gate refuses settings that would admit nothing', () => {
  for (const options of [
    { concurrency: 0, maxWaitMs: 1, maxWaiting: 1 },
    { concurrency: 1.5, maxWaitMs: 1, maxWaiting: 1 },
    { concurrency: 1, maxWaitMs: -1, maxWaiting: 1 },
    { concurrency: 1, maxWaitMs: 1, maxWaiting: 0 },
  ]) {
    assert.throws(() => createAdmissionGate(options), RangeError);
  }
});

test('the signup settings: a 15-second wait, and "a few minutes" before trying again', () => {
  assert.equal(signupAdmission.maxWaitMs, 15_000);
  assert.equal(signupAdmission.concurrency, 8, 'measured on the host (E12-06)');
  assert.ok(signupAdmission.retryAfterSeconds >= 120);
  assert.match(signupCopy.unavailable, /try again in a few minutes/u);
});

test('turned-away requests are logged at most once a minute, with only a count', () => {
  const lines: string[] = [];
  let now = 0;
  const report = createTurnedAwayLog(
    (line) => lines.push(line),
    () => now,
    'signup_turned_away',
  );
  report();
  now = 30_000;
  report();
  report();
  now = 60_000;
  report();
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    [
      { event: 'signup_turned_away', turned_away: 1 },
      { event: 'signup_turned_away', turned_away: 3 },
    ],
  );
});

function makeRequest(extra: Record<string, string> = {}): Request {
  return new Request('http://valstara.test/api/signup', {
    method: 'POST',
    body: new URLSearchParams({
      email: 'person@example.test',
      turnstile_token: 'valid-token',
      ...extra,
    }),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
}

function routeContext(request: Request) {
  return { clientAddress: '203.0.113.10', request } as never;
}

function deps(
  overrides: Partial<SignupRouteDependencies> = {},
): SignupRouteDependencies {
  return {
    isSignupEnabled: async () => true,
    verifyTurnstile: async () => 'verified',
    consumeIpRateLimit: async () => 'ok',
    signup: async (): Promise<SignupOutcome> => ({
      kind: 'created',
      subscriber: { created: true, id: 'subscriber-id', status: 'pending' },
    }),
    flagChallengeTimeout: async () => undefined,
    ipPrefixPepper: 'signup-admission-test-pepper',
    verifyReferralCapture: () => null,
    monotonicClock: () => 500,
    sleep: async () => undefined,
    ...overrides,
  };
}

test('a turned-away signup answers 503 with a few minutes to wait, before Turnstile or any write', async () => {
  const calls: string[] = [];
  const rejected: string[] = [];
  const route = createSignupRoute(
    deps({
      admit: async () => null,
      verifyTurnstile: async () => {
        calls.push('turnstile');
        return 'verified';
      },
      consumeIpRateLimit: async () => {
        calls.push('rate limit');
        return 'ok';
      },
      signup: async () => {
        calls.push('signup');
        throw new Error('unreachable');
      },
      onRejected: (reason) => rejected.push(reason),
    }),
  );
  const response = await route(routeContext(makeRequest()));
  assert.equal(response.status, 503);
  assert.equal(
    response.headers.get('Retry-After'),
    String(signupAdmission.retryAfterSeconds),
  );
  assert.deepEqual(await response.json(), {
    error: { code: 'unavailable', message: signupCopy.unavailable },
  });
  assert.deepEqual(calls, [], 'the token stays unused and nothing is written');
  assert.deepEqual(rejected, ['unavailable']);
});

test('an admitted signup frees its slot before the response floor, and on every failure', async () => {
  const events: string[] = [];
  const admit = async () => {
    events.push('admitted');
    return () => events.push('released');
  };
  const accepted = createSignupRoute(
    deps({
      admit,
      signup: async () => {
        events.push('signup');
        return {
          kind: 'created',
          subscriber: { created: true, id: 'id', status: 'pending' },
        };
      },
      monotonicClock: (() => {
        let now = 0;
        return () => (now += 100);
      })(),
      sleep: async (ms) => {
        events.push(`floor ${ms}`);
      },
    }),
  );
  const response = await accepted(routeContext(makeRequest()));
  assert.equal(response.status, 200);
  assert.deepEqual(events, ['admitted', 'signup', 'released', 'floor 400']);

  events.length = 0;
  const failing = createSignupRoute(
    deps({
      admit,
      signup: async () => {
        throw new Error('database gone');
      },
    }),
  );
  assert.equal((await failing(routeContext(makeRequest()))).status, 500);
  assert.deepEqual(events, ['admitted', 'released']);

  events.length = 0;
  const challenged = createSignupRoute(
    deps({ admit, verifyTurnstile: async () => 'rejected' }),
  );
  assert.equal((await challenged(routeContext(makeRequest()))).status, 400);
  assert.deepEqual(events, ['admitted', 'released']);
});

test('through the route, no more signups work at once than the gate allows, and the rest wait their turn', async () => {
  const gate = createAdmissionGate({
    concurrency: 2,
    maxWaitMs: 15_000,
    maxWaiting: 10,
    timers: fakeTimers(),
  });
  let inFlight = 0;
  let mostAtOnce = 0;
  const unblock: (() => void)[] = [];
  const route = createSignupRoute(
    deps({
      admit: () => gate.enter(),
      signup: async () => {
        inFlight += 1;
        mostAtOnce = Math.max(mostAtOnce, inFlight);
        await new Promise<void>((resolve) => unblock.push(resolve));
        inFlight -= 1;
        return {
          kind: 'created',
          subscriber: { created: true, id: 'id', status: 'pending' },
        };
      },
    }),
  );
  const responses = Array.from({ length: 5 }, () =>
    route(routeContext(makeRequest())),
  );
  for (let done = 0; done < 5; done += 1) {
    while (unblock.length === 0) await settle();
    assert.ok(inFlight <= 2);
    unblock.shift()?.();
    await settle();
  }
  const statuses = (await Promise.all(responses)).map(({ status }) => status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200]);
  assert.equal(mostAtOnce, 2);
});

test('a turned-away signup from a language page answers in its language without reading the flag store', async () => {
  const lookups: string[] = [];
  const german = {
    language: 'de',
    published: ['de'],
    copy: { signup: germanSignup },
  } as const;
  const route = createSignupRoute(
    deps({
      admit: async () => null,
      // The flag-reading lookup belongs after Turnstile; it must not run here.
      language: async () => {
        lookups.push('flag-reading lookup');
        return undefined;
      },
      turnedAwayLanguage: async (form) => {
        lookups.push(`flag-free lookup: ${String(form.get('language'))}`);
        return german as never;
      },
    }),
  );
  const response = await route(routeContext(makeRequest({ language: 'de' })));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'unavailable',
      message: germanSignup.signupCopy.unavailable,
    },
  });
  assert.deepEqual(lookups, ['flag-free lookup: de']);
});

test('a route given no gate uses the shared signup waiting room', async () => {
  const gate = signupAdmissionGate();
  const held = [];
  for (let slot = 0; slot < signupAdmission.concurrency; slot += 1) {
    held.push(await gate.enter());
  }
  const route = createSignupRoute(deps());
  const pending = route(routeContext(makeRequest()));
  for (let tick = 0; tick < 50 && gate.waiting() === 0; tick += 1)
    await settle();
  assert.equal(gate.waiting(), 1, 'the request waits for a slot');
  held.shift()?.();
  assert.equal((await pending).status, 200);
  for (const release of held) release?.();
  assert.equal(gate.active(), 0);
});

test('the turn-away language lookup takes the published languages from configuration, not the flag store', async () => {
  const loaded: string[] = [];
  const loadCopy = async (language: string) => {
    loaded.push(language);
    return { signup: germanSignup };
  };
  const form = (fields: [string, string][]) => {
    const data = new FormData();
    for (const [name, value] of fields) data.append(name, value);
    return data;
  };
  // A module that reads the flag store cannot load here: the language
  // runtime it would need is bundled by Astro, so this lookup must not use it.
  const german = await readFormLanguageWithoutFlags(
    form([['language', 'de']]),
    loadCopy,
  );
  assert.equal(german?.language, 'de');
  assert.equal(german?.copy?.signup, germanSignup);
  for (const fields of [
    [],
    [['language', 'en']],
    [['language', 'xx']],
    [
      ['language', 'de'],
      ['language', 'fr'],
    ],
  ] as [string, string][][]) {
    assert.equal(
      await readFormLanguageWithoutFlags(form(fields), loadCopy),
      undefined,
    );
  }
  assert.deepEqual(loaded, ['de']);
});
