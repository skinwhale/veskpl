import type { PartnerApplicationFields } from '../partner/fields.ts';
import type { DatabaseConnection } from './pool.ts';

/** The largest batch the retention purge clears in one statement (standing rule 13). */
export const partnerPurgeBatchLimit = 500;

export interface PartnerApplicationInsert {
  readonly id: string;
  readonly subscriberId: string | null;
  readonly createdSubscriber: boolean;
  readonly confirmationTokenId: string | null;
  readonly submittedAt: Date;
  readonly fields: PartnerApplicationFields;
}

export interface PartnerConfirmationTarget {
  readonly id: string;
  readonly subscriber_id: string | null;
  readonly status: string;
}

export interface PartnerRepository {
  insertApplication(input: PartnerApplicationInsert): Promise<void>;
  /** A confirmed application or partnership already exists for the member. */
  hasLiveApplication(subscriberId: string): Promise<boolean>;
  /** The application a confirmation token belongs to, locked for update. */
  lockByConfirmationToken(
    tokenId: string,
  ): Promise<PartnerConfirmationTarget | null>;
  /** Locks the member row and returns its status. */
  lockSubscriber(subscriberId: string): Promise<string | null>;
  markApplied(id: string, now: Date): Promise<number>;
  /**
   * Clears the personal fields of at most `limit` unconfirmed or rejected
   * applications that reached that state before `before`.
   */
  purgeRetired(before: Date, now: Date, limit: number): Promise<number>;
}

/**
 * The data layer for the partner application (E11.7-05). All of its SQL
 * lives here (`docs/architecture/modules.md`); the partner service decides.
 */
export function createPartnerRepository(
  database: DatabaseConnection,
): PartnerRepository {
  return {
    async insertApplication({
      id,
      subscriberId,
      submittedAt,
      createdSubscriber,
      confirmationTokenId,
      fields,
    }) {
      const { details, contact } = fields;
      await database.execute({
        text: `
          INSERT INTO partner (
            id, subscriber_id, status, status_changed_at, submitted_at, applied_at,
            created_subscriber, confirmation_token_id, social_handles, promotion_platforms,
            follower_range, contact_method, contact_value, application_note, no_gambling
          )
          VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        `,
        values: [
          id,
          subscriberId,
          contact.method === 'email' ? 'unconfirmed' : 'applied',
          submittedAt,
          contact.method === 'email' ? null : submittedAt,
          createdSubscriber,
          confirmationTokenId,
          JSON.stringify(details.socialHandles),
          details.promotionPlatforms,
          details.followerRange,
          contact.method,
          contact.method === 'email' ? null : contact.value,
          details.note,
          details.noGambling,
        ],
      });
    },

    async hasLiveApplication(subscriberId) {
      const row = await database.readOne<{ present: boolean }>({
        text: `
          SELECT EXISTS (
            SELECT 1 FROM partner
            WHERE subscriber_id = $1
              AND status NOT IN ('unconfirmed', 'rejected')
          ) AS present
        `,
        values: [subscriberId],
      });
      return row?.present ?? false;
    },

    lockByConfirmationToken(tokenId) {
      return database.readOne<PartnerConfirmationTarget>({
        text: `
          SELECT id, subscriber_id, status FROM partner
          WHERE confirmation_token_id = $1
          FOR UPDATE
        `,
        values: [tokenId],
      });
    },

    async lockSubscriber(subscriberId) {
      const row = await database.readOne<{ status: string }>({
        text: 'SELECT status FROM subscriber WHERE id = $1 FOR UPDATE',
        values: [subscriberId],
      });
      return row?.status ?? null;
    },

    async markApplied(id, now) {
      return database.execute({
        text: `
          UPDATE partner
          SET status = 'applied', applied_at = $2, status_changed_at = $2
          WHERE id = $1 AND status = 'unconfirmed'
            AND personal_data_purged_at IS NULL
        `,
        values: [id, now],
      });
    },

    async purgeRetired(before, now, limit) {
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > partnerPurgeBatchLimit
      ) {
        throw new RangeError(
          `A partner purge limit must be between 1 and ${partnerPurgeBatchLimit}.`,
        );
      }
      return database.execute({
        text: `
          UPDATE partner AS target
          SET ${purgedPersonalFields}, personal_data_purged_at = $2
          WHERE target.id = ANY (ARRAY(
            SELECT candidate.id FROM partner AS candidate
            WHERE candidate.personal_data_purged_at IS NULL
              AND candidate.status IN ('unconfirmed', 'rejected')
              AND candidate.status_changed_at < $1
            ORDER BY candidate.status_changed_at, candidate.id
            LIMIT $3
            FOR UPDATE SKIP LOCKED
          ))
            AND target.personal_data_purged_at IS NULL
        `,
        values: [before, now, limit],
      });
    },
  };
}

/**
 * Every personal field of a `partner` row, cleared together with its member
 * link, for the retention purge and for erasure (E9-05). Only the status,
 * the partner type, the timestamps and the contract's signing date and
 * version remain. E11.7-06 added the contract reference and the founder's
 * notes (D-052 Q4e); clearing them retires the partner's code (migration 0063).
 */
export const purgedPersonalFields = `
  subscriber_id = NULL,
  confirmation_token_id = NULL,
  full_name = NULL,
  country_of_residence = NULL,
  channels = NULL,
  handles = NULL,
  audience_size = NULL,
  promotion_plan = NULL,
  requested_code = NULL,
  company_name = NULL,
  programme_terms_agreed = NULL,
  contract_reference = NULL,
  notes = NULL,
  social_handles = NULL,
  promotion_platforms = NULL,
  follower_range = NULL,
  contact_method = NULL,
  contact_value = NULL,
  application_note = NULL,
  no_gambling = NULL`;
