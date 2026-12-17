import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// E12-06: the host's out-of-memory watch (fallbacks.md, "Box OOM-kills the
// container"). These tests run the real script against fake docker, curl and
// date commands. The fake docker answers `docker events` from a fixture file,
// honouring --since and --until as Docker does, so a test that breaks the
// cursor, the 24-hour count or the retry rule fails here.

const execFileAsync = promisify(execFile);
const script = fileURLToPath(
  new URL('../infra/monitoring/oom-watch.sh', import.meta.url),
);
const timerUnit = fileURLToPath(
  new URL(
    '../infra/monitoring/systemd/velskins-oom-watch.timer',
    import.meta.url,
  ),
);
const serviceUnit = fileURLToPath(
  new URL(
    '../infra/monitoring/systemd/velskins-oom-watch.service',
    import.meta.url,
  ),
);

const second = 1_000_000_000n;

const fakeDocker = `#!/bin/sh
printf 'docker' >> "$FAKE_LOG"
for argument in "$@"; do printf ' [%s]' "$argument" >> "$FAKE_LOG"; done
echo >> "$FAKE_LOG"
[ "$1" = events ] || exit 9
shift
since=''
until=''
while [ $# -gt 0 ]; do
  case $1 in
    --since) since=$2; shift ;;
    --until) until=$2; shift ;;
  esac
  shift
done
since_ns="\${since%.*}\${since#*.}"
until_ns="\${until%.*}\${until#*.}"
[ -f "$FAKE_EVENTS" ] || exit 0
while read -r ns service; do
  [ -n "$ns" ] || continue
  if [ "$ns" -ge "$since_ns" ] && [ "$ns" -le "$until_ns" ]; then
    echo "$ns $service"
  fi
done < "$FAKE_EVENTS"
`;

const fakeCurl = `#!/bin/sh
config=$(cat)
body=''
while [ $# -gt 0 ]; do
  [ "$1" = --data ] && body=$2
  shift
done
printf 'curl %s\\n' "$body" >> "$FAKE_LOG"
printf '%s\\n' "$config" >> "$FAKE_CONFIG_LOG"
case $body in
  *"\${FAKE_CURL_FAIL_FOR:-none}"*) exit 22 ;;
esac
exit "\${FAKE_CURL_EXIT:-0}"
`;

const fakeDate = `#!/bin/sh
if [ "$*" = '+%s' ]; then echo "$FAKE_NOW"; exit 0; fi
PATH="$ORIGINAL_PATH" exec date "$@"
`;

