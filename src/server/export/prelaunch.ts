import type { z } from 'zod';

import {
  exportBatchSize,
  openExportSnapshot,
  type ExportAttributionRow,
  type ExportMemberRow,
  type ExportPage,
  type ExportPartnerRow,
  type ExportPartnerStatusRow,
  type ExportReferralRow,
  type ExportSnapshot,
} from '../db/export.ts';
import type { DatabasePool } from '../db/pool.ts';
import { PrelaunchAttributionLine, PrelaunchPartnerLine } from './contract.ts';
import { exportDisplayName } from './display-name.ts';
import {
  PrelaunchMemberLine,
  PrelaunchPartnerStatusLine,
  PrelaunchReferralLine,
} from './site-lines.ts';
import { prelaunchExportFiles } from './validate.ts';

// E6-02: the pre-launch export (docs/data/export-contract.md, ADR-012). It
// reads one database snapshot in capped pages and produces five JSON Lines
// files: the main contract's `partners.jsonl` and `attributions.jsonl`
// unchanged, and the site's own member, partner-status and referral lines.
// Every line is checked against its schema before it is written; a line that
// fails stops the export. Lines are sorted by byte order of their key and
// serialised with a fixed key order, so two runs on the same data produce the
// same bytes.

export type PrelaunchExportFile = (typeof prelaunchExportFiles)[number]['name'];

export type PrelaunchExportCounts = Record<PrelaunchExportFile, number>;

/** Receives the export in order: each file whole, in pages of lines. */
export type PrelaunchExportSink = (
  file: PrelaunchExportFile,
  chunk: string,
) => Promise<void>;

export class ExportLineInvalidError extends Error {
  public readonly code = 'invalid_input';

  public constructor(file: PrelaunchExportFile, line: number, rule: string) {
    // The rule names fields, never their values.
    super(`${file}:${line}: ${rule}`);
    this.name = 'ExportLineInvalidError';
  }
}

function present<Key extends string, Value>(
  key: Key,
  value: Value | null,
): Partial<Record<Key, Value>> {
  return value === null ? {} : ({ [key]: value } as Record<Key, Value>);
}

function partnerLine(row: ExportPartnerRow): unknown {
  const displayName = exportDisplayName(row.own_name, row.steam_name);
  if (displayName === null) {
    // The query selects only rows with a name (FOUNDER-INPUT P-039).
    throw new Error('An exported partner row has no display name.');
  }
  return {
    externalPartnerId: row.external_id,
    kind: row.kind,
    displayName,
    ...present('steamId64', row.steam_id64),
    referralCode: row.referral_code,
    approvedAt: row.approved_at,
  };
}

function attributionLine(row: ExportAttributionRow): unknown {
  return {
    referredSteamId64: row.referred_steam_id64,
    externalPartnerId: row.external_id,
    attributedAt: row.attributed_at,
  };
}

function memberLine(row: ExportMemberRow): unknown {
  const verified = row.email !== null && row.email_verified_at !== null;
  return {
    memberId: row.member_id,
    steamId64: row.steam_id64,
    ...present('steamName', row.steam_name),
    status: row.status,
    firstSignInAt: row.first_sign_in_at,
    ...(verified
      ? { email: row.email, emailVerifiedAt: row.email_verified_at }
      : {}),
    // Only while the consent is in force; without it the object is left out.
    ...(row.marketing_consent_at !== null &&
    row.marketing_consent_version !== null
      ? {
          marketingConsent: {
            givenAt: row.marketing_consent_at,
            version: row.marketing_consent_version,
          },
        }
      : {}),
  };
}

function partnerStatusLine(row: ExportPartnerStatusRow): unknown {
  const times = {
    externalPartnerId: row.external_id,
    status: row.status,
    statusChangedAt: row.status_changed_at,
    submittedAt: row.submitted_at,
    ...present('appliedAt', row.applied_at),
  };
  // A purged partner has only its id, status and times.
  if (row.purged) return times;
  return {
    ...times,
    ...present('kind', row.kind),
    ...present('referralCode', row.referral_code),
    ...present('approvedAt', row.approved_at),
    ...present('steamId64', row.steam_id64),
    ...present('displayName', row.display_name),
    // The query gives a contact only for a signed partner (active, paused).
    ...present('contactMethod', row.contact_method),
    ...present('contactValue', row.contact_value),
  };
}

