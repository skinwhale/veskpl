import { Buffer } from 'node:buffer';

// Shared by the disposable exercises. The protocol fixtures follow VF-01 and VF-02.
const endpoint = 'https://steamcommunity.com/openid/login';
const namespace = 'http://specs.openid.net/auth/2.0';
const signed =
  'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle';
const signature = 'bG9hZA==';
const avatarHash = '0'.repeat(40);
const avatar = Buffer.from(
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABKAAEAAAAAAAAAAAAAAAAAAAAAAQEAAAAAAAAAAAAAAAAAAAAAEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAEAAQAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AAA//2Q==',
  'base64',
);

export function steamCallback(location, origin, steamId, now, nonce) {
  const login = new URL(location);
  const returnTo = new URL(login.searchParams.get('openid.return_to'));
  if (
    login.origin + login.pathname !== endpoint ||
    login.searchParams.get('openid.mode') !== 'checkid_setup' ||
    returnTo.origin !== origin ||
    returnTo.pathname !== '/auth/steam/callback'
  ) {
    throw new Error('Unexpected Steam sign-in redirect');
  }
  const claimedId = `https://steamcommunity.com/openid/id/${steamId}`;
  const fields = new globalThis.URLSearchParams({
    'openid.ns': namespace,
    'openid.mode': 'id_res',
    'openid.op_endpoint': endpoint,
    'openid.claimed_id': claimedId,
    'openid.identity': claimedId,
    'openid.return_to': returnTo.href,
    'openid.response_nonce':
      now.toISOString().replace(/\.\d{3}Z$/u, 'Z') + nonce,
    'openid.assoc_handle': 'local-exercise',
    'openid.signed': signed,
    'openid.sig': signature,
  });
  for (const [key, value] of fields) returnTo.searchParams.set(key, value);
  return returnTo.pathname + returnTo.search;
}

export function stubSteamFetch(next) {
  return async (input, init) => {
    const url = new URL(
      input instanceof globalThis.Request ? input.url : String(input),
    );
    if (url.href === endpoint) {
      const fields = new globalThis.URLSearchParams(init?.body);
      const valid =
        init?.method === 'POST' &&
        fields.get('openid.mode') === 'check_authentication' &&
        fields.get('openid.sig') === signature &&
        fields.get('openid.assoc_handle') === 'local-exercise';
      return new globalThis.Response(`ns:${namespace}\nis_valid:${valid}\n`);
    }
    const steamId = url.searchParams.get('steamids');
    if (
      url.origin === 'https://api.steampowered.com' &&
      /^\d{17}$/u.test(steamId ?? '')
    ) {
      if (url.pathname === '/ISteamUser/GetPlayerSummaries/v2/') {
        return globalThis.Response.json({
          response: {
            players: [
              {
                steamid: steamId,
                profilestate: 1,
                personaname: 'Load exercise member',
                avatarhash: avatarHash,
              },
            ],
          },
        });
      }
      if (url.pathname === '/ISteamUser/GetPlayerBans/v1/') {
        return globalThis.Response.json({
          players: [
            {
              SteamId: steamId,
              CommunityBanned: false,
              VACBanned: false,
              NumberOfVACBans: 0,
              DaysSinceLastBan: 0,
              NumberOfGameBans: 0,
              EconomyBan: 'none',
            },
          ],
        });
      }
    }
    const profile = /^\/profiles\/(\d{17})\/$/u.exec(url.pathname);
    if (
      url.origin === 'https://steamcommunity.com' &&
      profile &&
      url.searchParams.get('xml') === '1'
    ) {
      return new globalThis.Response(
        `<profile><steamID64>${profile[1]}</steamID64><isLimitedAccount>0</isLimitedAccount></profile>`,
        { headers: { 'Content-Type': 'application/xml' } },
      );
    }
    if (
      url.origin === 'https://avatars.steamstatic.com' &&
      url.pathname === `/${avatarHash}_full.jpg`
    ) {
      return new globalThis.Response(avatar, {
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }
    if (
      /(?:^|\.)(?:steamcommunity\.com|steampowered\.com|steamstatic\.com)$/u.test(
        url.hostname,
      )
    ) {
      return new globalThis.Response(null, { status: 404 });
    }
    return next(input, init);
  };
}
