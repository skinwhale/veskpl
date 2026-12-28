import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { posix, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { steamCallback } from '../scripts/chaos/steam-stub.mjs';
import { checkLoadTarget } from '../scripts/load/target.mjs';
import { createSteamOpenIdProvider } from '../src/server/steam/openid.ts';
import { createSteamProfileProvider } from '../src/server/steam/profile.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';

import {
  hostileIdentity,
  phaseCount,
  readProfile,
  referralCodeFor,
  retryAfterMatchesWindow,
  signupIdentity,
} from '../scripts/load/profile.mjs';

test('E10-04 profile makes the authorised rates configurable', async () => {
  const profile = await readProfile(
    new URL('../scripts/load/e11-01-profile.json', import.meta.url),
  );
  assert.equal(phaseCount(profile.signupRate, profile.signupSeconds), 12000);
  assert.equal(phaseCount(profile.burstRate, profile.burstSeconds), 3000);
  assert.equal(
    phaseCount(profile.leaderboardRate, profile.leaderboardSeconds),
    24000,
  );
  // QA gate 7 (G7-1-I4/T4): both uncacheable page renders at the leaderboard
  // spike rate for two minutes, across 200 valid referral codes.
  assert.equal(
    phaseCount(profile.referralLandingRate, profile.pageSeconds),
    24000,
  );
  assert.equal(
    phaseCount(profile.leaderboardPageRate, profile.pageSeconds),
    24000,
  );
  assert.equal(profile.referralCodes, 200);
});

test('E10-04 referral landings cycle through distinct valid referral codes', () => {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const codes = Array.from({ length: 400 }, (_, index) =>
    referralCodeFor(index, 'a1b2c3d4', 200, alphabet),
  );
  assert.equal(new Set(codes).size, 200);
  assert.equal(codes[0], codes[200]);
  for (const code of codes) assert.match(code, /^[A-HJKMNP-Z2-9]{12}$/u);
  assert.notEqual(
    referralCodeFor(0, 'a1b2c3d4', 200, alphabet),
    referralCodeFor(0, 'a1b2c3d5', 200, alphabet),
  );
});

test('E10-04 hostile wait follows the recorded fixed-window reset', () => {
  const windowStart = new Date('2026-10-07T12:00:00.000Z');
  const started = new Date('2026-10-07T12:00:09.100Z');
  const ended = new Date('2026-10-07T12:00:09.300Z');
  const windowMs = 15 * 60 * 1_000;
  assert.equal(
    retryAfterMatchesWindow('891', windowStart, windowMs, started, ended),
    true,
  );
  assert.equal(
    retryAfterMatchesWindow('900', windowStart, windowMs, started, ended),
    false,
  );
  assert.equal(
    retryAfterMatchesWindow('890', windowStart, windowMs, started, ended),
    false,
  );
});

test('E10-04 traffic has nine unique addresses per ten, with distinct normal prefixes', () => {
  const requests = Array.from({ length: 100 }, (_, i) =>
    signupIdentity(i, 'a1b2c3d4'),
  );
  assert.equal(requests.filter((request) => request.unique).length, 90);
  assert.equal(new Set(requests.map((request) => request.email)).size, 90);
  assert.equal(new Set(requests.map((request) => request.prefix)).size, 100);
  assert.equal(
    hostileIdentity(0, 'a1b2c3d4').prefix,
    hostileIdentity(99, 'a1b2c3d4').prefix,
  );
});

test('the load target requires loopback and the configured Host', (t) => {
  const { site } = getCampaignSettings();
  const originalHost = site.canonicalHost;
  t.after(() => {
    site.canonicalHost = originalHost;
  });
  site.canonicalHost = 'load.example.test';
  const origin = 'http://load.example.test';
  assert.doesNotThrow(() => checkLoadTarget('http://127.0.0.1:54323', origin));
  assert.doesNotThrow(() => checkLoadTarget('http://localhost:54323', origin));
  assert.throws(
    () => checkLoadTarget('http://example.test', origin),
    /loopback/u,
  );
  assert.throws(
    () => checkLoadTarget('http://127.0.0.1:54323', 'http://example.test'),
    /site\.canonicalHost/u,
  );
  assert.throws(
    () => checkLoadTarget('http://127.0.0.1:54323', 'http://velskins.com'),
    /site\.canonicalHost/u,
  );
});

test('the Compose preload completes OpenID and serves the Steam profile without forwarding', async (t) => {
  const { stdout } = await promisify(execFile)(
    'docker',
    [
      'compose',
      '-f',
      'scripts/load/docker-compose.load.yml',
      'config',
      '--no-consistency',
      '--format',
      'json',
    ],
    {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env,
        VELSKINS_LOAD_SCRIPTS_DIR: fileURLToPath(
          new URL('../scripts/load', import.meta.url),
        ),
      },
      timeout: 10_000,
    },
  );
  const { app } = JSON.parse(stdout).services;
  const preload = /(?:^|\s)--import=(\S+)/u.exec(
    app.environment.NODE_OPTIONS ?? '',
  );
  assert.ok(preload, 'The load app must import the provider preload');
  const mount = app.volumes.find(
    (volume) =>
      volume.type === 'bind' && volume.target === posix.dirname(preload[1]),
  );
  assert.ok(mount, 'The load app must mount the provider preload');
  assert.equal(
    resolve(mount.source, posix.basename(preload[1])),
    fileURLToPath(
      new URL('../scripts/load/provider-preload.mjs', import.meta.url),
    ),
  );
  const stubPath = posix.resolve(
    posix.dirname(preload[1]),
    '../chaos/steam-stub.mjs',
  );
  const stubMount = app.volumes.find(
    (volume) =>
      volume.type === 'bind' && volume.target === posix.dirname(stubPath),
  );
  assert.ok(stubMount, 'The load app must bind-mount the Steam stub directory');
  assert.equal(
    resolve(stubMount.source, posix.basename(stubPath)),
    fileURLToPath(new URL('../scripts/chaos/steam-stub.mjs', import.meta.url)),
    'The Steam stub bind mount must supply the file imported by the preload',
  );

  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  // Install the guard before the preload captures the original fetch.
  const network = t.mock.fn(() => {
    assert.fail('Steam must never fall through to the network');
  });
  globalThis.fetch = network;
  await import('../scripts/load/provider-preload.mjs');
  const steam = globalThis.fetch;

  const origin = 'http://example.test';
  const steamId = '76561199000000001';
  const clock = () => new Date('2026-12-29T01:02:03Z');
  const calls = [];
  globalThis.fetch = (input, init) => {
    calls.push([new URL(input).pathname, init?.body?.get('openid.mode')]);
    return steam(input, init);
  };
  const provider = createSteamOpenIdProvider(origin, { clock });
  const callback = new URL(
    steamCallback(
      provider.start('state'),
      origin,
      steamId,
      clock(),
      'A'.repeat(27) + '=',
    ),
    origin,
  );
  const verified = await provider.verify(callback, 'state', 'example.test');
  assert.equal(verified.kind, 'verified');
  assert.equal(verified.steamId64, steamId);
  assert.deepEqual(calls, [['/openid/login', 'check_authentication']]);
  const changed = new URL(callback);
  changed.searchParams.set('openid.sig', 'AAAA');
  assert.equal(
    (await provider.verify(changed, 'state', 'example.test')).kind,
    'invalid',
  );
  assert.throws(
    () =>
      steamCallback(
        provider.start('state'),
        'http://other.example.test',
        steamId,
        clock(),
        'unused',
      ),
    /Unexpected Steam sign-in redirect/u,
  );

  const profile = createSteamProfileProvider({ key: '0'.repeat(32) });
  assert.equal((await profile.summary(steamId)).kind, 'profile');
  assert.equal((await profile.bans(steamId)).vacBanned, false);
  assert.equal(await profile.limited(steamId), false);
  const avatar = await profile.avatar('0'.repeat(40));
  assert.deepEqual([...avatar.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.equal(
    (await steam('https://steamcommunity.com/unexpected')).status,
    404,
  );
  assert.equal(network.mock.callCount(), 0);
});
