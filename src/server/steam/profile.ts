import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import {
  createSteamAvatarRepository,
  isSteamAvatarHolder,
} from '../db/steam-avatar.ts';
import {
  createSubscriberRepository,
  type SteamBans,
  type SteamProfileMember,
} from '../db/subscriber.ts';
import { withTransaction } from '../db/transaction.ts';
import type { FlagService } from '../flags/types.ts';
import { consumeRateLimitWithWindow } from '../ratelimit/consume.ts';
import { isFrozen } from '../settings/index.ts';
import type { AlertTransport } from '../verification-rate/p1-webhook.ts';

/**
 * `SteamProfileProvider` (E4-03, VF-02): persona, avatar and `profilestate`
 * from `ISteamUser/GetPlayerSummaries/v2`, ban flags from
 * `ISteamUser/GetPlayerBans/v1`, the limited flag from the community XML
 * page, and the avatar image. Every answer is validated (Zod for JSON, a
 * strict reader for XML); any failure is "could not be checked" and returns
 * `null`, never an error (decision 4). The key comes from the environment
 * and is never logged; a failure logs one sanitized P3 line with no
 * SteamID64, URL or key.
 */

const apiOrigin = 'https://api.steampowered.com';
const communityOrigin = 'https://steamcommunity.com';
const avatarOrigin = 'https://avatars.steamstatic.com';
export const steamProfileTimeoutMs = 5_000;
const maxDocumentBytes = 256 * 1024;
export const maxAvatarBytes = 128 * 1024;
const avatarHash = /^[0-9a-f]{40}$/u;
const steamId = /^[0-9]{17}$/u;

export type SteamCheck = 'summary' | 'bans' | 'limited' | 'avatar';
export type SteamCheckFailure =
  'key' | 'http' | 'timeout' | 'parse' | 'missing';

export type SteamSummary =
  | { readonly kind: 'no-profile' }
  | {
      readonly kind: 'profile';
      readonly persona: string;
      readonly avatarRef: string;
    };

export interface SteamProfileProvider {
  summary(steamId64: string): Promise<SteamSummary | null>;
  bans(steamId64: string): Promise<SteamBans | null>;
  /** `isLimitedAccount` from the XML page: `true`, `false` or `null`. */
  limited(steamId64: string): Promise<boolean | null>;
  avatar(hash: string): Promise<Buffer | null>;
}

class CheckFailed extends Error {
  public constructor(public readonly reason: SteamCheckFailure) {
    super(reason);
  }
}

const summarySchema = z.object({
  response: z.object({
    players: z
      .array(
        z.object({
          steamid: z.string(),
          // VF-02 finding 4: no `profilestate` means the community profile is
          // not set up. A present value other than 1 is not understood.
          profilestate: z.literal(1).optional(),
          personaname: z.string().trim().min(1).max(128),
          avatarhash: z.string().regex(avatarHash),
        }),
      )
      .length(1),
  }),
});

const bansSchema = z.object({
  players: z
    .array(
      z.object({
        SteamId: z.string(),
        CommunityBanned: z.boolean(),
        VACBanned: z.boolean(),
        NumberOfVACBans: z.int().nonnegative(),
        DaysSinceLastBan: z.int().nonnegative(),
        NumberOfGameBans: z.int().nonnegative(),
        EconomyBan: z.string().min(1).max(32),
      }),
    )
    .length(1),
});

/**
 * Reads exactly one element's text from the community XML page, strictly:
 * the document is a single `<profile>` root, and the element appears at
 * most once with no attributes. Absent, `undefined`; repeated, a failure.
 */
function xmlElement(document: string, name: string): string | undefined {
  const matches = [
    ...document.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'gu')),
  ];
  const mentions = document.split(`<${name}`).length - 1;
  if (matches.length !== mentions || matches.length > 1)
    throw new CheckFailed('parse');
  return matches[0]?.[1];
}

