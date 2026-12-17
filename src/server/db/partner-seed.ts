import type { DatabaseConnection } from './pool.ts';

// E11.7-15: the one read the local seed script (scripts/seed-partner-programme.ts)
// needs that no domain service returns. A partner application's confirmation
// link is issued inside the intake worker's transaction and leaves it only in
// the queued email, so the seed reads the link's id back to confirm the
// application as its applicant would. Nothing in the application imports this.

export interface UnconfirmedApplication {
  readonly id: string;
  readonly confirmation_token_id: string;
  readonly subscriber_id: string;
}

export function createPartnerSeedRepository(database: DatabaseConnection) {
  return {
    /**
     * The address's one unconfirmed application, with its link's id and its
     * member: the intake worker creates both after the submission answers.
     */
    unconfirmedApplication(
      emailNormalised: string,
    ): Promise<UnconfirmedApplication | null> {
      return database.readOne<UnconfirmedApplication>({
        text: `SELECT p.id, p.confirmation_token_id, p.subscriber_id
          FROM partner p
          JOIN subscriber s ON s.id = p.subscriber_id
          WHERE s.email_normalised = $1 AND p.status = 'unconfirmed'
            AND p.confirmation_token_id IS NOT NULL`,
        values: [emailNormalised],
      });
    },
  };
}
