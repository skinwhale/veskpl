import { z } from 'zod';

import { adminCopy } from '../../copy/admin.ts';
import { DatabaseUnavailableError } from '../db/errors.ts';
import { ReferralVoidInputError } from '../referral/void.ts';

import {
  entryExclusionGrounds,
  type ActivityCheckOutcome,
  type createActivityCheckService,
} from './activity-check.ts';
import {
  adminReplacementReasons,
  type createAwardService,
  type WinnerDecisionOutcome,
} from './award.ts';

// E4-09 item 19: the admin routes that record the activity check, the
// per-entry decisions and the winner checks and replacements. The routes stay
// thin: they pass the authenticated actor, the id and the request here.

type ActivityCheckService = ReturnType<typeof createActivityCheckService>;
type AwardService = Pick<
  ReturnType<typeof createAwardService>,
  'recordCheck' | 'replaceWinner'
>;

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

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  return text.trim() === '' ? {} : JSON.parse(text);
}

function answer(
  outcome: ActivityCheckOutcome | WinnerDecisionOutcome,
  body: Record<string, unknown>,
): Response {
  switch (outcome) {
    case 'recorded':
      return jsonResponse(200, body);
    case 'disabled':
      return errorResponse('unavailable', copy.unavailable);
    case 'not_found':
      return errorResponse('invalid_input', copy.notFound);
    case 'conflict':
      return errorResponse('invalid_input', copy.conflict);
    case 'too_early':
      return errorResponse('invalid_input', copy.tooEarly);
  }
}

function failure(error: unknown): Response {
  return error instanceof DatabaseUnavailableError
    ? errorResponse('unavailable', copy.unavailable)
    : errorResponse('internal', copy.unavailable);
}

async function parsed<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T | null> {
  try {
    const result = schema.safeParse(await readBody(request));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

const emptyBody = z.object({}).strict();
// E8-04: an exclusion names a ground from the closed list, and a kept
// decision names none (D-269 item 2). Lack of trading is never a ground.
const reviewBody = z
  .object({
    decision: z.enum(['kept', 'excluded']),
    ground: z.enum(entryExclusionGrounds).optional(),
    reason: z.string().optional(),
  })
  .strict()
  .refine(
    (body) => (body.decision === 'excluded') === (body.ground !== undefined),
  );
const checkBody = z
  .object({
    check: z.enum(['identity', 'trade']),
    outcome: z.enum(['passed', 'failed']),
  })
  .strict();
const replaceBody = z
  .object({ reason: z.enum(adminReplacementReasons) })
  .strict();

/** `POST /api/admin/giveaway/activity-check`: the check is done. */
export function createActivityCheckHandler(service: ActivityCheckService) {
  return async (input: { actor: string; request: Request }) => {
    if ((await parsed(input.request, emptyBody)) === null)
      return errorResponse('invalid_input', copy.activityCheckInvalid);
    try {
      return answer(await service.complete(input.actor), {
        activity_check: { completed: true },
      });
    } catch (error) {
      return failure(error);
    }
  };
}

/** `POST /api/admin/giveaway/entries/{id}/review`: kept or excluded. */
export function createEntryReviewHandler(service: ActivityCheckService) {
  return async (input: {
    actor: string;
    id: string | undefined;
    request: Request;
  }) => {
    const body = await parsed(input.request, reviewBody);
    if (!uuid.safeParse(input.id).success || body === null)
      return errorResponse('invalid_input', copy.entryReviewInvalid);
    try {
      return answer(
        await service.reviewEntry({
          entryId: input.id!,
          decision: body.decision,
          ground: body.ground ?? null,
          reason: body.reason ?? null,
          actor: input.actor,
        }),
        { entry_review: { entry_id: input.id, decision: body.decision } },
      );
    } catch (error) {
      if (error instanceof ReferralVoidInputError || error instanceof TypeError)
        return errorResponse('invalid_input', copy.entryReviewInvalid);
      return failure(error);
    }
  };
}

/** `POST /api/admin/giveaway/awards/{id}/check`: identity or trade. */
export function createAwardCheckHandler(service: AwardService) {
  return async (input: {
    actor: string;
    id: string | undefined;
    request: Request;
  }) => {
    const body = await parsed(input.request, checkBody);
    if (!uuid.safeParse(input.id).success || body === null)
      return errorResponse('invalid_input', copy.awardCheckInvalid);
    try {
      return answer(
        await service.recordCheck({
          awardId: input.id!,
          kind: body.check,
          outcome: body.outcome,
          actor: input.actor,
        }),
        {
          award_check: {
            award_id: input.id,
            check: body.check,
            outcome: body.outcome,
          },
        },
      );
    } catch (error) {
      return failure(error);
    }
  };
}

/** `POST /api/admin/giveaway/awards/{id}/replace`: a new draw follows. */
export function createAwardReplaceHandler(service: AwardService) {
  return async (input: {
    actor: string;
    id: string | undefined;
    request: Request;
  }) => {
    const body = await parsed(input.request, replaceBody);
    if (!uuid.safeParse(input.id).success || body === null)
      return errorResponse('invalid_input', copy.awardReplaceInvalid);
    try {
      return answer(
        await service.replaceWinner({
          awardId: input.id!,
          reason: body.reason,
          actor: input.actor,
        }),
        { award_replacement: { award_id: input.id, reason: body.reason } },
      );
    } catch (error) {
      return failure(error);
    }
  };
}
