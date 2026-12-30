import type { AstroCookies } from 'astro';
import { z } from 'zod';

import {
  createAnalyticsService,
  type AnalyticsService,
} from '../analytics/service.ts';
import { getConfig, getP1AlertConfiguration } from '../config.ts';
import { createOpenIdNonceRepository } from '../db/openid-nonce.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { isSteamAvatarHolder } from '../db/steam-avatar.ts';
import {
  createSubscriberRepository,
  type SteamJoiningProfile,
  type SteamProfileMember,
} from '../db/subscriber.ts';
import { withTransaction } from '../db/transaction.ts';
import { getFlagService } from '../flags/app-service.ts';
import type { FlagService } from '../flags/types.ts';
import { dashboardPath } from '../partner/config.ts';
import {
  findPartnerSignupLink,
  linkPartnerToSteam,
  partnerSignupPath,
} from '../partner/signup-link.ts';
import {
  carriedReferral,
  createReferralCaptureService,
  type CarriedReferral,
} from '../referral/capture.ts';
import { createReferralService } from '../referral/service.ts';
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from '../session/cookie.ts';
import { createMemberSessionService } from '../session/index.ts';
import { createAuthRateLimit } from '../session/rate-limit.ts';
import { getSessionDatabase } from '../session/runtime.ts';
import {
  equalDigest,
  hashSessionToken,
  newSessionToken,
} from '../session/token.ts';
import {
  getCampaignSettings,
  isFrozen,
  type CampaignSettings,
} from '../settings/index.ts';
import {
  createAlertWebhookTransport,
  type AlertTransport,
} from '../verification-rate/p1-webhook.ts';
import { stateLifetimeMs } from './constants.ts';
import {
  createSteamOpenIdProvider,
  type SteamOpenIdProvider,
} from './openid.ts';
import { createSteamOpenIdOutage } from './outage.ts';
import {
  createSteamProfileProvider,
  storeSteamAvatar,
  type SteamProfileProvider,
} from './profile.ts';
import { createOpenIdState } from './state.ts';

const failures = {
  failed: '/?join=error-failed',
  unavailable: '/?join=error-unavailable',
  limited: '/?join=error-rate-limited',
  paused: '/?join=error-paused',
} as const;

// E4-03: the joining gate's two outcomes that create no member.
const gateLocations = {
  noProfile: '/?join=steam-no-profile',
  limited: '/?join=steam-limited',
  // E6-03: a Steam account with no member, at or after the freeze.
  closed: '/?join=error-closed',
} as const;

const referralFormField = z.string();
// The limited-account step's "continue" button (P-027).
const limitedAckField = z.literal('yes');
const browserForm = z
  .string()
  .regex(
    /^(?:application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)(?:\s*;|$)/iu,
  );

interface SteamRouteInput {
  readonly request: Request;
  readonly url: URL;
  readonly cookies: AstroCookies;
  readonly clientAddress: string;
}

/**
 * Writes the friend's first-touch edge on the callback's transaction
 * connection (E4-05). Its result is never shown: an unknown, inactive or
 * self-referring code simply writes no edge.
 */
export type SteamReferralAttribution = (
  connection: DatabaseConnection,
  referredId: string,
  referral: CarriedReferral,
  now: Date,
) => Promise<unknown>;

const attributeFirstTouch: SteamReferralAttribution = (
  connection,
  referredId,
  referral,
  now,
) =>
  createReferralService(connection, { clock: () => now }).attribute(
    referredId,
    referral.code,
    true,
    referral.method,
  );

/**
 * The joining gate and sign-in refresh (E4-03). Absent, sign-in never reads
 * `steam.profile` and behaves as E4-02 left it.
 */
export interface SteamProfileGate {
  readonly provider: SteamProfileProvider;
  readonly refreshHours: number;
  /** Receives each background refresh or avatar fetch; tests await them. */
  readonly background?: (task: Promise<void>) => void;
}

type JoiningGate =
  | { readonly kind: 'open'; readonly profile?: SteamJoiningProfile }
  | { readonly kind: 'no-profile' }
  | { readonly kind: 'limited' };

