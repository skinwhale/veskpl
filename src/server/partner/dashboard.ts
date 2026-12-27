import { randomUUID, timingSafeEqual } from 'node:crypto';

import { redactAuditDetail } from '../audit/redact-detail.ts';
import {
  createPartnerDashboardRepository,
  type LeaderboardNameSettings,
  type PartnerSettings,
} from '../db/partner-dashboard.ts';
import type { DatabasePool } from '../db/pool.ts';
import { createRateLimitBucketRepository } from '../db/rate-limit-bucket.ts';
import { withTransaction } from '../db/transaction.ts';
import { verifySessionCsrf } from '../session/index.ts';
import { deriveEmailToken } from '../verification/token-derivation.ts';

import {
  displayNameDisclosureVersion,
  partnerApplicationIpWindowMs,
  partnerConfirmationIpLimit,
} from './config.ts';
import { readPartnerLeaderboard } from './leaderboard.ts';

export const displayNameMaxLength = 200;

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const digest = '[A-Za-z0-9_-]{43}';
const settingsShape = new RegExp(
  `^(${uuid})[.](${uuid})[.](${digest})[.](${digest})$`,
  'u',
);

function signaturesMatch(expected: string, supplied: string) {
  return timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
}

function nameSettingsTag(
  nonce: string,
  settings: LeaderboardNameSettings,
  secret: string,
) {
  const nameSettings = JSON.stringify([
    settings.display_name,
    settings.display_name_disclosure_version,
    settings.show_on_leaderboard,
  ]);
  return deriveEmailToken(
    `partner_dashboard_name_settings:${nonce}:${nameSettings}`,
    secret,
  );
}

function signSettings(
  partnerId: string,
  settings: LeaderboardNameSettings,
  secret: string,
) {
  const nonce = randomUUID();
  const tag = nameSettingsTag(nonce, settings, secret);
  const claims = `${partnerId}.${nonce}.${tag}`;
  return `${claims}.${deriveEmailToken(`partner_dashboard_settings:${claims}`, secret)}`;
}

function verifySettings(token: string, secret: string) {
  const match = settingsShape.exec(token);
  if (match === null) return null;
  const [, partnerId, nonce, tag, signature] = match as RegExpExecArray &
    [string, string, string, string, string];
  const expected = deriveEmailToken(
    `partner_dashboard_settings:${partnerId}.${nonce}.${tag}`,
    secret,
  );
  return signaturesMatch(expected, signature)
    ? { partnerId, nonce, tag }
    : null;
}

export function readPartnerSettings(form: FormData) {
  const names = form.getAll('display_name');
  const raw = names[0];
  const show = form.getAll('show_on_leaderboard');
  const confirm = form.getAll('confirm_leaderboard_name');
  const nonessential = form.getAll('nonessential_email_enabled');
  if (
    names.length !== 1 ||
    typeof raw !== 'string' ||
    show.length > 1 ||
    (show.length === 1 && show[0] !== 'yes') ||
    confirm.length > 1 ||
    (confirm.length === 1 && confirm[0] !== 'yes') ||
    nonessential.length > 1 ||
    (nonessential.length === 1 && nonessential[0] !== 'yes')
  ) {
    return null;
  }
  const name = raw.trim();
  if (
    name.length > displayNameMaxLength ||
    /[\p{Cc}\p{Bidi_Control}]/u.test(name) ||
    redactAuditDetail({ value: name }).value !== name
  ) {
    return null;
  }
  return {
    displayName: name || null,
    showOnLeaderboard: name !== '' && show.length === 1,
    confirmLeaderboardName: confirm.length === 1,
    nonessentialEmailEnabled: nonessential.length === 1,
  };
}

function needsLeaderboardNameConfirmation(settings: LeaderboardNameSettings) {
  return (
    settings.display_name !== null &&
    settings.display_name_disclosure_version !== displayNameDisclosureVersion
  );
}

