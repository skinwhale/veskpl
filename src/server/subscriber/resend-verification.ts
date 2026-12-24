import type { DatabasePool } from '../db/pool.ts';
import type { SteamMember } from '../db/subscriber.ts';

import { queueVerificationMail } from './verification-mail.ts';

export interface ResendVerificationInput {
  readonly member: SteamMember & { readonly email_normalised: string };
  readonly now: Date;
  readonly verificationUrl: (token: string) => string;
}

export interface ResendVerificationOutcome {
  readonly pendingSubscriberId: string | null;
}

export function createResendVerificationService(
  database: DatabasePool,
): (input: ResendVerificationInput) => Promise<ResendVerificationOutcome> {
  return async ({ member, now, verificationUrl }) => {
    await queueVerificationMail(
      database,
      member.id,
      verificationUrl,
      now,
      member.email_normalised,
    );
    return { pendingSubscriberId: member.id };
  };
}
