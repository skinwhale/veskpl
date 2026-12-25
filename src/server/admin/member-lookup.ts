import { z } from 'zod';

import { adminCopy } from '../../copy/admin.ts';
import { createAuditService } from '../audit/service.ts';
import { DatabaseUnavailableError } from '../db/errors.ts';
import { createMemberLookupRepository } from '../db/member-lookup.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { normaliseEmail } from '../subscriber/normalise-email.ts';

// E8-01 items 2, 9 and 14: POST /api/admin/members/lookup. Exactly one
// identifier; a SteamID64 matches that Steam member whatever its status, an
// e-mail (normalised first) only the Steam member who verified it. The answer
// is the SteamID64, the status and the verified address, nothing else. Every
// lookup writes one `subscriber.looked_up` audit row in the same transaction:
// the matched subscriber or `unknown` as subject, and in the detail only the
// identifier kind and whether it matched. The submitted identifier is never
// written to the audit log, a log or a URL.

export type MemberLookupIdentifier =
  | { readonly kind: 'steam_id64'; readonly steamId64: string }
  | { readonly kind: 'email'; readonly emailNormalised: string };

export interface MemberLookupMember {
  readonly steam_id64: string;
  readonly status: string;
  readonly email: string | null;
}

export interface MemberLookupService {
  lookup(
    identifier: MemberLookupIdentifier,
    actor: string,
  ): Promise<MemberLookupMember | null>;
}

export const steamId64Schema = z.string().regex(/^[0-9]{17}$/u);

const lookupBodySchema = z.union([
  z.object({ steam_id64: steamId64Schema }).strict(),
  z.object({ email: z.string().min(3).max(320) }).strict(),
]);

/** The one identifier of a lookup body, or null when the body is refused. */
export function parseMemberLookupBody(
  body: unknown,
): MemberLookupIdentifier | null {
  const parsed = lookupBodySchema.safeParse(body);
  if (!parsed.success) return null;
  if ('steam_id64' in parsed.data) {
    return { kind: 'steam_id64', steamId64: parsed.data.steam_id64 };
  }
  const email = normaliseEmail(parsed.data.email.trim());
  return email === null
    ? null
    : { kind: 'email', emailNormalised: email.normalised };
}

export function createMemberLookupService(
  database: DatabasePool,
): MemberLookupService {
  return {
    lookup(identifier, actor) {
      return withTransaction(database, async (connection) => {
        const members = createMemberLookupRepository(connection);
        const row =
          identifier.kind === 'steam_id64'
            ? await members.findBySteamId64(identifier.steamId64)
            : await members.findByVerifiedEmail(identifier.emailNormalised);
        await createAuditService(connection).record({
          action: 'subscriber.looked_up',
          actor,
          subjectType: 'subscriber',
          subjectId: row?.id ?? 'unknown',
          detail: { identifier: identifier.kind, matched: row !== null },
        });
        return row === null
          ? null
          : {
              steam_id64: row.steam_id64,
              status: row.status,
              email: row.verified_email,
            };
      });
    },
  };
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export function createMemberLookupHandler(
  service: MemberLookupService,
): (input: { actor: string; request: Request }) => Promise<Response> {
  return async ({ actor, request }) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = undefined;
    }
    const identifier = parseMemberLookupBody(body);
    if (identifier === null) {
      return jsonResponse(400, {
        error: {
          code: 'invalid_input',
          message: adminCopy.memberLookupInvalid,
        },
      });
    }
    try {
      return jsonResponse(200, {
        member: await service.lookup(identifier, actor),
      });
    } catch (error) {
      const unavailable = error instanceof DatabaseUnavailableError;
      return jsonResponse(unavailable ? 503 : 500, {
        error: {
          code: unavailable ? 'unavailable' : 'internal',
          message: adminCopy.memberLookupUnavailable,
        },
      });
    }
  };
}
