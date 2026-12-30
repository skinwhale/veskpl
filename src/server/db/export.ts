import {
  confirmedReferralCredit,
  isVerifiedMember,
} from './verified-member.ts';
import type { DatabaseClient, DatabasePool } from './pool.ts';

// E6-02: the reads behind the pre-launch export (docs/data/export-contract.md).
// Every read runs in one REPEATABLE READ, READ ONLY transaction, so the five
// files describe one moment and two runs on the same data are identical. Each
// file is read in keyset pages capped at `exportBatchSize`, in byte order of
// its sort key (`COLLATE "C"`), never all at once.

export const exportBatchSize = 1000;

// The partner statuses handed to the marketplace as
// `partners.jsonl` lines (a working commission code). Every other status is
// exported only on the partner-status line, and its partner edges only on
// the referral line (founder decision 2026-12-29, P-040).
export const exportedPartnerStatuses = ['active', 'paused'] as const;

// The partner statuses whose partner-status line carries the contact method
// and value (founder, 2026-12-29): signed partners only.
export const contactPartnerStatuses = ['active', 'paused'] as const;

// The member statuses left off the member line. Every other member with a
// SteamID64 is exported, with its status (founder decision 2026-12-29, P-041).
export const unexportedMemberStatuses = [
  'unsubscribed',
  'erasure_pending',
  'erased',
] as const;

