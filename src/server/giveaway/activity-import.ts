import { createHash } from 'node:crypto';

import { z } from 'zod';

import { adminCopy } from '../../copy/admin.ts';
import { createAuditService } from '../audit/service.ts';
import { DatabaseUnavailableError } from '../db/errors.ts';
import { createGiveawayActivityRepository } from '../db/giveaway-activity.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { SteamId64Schema } from '../export/contract.ts';
import type { FlagService } from '../flags/types.ts';
import { getFreezeAt } from '../settings/index.ts';

import type { DrawCheck } from './social-entry.ts';

/**
 * The activity-check import and the winner view (E8-03, OQ-18, PL-OQ-05,
 * D-263). The main platform supplies a CSV per SteamID64 with the first trade
 * date and the number of completed trades. Once entries have closed and
 * before the activity check or a draw snapshot, a person imports it, and it
 * lists every referral entry whose referred friend is not in the file or has
 * no completed trade. A person then keeps or excludes each one through E4-09's
 * record; the import itself excludes nothing and keeps nothing from the file
 * but the list. The winner view shows a drawn winner's X link and Discord
 * membership, and a person records whether the X post passed.
 */

// D-263 item 5: operational limits, not settings.
export const activityFileMaxBytes = 8 * 1_024 * 1_024;
export const activityFileMaxRows = 100_000;
export const activityListWriteBatch = 1_000;
export const activityListPageSize = 500;

export const activityFileHeader = 'steam_id64,first_trade_at,completed_trades';

const byteOrderMark = [0xef, 0xbb, 0xbf] as const;
const lineFeed = 0x0a;

const activityRow = z
  .object({
    steam_id64: SteamId64Schema,
    first_trade_at: z.union([z.literal(''), z.iso.datetime()]),
    completed_trades: z.string().regex(/^[0-9]+$/u),
  })
  .strict()
  .refine(
    (row) =>
      (row.first_trade_at === '') === !/[1-9]/u.test(row.completed_trades),
  );

export type ActivityFileResult =
  | {
      readonly ok: true;
      readonly rowCount: number;
      /** The SteamID64s with at least one completed trade. */
      readonly active: ReadonlySet<string>;
    }
  | {
      readonly ok: false;
      /** The failing line, counted from the header as 1; `null`: too large. */
      readonly line: number | null;
    };

/** Splits the bytes at each LF; a final newline ends the last line. */
function lines(bytes: Uint8Array): Uint8Array[] {
  const result: Uint8Array[] = [];
  let start = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] === lineFeed) {
      result.push(bytes.subarray(start, index));
      start = index + 1;
    }
  }
  if (start < bytes.length || result.length === 0)
    result.push(bytes.subarray(start));
  return result;
}

/**
 * Parses the activity file strictly (D-263 item 6). Any break refuses the
 * whole file and names its line: UTF-8 with an optional BOM, LF or CRLF, an
 * optional final newline and no other blank line, the exact header, three
 * unquoted fields a row, a SteamID64 at most once, a non-negative decimal
 * trade count, and a UTC first trade time present exactly when the count is
 * not zero. Nothing from the file appears in the result but the line.
 */
export function parseActivityFile(input: Uint8Array): ActivityFileResult {
  if (input.length > activityFileMaxBytes) return { ok: false, line: null };
  const bytes = byteOrderMark.every((byte, index) => input[index] === byte)
    ? input.subarray(byteOrderMark.length)
    : input;
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const all = lines(bytes);
  if (all.length - 1 > activityFileMaxRows)
    return { ok: false, line: activityFileMaxRows + 2 };
  const seen = new Set<string>();
  const active = new Set<string>();
  for (const [index, raw] of all.entries()) {
    const line = index + 1;
    let text: string;
    try {
      text = decoder.decode(raw);
    } catch {
      return { ok: false, line };
    }
    if (text.endsWith('\r')) text = text.slice(0, -1);
    if (line === 1) {
      if (text !== activityFileHeader) return { ok: false, line };
      continue;
    }
    const fields = text.split(',');
    if (text.includes('"') || fields.length !== 3) return { ok: false, line };
    const row = activityRow.safeParse({
      steam_id64: fields[0],
      first_trade_at: fields[1],
      completed_trades: fields[2],
    });
    if (!row.success || seen.has(row.data.steam_id64))
      return { ok: false, line };
    seen.add(row.data.steam_id64);
    if (row.data.first_trade_at !== '') active.add(row.data.steam_id64);
  }
  return { ok: true, rowCount: all.length - 1, active };
}