interface SteamFlowOptions {
  readonly database: DatabasePool;
  readonly flags: Pick<FlagService, 'isEnabled'>;
  readonly attributeReferral?: SteamReferralAttribution;
  readonly provider: SteamOpenIdProvider;
  readonly referralSecret: string;
  readonly ipPrefixPepper: string;
  readonly settings: CampaignSettings['session'];
  readonly alerts: AlertTransport;
  readonly clock?: () => Date;
  /** The freeze (E6-03); absent, 24 hours before `launch.at`. */
  readonly freezeAt?: Date | null;
  /** Funnel events (E9-01); absent, the cookieless collector service. */
  readonly analytics?: Pick<AnalyticsService, 'track'>;
  /** E4-03: the Steam profile gate, read only while `steam.profile` is on. */
  readonly profile?: SteamProfileGate;
}

export function createSteamSignIn(options: SteamFlowOptions) {
  const clock = options.clock ?? (() => new Date());
  const attributeReferral = options.attributeReferral ?? attributeFirstTouch;
  const analytics = options.analytics ?? createAnalyticsService();
  const rateLimit = createAuthRateLimit(
    options.database,
    options.ipPrefixPepper,
  );
  const capture = createReferralCaptureService(options.referralSecret, {
    clock,
  });
  const state = createOpenIdState(options.referralSecret);
  const sessions = createMemberSessionService(
    options.database,
    options.settings,
    clock,
  );
  const outage = createSteamOpenIdOutage(options.database, options.alerts);

  async function admit(
    route: 'steam-start' | 'steam-callback',
    input: SteamRouteInput,
    now: Date,
  ) {
    if (!(await options.flags.isEnabled('auth.steam'))) return failures.paused;
    if ((await rateLimit(route, input.clientAddress, now)) !== null)
      return failures.limited;
    return null;
  }

  function failed(): string {
    process.stderr.write(
      JSON.stringify({ event: 'openid_failed', severity: 'P3' }) + '\n',
    );
    return failures.failed;
  }

  const profileGate = options.profile;

  function background(task: () => Promise<void>) {
    const run = task().catch(() => {
      process.stderr.write(
        JSON.stringify({ event: 'steam_profile_refresh_failed' }) + '\n',
      );
    });
    if (profileGate?.background === undefined) void run;
    else profileGate.background(run);
  }

  /**
   * The joining gate for a SteamID64 with no member (decisions 1, 2, 4 and
   * 6, VF-02). Both checks and the ban flags run at once, before any row is
   * written. A failure of either check joins the member silently with
   * `steam_limited = null`; only a readable answer can stop or hold them.
   */
  async function joiningGate(
    profile: SteamProfileGate,
    steamId64: string,
    acknowledged: boolean,
  ): Promise<JoiningGate> {
    if (
      (await createSubscriberRepository(options.database).findSteamMember(
        steamId64,
      )) !== null
    )
      return { kind: 'open' };
    const [summary, bans, limited] = await Promise.all([
      profile.provider.summary(steamId64),
      profile.provider.bans(steamId64),
      profile.provider.limited(steamId64),
    ]);
    const checkedAt = clock();
    if (summary?.kind === 'no-profile') return { kind: 'no-profile' };
    const result = summary === null ? null : limited;
    if (result === true && !acknowledged) return { kind: 'limited' };
    return {
      kind: 'open',
      profile: {
        persona: summary?.persona ?? null,
        avatarRef: summary?.avatarRef ?? null,
        bans,
        limited: result,
        limitedAckAt: result === true ? checkedAt : null,
        checkedAt,
      },
    };
  }

  /**
   * After sign-in: a stale profile refreshes persona, avatar and ban flags
   * only, with no XML call and never `steam_limited` (decision 9); a
   * current member's avatar is stored once per hash (decision 10).
   */
  function afterSignIn(
    profile: SteamProfileGate,
    member: SteamProfileMember,
    created: boolean,
    now: Date,
  ) {
    const holder = isSteamAvatarHolder(member.status);
    const checked = member.steam_checked_at;
    const stale =
      !created &&
      (checked === null ||
        now.getTime() - checked.getTime() >=
          profile.refreshHours * 60 * 60 * 1_000);
    if (stale) {
      background(async () => {
        const [summary, bans] = await Promise.all([
          profile.provider.summary(member.steam_id64),
          profile.provider.bans(member.steam_id64),
        ]);
        const fresh = summary?.kind === 'profile' ? summary : null;
        await withTransaction(options.database, (connection) =>
          createSubscriberRepository(connection).refreshSteamProfile(
            member.id,
            {
              summary: fresh,
              bans,
              checkedAt: clock(),
            },
          ),
        );
        const hash = fresh?.avatarRef ?? member.steam_avatar_ref;
        if (holder && hash !== null)
          await storeSteamAvatar(
            options.database,
            profile.provider,
            hash,
            clock,
          );
      });
      return;
    }
    const hash = member.steam_avatar_ref;
    if (holder && hash !== null)
      background(async () => {
        await storeSteamAvatar(options.database, profile.provider, hash, clock);
      });
  }

  function unavailable(): string {
    process.stderr.write(
      JSON.stringify({ event: 'steam_sign_in_unavailable' }) + '\n',
    );
    return failures.unavailable;
  }

  return {
    async start(input: SteamRouteInput, signupToken?: string): Promise<string> {
      try {
        const now = clock();
        const rejection = await admit('steam-start', input, now);
        if (rejection !== null) return rejection;
        // The middleware guards native forms. Decline bodies outside that
        // contract before ending a session.
        const formType = input.request.headers.get('content-type');
        if (formType !== null && !browserForm.safeParse(formType).success)
          return failed();
        const form =
          formType === null
            ? null
            : await input.request.formData().catch(() => null);
        const link =
          signupToken !== undefined &&
          (await options.flags.isEnabled('partners.enabled'))
            ? await findPartnerSignupLink(
                options.database,
                signupToken,
                clock(),
              )
            : null;
        if (signupToken !== undefined && link === null)
          return partnerSignupPath;
        // With `referral.enabled` off, start carries no capture and no
        // typed code (E4-05).
        const referralOn =
          link === null &&
          form !== null &&
          (await options.flags.isEnabled('referral.enabled'));
        const field = referralFormField.safeParse(
          form?.get('referral_capture'),
        );
        const accepted = referralOn
          ? capture.verifyRef(field.data ?? null)
          : null;
        const referral = referralOn ? carriedReferral(form, accepted) : null;
        // "Continue" from the limited-account step carries the SteamID64 of
        // the session that saw it (decision 6; founder decision 2026-12-29,
        // P-027).
        const current = readSessionCookie(input.cookies);
        const ack =
          link === null &&
          form !== null &&
          limitedAckField.safeParse(form.get('steam_limited_ack')).success
            ? ((await sessions.resolve(current, false))?.steamId64 ?? null)
            : null;
        await sessions.end(current);
        const token = newSessionToken();
        const signed = state.issue(
          accepted,
          referral,
          hashSessionToken(token),
          clock(),
          ack,
          link?.id ?? null,
        );
        const location = options.provider.start(signed);
        setSessionCookie(input.cookies, token, stateLifetimeMs / 1_000);
        // E9-01: once per Steam redirect issued, never on a refused start.
        void analytics.track('steam_signin_started', {}).catch(() => {});
        return location;
      } catch {
        return unavailable();
      }
    },
    async callback(input: SteamRouteInput): Promise<string> {
      try {
        const now = clock();
        const rejection = await admit('steam-callback', input, now);
        if (rejection !== null) return rejection;
        const states = input.url.searchParams.getAll('state');
        const signed = states.length === 1 ? states[0] : undefined;
        const token = readSessionCookie(input.cookies);
        if (signed === undefined || token === undefined) return failed();
        const contents = state.read(signed, now);
        if (
          contents === null ||
          !equalDigest(
            hashSessionToken(token),
            Buffer.from(contents.bindingHash, 'hex'),
          )
        )
          return failed();

        const verified = await options.provider.verify(
          input.url,
          signed,
          input.request.headers.get('host'),
        );
        const finished = clock();
        if (verified.kind === 'invalid') return failed();
        if (verified.kind === 'unavailable') {
          await outage.fail(finished);
          return failures.unavailable;
        }
        await outage.recover(finished);
        if (
          finished.getTime() > verified.expiresAt.getTime() ||
          finished.getTime() >= contents.exp
        )
          return failed();
        // E4-03: with `steam.profile` on, a new SteamID64 passes the joining
        // gate before anything is written; off, sign-in is as E4-02 left it.
        const profile =
          profileGate !== undefined &&
          (await options.flags.isEnabled('steam.profile'))
            ? profileGate
            : undefined;
        const gate: JoiningGate =
          profile === undefined
            ? { kind: 'open' }
            : await joiningGate(
                profile,
                verified.steamId64,
                contents.ack === verified.steamId64,
              );
        const session = await withTransaction(
          options.database,
          async (connection) => {
            const fresh = await createOpenIdNonceRepository(connection).consume(
              verified.nonce,
              finished,
              verified.expiresAt,
            );
            if (!fresh) return null;
            const members = createSubscriberRepository(connection);
            // E6-03: from the freeze on, only a member who joined in time
            // signs in. A new account makes no member, edge or session.
            if (
              isFrozen(finished, options.freezeAt) &&
              (await members.findSteamMember(verified.steamId64, true)) === null
            )
              return { kind: 'closed' as const };
            // Decision 7: no profile consumes the nonce only.
            if (gate.kind === 'no-profile')
              return { kind: 'no-profile' as const };
            if (
              gate.kind === 'limited' &&
              (await members.findSteamMember(verified.steamId64, true)) === null
            ) {
              // A limited new visitor waits as a session with no member, no
              // pending row and no stored capture (founder decision
              // 2026-12-29, P-027).
              const waiting = await createMemberSessionService(
                connection,
                options.settings,
                () => finished,
              ).create(verified.steamId64);
              return {
                kind: 'session' as const,
                ...waiting,
                created: false,
                member: null,
                location: gateLocations.limited,
              };
            }
            const created = await members.createSteamMember(
              verified.steamId64,
              contents.capture,
              finished,
              gate.kind === 'open' ? gate.profile : undefined,
            );
            const member = await members.findSteamMember(
              verified.steamId64,
              true,
            );
            if (member === null)
              throw new Error('Steam member could not be read.');
            if (member.status === 'erasure_pending') return null;
            // First touch: only the sign-in that created the member writes
            // its edge, and only while referral is on (E4-05).
            const referral = contents.referral;
            if (referral !== undefined) {
              if (!created) {
                process.stderr.write(
                  JSON.stringify({
                    event: 'referral_ignored',
                    reason: 'existing_member',
                  }) + '\n',
                );
              } else if (await options.flags.isEnabled('referral.enabled')) {
                await attributeReferral(
                  connection,
                  member.id,
                  referral,
                  finished,
                );
              }
            }
            const linked =
              contents.partnerSignupLinkId !== undefined &&
              (await linkPartnerToSteam(
                connection,
                contents.partnerSignupLinkId,
                member,
                clock,
              ));
            const session = await createMemberSessionService(
              connection,
              options.settings,
              () => finished,
            ).create(verified.steamId64);
            return {
              kind: 'session' as const,
              ...session,
              created,
              member,
              location: linked
                ? dashboardPath
                : member.status === 'signed_in' || member.status === 'pending'
                  ? '/'
                  : '/me',
            };
          },
        );
        if (session === null) return failed();
        if (session.kind === 'no-profile' || session.kind === 'closed') {
          // Decision 7: no session either; the pre-authentication cookie goes.
          clearSessionCookie(input.cookies);
          return session.kind === 'closed'
            ? gateLocations.closed
            : gateLocations.noProfile;
        }
        setSessionCookie(input.cookies, session.token, session.maxAgeSeconds);
        if (profile !== undefined && session.member !== null)
          afterSignIn(profile, session.member, session.created, finished);
        // E9-01: once per member session issued, after the transaction.
        void analytics
          .track('steam_signin_completed', { new_member: session.created })
          .catch(() => {});
        return session.location;
      } catch {
        return unavailable();
      }
    },
  };
}

