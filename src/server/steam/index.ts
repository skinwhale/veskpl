import type { AstroCookies } from 'astro';
import { z } from 'zod';

import {
  createAnalyticsService,
  type AnalyticsService,
} from '../analytics/service.ts';
import { getConfig, getP1AlertConfiguration } from '../config.ts';
import { createOpenIdNonceRepository } from '../db/openid-nonce.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { createSubscriberRepository } from '../db/subscriber.ts';
import { withTransaction } from '../db/transaction.ts';
import { getFlagService } from '../flags/app-service.ts';
import type { FlagService } from '../flags/types.ts';
import {
  carriedReferral,
  createReferralCaptureService,
  type CarriedReferral,
} from '../referral/capture.ts';
import { createReferralService } from '../referral/service.ts';
import { readSessionCookie, setSessionCookie } from '../session/cookie.ts';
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
import { createOpenIdState } from './state.ts';

const failures = {
  failed: '/?join=error-failed',
  unavailable: '/?join=error-unavailable',
  limited: '/?join=error-rate-limited',
  paused: '/?join=error-paused',
} as const;

const referralFormField = z.string();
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
  /** Funnel events (E9-01); absent, the cookieless collector service. */
  readonly analytics?: Pick<AnalyticsService, 'track'>;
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

  function unavailable(): string {
    process.stderr.write(
      JSON.stringify({ event: 'steam_sign_in_unavailable' }) + '\n',
    );
    return failures.unavailable;
  }

  return {
    async start(input: SteamRouteInput): Promise<string> {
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
        // With `referral.enabled` off, start carries no capture and no
        // typed code (E4-05).
        const referralOn =
          form !== null && (await options.flags.isEnabled('referral.enabled'));
        const field = referralFormField.safeParse(
          form?.get('referral_capture'),
        );
        const accepted = referralOn
          ? capture.verifyRef(field.data ?? null)
          : null;
        const referral = referralOn ? carriedReferral(form, accepted) : null;
        await sessions.end(readSessionCookie(input.cookies));
        const token = newSessionToken();
        const signed = state.issue(
          accepted,
          referral,
          hashSessionToken(token),
          clock(),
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
            const created = await members.createSteamMember(
              verified.steamId64,
              contents.capture,
              finished,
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
            const session = await createMemberSessionService(
              connection,
              options.settings,
              () => finished,
            ).create(verified.steamId64);
            return {
              ...session,
              created,
              location:
                member.status === 'signed_in' || member.status === 'pending'
                  ? '/'
                  : '/me',
            };
          },
        );
        if (session === null) return failed();
        setSessionCookie(input.cookies, session.token, session.maxAgeSeconds);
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
    signIn = createSteamSignIn({
      database: getSessionDatabase(),
      flags: getFlagService(),
      provider: createSteamOpenIdProvider(origin),
      referralSecret: config.referralSigningSecret,
      ipPrefixPepper: config.ipPrefixPepper,
      settings: settings.session,
      alerts: {
        async send(alert) {
          await createAlertWebhookTransport(getP1AlertConfiguration()).send(
            alert,
          );
        },
      },
    });
  }
  return signIn;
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