export type ActivityImportOutcome =
  | {
      readonly kind: 'imported';
      readonly rows: number;
      readonly listed: number;
      readonly unchanged: boolean;
    }
  | { readonly kind: 'disabled' }
  | { readonly kind: 'refused'; readonly line: number | null }
  | { readonly kind: 'too_early' }
  | { readonly kind: 'closed' };

export interface ActivityListPage {
  readonly importedAt: Date | null;
  readonly entries: readonly {
    readonly entry_id: string;
    readonly referred_steam_id64: string | null;
    readonly decision: 'kept' | 'excluded' | null;
  }[];
  readonly nextCursor: string | null;
}

export interface AwardReview {
  readonly award_id: string;
  readonly x_post_url: string | null;
  readonly discord: DrawCheck['discord'];
  readonly x_post_outcome: 'passed' | 'failed' | null;
}

export type XPostOutcome = 'recorded' | 'disabled' | 'not_found' | 'conflict';

export interface ActivityImportDependencies {
  readonly flags: Pick<FlagService, 'isEnabled'>;
  /** E4-08's draw check: the stored X link and the Discord membership now. */
  readonly drawCheck: (subscriberId: string) => Promise<DrawCheck>;
  readonly clock?: () => Date;
  /** The close of entries; defaults to the freeze (E4-09 item 11). */
  readonly freezeAt?: () => Date | null;
}

function requiredActor(actor: string): string {
  if (actor.trim() === '' || actor.startsWith('system:')) {
    throw new TypeError('The activity check requires a person as its actor.');
  }
  return actor;
}

export function createActivityImportService(
  database: DatabasePool,
  dependencies: ActivityImportDependencies,
) {
  const clock = dependencies.clock ?? (() => new Date());
  const freezeAt = dependencies.freezeAt ?? (() => getFreezeAt());
  const isOpen = () => dependencies.flags.isEnabled('giveaway.open');

  return {
    isOpen,
    async importFile(input: {
      readonly actor: string;
      readonly bytes: Uint8Array;
    }): Promise<ActivityImportOutcome> {
      const actor = requiredActor(input.actor);
      if (!(await isOpen())) return { kind: 'disabled' };
      const close = freezeAt();
      if (close === null || clock() < close) return { kind: 'too_early' };
      const file = parseActivityFile(input.bytes);
      if (!file.ok) return { kind: 'refused', line: file.line };
      const sha256 = createHash('sha256').update(input.bytes).digest('hex');
      return withTransaction(database, async (connection) => {
        const repository = createGiveawayActivityRepository(connection);
        await repository.lockLedger();
        if (await repository.closed()) return { kind: 'closed' };
        const latest = await repository.latestImport();
        if (latest?.file_sha256 === sha256)
          return {
            kind: 'imported',
            rows: latest.row_count,
            listed: latest.listed_count,
            unchanged: true,
          };
        const listed: string[] = [];
        let after: string | null = null;
        for (;;) {
          const page = await repository.referralEntryPage(
            after,
            activityListWriteBatch,
          );
          for (const entry of page) {
            if (
              entry.referred_steam_id64 === null ||
              !file.active.has(entry.referred_steam_id64)
            )
              listed.push(entry.entry_id);
          }
          if (page.length < activityListWriteBatch) break;
          after = page[page.length - 1]!.entry_id;
        }
        const importId = await repository.insertImport({
          sha256,
          rowCount: file.rowCount,
          listedCount: listed.length,
          actor,
          at: clock(),
        });
        while (
          (await repository.clearListBatch(activityListWriteBatch)) ===
          activityListWriteBatch
        );
        for (
          let start = 0;
          start < listed.length;
          start += activityListWriteBatch
        ) {
          await repository.insertListBatch(
            importId,
            listed.slice(start, start + activityListWriteBatch),
          );
        }
        await createAuditService(connection).record({
          action: 'giveaway.activity_imported',
          actor,
          subjectId: importId,
          subjectType: 'giveaway_activity_import',
          detail: {
            file_sha256: sha256,
            row_count: file.rowCount,
            listed_count: listed.length,
          },
        });
        return {
          kind: 'imported',
          rows: file.rowCount,
          listed: listed.length,
          unchanged: false,
        };
      });
    },
    /** One page of the list to check, in entry order. */
    async list(cursor: string | null): Promise<ActivityListPage | 'disabled'> {
      if (!(await isOpen())) return 'disabled';
      return withTransaction(database, async (connection) => {
        const repository = createGiveawayActivityRepository(connection);
        const latest = await repository.latestImport();
        const page = await repository.listPage(
          cursor,
          activityListPageSize + 1,
        );
        const entries = page.slice(0, activityListPageSize);
        return {
          importedAt: latest?.imported_at ?? null,
          entries: entries.map((entry) => ({
            entry_id: entry.entry_id,
            referred_steam_id64: entry.referred_steam_id64,
            decision: entry.decision,
          })),
          nextCursor:
            page.length > activityListPageSize
              ? entries[entries.length - 1]!.entry_id
              : null,
        };
      });
    },
    /** The winner view: the X link, the Discord check and the X outcome. */
    async awardReview(
      awardId: string,
    ): Promise<AwardReview | 'disabled' | 'not_found'> {
      if (!(await isOpen())) return 'disabled';
      const read = await withTransaction(database, async (connection) => {
        const repository = createGiveawayActivityRepository(connection);
        const award = await repository.award(awardId);
        if (award === null) return null;
        return { award, check: await repository.xPostCheck(awardId) };
      });
      if (read === null) return 'not_found';
      // Discord unreachable or failing answers `unknown` and stores nothing.
      const social = await dependencies.drawCheck(read.award.subscriber_id);
      return {
        award_id: read.award.id,
        x_post_url: social.xPostUrl,
        discord: social.discord,
        x_post_outcome: read.check?.outcome ?? null,
      };
    },
    /** A person records the X post's outcome, once, for a current winner. */
    async recordXPost(input: {
      readonly awardId: string;
      readonly outcome: 'passed' | 'failed';
      readonly actor: string;
    }): Promise<XPostOutcome> {
      const actor = requiredActor(input.actor);
      if (!(await isOpen())) return 'disabled';
      return withTransaction(database, async (connection) => {
        const repository = createGiveawayActivityRepository(connection);
        await repository.lockAwardFlow();
        const award = await repository.award(input.awardId);
        if (award === null) return 'not_found';
        if (
          (award.state !== 'notified' && award.state !== 'confirmed') ||
          (await repository.xPostCheck(award.id)) !== null
        )
          return 'conflict';
        if (
          (await repository.insertXPostCheck({
            awardId: award.id,
            outcome: input.outcome,
            actor,
            at: clock(),
          })) !== 1
        )
          return 'conflict';
        await createAuditService(connection).record({
          action: 'giveaway.award_checked',
          actor,
          subjectId: award.id,
          subjectType: 'giveaway_award',
          detail: { check: 'x_post', outcome: input.outcome },
        });
        return 'recorded';
      });
    },
  };
}