function qualifyName(
  {
    confirmLeaderboardName,
    ...settings
  }: NonNullable<ReturnType<typeof readPartnerSettings>>,
  stored: LeaderboardNameSettings,
): PartnerSettings {
  if (
    settings.displayName === stored.display_name &&
    needsLeaderboardNameConfirmation(stored) &&
    !confirmLeaderboardName
  ) {
    return {
      ...settings,
      showOnLeaderboard: stored.show_on_leaderboard,
      displayNameDisclosureVersion: stored.display_name_disclosure_version,
    };
  }
  return {
    ...settings,
    displayNameDisclosureVersion:
      settings.displayName === null ? null : displayNameDisclosureVersion,
  };
}

export type DashboardSettingsOutcome =
  | { readonly kind: 'invalid' | 'rate_limited' | 'paused' | 'unavailable' }
  | { readonly kind: 'invalid_input' | 'saved' };

interface DashboardSession {
  readonly steamId64: string;
  readonly csrf: string;
}

interface DashboardDependencies {
  readonly clock?: () => Date;
  readonly isEnabled: () => Promise<boolean>;
  readonly tokenSecret: string;
}

class Rollback extends Error {
  readonly kind: 'rate_limited' | 'paused';

  constructor(kind: 'rate_limited' | 'paused') {
    super(kind);
    this.kind = kind;
  }
}

export function createPartnerDashboardService(
  database: DatabasePool,
  dependencies: DashboardDependencies,
) {
  const { isEnabled, tokenSecret } = dependencies;
  const clock = dependencies.clock ?? (() => new Date());

  return {
    async read(session: DashboardSession | null) {
      if (!(await isEnabled())) return { kind: 'paused' } as const;
      if (session === null) return { kind: 'signed_out' } as const;
      const row = await createPartnerDashboardRepository(database).read(
        session.steamId64,
      );
      if (row === null) return { kind: 'invalid' } as const;
      const needsNameConfirmation = needsLeaderboardNameConfirmation(row);
      return {
        kind: 'authenticated',
        row,
        settingsToken: signSettings(row.id, row, tokenSecret),
        needsNameConfirmation,
        leaderboard: await readPartnerLeaderboard(database, row.id),
      } as const;
    },

    async save(
      session: DashboardSession | null,
      form: FormData,
      hashedPrefix: string | null,
    ): Promise<DashboardSettingsOutcome> {
      const secret = tokenSecret;
      const token = form.get('settings_token');
      const claims =
        typeof token === 'string' && form.getAll('settings_token').length === 1
          ? verifySettings(token, secret)
          : null;

      try {
        return await withTransaction(database, async (connection) => {
          const repository = createPartnerDashboardRepository(connection);
          const now = clock();
          if (
            hashedPrefix === null ||
            (await createRateLimitBucketRepository(connection).consume(
              `partner-dashboard:settings:ip:${hashedPrefix}`,
              now,
              new Date(now.getTime() - partnerApplicationIpWindowMs),
            )) > partnerConfirmationIpLimit
          ) {
            throw new Rollback('rate_limited');
          }
          if (!(await isEnabled())) throw new Rollback('paused');
          if (
            session === null ||
            claims === null ||
            form.getAll('csrf').length !== 1 ||
            !verifySessionCsrf(session.csrf, form.get('csrf'))
          )
            return { kind: 'invalid' };
          const link = await repository.lockOwnedSettings(
            claims.partnerId,
            session.steamId64,
          );
          if (link === null) return { kind: 'invalid' };

          if (
            !signaturesMatch(
              nameSettingsTag(claims.nonce, link, secret),
              claims.tag,
            )
          ) {
            return { kind: 'invalid' };
          }
          const settings = readPartnerSettings(form);
          if (settings === null) return { kind: 'invalid_input' };
          const next = qualifyName(settings, link);
          if ((await repository.saveSettings(link.id, next)) !== 1) {
            throw new Error('The partner settings could not be updated.');
          }
          return { kind: 'saved' };
        });
      } catch (error) {
        if (error instanceof Rollback) return { kind: error.kind };
        return { kind: 'unavailable' };
      }
    },
  };
}
