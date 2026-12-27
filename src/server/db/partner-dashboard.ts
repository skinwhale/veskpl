import {
  confirmedReferralCredit,
  isVerifiedMember,
} from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

interface DashboardOwner {
  readonly id: string;
  readonly subscriber_id: string;
}

export interface LeaderboardNameSettings {
  readonly display_name: string | null;
  readonly display_name_disclosure_version: number | null;
  readonly show_on_leaderboard: boolean;
}

export interface PartnerSettings {
  readonly displayName: string | null;
  readonly showOnLeaderboard: boolean;
  readonly nonessentialEmailEnabled: boolean;
  readonly displayNameDisclosureVersion: number | null;
}

export interface PartnerDashboardRow
  extends DashboardOwner, LeaderboardNameSettings {
  readonly status: 'active' | 'paused';
  readonly code: string;
  readonly partner_type: 'creator' | 'community' | 'vendor';
  readonly contract_signed_at: string;
  readonly contract_version: string;
  readonly nonessential_email_enabled: boolean;
  readonly active_code: boolean;
  readonly confirmed: number;
  readonly pending: number;
  readonly voided: number;
  readonly weeks: readonly { week: string; count: number }[];
}

const eligible = `p.status IN ('active', 'paused')
  AND p.personal_data_purged_at IS NULL
  AND s.status NOT IN ('erasure_pending', 'erased')`;

const linkedPartner = `FROM partner p
    JOIN subscriber s ON s.steam_id64 = p.steam_id64`;

export function createPartnerDashboardRepository(database: DatabaseConnection) {
  return {
    read(steamId64: string) {
      return database.readOne<PartnerDashboardRow>({
        text: `
          WITH owner AS (
            SELECT p.id, s.id AS subscriber_id, p.status, p.partner_type, c.code,
              p.contract_signed_at::text, p.contract_version,
              p.display_name, p.display_name_disclosure_version,
              p.show_on_leaderboard, p.nonessential_email_enabled,
              (c.active AND ${isVerifiedMember('s')}) AS active_code
            ${linkedPartner}
            JOIN referral_code c ON c.owner_kind = 'partner' AND c.owner_id = p.id
            WHERE ${eligible} AND p.steam_id64 = $1
          ), owned AS (
            SELECT e.state, e.voided_at, e.created_at, e.referred_id, e.referred_verified_on_detachment
            FROM referral_edge e JOIN owner o ON o.subscriber_id = e.referrer_id
          ), confirmed AS (
            SELECT e.created_at, e.referred_id FROM owned e
            LEFT JOIN subscriber friend ON friend.id = e.referred_id
            WHERE ${confirmedReferralCredit('e', 'friend')}
          ), weeks AS (
            SELECT date_trunc('week', created_at AT TIME ZONE 'UTC')::date::text AS week,
              count(*)::int AS count
            FROM confirmed GROUP BY week
          )
          SELECT o.*, (SELECT count(*)::int FROM confirmed) AS confirmed,
            (SELECT count(*)::int FROM owned e JOIN subscriber f ON f.id = e.referred_id
              WHERE e.state = 'attributed' AND e.voided_at IS NULL AND f.status = 'pending') AS pending,
            (SELECT count(*)::int FROM owned WHERE voided_at IS NOT NULL) AS voided,
            COALESCE((SELECT jsonb_agg(weeks ORDER BY week DESC) FROM weeks), '[]') AS weeks
          FROM owner o
        `,
        values: [steamId64],
      });
    },

    lockOwnedSettings(partnerId: string, steamId64: string) {
      return database.readOne<LeaderboardNameSettings & { id: string }>({
        text: `SELECT p.id, p.display_name, p.display_name_disclosure_version, p.show_on_leaderboard
          ${linkedPartner}
          WHERE p.id = $1 AND p.steam_id64 = $2 AND ${eligible}
          FOR UPDATE OF p`,
        values: [partnerId, steamId64],
      });
    },

    saveSettings(partnerId: string, settings: PartnerSettings) {
      return database.execute({
        text: `UPDATE partner SET display_name = $2, show_on_leaderboard = $3,
          nonessential_email_enabled = $4, display_name_disclosure_version = $5
          WHERE id = $1`,
        values: [
          partnerId,
          settings.displayName,
          settings.showOnLeaderboard,
          settings.nonessentialEmailEnabled,
          settings.displayNameDisclosureVersion,
        ],
      });
    },
  };
}