export type ActivityImportService = ReturnType<
  typeof createActivityImportService
>;

// The four admin routes (D-263 item 3). Each is gated on `giveaway.open`,
// takes the admin actor and maps every refusal to the closed code set.

const copy = adminCopy.giveaway;
const uuid = z.uuid();

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function errorResponse(
  code: 'internal' | 'invalid_input' | 'unavailable',
  message: string,
): Response {
  const status =
    code === 'invalid_input' ? 400 : code === 'unavailable' ? 503 : 500;
  return jsonResponse(status, { error: { code, message } });
}

function failure(error: unknown): Response {
  return error instanceof DatabaseUnavailableError
    ? errorResponse('unavailable', copy.unavailable)
    : errorResponse('internal', copy.unavailable);
}

function isCsv(request: Request): boolean {
  const type = request.headers.get('content-type') ?? '';
  return type.split(';', 1)[0]?.trim().toLowerCase() === 'text/csv';
}

/** The body, or `null` once it passes the byte cap; never read past it. */
async function cappedBody(request: Request): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > activityFileMaxBytes) return null;
  if (request.body === null) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > activityFileMaxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function emptyJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  return text.trim() === '' ? {} : JSON.parse(text);
}

/** `POST /api/admin/giveaway/activity-import`: a `text/csv` body. */
export function createActivityImportHandler(service: ActivityImportService) {
  return async (input: { actor: string; request: Request }) => {
    try {
      if (!(await service.isOpen()))
        return errorResponse('unavailable', copy.unavailable);
      if (!isCsv(input.request))
        return errorResponse('invalid_input', copy.activityImportInvalid);
      const bytes = await cappedBody(input.request);
      if (bytes === null)
        return errorResponse('invalid_input', copy.activityImportInvalid);
      const outcome = await service.importFile({ actor: input.actor, bytes });
      switch (outcome.kind) {
        case 'imported':
          return jsonResponse(200, {
            activity_import: {
              rows: outcome.rows,
              listed: outcome.listed,
              unchanged: outcome.unchanged,
            },
          });
        case 'disabled':
          return errorResponse('unavailable', copy.unavailable);
        case 'refused':
          return errorResponse(
            'invalid_input',
            outcome.line === null
              ? copy.activityImportInvalid
              : copy.activityImportLine(outcome.line),
          );
        case 'too_early':
          return errorResponse('invalid_input', copy.activityImportTooEarly);
        case 'closed':
          return errorResponse('invalid_input', copy.activityImportClosed);
      }
    } catch (error) {
      return failure(error);
    }
  };
}

