import type { AdminExportRow } from '../db/admin-export.ts';

export const adminExportColumns = [
  'email',
  'email_normalised',
  'referral_code',
  'confirmed_referrals',
  'source',
  'marketing_consent_at',
  'marketing_consent_version',
  'marketing_consent_source',
  'steam_id64',
] as const;

function field(value: string | number | boolean | null): string {
  if (value === null) return '';
  const text = String(value);
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csvHeader(): string {
  return `${adminExportColumns.join(',')}\r\n`;
}

export function csvRow(row: AdminExportRow): string {
  return `${[
    row.email,
    row.email_normalised,
    row.referral_code,
    row.confirmed_referrals,
    row.source,
    row.marketing_consent_at?.toISOString() ?? null,
    row.marketing_consent_version,
    row.marketing_consent_source,
    row.steam_id64,
  ]
    .map(field)
    .join(',')}\r\n`;
}