export function readLimitedFlag(document: string, steamId64: string): boolean {
  // Member-chosen text (persona, summary) arrives in CDATA sections; they and
  // comments are removed first, so no profile text can look like a field.
  if (/<!\[CDATA\[(?:(?!\]\]>)[\s\S])*$/u.test(document))
    throw new CheckFailed('parse');
  const body = document
    .replace(/^\uFEFF/u, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/gu, '')
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/^<\?xml[^?]*\?>/u, '')
    .trim();
  if (!body.startsWith('<profile>') || !body.endsWith('</profile>'))
    throw new CheckFailed('parse');
  if (
    body.split('<profile>').length !== 2 ||
    body.split('</profile>').length !== 2
  )
    throw new CheckFailed('parse');
  if (xmlElement(body, 'steamID64') !== steamId64)
    throw new CheckFailed('parse');
  const flag = xmlElement(body, 'isLimitedAccount');
  if (flag === undefined) throw new CheckFailed('missing');
  if (flag !== '0' && flag !== '1') throw new CheckFailed('parse');
  return flag === '1';
}

async function readCapped(response: Response, cap: number): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cap)
    throw new CheckFailed('parse');
  const reader = response.body?.getReader();
  if (reader === undefined) throw new CheckFailed('missing');
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel().catch(() => {});
      throw new CheckFailed('parse');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export interface SteamProfileProviderOptions {
  /** `STEAM_WEB_API_KEY`; `null` makes every check fail (decision 11). */
  readonly key: string | null;
  readonly fetch?: typeof globalThis.fetch;
  readonly alerts?: AlertTransport;
  readonly clock?: () => Date;
  readonly log?: (line: string) => void;
  /** The XML request's unique parameter (VF-02 finding 10). */
  readonly unique?: () => string;
  readonly timeoutMs?: number;
}

export function createSteamProfileProvider(
  options: SteamProfileProviderOptions,
): SteamProfileProvider {
  const request = options.fetch ?? globalThis.fetch;
  const clock = options.clock ?? (() => new Date());
  const log =
    options.log ?? ((line: string) => void process.stderr.write(line + '\n'));
  const unique = options.unique ?? (() => randomUUID().replaceAll('-', ''));
  const timeoutMs = options.timeoutMs ?? steamProfileTimeoutMs;
  let keyAlerted = false;

  function failed(check: SteamCheck, reason: SteamCheckFailure): null {
    log(
      JSON.stringify({
        event: 'steam_profile_check_failed',
        severity: 'P3',
        check,
        reason,
      }),
    );
    return null;
  }

  function missingKey(check: SteamCheck): null {
    // One P2 per process start while `steam.profile` is on (decision 11):
    // the provider is only called with the flag on.
    if (!keyAlerted) {
      keyAlerted = true;
      void options.alerts
        ?.send({
          severity: 'P2',
          event: 'steam_web_api_key_missing',
          occurredAt: clock(),
          detail: {},
        })
        .catch(() => {
          log(
            JSON.stringify({
              event: 'steam_profile_alert_failed',
              severity: 'P2',
            }),
          );
        });
    }
    return failed(check, 'key');
  }

  async function get<T>(
    check: SteamCheck,
    url: URL,
    cap: number,
    read: (body: Buffer, response: Response) => T,
  ): Promise<T | null> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve('timeout');
      }, timeoutMs);
    });
    try {
      const answer = await Promise.race([
        deadline,
        (async () => {
          const response = await request(url, {
            redirect: 'error',
            signal: controller.signal,
            headers: { Accept: '*/*' },
          });
          if (response.status !== 200) {
            await response.body?.cancel().catch(() => {});
            throw new CheckFailed('http');
          }
          return { body: await readCapped(response, cap), response };
        })(),
      ]);
      if (answer === 'timeout') return failed(check, 'timeout');
      return read(answer.body, answer.response);
    } catch (error) {
      if (error instanceof CheckFailed) return failed(check, error.reason);
      return failed(check, controller.signal.aborted ? 'timeout' : 'http');
    } finally {
      clearTimeout(timer);
    }
  }

  function json(body: Buffer): unknown {
    try {
      return JSON.parse(body.toString('utf8'));
    } catch {
      throw new CheckFailed('parse');
    }
  }

  function apiUrl(path: string, steamId64: string, key: string): URL {
    const url = new URL(path, apiOrigin);
    url.searchParams.set('key', key);
    url.searchParams.set('steamids', steamId64);
    return url;
  }

  return {
    async summary(steamId64) {
      if (!steamId.test(steamId64)) return failed('summary', 'parse');
      if (options.key === null) return missingKey('summary');
      return get(
        'summary',
        apiUrl('/ISteamUser/GetPlayerSummaries/v2/', steamId64, options.key),
        maxDocumentBytes,
        (body): SteamSummary => {
          const parsed = summarySchema.safeParse(json(body));
          if (!parsed.success) throw new CheckFailed('missing');
          const [player] = parsed.data.response.players;
          if (player === undefined || player.steamid !== steamId64)
            throw new CheckFailed('missing');
          return player.profilestate === undefined
            ? { kind: 'no-profile' }
            : {
                kind: 'profile',
                persona: player.personaname,
                avatarRef: player.avatarhash,
              };
        },
      );
    },
    async bans(steamId64) {
      if (!steamId.test(steamId64)) return failed('bans', 'parse');
      if (options.key === null) return missingKey('bans');
      return get(
        'bans',
        apiUrl('/ISteamUser/GetPlayerBans/v1/', steamId64, options.key),
        maxDocumentBytes,
        (body): SteamBans => {
          const parsed = bansSchema.safeParse(json(body));
          if (!parsed.success) throw new CheckFailed('missing');
          const [player] = parsed.data.players;
          if (player === undefined || player.SteamId !== steamId64)
            throw new CheckFailed('missing');
          return {
            communityBanned: player.CommunityBanned,
            vacBanned: player.VACBanned,
            numberOfVacBans: player.NumberOfVACBans,
            daysSinceLastBan: player.DaysSinceLastBan,
            numberOfGameBans: player.NumberOfGameBans,
            economyBan: player.EconomyBan,
          };
        },
      );
    },
    async limited(steamId64) {
      if (!steamId.test(steamId64)) return failed('limited', 'parse');
      // The XML page needs no key, but the check runs only with Velskins'
      // key configured (decision 11: without it every check fails).
      if (options.key === null) return missingKey('limited');
      const url = new URL(`/profiles/${steamId64}/`, communityOrigin);
      url.searchParams.set('xml', '1');
      url.searchParams.set('nocache', unique());
      return get('limited', url, maxDocumentBytes, (body, response) => {
        if (!/\bxml\b/iu.test(response.headers.get('content-type') ?? ''))
          throw new CheckFailed('parse');
        return readLimitedFlag(body.toString('utf8'), steamId64);
      });
    },
    async avatar(hash) {
      if (!avatarHash.test(hash)) return failed('avatar', 'parse');
      if (options.key === null) return missingKey('avatar');
      return get(
        'avatar',
        new URL(`/${hash}_full.jpg`, avatarOrigin),
        maxAvatarBytes,
        (body, response) => {
          const type = response.headers.get('content-type') ?? '';
          if (
            !/^image\/jpeg\b/iu.test(type) ||
            body.length < 4 ||
            body[0] !== 0xff ||
            body[1] !== 0xd8 ||
            body[2] !== 0xff
          )
            throw new CheckFailed('parse');
          return body;
        },
      );
    },
  };
}