/** `GET /api/admin/giveaway/activity-import`: the list, 500 at a time. */
export function createActivityListHandler(service: ActivityImportService) {
  return async (input: { url: URL }) => {
    const cursor = input.url.searchParams.get('cursor');
    try {
      if (!(await service.isOpen()))
        return errorResponse('unavailable', copy.unavailable);
      if (
        [...input.url.searchParams.keys()].some((key) => key !== 'cursor') ||
        input.url.searchParams.getAll('cursor').length > 1 ||
        (cursor !== null && !uuid.safeParse(cursor).success)
      )
        return errorResponse('invalid_input', copy.activityListInvalid);
      const page = await service.list(cursor);
      if (page === 'disabled')
        return errorResponse('unavailable', copy.unavailable);
      return jsonResponse(200, {
        activity_list: {
          imported_at: page.importedAt?.toISOString() ?? null,
          entries: page.entries,
          next_cursor: page.nextCursor,
        },
      });
    } catch (error) {
      return failure(error);
    }
  };
}

/** `GET /api/admin/giveaway/awards/{id}`: the winner view. */
export function createAwardReviewHandler(service: ActivityImportService) {
  return async (input: { id: string | undefined }) => {
    try {
      if (!(await service.isOpen()))
        return errorResponse('unavailable', copy.unavailable);
      if (!uuid.safeParse(input.id).success)
        return errorResponse('invalid_input', copy.notFound);
      const review = await service.awardReview(input.id!);
      if (review === 'disabled')
        return errorResponse('unavailable', copy.unavailable);
      if (review === 'not_found')
        return errorResponse('invalid_input', copy.notFound);
      return jsonResponse(200, { award_review: review });
    } catch (error) {
      return failure(error);
    }
  };
}

const xPostBody = z.object({ outcome: z.enum(['passed', 'failed']) }).strict();

/** `POST /api/admin/giveaway/awards/{id}/x-post`: passed or failed. */
export function createXPostCheckHandler(service: ActivityImportService) {
  return async (input: {
    actor: string;
    id: string | undefined;
    request: Request;
  }) => {
    try {
      if (!(await service.isOpen()))
        return errorResponse('unavailable', copy.unavailable);
      let body: z.infer<typeof xPostBody> | null = null;
      try {
        const parsed = xPostBody.safeParse(await emptyJsonBody(input.request));
        body = parsed.success ? parsed.data : null;
      } catch {
        body = null;
      }
      if (!uuid.safeParse(input.id).success || body === null)
        return errorResponse('invalid_input', copy.xPostInvalid);
      const outcome = await service.recordXPost({
        awardId: input.id!,
        outcome: body.outcome,
        actor: input.actor,
      });
      switch (outcome) {
        case 'recorded':
          return jsonResponse(200, {
            x_post_check: { award_id: input.id, outcome: body.outcome },
          });
        case 'disabled':
          return errorResponse('unavailable', copy.unavailable);
        case 'not_found':
          return errorResponse('invalid_input', copy.notFound);
        case 'conflict':
          return errorResponse('invalid_input', copy.conflict);
      }
    } catch (error) {
      return failure(error);
    }
  };
}

let runtimeService: ActivityImportService | undefined;

/** The admin routes' service, on the shared pool and the app's flags. */
export async function getActivityImportService(): Promise<ActivityImportService> {
  if (runtimeService === undefined) {
    const [
      { getSessionDatabase },
      { getFlagService },
      { getSocialEntryService },
    ] = await Promise.all([
      import('../session/runtime.ts'),
      import('../flags/app-service.ts'),
      import('./social-entry-runtime.ts'),
    ]);
    runtimeService = createActivityImportService(getSessionDatabase(), {
      flags: getFlagService(),
      drawCheck: (subscriberId) =>
        getSocialEntryService().drawCheck(subscriberId),
    });
  }
  return runtimeService;
}
