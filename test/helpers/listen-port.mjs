import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// Linux's default when the range cannot be read. macOS's range starts higher
// (49152), so anything below this bound is outside it too.
const fallbackEphemeralStart = 32_768;
const lowestCandidate = 10_000;
const maximumProbes = 64;
// The Fetch standard's blocked ("bad") ports that lie at or above
// lowestCandidate (https://fetch.spec.whatwg.org/#port-blocking). Node's fetch
// refuses them outright ("fetch failed", cause "bad port"), so a server on one
// never answers the readiness probe or a test's own requests. On PR #242
// (2026-12-04) two CI runs drew 10080 and each failed a different test after
// 30 seconds with "did not start", although the server had logged that it was
// listening. Reservation skips these ports.
export const fetchBlockedPorts = new Set([10_080]);
const appServerStartAttempts = 3;
const appServerOutputLimit = 16_384;
const windowsCommandTimeoutMilliseconds = 15_000;
// The Astro Node entry logs this once its own listen() succeeds, followed by
// the bound address (`http://127.0.0.1:<port>`, or `local: http://localhost:
// <port>` for a wildcard host).
const listeningMarker = 'Server listening on';

function listeningOn(output, port) {
  const index = output.lastIndexOf(listeningMarker);
  return index !== -1 && output.slice(index).includes(`:${port}`);
}

// The first port the kernel hands to outgoing connections. Any socket a test
// process opens (a database pool, a fetch, a WebSocket) takes its local port
// from this range, so a fixed listen port inside it can be taken at any moment.
export async function ephemeralPortStart() {
  try {
    const range = await readFile(
      '/proc/sys/net/ipv4/ip_local_port_range',
      'utf8',
    );
    const start = Number.parseInt(range.trim().split(/\s+/u)[0], 10);
    if (Number.isInteger(start) && start > lowestCandidate) return start;
  } catch {
    // Not Linux, or /proc is unavailable.
  }
  return fallbackEphemeralStart;
}

async function bindable(port) {
  const probe = createServer();
  probe.listen(port, '0.0.0.0');
  try {
    await Promise.race([
      once(probe, 'listening'),
      once(probe, 'error').then(([error]) => {
        throw error;
      }),
    ]);
  } catch (error) {
    if (error.code === 'EADDRINUSE' || error.code === 'EACCES') return false;
    throw error;
  }
  probe.close();
  await once(probe, 'close');
  return true;
}

// On a WSL host with Docker Desktop, a browser container reaches a server in
// WSL through Windows: host.docker.internal is the Windows host, and WSL relays
// each WSL listener to Windows localhost. A port that is free in WSL but that
// Windows has reserved (an excluded port range, which Windows re-draws at each
// boot) or already listens on cannot be relayed. Measured 2026-11-20: a WSL
// server on a reserved port was refused from the container (the signup-states
// symptom of 2026-10-29), and one on a port a Windows process held reached
// that process instead and hung (the 30-second page.goto timeouts).
export function isWsl() {
  return (
    existsSync('/proc/sys/fs/binfmt_misc/WSLInterop') ||
    process.env.WSL_DISTRO_NAME !== undefined
  );
}

/** The ranges in `netsh interface ipv4 show excludedportrange` output. */
export function parseExcludedPortRanges(text) {
  const ranges = [];
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*(\d+)\s+(\d+)\s*\*?\s*$/u.exec(line);
    if (match) ranges.push([Number(match[1]), Number(match[2])]);
  }
  return ranges;
}

/**
 * The TCP ports with a listening socket in `netstat -ano` output, IPv4 or
 * IPv6. A listener's foreign address has port 0; the state column is not
 * read, because Windows translates it.
 */
export function parseListeningPorts(text) {
  const ports = new Set();
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*TCP\s+\S*:(\d+)\s+\S*:0\s/u.exec(line);
    if (match) ports.add(Number(match[1]));
  }
  return ports;
}