let signIn: ReturnType<typeof createSteamSignIn> | undefined;

export function getSteamSignIn() {
  if (signIn === undefined) {
    const config = getConfig();
    const settings = getCampaignSettings();
    const origin =
      config.nodeEnvironment === 'production'
        ? `https://${settings.site.canonicalHost}`
        : config.emailBaseUrl;
    const alerts: AlertTransport = {
      async send(alert) {
        await createAlertWebhookTransport(getP1AlertConfiguration()).send(
          alert,
        );
      },
    };
    signIn = createSteamSignIn({
      database: getSessionDatabase(),
      flags: getFlagService(),
      provider: createSteamOpenIdProvider(origin),
      referralSecret: config.referralSigningSecret,
      ipPrefixPepper: config.ipPrefixPepper,
      settings: settings.session,
      alerts,
      profile: {
        provider: getSteamProfileProvider(alerts),
        refreshHours: settings.steam.profileRefreshHours,
      },
    });
  }
  return signIn;
}

let profileProvider: SteamProfileProvider | undefined;

/** The process's one provider, so the missing-key P2 is sent once. */
export function getSteamProfileProvider(
  alerts?: AlertTransport,
): SteamProfileProvider {
  profileProvider ??= createSteamProfileProvider({
    key: getConfig().steamWebApiKey,
    alerts: alerts ?? {
      async send(alert) {
        await createAlertWebhookTransport(getP1AlertConfiguration()).send(
          alert,
        );
      },
    },
  });
  return profileProvider;
}

export function steamRedirect(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
