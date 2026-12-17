import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// E12-05: the host firewall admits only Cloudflare to ports 80 and 443. These
// tests run the real script against fake iptables, ip6tables and ip commands
// that record every call, so they prove the rules it would install.

const execFileAsync = promisify(execFile);
const script = fileURLToPath(
  new URL('../infra/firewall/origin-firewall.sh', import.meta.url),
);
const caddyfile = fileURLToPath(
  new URL('../infra/compose/Caddyfile', import.meta.url),
);

const fakeTool = `#!/bin/sh
echo "$(basename "$0") $*" >> "$FAKE_LOG"
case "$(basename "$0") $*" in
"iptables -n -L DOCKER-USER") [ "\${FAKE_V4_CHAIN:-1}" = 1 ] ;;
"ip6tables -n -L DOCKER-USER") [ "\${FAKE_V6_CHAIN:-0}" = 1 ] ;;
*" -C DOCKER-USER "*) [ "\${FAKE_JUMP_PRESENT:-0}" = 1 ] ;;
"ip -o route show default") echo "default via 192.0.2.1 dev eth9 proto static" ;;
*) exit 0 ;;
esac
`;

async function caddyRanges() {
  const text = await readFile(caddyfile, 'utf8');
  const lists = [
    ...text.matchAll(/^\s*trusted_proxies static (.+)$/gmu),
    ...text.matchAll(/^\s*@not_cloudflare not remote_ip (.+)$/gmu),
  ].map((match) => match[1].trim().split(/\s+/u));
  assert.equal(lists.length, 2, 'the Caddyfile holds two range lists');
  assert.deepEqual(lists[0], lists[1], 'the two Caddyfile lists agree');
  return lists[1];
}

async function run(environment = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'origin-firewall-'));
  try {
    const log = join(directory, 'calls.log');
    await writeFile(log, '');
    for (const name of ['iptables', 'ip6tables', 'ip']) {
      await writeFile(join(directory, name), fakeTool);
      await chmod(join(directory, name), 0o755);
    }
    let failure;
    const result = await execFileAsync('sh', [script], {
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        FAKE_LOG: log,
        ...environment,
      },
    }).catch((error) => {
      failure = error;
      return error;
    });
    const calls = (await readFile(log, 'utf8')).split('\n').filter(Boolean);
    return { calls, failure, stdout: result.stdout, stderr: result.stderr };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('the firewall admits exactly the Caddyfile IPv4 ranges, then drops, on 80 and 443 of the default interface', async () => {
  const ranges = await caddyRanges();
  const ipv4 = ranges.filter((range) => !range.includes(':'));
  const { calls, failure, stdout } = await run();
  assert.equal(failure, undefined);

  const chain = calls.filter((call) =>
    call.startsWith('iptables -A VELSKINS-ORIGIN'),
  );
  assert.deepEqual(chain, [
    ...ipv4.map((range) => `iptables -A VELSKINS-ORIGIN -s ${range} -j RETURN`),
    'iptables -A VELSKINS-ORIGIN -j DROP',
  ]);
  assert.ok(
    calls.indexOf('iptables -F VELSKINS-ORIGIN') < calls.indexOf(chain[0]),
    'the chain is flushed before it is rebuilt',
  );
  assert.deepEqual(
    calls.filter((call) => call.startsWith('iptables -I DOCKER-USER')),
    [80, 443].map(
      (port) =>
        `iptables -I DOCKER-USER -i eth9 -p tcp -m conntrack --ctorigdstport ${port} --ctdir ORIGINAL -j VELSKINS-ORIGIN`,
    ),
  );
  assert.match(
    stdout,
    /ipv4 ports 80 and 443 on eth9 admit 15 Cloudflare ranges/u,
  );
});

test('a second run adds no duplicate jump into DOCKER-USER', async () => {
  const { calls, failure } = await run({ FAKE_JUMP_PRESENT: '1' });
  assert.equal(failure, undefined);
  assert.equal(
    calls.filter((call) => call.includes(' -C DOCKER-USER ')).length,
    2,
  );
  assert.deepEqual(
    calls.filter((call) => call.includes(' -I DOCKER-USER ')),
    [],
  );
});

test('IPv6 is filtered with the IPv6 ranges when Docker publishes over IPv6, and skipped when it does not', async () => {
  const ranges = await caddyRanges();
  const ipv6 = ranges.filter((range) => range.includes(':'));

  const skipped = await run();
  assert.deepEqual(
    skipped.calls.filter((call) => call.startsWith('ip6tables -A')),
    [],
  );
  assert.match(skipped.stdout, /IPv6 publishing is off, nothing to filter/u);

  const filtered = await run({ FAKE_V6_CHAIN: '1' });
  assert.equal(filtered.failure, undefined);
  assert.deepEqual(
    filtered.calls.filter((call) => call.startsWith('ip6tables -A')),
    [
      ...ipv6.map(
        (range) => `ip6tables -A VELSKINS-ORIGIN -s ${range} -j RETURN`,
      ),
      'ip6tables -A VELSKINS-ORIGIN -j DROP',
    ],
  );
});

test('the firewall refuses to run without Docker or without ranges', async () => {
  const noDocker = await run({ FAKE_V4_CHAIN: '0' });
  assert.notEqual(noDocker.failure, undefined);
  assert.match(noDocker.stderr, /no DOCKER-USER chain; is Docker running/u);
  assert.deepEqual(
    noDocker.calls.filter((call) => call.includes(' -A ')),
    [],
  );

  const directory = await mkdtemp(join(tmpdir(), 'origin-firewall-empty-'));
  try {
    const empty = join(directory, 'Caddyfile');
    await writeFile(empty, 'https://valstara.test {\n}\n');
    const noRanges = await run({ ORIGIN_FIREWALL_CADDYFILE: empty });
    assert.notEqual(noRanges.failure, undefined);
    assert.match(noRanges.stderr, /no Cloudflare ranges found/u);
    assert.deepEqual(noRanges.calls, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('the systemd unit runs the script after Docker and again when Docker restarts', async () => {
  const unit = await readFile(
    new URL(
      '../infra/firewall/velskins-origin-firewall.service',
      import.meta.url,
    ),
    'utf8',
  );
  for (const line of [
    'After=docker.service',
    'PartOf=docker.service',
    'WantedBy=docker.service',
    'Type=oneshot',
    'ExecStart=/bin/sh /opt/velskins/prelaunch/infra/firewall/origin-firewall.sh',
  ]) {
    assert.ok(unit.split('\n').includes(line), `unit has ${line}`);
  }
});