async function runWindows(command, args) {
  // Through WSL interop: on PATH by default, else at Windows' usual location.
  for (const executable of [command, `/mnt/c/Windows/System32/${command}`]) {
    try {
      const { stdout } = await execFileAsync(executable, args, {
        maxBuffer: 16 * 1024 * 1024,
        timeout: windowsCommandTimeoutMilliseconds,
      });
      return stdout;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`${command} is not reachable through WSL interop.`);
}

/**
 * On WSL, a test of whether Windows has reserved or bound a port; elsewhere,
 * null. On WSL it fails loudly rather than guess, because a port Windows holds
 * leaves the browser container unable to reach the server.
 */
export async function windowsPortView({
  wsl = isWsl(),
  run = runWindows,
} = {}) {
  if (!wsl) return null;
  try {
    // One WSL interop launch for the two authoritative Windows inventories.
    // The separator appears only after netsh exits successfully.
    const separator = 'VELSKINS_LISTENING_PORTS';
    const inventory = await run('cmd.exe', [
      '/d',
      '/c',
      `netsh.exe interface ipv4 show excludedportrange protocol=tcp && echo ${separator} && netstat.exe -ano`,
    ]);
    const sections = inventory.split(separator);
    if (sections.length !== 2)
      throw new Error('Windows returned an incomplete port inventory.');
    const [excluded, listening] = sections;
    const ranges = parseExcludedPortRanges(excluded);
    const ports = parseListeningPorts(listening);
    return (port) =>
      ports.has(port) ||
      ranges.some(([start, end]) => port >= start && port <= end);
  } catch (error) {
    const reason =
      error.killed && error.signal === 'SIGTERM'
        ? `cmd.exe did not finish within ${windowsCommandTimeoutMilliseconds / 1_000} seconds while reading the TCP port inventory through WSL interop. Verify interop with node --test test/listen-port.test.mjs before rerunning the browser test. ${error.message}`
        : error.message;
    throw new Error(
      `On WSL a test server's port must also be free on the Windows side, which the browser container reaches it through, but Windows' port use could not be read: ${reason}`,
      { cause: error },
    );
  }
}

// A port for a child server that must be given an explicit PORT (the app's
// validated configuration rejects 0). It lies below the ephemeral range, so no
// outgoing connection can occupy it, and it is confirmed free by binding it,
// and on WSL also free on the Windows side. A caller still retries on
// EADDRINUSE, because another explicit listener could bind it between this
// probe and the child's own bind. `random` and `windowsPorts` are injectable
// for tests.
export async function reserveListenPort({
  random = Math.random,
  windowsPorts = windowsPortView,
} = {}) {
  const ceiling = await ephemeralPortStart();
  const heldByWindows = await windowsPorts();
  for (let probe = 0; probe < maximumProbes; probe += 1) {
    const port =
      lowestCandidate + Math.floor(random() * (ceiling - lowestCandidate));
    if (fetchBlockedPorts.has(port)) continue;
    if (heldByWindows?.(port)) continue;
    if (await bindable(port)) return port;
  }
  throw new Error(
    `No free listen port below the ephemeral range after ${maximumProbes} probes.`,
  );
}

async function stop(child, exited) {
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
  }
  await exited;
}

