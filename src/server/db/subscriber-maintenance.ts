import { isVerifiedMember } from './verified-member.ts';
import {
  hasOtherVerifiedOwner,
  lockVerifiedAddress,
} from './verified-address.ts';
import type { DatabaseConnection } from './pool.ts';

export const countedSubscriberStatus = 'verified';

export type VerificationReminderOffsetHours = 1 | 24 | 72;

export interface DueVerificationReminder {
  readonly offset_hours: VerificationReminderOffsetHours;
  readonly subscriber_id: string;
}

export interface SubscriberMaintenanceRepository {
  countCountedSubscribers(): Promise<number>;
  expirePending(before: Date, expiredAt: Date, limit: number): Promise<number>;
  listDueVerificationReminders(
    now: Date,
    limit: number,
  ): Promise<readonly DueVerificationReminder[]>;
  lockPendingSubscriber(subscriberId: string): Promise<boolean>;
  listFinalReminderCandidates(
    afterId: string | null,
    limit: number,
  ): Promise<readonly { id: string }[]>;
  lockFinalReminderCandidate(subscriberId: string): Promise<boolean>;
}

export function createSubscriberMaintenanceRepository(
  database: DatabaseConnection,
): SubscriberMaintenanceRepository {
  return {
    async countCountedSubscribers() {
      const row = await database.readOne<{ count: string }>({
        text: `SELECT COUNT(*)::text AS count FROM subscriber WHERE ${isVerifiedMember('subscriber')}`,
      });
      return Number(row?.count ?? '0');
    },

    async expirePending(before, expiredAt, limit) {
      assertBatchLimit(limit);
      return database.execute({
        text: `
          UPDATE subscriber AS target
          SET status = CASE WHEN steam_id64 IS NULL THEN 'expired' ELSE 'signed_in' END,
            expired_at = $2, updated_at = $2,
            email = CASE WHEN steam_id64 IS NULL THEN email END,
            email_normalised = CASE WHEN steam_id64 IS NULL THEN email_normalised END,
            email_domain = CASE WHEN steam_id64 IS NULL THEN email_domain END,
            email_submitted_at = NULL,
            marketing_opt_in_pending = CASE WHEN steam_id64 IS NULL THEN marketing_opt_in_pending ELSE false END,
            marketing_opt_in_pending_version = CASE WHEN steam_id64 IS NULL THEN marketing_opt_in_pending_version END
          WHERE target.id = ANY (ARRAY(
            SELECT candidate.id
            FROM subscriber AS candidate
            WHERE candidate.status = 'pending' AND COALESCE(candidate.email_submitted_at, candidate.created_at) < $1
            ORDER BY COALESCE(candidate.email_submitted_at, candidate.created_at), candidate.id
            LIMIT $3
            FOR UPDATE SKIP LOCKED
          ))
            AND target.status = 'pending'
        `,
        values: [before, expiredAt, limit],
      });
    },

    async listDueVerificationReminders(now, limit) {
      assertBatchLimit(limit);
      return database.list<DueVerificationReminder>(
        {
          text: `
            SELECT subscriber.id AS subscriber_id, reminder.offset_hours
            FROM subscriber
            CROSS JOIN (VALUES (1), (24), (72)) AS reminder(offset_hours)
            LEFT JOIN email_send
              ON email_send.business_key =
                'verify-reminder:' || subscriber.id::text || ':' || reminder.offset_hours::text || 'h'
            WHERE subscriber.status = 'pending'
              AND COALESCE(subscriber.email_submitted_at, subscriber.created_at) <=
                $1::timestamptz - make_interval(hours => reminder.offset_hours)
              AND email_send.id IS NULL
              -- E11.7-05 (D-050): a subscriber a partner application created
              -- receives that application's link instead of the waitlist
              -- reminders, and expires by the same 30-day sweep.
              AND NOT EXISTS (
                SELECT 1 FROM partner
                WHERE partner.subscriber_id = subscriber.id
                  AND partner.created_subscriber
              )
            ORDER BY subscriber.created_at, reminder.offset_hours, subscriber.id
          `,
          values: [now],
        },
        limit,
      );
    },

    async lockPendingSubscriber(subscriberId) {
      const address = await database.readOne<{ email_normalised: string }>({
        text: `SELECT email_normalised FROM subscriber WHERE id=$1 AND status='pending'`,
        values: [subscriberId],
      });
      if (address === null) return false;
      await lockVerifiedAddress(database, address.email_normalised);
      const row = await database.readOne({
        text: `SELECT id FROM subscriber WHERE id=$1 AND status='pending' AND email_normalised=$2 FOR UPDATE`,
        values: [subscriberId, address.email_normalised],
      });
      return (
        row !== null &&
        !(await hasOtherVerifiedOwner(
          database,
          subscriberId,
          address.email_normalised,
        ))
      );
    },
    listFinalReminderCandidates(afterId, limit) {
      assertBatchLimit(limit);
      if (limit > 500)
        throw new RangeError('Final reminder batch exceeds 500.');
      return database.list<{ id: string }>(
        {
          text: `SELECT s.id FROM subscriber s
            WHERE s.status = 'pending'
              AND ($1::uuid IS NULL OR s.id > $1::uuid)
              AND NOT EXISTS (SELECT 1 FROM suppression p WHERE p.email_normalised = s.email_normalised)
              AND NOT EXISTS (SELECT 1 FROM email_send e
                WHERE e.business_key = 'verify-reminder-final:' || s.id::text)
              AND NOT EXISTS (SELECT 1 FROM partner p
                WHERE p.subscriber_id = s.id AND p.created_subscriber)
            ORDER BY s.id`,
          values: [afterId],
        },
        limit,
      );
    },
    async lockFinalReminderCandidate(subscriberId) {
      if (!(await this.lockPendingSubscriber(subscriberId))) return false;
      const row = await database.readOne<{ eligible: boolean }>({
        text: `SELECT s.status = 'pending' AND NOT EXISTS
          (SELECT 1 FROM suppression p WHERE p.email_normalised = s.email_normalised)
          AS eligible FROM subscriber s WHERE s.id = $1 FOR UPDATE OF s`,
        values: [subscriberId],
      });
      return row?.eligible === true;
    },
  };
}

function assertBatchLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('A subscriber maintenance limit must be positive.');
  }
}