async function harness() {
  const directory = await mkdtemp(join(tmpdir(), 'oom-watch-'));
  const bin = join(directory, 'bin');
  const state = join(directory, 'state');
  const log = join(directory, 'calls.log');
  const configLog = join(directory, 'config.log');
  const events = join(directory, 'events');
  await execFileAsync('mkdir', ['-p', bin]);
  await writeFile(log, '');
  await writeFile(configLog, '');
  await writeFile(events, '');
  for (const [name, body] of [
    ['docker', fakeDocker],
    ['curl', fakeCurl],
    ['date', fakeDate],
  ]) {
    await writeFile(join(bin, name), body);
    await chmod(join(bin, name), 0o755);
  }

  async function run(now, environment = {}) {
    await writeFile(log, '');
    let failure;
    const result = await execFileAsync('sh', [script], {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        ORIGINAL_PATH: process.env.PATH,
        FAKE_LOG: log,
        FAKE_CONFIG_LOG: configLog,
        FAKE_EVENTS: events,
        FAKE_NOW: String(now),
        OOM_WATCH_STATE_DIR: state,
        P1_ALERT_WEBHOOK_TOKEN: 'test-alert-token',
        P1_ALERT_WEBHOOK_URL: 'https://alerts.example.test/valstara',
        ...environment,
      },
    }).catch((error) => {
      failure = error;
      return error;
    });
    const calls = (await readFile(log, 'utf8')).split('\n').filter(Boolean);
    const alerts = calls
      .filter((call) => call.startsWith('curl '))
      .map((call) => JSON.parse(call.slice('curl '.length)));
    return {
      calls,
      alerts,
      failure,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  async function addKill(secondsAt, service, offset = 0n) {
    const ns = BigInt(secondsAt) * second + offset;
    const previous = await readFile(events, 'utf8');
    await writeFile(events, `${previous}${ns} ${service}\n`);
  }

  async function cursor() {
    return (await readFile(join(state, 'cursor'), 'utf8')).trim();
  }

  return {
    run,
    addKill,
    cursor,
    configLog,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}

const start = 1_796_900_000;

test('the first run only records where to start: an earlier kill sends nothing', async () => {
  const watch = await harness();
  try {
    await watch.addKill(start - 30, 'app');
    const first = await watch.run(start);
    assert.equal(first.failure, undefined);
    assert.deepEqual(first.alerts, []);
    assert.equal(await watch.cursor(), String(BigInt(start) * second));
    assert.equal(
      first.calls.some((call) => call.startsWith('docker')),
      false,
    );

    const second_ = await watch.run(start + 60);
    assert.equal(second_.failure, undefined);
    assert.deepEqual(second_.alerts, []);
  } finally {
    await watch.cleanup();
  }
});

test('one P1 per kill, carrying only the service and its 24-hour count, and never twice', async () => {
  const watch = await harness();
  try {
    await watch.run(start);
    await watch.addKill(start + 20, 'maintenance', 123_456_789n);
    const result = await watch.run(start + 60);
    assert.equal(result.failure, undefined);
    assert.deepEqual(result.alerts, [
      {
        detail: { kills_24h: 1, service: 'maintenance' },
        event: 'container_oom_killed',
        occurred_at: new Date((start + 20) * 1000)
          .toISOString()
          .replace('.000Z', 'Z'),
        severity: 'P1',
      },
    ]);
    assert.match(result.stdout, /maintenance \(1 in 24 hours\)/u);

    const again = await watch.run(start + 120);
    assert.equal(again.failure, undefined);
    assert.deepEqual(again.alerts, [], 'a sent kill is never sent again');
  } finally {
    await watch.cleanup();
  }
});

test('the query asks Docker for oom events of the production project between the cursor and now', async () => {
  const watch = await harness();
  try {
    await watch.run(start);
    const result = await watch.run(start + 60);
    const query = result.calls.find((call) => call.startsWith('docker'));
    assert.equal(
      query,
      `docker [events] [--since] [${start}.000000000] [--until] [${start + 60}.000000000]` +
        ' [--filter] [type=container] [--filter] [event=oom]' +
        ' [--filter] [label=com.docker.compose.project=velskins-prelaunch-production]' +
        ' [--format] [{{.TimeNano}} {{index .Actor.Attributes "com.docker.compose.service"}}]',
    );
  } finally {
    await watch.cleanup();
  }
});

test('a second kill of the same service inside 24 hours is counted; one outside the window is not', async () => {
  const watch = await harness();
  try {
    await watch.run(start);
    await watch.addKill(start + 10, 'app');
    await watch.run(start + 60);

    await watch.addKill(start + 3_600, 'app');
    await watch.addKill(start + 3_601, 'umami');
    const recurrence = await watch.run(start + 3_660);
    assert.equal(recurrence.failure, undefined);
    assert.deepEqual(
      recurrence.alerts.map(({ detail }) => detail),
      [
        { kills_24h: 2, service: 'app' },
        { kills_24h: 1, service: 'umami' },
      ],
    );

    await watch.addKill(start + 89_000, 'app');
    const later = await watch.run(start + 89_060);
    assert.deepEqual(
      later.alerts.map(({ detail }) => detail),
      [{ kills_24h: 2, service: 'app' }],
      'the kill at +10 s has left the 24-hour window; the one at +3,600 s has not',
    );
  } finally {
    await watch.cleanup();
  }
});

test('a failed send exits non-zero, keeps the cursor, and the retry sends it once with the right count', async () => {
  const watch = await harness();
  try {
    await watch.run(start);
    await watch.addKill(start + 5, 'app');
    await watch.addKill(start + 6, 'app');
    const failed = await watch.run(start + 60, { FAKE_CURL_EXIT: '22' });
    assert.notEqual(failed.failure, undefined);
    assert.match(failed.stderr, /not sent; the next run retries it/u);
    assert.equal(await watch.cursor(), String(BigInt(start) * second));

    const retried = await watch.run(start + 120);
    assert.equal(retried.failure, undefined);
    assert.deepEqual(
      retried.alerts.map(({ detail }) => detail),
      [
        { kills_24h: 1, service: 'app' },
        { kills_24h: 2, service: 'app' },
      ],
    );
    const after = await watch.run(start + 180);
    assert.deepEqual(after.alerts, []);
  } finally {
    await watch.cleanup();
  }
});

test('when the second of two sends fails, only the unsent kill is retried', async () => {
  const watch = await harness();
  try {
    await watch.run(start);
    await watch.addKill(start + 70, 'postgres', 1n);
    await watch.addKill(start + 70, 'umami', 2n);

    const partial = await watch.run(start + 120, {
      FAKE_CURL_FAIL_FOR: 'umami',
    });
    assert.notEqual(partial.failure, undefined);
    assert.deepEqual(
      partial.alerts.map(({ detail }) => detail.service),
      ['postgres', 'umami'],
      'both were attempted; the umami send failed',
    );
    assert.equal(
      await watch.cursor(),
      String(BigInt(start + 70) * second + 2n),
      'the cursor sits just past the sent postgres kill',
    );

    const retried = await watch.run(start + 180);
    assert.equal(retried.failure, undefined);
    assert.deepEqual(
      retried.alerts.map(({ detail }) => detail),
      [{ kills_24h: 1, service: 'umami' }],
    );
  } finally {
    await watch.cleanup();
  }
});

test('the webhook address and token reach curl on stdin, never as arguments', async () => {
  const watch = await harness();
  try {
    await watch.run(start);
    await watch.addKill(start + 5, 'caddy');
    const result = await watch.run(start + 60);
    assert.equal(result.failure, undefined);
    const config = await readFile(watch.configLog, 'utf8');
    assert.match(config, /url = "https:\/\/alerts\.example\.test\/valstara"/u);
    assert.match(config, /Authorization: Bearer test-alert-token/u);
    for (const call of result.calls) {
      assert.doesNotMatch(call, /test-alert-token|alerts\.example\.test/u);
    }
  } finally {
    await watch.cleanup();
  }
});

test('an unexpected service label is sent as "unknown", never verbatim', async () => {
  const watch = await harness();
  try {
    await watch.run(start);
    await watch.addKill(start + 5, 'app"},"x":"y');
    const result = await watch.run(start + 60);
    assert.equal(result.failure, undefined);
    assert.deepEqual(result.alerts[0].detail, {
      kills_24h: 1,
      service: 'unknown',
    });
  } finally {
    await watch.cleanup();
  }
});

test('without the webhook settings the watch refuses to run and sends nothing', async () => {
  const watch = await harness();
  try {
    const result = await watch.run(start, { P1_ALERT_WEBHOOK_URL: '' });
    assert.notEqual(result.failure, undefined);
    assert.match(result.stderr, /P1_ALERT_WEBHOOK_URL is not set/u);
    assert.deepEqual(result.calls, []);
  } finally {
    await watch.cleanup();
  }
});

test('the timer runs the watch every minute through velskins-run', async () => {
  const timer = await readFile(timerUnit, 'utf8');
  assert.match(timer, /^OnUnitActiveSec=1min$/mu);
  assert.match(timer, /^OnBootSec=1min$/mu);
  assert.match(timer, /^WantedBy=timers\.target$/mu);
  const service = await readFile(serviceUnit, 'utf8');
  assert.match(
    service,
    /^ExecStart=\/usr\/local\/sbin\/velskins-run sh infra\/monitoring\/oom-watch\.sh$/mu,
  );
  assert.match(service, /^Type=oneshot$/mu);
});
