import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { createAuditService } from '../audit/service.ts';
import { createPartnerSignupLinkRepository } from '../db/partner-signup-link.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { partnerAttributionEnabledForWrite } from '../referral/partner-attribution-flag.ts';
import {
  hashSessionToken,
  newSessionToken,
  sessionTokenSchema,
} from '../session/token.ts';
import { activatePartnerCode } from './activation.ts';

export const partnerSignupPath = '/partners/signup';
const dayMs = 24 * 60 * 60 * 1000;
const issueInput = z.strictObject({
  partnerId: z.uuid(),
  actor: z.string().min(1),
});

export function createPartnerSignupIssuer(
  database: DatabasePool,
  settings: { canonicalHost: string; signupLinkTtlDays: number },
  clock: () => Date = () => new Date(),
) {
  return async (input: {
    partnerId: string;
    actor: string;
  }): Promise<string | null> => {
    const parsed = issueInput.safeParse(input);
    if (!parsed.success) return null;
    const { partnerId, actor } = parsed.data;
    return withTransaction(database, async (connection) => {
      const links = createPartnerSignupLinkRepository(connection);
      if ((await links.lockEligiblePartner(partnerId)) === null) return null;
      if (!(await partnerAttributionEnabledForWrite(connection))) return null;
      const token = newSessionToken();
      const now = clock();
      const expiresAt = new Date(
        now.getTime() + settings.signupLinkTtlDays * dayMs,
      );
      await links.issue(
        randomUUID(),
        partnerId,
        hashSessionToken(token),
        now,
        expiresAt,
      );
      await createAuditService(connection).record({
        action: 'partner.signup_link_issued',
        actor,
        subjectType: 'partner',
        subjectId: partnerId,
      });
      const url = new URL(
        partnerSignupPath,
        `https://${settings.canonicalHost}`,
      );
      url.searchParams.set('t', token);
      return url.href;
    });
  };
}

export async function findPartnerSignupLink(
  connection: DatabaseConnection,
  token: unknown,
  now: Date,
) {
  const parsed = sessionTokenSchema.safeParse(token);
  if (!parsed.success) return null;
  return createPartnerSignupLinkRepository(connection).findUsableByHash(
    hashSessionToken(parsed.data),
    now,
  );
}

/** Called within the Steam callback's transaction with its member row locked. */
export async function linkPartnerToSteam(
  connection: DatabaseConnection,
  linkId: string,
  member: { readonly id: string; readonly steam_id64: string },
  clock: () => Date,
): Promise<boolean> {
  const links = createPartnerSignupLinkRepository(connection);
  const link = await links.findPartnerId(linkId);
  if (
    link === null ||
    (await links.lockEligiblePartner(link.partner_id)) === null
  )
    return false;
  if (!(await partnerAttributionEnabledForWrite(connection))) return false;
  const now = clock();
  if ((await links.bind(link.partner_id, linkId, member.steam_id64, now)) !== 1)
    return false;
  if ((await links.consume(linkId, now)) !== 1)
    throw new Error('Partner link could not be consumed.');
  await activatePartnerCode(connection, link.partner_id, member.id);
  return true;
}