/**
 * Fetches and stores a member's avatar once per hash (decision 10). Runs
 * after the sign-in's redirect is decided, never on a page view; a failure
 * leaves the page on its fallback tile.
 */
export async function storeSteamAvatar(
  database: DatabasePool,
  provider: Pick<SteamProfileProvider, 'avatar'>,
  hash: string,
  clock: () => Date = () => new Date(),
): Promise<boolean> {
  const avatars = createSteamAvatarRepository(database);
  if (await avatars.exists(hash)) return true;
  const image = await provider.avatar(hash);
  if (image === null) return false;
  return avatars.store(hash, image, clock());
}

/**
 * What the header and `/me` show of the member's Steam profile (design spec
 * §4.1, §5). With `steam.profile` off, or before a profile is stored, the
 * persona is `null` and the page shows "Signed in" (decision 14). The avatar
 * path is set only while its image is stored for this current member.
 */
export interface SteamDisplay {
  readonly persona: string | null;
  readonly avatarPath: string | null;
}

export async function steamDisplay(
  database: DatabasePool,
  member: Pick<
    SteamProfileMember,
    'steam_id64' | 'status' | 'steam_persona' | 'steam_avatar_ref'
  > | null,
  profileEnabled: boolean,
): Promise<SteamDisplay> {
  if (!profileEnabled || member === null)
    return { persona: null, avatarPath: null };
  const hash = member.steam_avatar_ref;
  const stored =
    hash !== null &&
    isSteamAvatarHolder(member.status) &&
    (await createSteamAvatarRepository(database).exists(hash));
  return {
    persona: member.steam_persona,
    avatarPath: stored ? `/images/avatar/${hash}` : null,
  };
}