function referralLine(row: ExportReferralRow): unknown {
  return {
    referredSteamId64: row.referred_steam_id64,
    ...present('referrerId', row.referrer_id),
    ...present('partnerId', row.partner_id),
    state: row.state,
    ...present('rejectedReason', row.rejected_reason),
    attributedAt: row.attributed_at,
    ...present('confirmedAt', row.confirmed_at),
    voided: row.voided,
    ...present('voidedAt', row.voided_at),
  };
}

interface FileSource {
  readonly file: PrelaunchExportFile;
  readonly schema: z.ZodType;
  /** The file's lines, page by page, in the order of its sort key. */
  pages(snapshot: ExportSnapshot, batchSize: number): AsyncGenerator<unknown[]>;
}

function source<Row>(
  file: PrelaunchExportFile,
  schema: z.ZodType,
  page: (snapshot: ExportSnapshot) => ExportPage<Row>,
  key: (row: Row) => string,
  line: (row: Row) => unknown,
): FileSource {
  return {
    file,
    schema,
    async *pages(snapshot, batchSize) {
      const read = page(snapshot);
      let after: string | null = null;
      for (;;) {
        const rows = await read(after, batchSize);
        const last = rows.at(-1);
        if (last === undefined) return;
        yield rows.map(line);
        if (rows.length < batchSize) return;
        after = key(last);
      }
    },
  };
}

// In the order of `prelaunchExportFiles`.
const sources: readonly FileSource[] = [
  source(
    'partners.jsonl',
    PrelaunchPartnerLine,
    (snapshot) => snapshot.partners,
    (row) => row.external_id,
    partnerLine,
  ),
  source(
    'attributions.jsonl',
    PrelaunchAttributionLine,
    (snapshot) => snapshot.attributions,
    (row) => row.referred_steam_id64,
    attributionLine,
  ),
  source(
    'members.jsonl',
    PrelaunchMemberLine,
    (snapshot) => snapshot.members,
    (row) => row.steam_id64,
    memberLine,
  ),
  source(
    'partner-statuses.jsonl',
    PrelaunchPartnerStatusLine,
    (snapshot) => snapshot.partnerStatuses,
    (row) => row.external_id,
    partnerStatusLine,
  ),
  source(
    'referrals.jsonl',
    PrelaunchReferralLine,
    (snapshot) => snapshot.referrals,
    (row) => row.referred_steam_id64,
    referralLine,
  ),
];

function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.map(String).join('.');
      return path === '' ? issue.message : `${path}: ${issue.message}`;
    })
    .join('; ');
}

/**
 * Runs the export over one snapshot, passing each file's lines to `write` in
 * pages of at most `batchSize`, and returns each file's line count.
 */
export async function runPrelaunchExport(
  database: DatabasePool,
  write: PrelaunchExportSink,
  options: {
    readonly batchSize?: number;
    /** Runs first, on the export's own snapshot; a throw stops the export. */
    readonly check?: (snapshot: ExportSnapshot) => Promise<void>;
  } = {},
): Promise<PrelaunchExportCounts> {
  const batchSize = options.batchSize ?? exportBatchSize;
  const snapshot = await openExportSnapshot(database);
  try {
    await options.check?.(snapshot);
    const counts = {} as PrelaunchExportCounts;
    for (const { file, schema, pages } of sources) {
      let count = 0;
      for await (const lines of pages(snapshot, batchSize)) {
        let chunk = '';
        for (const value of lines) {
          count += 1;
          const checked = schema.safeParse(value);
          if (!checked.success) {
            throw new ExportLineInvalidError(
              file,
              count,
              describeIssues(checked.error.issues),
            );
          }
          chunk += `${JSON.stringify(value)}\n`;
        }
        await write(file, chunk);
      }
      counts[file] = count;
    }
    return counts;
  } finally {
    await snapshot.close();
  }
}