/** A `timestamptz` as an ISO 8601 UTC string, to the microsecond. */
function iso(expression: string): string {
  return `to_char(${expression} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

// A partner's approval time: the status-change time its `partner.approved`
// audit record wrote (the same record `partner-attribution.ts` reads). A
// partner without one has no approval time and no `partners.jsonl` line.
function approvalTime(partner: string): string {
  return `(SELECT min((approval.detail #>> '{after,status_changed_at}')::timestamptz)
    FROM audit_log approval
    WHERE approval.subject_type = 'partner' AND approval.action = 'partner.approved'
      AND approval.subject_id = ${partner}.id::text)`;
}

// The rows behind `partners.jsonl` and `attributions.jsonl`, shared by both
// files' queries so the two always agree (plan E6-02 items 1 to 6). $1 is
// `exportedPartnerStatuses`.
const contractRows = `
  -- A partner line: an exported status, not purged, with a kind, a code, an
  -- approval time and a name (founder decision 2026-12-29, P-039: its own
  -- display name, else its linked member's Steam name; exportDisplayName
  -- applies the same rule to the values and refuses a row this predicate let
  -- through without one).
  partner_line AS (
    SELECT p.id, p.partner_type, code.code, approval.approved_at, p.steam_id64,
      p.display_name AS own_name, linked.steam_persona AS steam_name
    FROM partner p
    JOIN referral_code code ON code.owner_kind = 'partner' AND code.owner_id = p.id
    CROSS JOIN LATERAL (SELECT ${approvalTime('p')} AS approved_at) approval
    LEFT JOIN subscriber linked ON linked.steam_id64 = p.steam_id64
    WHERE p.status = ANY ($1::text[]) AND p.personal_data_purged_at IS NULL
      AND p.partner_type IS NOT NULL AND approval.approved_at IS NOT NULL
      AND COALESCE(p.display_name, linked.steam_persona) IS NOT NULL
  ),
  -- An edge that earns credit on the site today and whose friend still has a
  -- SteamID64 (founder decision 2026-12-29, P-038). Together with the attribution rows below
  -- (a referrer with a partners.jsonl line), this is the one selection of
  -- attributions; every other edge is only on the referral line.
  credited_edge AS (
    SELECT e.partner_id, e.referrer_id, e.created_at,
      friend.steam_id64 AS referred_steam_id64
    FROM referral_edge e
    JOIN subscriber friend ON friend.id = e.referred_id
    WHERE e.referred_id IS NOT NULL AND ${confirmedReferralCredit('e', 'friend')}
  ),
  -- A user line: a still-verified member with a code and a Steam name who is
  -- the referrer, on an edge with no partner, of a credited edge.
  user_line AS (
    SELECT s.id, s.referral_code, s.verified_at, s.steam_id64, s.steam_persona
    FROM subscriber s
    WHERE ${isVerifiedMember('s')} AND s.referral_code IS NOT NULL
      AND s.steam_persona IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM credited_edge ce
        WHERE ce.partner_id IS NULL AND ce.referrer_id = s.id
      )
  ),
  -- The attribution lines (P-038), each naming a partners.jsonl
  -- line: the edge's partner, or its member referrer's user line.
  attribution AS (
    SELECT ce.referred_steam_id64, ce.created_at,
      COALESCE(ce.partner_id, ce.referrer_id)::text AS external_id
    FROM credited_edge ce
    WHERE (ce.partner_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM partner_line pl WHERE pl.id = ce.partner_id))
      OR (ce.partner_id IS NULL
        AND EXISTS (SELECT 1 FROM user_line ul WHERE ul.id = ce.referrer_id))
  )
`;

export interface ExportPartnerRow {
  readonly external_id: string;
  readonly kind: string;
  readonly referral_code: string;
  readonly approved_at: string;
  readonly steam_id64: string | null;
  readonly own_name: string | null;
  readonly steam_name: string | null;
}

export interface ExportAttributionRow {
  readonly referred_steam_id64: string;
  readonly external_id: string;
  readonly attributed_at: string;
}

export interface ExportMemberRow {
  readonly member_id: string;
  readonly steam_id64: string;
  readonly steam_name: string | null;
  readonly status: string;
  readonly first_sign_in_at: string | null;
  readonly email: string | null;
  readonly email_verified_at: string | null;
  readonly marketing_consent_at: string | null;
  readonly marketing_consent_version: string | null;
}

export interface ExportPartnerStatusRow {
  readonly external_id: string;
  readonly status: string;
  readonly status_changed_at: string;
  readonly submitted_at: string;
  readonly applied_at: string | null;
  readonly kind: string | null;
  readonly referral_code: string | null;
  readonly approved_at: string | null;
  readonly steam_id64: string | null;
  readonly display_name: string | null;
  readonly contact_method: string | null;
  readonly contact_value: string | null;
  readonly purged: boolean;
}

export interface ExportReferralRow {
  readonly referred_steam_id64: string;
  readonly referrer_id: string | null;
  readonly partner_id: string | null;
  readonly state: string;
  readonly rejected_reason: string | null;
  readonly attributed_at: string;
  readonly confirmed_at: string | null;
  readonly voided: boolean;
  readonly voided_at: string | null;
}

/** One page: the rows after `after` (a sort key), at most `limit` of them. */
export type ExportPage<Row> = (
  after: string | null,
  limit: number,
) => Promise<readonly Row[]>;

/** What the final export checks about the freeze (E6-03). */
export interface ExportFreezeFacts {
  /** The stored switches among the keys asked for; a missing one is absent. */
  readonly flags: readonly {
    readonly key: string;
    readonly enabled: boolean;
  }[];
  /** Steam members made, or members confirmed, at or after the freeze. */
  readonly lateMembers: number;
  /** Referral edges made at or after the freeze. */
  readonly lateReferrals: number;
}

export interface ExportSnapshot {
  /** Read in the export's own snapshot, so it describes the exported data. */
  freezeFacts(
    freezeAt: Date,
    flagKeys: readonly string[],
  ): Promise<ExportFreezeFacts>;
  readonly partners: ExportPage<ExportPartnerRow>;
  readonly attributions: ExportPage<ExportAttributionRow>;
  readonly members: ExportPage<ExportMemberRow>;
  readonly partnerStatuses: ExportPage<ExportPartnerStatusRow>;
  readonly referrals: ExportPage<ExportReferralRow>;
  close(): Promise<void>;
}

function partnersPage(
  connection: DatabaseClient,
): ExportPage<ExportPartnerRow> {
  return (after, limit) =>
    connection.list<ExportPartnerRow>(
      {
        text: `WITH ${contractRows}
          SELECT line.external_id, line.kind, line.referral_code,
            ${iso('line.approved_at')} AS approved_at, line.steam_id64,
            line.own_name, line.steam_name
          FROM (
            SELECT pl.id::text AS external_id, pl.partner_type AS kind,
              pl.code AS referral_code, pl.approved_at, pl.steam_id64,
              pl.own_name, pl.steam_name
            FROM partner_line pl
            UNION ALL
            -- A member linked to an exported partner leaves out its SteamID64,
            -- so no SteamID64 appears twice in partners.jsonl (item 3).
            SELECT ul.id::text, 'user', ul.referral_code, ul.verified_at,
              CASE WHEN EXISTS (
                SELECT 1 FROM partner_line pl WHERE pl.steam_id64 = ul.steam_id64
              ) THEN NULL ELSE ul.steam_id64 END,
              NULL, ul.steam_persona
            FROM user_line ul
          ) line
          WHERE $2::text IS NULL OR line.external_id COLLATE "C" > $2::text
          ORDER BY line.external_id COLLATE "C"`,
        values: [exportedPartnerStatuses, after],
      },
      limit,
    );
}

function attributionsPage(
  connection: DatabaseClient,
): ExportPage<ExportAttributionRow> {
  return (after, limit) =>
    connection.list<ExportAttributionRow>(
      {
        text: `WITH ${contractRows}
          SELECT a.referred_steam_id64, a.external_id,
            ${iso('a.created_at')} AS attributed_at
          FROM attribution a
          WHERE $2::text IS NULL OR a.referred_steam_id64 COLLATE "C" > $2::text
          ORDER BY a.referred_steam_id64 COLLATE "C"`,
        values: [exportedPartnerStatuses, after],
      },
      limit,
    );
}

function membersPage(connection: DatabaseClient): ExportPage<ExportMemberRow> {
  return (after, limit) =>
    connection.list<ExportMemberRow>(
      {
        text: `SELECT s.id::text AS member_id, s.steam_id64,
            s.steam_persona AS steam_name, s.status,
            ${iso('s.created_at')} AS first_sign_in_at,
            CASE WHEN s.verified_at IS NOT NULL THEN s.email END AS email,
            ${iso('s.verified_at')} AS email_verified_at,
            -- The news consent in force: withdrawal clears both columns.
            ${iso('s.marketing_consent_at')} AS marketing_consent_at,
            s.marketing_consent_version
          FROM subscriber s
          WHERE s.steam_id64 IS NOT NULL AND s.status <> ALL ($1::text[])
            AND ($2::text IS NULL OR s.steam_id64 COLLATE "C" > $2::text)
          ORDER BY s.steam_id64 COLLATE "C"`,
        values: [unexportedMemberStatuses, after],
      },
      limit,
    );
}

// A signed partner's contact (founder, 2026-12-29): only for
// `contactPartnerStatuses`, never for a purged partner. $2 is that list.
function partnerStatusesPage(
  connection: DatabaseClient,
): ExportPage<ExportPartnerStatusRow> {
  return (after, limit) =>
    connection.list<ExportPartnerStatusRow>(
      {
        text: `SELECT p.id::text AS external_id, p.status,
            ${iso('p.status_changed_at')} AS status_changed_at,
            ${iso('p.submitted_at')} AS submitted_at,
            ${iso('p.applied_at')} AS applied_at,
            p.partner_type AS kind, code.code AS referral_code,
            ${iso(approvalTime('p'))} AS approved_at,
            p.steam_id64, p.display_name,
            CASE WHEN p.status = ANY ($2::text[]) AND p.personal_data_purged_at IS NULL
              THEN p.contact_method END AS contact_method,
            CASE WHEN p.status = ANY ($2::text[]) AND p.personal_data_purged_at IS NULL
              THEN p.contact_value END AS contact_value,
            p.personal_data_purged_at IS NOT NULL AS purged
          FROM partner p
          LEFT JOIN referral_code code
            ON code.owner_kind = 'partner' AND code.owner_id = p.id
          WHERE $1::text IS NULL OR p.id::text COLLATE "C" > $1::text
          ORDER BY p.id::text COLLATE "C"`,
        values: [after, contactPartnerStatuses],
      },
      limit,
    );
}

// Every edge whose friend still has a SteamID64. A detached edge, whichever
// end was erased, has no `referred_id` (erasure clears it) and is not
// exported, nor is an edge whose friend row is erased (items 10 and 11).
function referralsPage(
  connection: DatabaseClient,
): ExportPage<ExportReferralRow> {
  return (after, limit) =>
    connection.list<ExportReferralRow>(
      {
        text: `SELECT friend.steam_id64 AS referred_steam_id64,
            CASE WHEN referrer.status <> 'erased' THEN referrer.id::text END AS referrer_id,
            e.partner_id::text AS partner_id, e.state, e.rejected_reason,
            ${iso('e.created_at')} AS attributed_at,
            ${iso('e.confirmed_at')} AS confirmed_at,
            e.voided_at IS NOT NULL AS voided,
            ${iso('e.voided_at')} AS voided_at
          FROM referral_edge e
          JOIN subscriber friend ON friend.id = e.referred_id
          LEFT JOIN subscriber referrer ON referrer.id = e.referrer_id
          WHERE e.referred_id IS NOT NULL AND friend.status <> 'erased'
            AND friend.steam_id64 IS NOT NULL
            AND ($1::text IS NULL OR friend.steam_id64 COLLATE "C" > $1::text)
          ORDER BY friend.steam_id64 COLLATE "C"`,
        values: [after],
      },
      limit,
    );
}

/** Opens the snapshot every file of one export is read from. */
export async function openExportSnapshot(
  database: DatabasePool,
): Promise<ExportSnapshot> {
  const connection = await database.connect();
  let closed = false;

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    try {
      await connection.execute({ text: 'ROLLBACK' });
    } finally {
      connection.release();
    }
  }

  function capped<Row>(page: ExportPage<Row>): ExportPage<Row> {
    return async (after, limit) => {
      if (closed) throw new Error('The export snapshot is closed.');
      if (!Number.isInteger(limit) || limit < 1 || limit > exportBatchSize) {
        throw new RangeError('Export page limit is outside its batch cap.');
      }
      return page(after, limit);
    };
  }

  try {
    await connection.execute({
      text: 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',
    });
    return {
      async freezeFacts(freezeAt, flagKeys) {
        if (closed) throw new Error('The export snapshot is closed.');
        const flags = await connection.list<{ key: string; enabled: boolean }>(
          {
            text: `SELECT key, enabled FROM campaign_flag
              WHERE key = ANY ($1::text[]) ORDER BY key`,
            values: [flagKeys],
          },
          flagKeys.length,
        );
        const late = await connection.readOne<{
          members: number;
          referrals: number;
        }>({
          text: `SELECT
              (SELECT count(*)::int FROM subscriber
                WHERE (steam_id64 IS NOT NULL AND created_at >= $1)
                  OR verified_at >= $1) AS members,
              (SELECT count(*)::int FROM referral_edge
                WHERE created_at >= $1) AS referrals`,
          values: [freezeAt],
        });
        if (late === null) throw new Error('The freeze could not be read.');
        return {
          flags,
          lateMembers: late.members,
          lateReferrals: late.referrals,
        };
      },
      partners: capped(partnersPage(connection)),
      attributions: capped(attributionsPage(connection)),
      members: capped(membersPage(connection)),
      partnerStatuses: capped(partnerStatusesPage(connection)),
      referrals: capped(referralsPage(connection)),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