/** The avatar route's read: the image only for its current holder. */
export function readMemberAvatar(
  database: DatabasePool,
  hash: string,
  steamId64: string,
): Promise<Buffer | null> {
  return createSteamAvatarRepository(database).findForMember(hash, steamId64);
}

/**
 * The header's and `/me`'s view of the session's Steam profile. A failure
 * to read it shows "Signed in", never an error page.
 */
export async function sessionSteamDisplay(
  database: DatabasePool,
  flags: Pick<FlagService, 'isEnabled'>,
  steamId64: string,
): Promise<SteamDisplay> {
  try {
    if (!(await flags.isEnabled('steam.profile')))
      return { persona: null, avatarPath: null };
    const member =
      await createSubscriberRepository(database).findSteamMember(steamId64);
    return await steamDisplay(database, member, true);
  } catch {
    return { persona: null, avatarPath: null };
  }
}

export type SteamRecheckOutcome =
  | { readonly kind: 'disabled' }
  | { readonly kind: 'no_member' }
  | { readonly kind: 'not_limited' }
  | { readonly kind: 'cooldown'; readonly retryAfterSeconds: number }
  | { readonly kind: 'lifted' }
  | { readonly kind: 'still_limited' }
  | { readonly kind: 'failed' };

/**
 * A step a lifted limit runs on the lift's connection, inside its
 * transaction, only when the lift changed the row (E4-07 item 2). A throw
 * rolls the lift back. The function it returns runs after the commit.
 */
export type SteamLiftStep = (
  connection: DatabaseConnection,
  subscriberId: string,
) => Promise<() => void>;

export interface SteamRecheckOptions {
  readonly database: DatabasePool;
  readonly flags: Pick<FlagService, 'isEnabled'>;
  readonly provider: Pick<SteamProfileProvider, 'limited'>;
  readonly cooldownMinutes: number;
  readonly clock?: () => Date;
  /** The freeze (E6-03); absent, 24 hours before `launch.at`. */
  readonly freezeAt?: Date | null;
  readonly onLifted?: SteamLiftStep;
}

/**
 * The limited member's re-check (decision 3, amended 2026-12-20). It is
 * offered only while `steam_limited` is true, reads the XML limited flag
 * again, and sets `steam_limited = false` and `steam_rechecked_at` only
 * when Steam now says the account is not limited. Still limited or a failed
 * check changes nothing. Each press counts against the member's cooldown
 * in `rate_limit_bucket`; a store failure throws, so the limit fails closed.
 * A lift that changed the row runs `onLifted` in the same transaction, so
 * the lift and what it credits commit together or not at all (E4-07). A lift
 * can only add entries, so the re-check closes at the freeze (E6-03).
 */
export function createSteamRecheck(options: SteamRecheckOptions) {
  const clock = options.clock ?? (() => new Date());
  const windowMs = options.cooldownMinutes * 60 * 1_000;
  return {
    async recheck(steamId64: string): Promise<SteamRecheckOutcome> {
      if (
        isFrozen(clock(), options.freezeAt) ||
        !(await options.flags.isEnabled('steam.profile'))
      )
        return { kind: 'disabled' };
      const member = await createSubscriberRepository(
        options.database,
      ).findSteamMember(steamId64);
      if (member === null) return { kind: 'no_member' };
      if (member.steam_limited !== true) return { kind: 'not_limited' };
      const now = clock();
      const { count, windowStart } = await consumeRateLimitWithWindow(
        options.database,
        `steam-recheck:member:${member.id}`,
        windowMs,
        now,
      );
      if (count > 1)
        return {
          kind: 'cooldown',
          retryAfterSeconds: Math.max(
            1,
            Math.ceil(
              (windowStart.getTime() + windowMs - now.getTime()) / 1_000,
            ),
          ),
        };
      const limited = await options.provider.limited(steamId64);
      if (limited === null) return { kind: 'failed' };
      if (limited) return { kind: 'still_limited' };
      const { changed, afterCommit } = await withTransaction(
        options.database,
        async (connection) => {
          const lifted = await createSubscriberRepository(
            connection,
          ).liftSteamLimit(member.id, clock());
          return {
            changed: lifted,
            afterCommit:
              lifted === 1 && options.onLifted !== undefined
                ? await options.onLifted(connection, member.id)
                : null,
          };
        },
      );
      afterCommit?.();
      return changed === 1 ? { kind: 'lifted' } : { kind: 'not_limited' };
    },
  };
}