// Starts the built app server (or another entry script) on a reserved port and
// resolves once the child has logged that it is listening on that port and
// `readyPath` answers 2xx. Readiness is never inferred from the port alone:
// after a lost bind race another process holds it, and probing it would reach
// that process instead. `env` is a function of the port, for
// values that embed the server's own origin. `ipc` opens a message channel for
// a child that reports back with process.send. Only a lost bind race (the child
// reports EADDRINUSE) is retried, on a fresh port; any other startup failure
// throws with the child's output, because it is a real defect.
export async function startAppServer({
  label,
  env,
  readyPath = '/',
  nodeArguments = [],
  entry = 'dist/server/entry.mjs',
  startupTimeoutMilliseconds = 30_000,
  ipc = false,
  cwd,
  reservePort = reserveListenPort,
}) {
  for (let attempt = 1; attempt <= appServerStartAttempts; attempt += 1) {
    const port = await reservePort();
    let output = '';
    let spawnError;
    const child = spawn(process.execPath, [...nodeArguments, entry], {
      cwd,
      env: { ...process.env, ...env(port), PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe', ...(ipc ? ['ipc'] : [])],
    });
    const exited = once(child, 'exit');
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    const capture = (chunk) => {
      output = `${output}${chunk}`.slice(-appServerOutputLimit);
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.once('error', (error) => {
      spawnError = error;
    });

    const deadline = globalThis.performance.now() + startupTimeoutMilliseconds;
    let failure;
    while (failure === undefined) {
      if (spawnError !== undefined) {
        failure = new Error(
          `${label} server could not start: ${spawnError.message}`,
          { cause: spawnError },
        );
        break;
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        failure = new Error(
          `${label} server exited before startup.\n${output || '(no server output)'}`,
        );
        break;
      }
      // A bind failure can be logged without the process exiting.
      if (output.includes('EADDRINUSE')) {
        failure = new Error(
          `${label} server could not bind port ${port}.\n${output}`,
        );
        break;
      }
      if (listeningOn(output, port)) {
        try {
          const response = await globalThis.fetch(
            `http://127.0.0.1:${port}${readyPath}`,
            { signal: globalThis.AbortSignal.timeout(1_000) },
          );
          if (response.ok) {
            return {
              port,
              server: child,
              exited,
              output: () => output,
              stop: () => stop(child, exited),
            };
          }
        } catch (error) {
          // A port fetch refuses never becomes ready: fail now, not after the
          // startup timeout, and say why.
          if (error?.cause?.message === 'bad port') {
            failure = new Error(
              `${label} server listens on port ${port}, which fetch refuses as a blocked port, so it can never be probed.\n${output}`,
              { cause: error },
            );
            break;
          }
          // The server may still be finishing startup.
        }
      }
      if (globalThis.performance.now() > deadline) {
        failure = new Error(
          `${label} server did not start within ${startupTimeoutMilliseconds / 1_000} seconds.\n${output || '(no server output)'}`,
        );
        break;
      }
      await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
    }

    await stop(child, exited);
    if (!output.includes('EADDRINUSE') || attempt === appServerStartAttempts) {
      throw failure;
    }
  }
  throw new Error(`${label} server did not start.`);
}

// The host port Docker assigned to a container published with
// `--publish 127.0.0.1::<containerPort>`. Docker binds it atomically, so no
// fixed host port can collide with another socket.
function acceptsConnections(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/**
 * Resolves once 127.0.0.1:port accepts a TCP connection, checking every 100ms;
 * throws after `attempts` refusals.
 */
export async function waitForConnections(port, { attempts, label }) {
  for (let attempt = 1; !(await acceptsConnections(port)); attempt += 1) {
    if (attempt >= attempts) {
      throw new Error(`${label} refused ${attempts} connection attempts.`);
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 100));
  }
}

/**
 * The host port Docker published for a container port, once it accepts
 * connections. A server inside the container can report that it is listening
 * before Docker's host-side forward is ready; connecting in that gap is
 * refused (seen 2026-10-24 as ECONNREFUSED from a Playwright browser server).
 */
export async function publishedPort(
  container,
  containerPort,
  { attempts = 300 } = {},
) {
  const { stdout } = await execFileAsync('docker', [
    'port',
    container,
    `${containerPort}/tcp`,
  ]);
  const port = /^127\.0\.0\.1:(\d+)\s*$/mu.exec(stdout)?.[1];
  if (port === undefined) {
    throw new Error(
      `Docker did not publish ${container}:${containerPort}: ${stdout}`,
    );
  }
  await waitForConnections(Number(port), {
    attempts,
    label: `${container}:${containerPort} published on 127.0.0.1:${port}`,
  });
  return Number(port);
}
