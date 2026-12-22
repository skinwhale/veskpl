import { z } from 'zod';

import { nonceLifetimeMs, steamVerificationTimeoutMs } from './constants.ts';

const endpoint = 'https://steamcommunity.com/openid/login';
const namespace = 'http://specs.openid.net/auth/2.0';
const identifierSelect = `${namespace}/identifier_select`;
const claimedId = /^https:\/\/steamcommunity\.com\/openid\/id\/([0-9]{17})$/u;
const noncePattern =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)[A-Za-z0-9+/]{27}=$/u;
const steamUserBase = 76561197960265728n;
const maxSteamAccount = 4294967295n;
const steamId64 = z
  .string()
  .regex(/^[0-9]{17}$/u)
  .refine((value) => {
    const account = BigInt(value) - steamUserBase;
    return account >= 1n && account <= maxSteamAccount;
  })
  .brand<'SteamId64'>();

export type SteamId64 = z.infer<typeof steamId64>;

const requiredSignatureFields = [
  'signed',
  'op_endpoint',
  'claimed_id',
  'identity',
  'return_to',
  'response_nonce',
  'assoc_handle',
];

const responseSchema = z.strictObject({
  'openid.ns': z.literal(namespace),
  'openid.mode': z.literal('id_res'),
  'openid.op_endpoint': z.literal(endpoint),
  'openid.claimed_id': z.string().regex(claimedId),
  'openid.identity': z.string(),
  'openid.return_to': z.string(),
  'openid.response_nonce': z.string().regex(noncePattern),
  'openid.assoc_handle': z.string().min(1),
  'openid.signed': z
    .string()
    .refine((fields) =>
      requiredSignatureFields.every((field) =>
        fields.split(',').includes(field),
      ),
    ),
  'openid.sig': z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/u),
});

const directResponseSchema = z.tuple([
  z.literal(`ns:${namespace}`),
  z.enum(['is_valid:true', 'is_valid:false']),
  z.literal(''),
]);

type OpenIdVerification =
  | { readonly kind: 'invalid' }
  | { readonly kind: 'unavailable' }
  | {
      readonly kind: 'verified';
      readonly steamId64: SteamId64;
      readonly nonce: string;
      readonly expiresAt: Date;
    };

export interface SteamOpenIdProvider {
  start(state: string): string;
  verify(
    url: URL,
    state: string,
    requestHost?: string | null,
  ): Promise<OpenIdVerification>;
}

function nonceTime(nonce: string): number {
  const timestamp = nonce.match(noncePattern)?.[1];
  if (timestamp === undefined) return NaN;
  const time = Date.parse(timestamp);
  return Number.isFinite(time) &&
    new Date(time).toISOString() === timestamp.replace('Z', '.000Z')
    ? time
    : NaN;
}

export function createSteamOpenIdProvider(
  origin: string,
  dependencies: {
    readonly fetch?: typeof globalThis.fetch;
    readonly clock?: () => Date;
  } = {},
): SteamOpenIdProvider {
  const publicOrigin = new URL(origin);
  const request = dependencies.fetch ?? globalThis.fetch;
  const clock = dependencies.clock ?? (() => new Date());
  function returnTo(state: string): string {
    const url = new URL('/auth/steam/callback', origin);
    url.searchParams.set('state', state);
    return url.href;
  }

  return {
    start(state) {
      const url = new URL(endpoint);
      url.search = new URLSearchParams({
        'openid.ns': namespace,
        'openid.mode': 'checkid_setup',
        'openid.realm': origin,
        'openid.return_to': returnTo(state),
        'openid.identity': identifierSelect,
        'openid.claimed_id': identifierSelect,
      }).toString();
      return url.href;
    },
    async verify(url, state, requestHost) {
      const expected = returnTo(state);
      // Astro replaces unlisted Host values with its localhost listener
      // address. A local proxy may expose a different configured port/host.
      const localOrigin =
        url.hostname === 'localhost' &&
        publicOrigin.protocol === 'http:' &&
        url.protocol === 'http:' &&
        requestHost === publicOrigin.host;
      if (
        (url.origin !== origin && !localOrigin) ||
        url.pathname !== '/auth/steam/callback'
      )
        return { kind: 'invalid' };
      const fields = new URLSearchParams(url.searchParams);
      fields.delete('state');
      if (new Set(fields.keys()).size !== fields.size)
        return { kind: 'invalid' };
      const assertion = responseSchema.safeParse(Object.fromEntries(fields));
      if (!assertion.success) return { kind: 'invalid' };
      const data = assertion.data;
      if (
        data['openid.return_to'] !== expected ||
        data['openid.identity'] !== data['openid.claimed_id']
      )
        return { kind: 'invalid' };

      const id = steamId64.safeParse(
        data['openid.claimed_id'].match(claimedId)?.[1],
      );
      const nonce = data['openid.response_nonce'];
      const issuedAt = nonceTime(nonce);
      const startedAt = clock().getTime();
      const expiresAt = new Date(issuedAt + nonceLifetimeMs);
      if (
        !id.success ||
        !(issuedAt <= startedAt && expiresAt.getTime() >= startedAt)
      )
        return { kind: 'invalid' };

      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve(null);
        }, steamVerificationTimeoutMs);
      });
      try {
        fields.set('openid.mode', 'check_authentication');
        const answer = await Promise.race([
          deadline,
          (async () => {
            const response = await request(endpoint, {
              method: 'POST',
              body: fields,
              redirect: 'error',
              signal: controller.signal,
            });
            return response.ok ? response.text() : null;
          })(),
        ]);
        const finishedAt = clock().getTime();
        if (
          answer === null ||
          finishedAt - startedAt >= steamVerificationTimeoutMs
        )
          return { kind: 'unavailable' };
        const reply = directResponseSchema.safeParse(
          answer.replaceAll('\r\n', '\n').split('\n'),
        );
        if (!reply.success) return { kind: 'unavailable' };
        if (reply.data[1] === 'is_valid:false') return { kind: 'invalid' };
        return { kind: 'verified', steamId64: id.data, nonce, expiresAt };
      } catch {
        return { kind: 'unavailable' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
