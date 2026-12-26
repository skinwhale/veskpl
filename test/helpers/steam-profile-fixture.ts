import { randomBytes } from 'node:crypto';

import type { AstroCookies } from 'astro';

import type { SteamOpenIdProvider } from '../../src/server/steam/openid.ts';
import type { SteamId64 } from '../../src/server/steam/openid.ts';

// E4-03: Steam's answers as VF-02 recorded them, built per test. Nothing here
// reaches Steam: every request goes to a stub fetch.

export const fixtureKey = '0123456789ABCDEF0123456789ABCDEF';
export const hashA = 'a'.repeat(40);
export const hashB = 'b'.repeat(40);

let nextId = 76561198000600000n;
export function freshSteamId(): SteamId64 {
  nextId += 1n;
  return String(nextId) as SteamId64;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export function summaryBody(
  steamId64: string,
  options: {
    readonly profile?: boolean;
    readonly visibility?: 1 | 3;
    readonly persona?: string;
    readonly hash?: string;
  } = {},
) {
  return {
    response: {
      players: [
        {
          steamid: steamId64,
          communityvisibilitystate: options.visibility ?? 3,
          ...(options.profile === false ? {} : { profilestate: 1 }),
          personaname: options.persona ?? 'Fixture persona',
          profileurl: `https://steamcommunity.com/profiles/${steamId64}/`,
          avatar: 'https://avatars.steamstatic.example/fixture.jpg',
          avatarhash: options.hash ?? hashA,
          personastate: 0,
        },
      ],
    },
  };
}

export function bansBody(
  steamId64: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    players: [
      {
        SteamId: steamId64,
        CommunityBanned: false,
        VACBanned: false,
        NumberOfVACBans: 0,
        DaysSinceLastBan: 0,
        NumberOfGameBans: 0,
        EconomyBan: 'none',
        ...overrides,
      },
    ],
  };
}

/** The community XML page; `limited` null leaves the field out. */
export function xmlPage(
  steamId64: string,
  limited: '0' | '1' | null,
  privacy: 'public' | 'private' = 'public',
): Response {
  const body = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<profile>',
    `\t<steamID64>${steamId64}</steamID64>`,
    '\t<steamID><![CDATA[Fixture persona]]></steamID>',
    `\t<privacyState>${privacy}</privacyState>`,
    `\t<visibilityState>${privacy === 'public' ? 3 : 1}</visibilityState>`,
    '\t<vacBanned>0</vacBanned>',
    '\t<tradeBanState>None</tradeBanState>',
    ...(limited === null
      ? []
      : [`\t<isLimitedAccount>${limited}</isLimitedAccount>`]),
    '</profile>',
  ].join('\n');
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/xml; charset=utf-8' },
  });
}

export function jpeg(bytes = 64): Buffer {
  const image = Buffer.alloc(bytes, 0x11);
  image[0] = 0xff;
  image[1] = 0xd8;
  image[2] = 0xff;
  return image;
}

export function jpegResponse(image = jpeg()): Response {
  return new Response(new Uint8Array(image), {
    status: 200,
    headers: { 'Content-Type': 'image/jpeg' },
  });
}

export type SteamRoute = 'summary' | 'bans' | 'xml' | 'avatar';

export function routeOf(url: URL): SteamRoute {
  if (url.pathname.includes('GetPlayerSummaries')) return 'summary';
  if (url.pathname.includes('GetPlayerBans')) return 'bans';
  if (url.hostname === 'steamcommunity.com') return 'xml';
  return 'avatar';
}

/** A fetch that never answers until it is aborted: the timeout case. */
export function hanging(_url: URL, init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('aborted', 'AbortError')),
    );
  });
}

/**
 * A Steam stand-in keyed by request kind. Each handler gets the URL and
 * returns an answer; the calls are recorded.
 */
export function steamFetch(
  handlers: Partial<
    Record<
      SteamRoute,
      (url: URL, init?: RequestInit) => Response | Promise<Response>
    >
  >,
) {
  const calls: URL[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push(url);
    const handler = handlers[routeOf(url)];
    if (handler === undefined)
      throw new Error(`No Steam stand-in for ${routeOf(url)}`);
    return handler(url, init);
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

/**
 * A stand-in OpenID provider: `verify` trusts the SteamID64 the test chose,
 * with a fresh nonce each time. The signed state is the real one.
 */
export function stubOpenId(steamId64: () => SteamId64, clock: () => Date) {
  const provider: SteamOpenIdProvider = {
    start(state) {
      const url = new URL('https://steam.example/openid');
      url.searchParams.set('state', state);
      return url.href;
    },
    async verify() {
      return {
        kind: 'verified',
        steamId64: steamId64(),
        nonce: `${new Date(clock()).toISOString().replace(/\.\d{3}Z$/u, 'Z')}${randomBytes(20).toString('base64')}`,
        expiresAt: new Date(clock().getTime() + 5 * 60 * 1_000),
      };
    },
  };
  return provider;
}

export function cookieJar(initial?: string) {
  let token = initial;
  const jar = {
    get: () => (token === undefined ? undefined : { value: token }),
    set: (_name: string, value: string) => {
      token = value;
    },
    delete: () => {
      token = undefined;
    },
    token: () => token,
  };
  return jar as unknown as AstroCookies & { token(): string | undefined };
}
