import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { z } from 'zod';

import { PrelaunchAttributionLine, PrelaunchPartnerLine } from './contract.ts';
import {
  PrelaunchMemberLine,
  PrelaunchPartnerStatusLine,
  PrelaunchReferralLine,
} from './site-lines.ts';

// Checks an export directory against the main platform's import contract
// (docs/data/export-contract.md, ADR-012). Like the main import (main spec
// §2.1 rule 1), every line is checked and every invalid line is reported by
// its 1-based number. Files are read as a stream, one line at a time, so the
// memory used does not grow with the export. By default only the two contract
// files are checked; the pre-launch export (E6-02) checks its own three files
// as well, each against its documented schema.

interface ExportFileSchema {
  readonly name: string;
  readonly schema: z.ZodType;
}

export const contractFiles = [
  { name: 'partners.jsonl', schema: PrelaunchPartnerLine },
  { name: 'attributions.jsonl', schema: PrelaunchAttributionLine },
] as const;

/** The site's own lines (docs/data/export-contract.md, E6-02). */
export const siteFiles = [
  { name: 'members.jsonl', schema: PrelaunchMemberLine },
  { name: 'partner-statuses.jsonl', schema: PrelaunchPartnerStatusLine },
  { name: 'referrals.jsonl', schema: PrelaunchReferralLine },
] as const;

/** Every file the pre-launch export writes, in the order it writes them. */
export const prelaunchExportFiles = [
  ...contractFiles,
  ...siteFiles,
] as const satisfies readonly ExportFileSchema[];

export interface ExportLineError {
  readonly file: string;
  /** 1-based line number; `null` for a problem with the file as a whole. */
  readonly line: number | null;
  readonly message: string;
}

export interface ExportFileReport {
  readonly file: string;
  readonly lines: number;
  readonly errors: readonly ExportLineError[];
}

export interface ExportValidationReport {
  readonly valid: boolean;
  /** `invalid_input` from the closed code set when any line fails. */
  readonly code: 'invalid_input' | null;
  readonly files: readonly ExportFileReport[];
}

const newline = 0x0a;
const carriageReturn = 0x0d;
const byteOrderMark = Buffer.from([0xef, 0xbb, 0xbf]);

// Messages name the field and the rule, never the value: an export line holds
// SteamID64s and names, and a JSON parser's own message quotes the input.
function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.map(String).join('.');
      return path === '' ? issue.message : `${path}: ${issue.message}`;
    })
    .join('; ');
}

function checkLine(
  bytes: Buffer,
  schema: z.ZodType,
  isFirst: boolean,
): string | null {
  if (isFirst && bytes.subarray(0, 3).equals(byteOrderMark)) {
    return 'starts with a byte order mark; files are UTF-8 without one';
  }
  if (bytes.length > 0 && bytes[bytes.length - 1] === carriageReturn) {
    return 'ends with \\r\\n; lines end with \\n';
  }
  if (bytes.length === 0) return 'blank line';
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return 'not valid UTF-8';
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return 'not valid JSON';
  }
  const result = schema.safeParse(value);
  return result.success ? null : describeIssues(result.error.issues);
}

/** Validates one JSON Lines file against one line schema. */
export async function validateJsonLinesFile(
  path: string,
  file: string,
  schema: z.ZodType,
): Promise<ExportFileReport> {
  try {
    const info = await stat(path);
    if (!info.isFile()) {
      return {
        file,
        lines: 0,
        errors: [{ file, line: null, message: 'not a file' }],
      };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return {
      file,
      lines: 0,
      errors: [{ file, line: null, message: 'missing' }],
    };
  }

  const errors: ExportLineError[] = [];
  let line = 0;
  let pending: Buffer[] = [];
  const finish = (bytes: Buffer) => {
    line += 1;
    const message = checkLine(bytes, schema, line === 1);
    if (message !== null) errors.push({ file, line, message });
  };

  for await (const chunk of createReadStream(path)) {
    const buffer = chunk as Buffer;
    let start = 0;
    for (
      let index = buffer.indexOf(newline);
      index !== -1;
      index = buffer.indexOf(newline, start)
    ) {
      pending.push(buffer.subarray(start, index));
      finish(Buffer.concat(pending));
      pending = [];
      start = index + 1;
    }
    if (start < buffer.length) pending.push(buffer.subarray(start));
  }
  if (pending.length > 0) {
    // The last line has no line end; it is still checked on its own merits.
    finish(Buffer.concat(pending));
    errors.push({ file, line, message: 'does not end with \\n' });
  }
  return { file, lines: line, errors };
}

/**
 * Validates `partners.jsonl` and `attributions.jsonl` in `directory`, or every
 * file `files` names.
 */
export async function validateExportDirectory(
  directory: string,
  files: readonly ExportFileSchema[] = contractFiles,
): Promise<ExportValidationReport> {
  const reports: ExportFileReport[] = [];
  for (const { name, schema } of files) {
    reports.push(
      await validateJsonLinesFile(join(directory, name), name, schema),
    );
  }
  const valid = reports.every((report) => report.errors.length === 0);
  return { valid, code: valid ? null : 'invalid_input', files: reports };
}

/** One line per problem, `<code> <file>:<line>: <message>`. */
export function formatExportReport(report: ExportValidationReport): string[] {
  const output: string[] = [];
  for (const file of report.files) {
    for (const error of file.errors) {
      const where =
        error.line === null ? error.file : `${error.file}:${error.line}`;
      output.push(`invalid_input ${where}: ${error.message}`);
    }
  }
  return output;
}
