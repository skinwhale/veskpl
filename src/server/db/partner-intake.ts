import type { PartnerApplicationFields } from '../partner/fields.ts';
import type { DatabaseConnection } from './pool.ts';

type Application = Omit<PartnerApplicationFields, 'requestedCode'> & {
  readonly requestedCode: string;
};
type IntakePayload =
  | { readonly kind: 'recovery' }
  | {
      readonly kind: 'application';
      readonly application: Application;
      readonly ipPrefixHash: Buffer;
      readonly screenNoMx: boolean;
    };

export type PartnerIntakeInput = IntakePayload & {
  readonly email: string;
  readonly challengeTimedOut: boolean;
};

interface IntakeCandidate {
  readonly id: string;
  readonly email_normalised: string;
}

export interface PartnerIntakeRow extends IntakeCandidate {
  readonly kind: 'application' | 'recovery';
  readonly application: Application | null;
  readonly ip_prefix_hash: Buffer | null;
  readonly challenge_timed_out: boolean;
  readonly screen_no_mx: boolean;
  readonly received_at: Date;
  readonly expires_at: Date;
  readonly attempts: number;
}

export function createPartnerIntakeRepository(db: DatabaseConnection) {
  return {
    async lockIntakeAddress(email: string) {
      // Erasure takes this lock before deleting intake. The worker never holds
      // it, so membership processing cannot delay an acknowledgement.
      await db.readOne({
        text: "SELECT pg_advisory_xact_lock(hashtextextended('partner-form-intake:' || $1::text, 0))",
        values: [email],
      });
    },
    async insert(id: string, intake: PartnerIntakeInput, now: Date) {
      await db.execute({
        text: `INSERT INTO partner_form_intake
          (id, kind, email_normalised, application, ip_prefix_hash,
           challenge_timed_out, screen_no_mx, received_at, next_attempt_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
        values: [
          id,
          intake.kind,
          intake.email,
          intake.kind === 'application'
            ? JSON.stringify(intake.application)
            : null,
          intake.kind === 'application' ? intake.ipPrefixHash : null,
          intake.challengeTimedOut,
          intake.kind === 'application' && intake.screenNoMx,
          now,
        ],
      });
    },
    due(now: Date, limit: number) {
      return db.list<IntakeCandidate>(
        {
          text: `SELECT id, email_normalised FROM partner_form_intake
          WHERE next_attempt_at <= $1 AND expires_at > $1
          ORDER BY next_attempt_at, id`,
          values: [now],
        },
        limit,
      );
    },
    async lockSubject(email: string) {
      return db.readOne<{ id: string; status: string }>({
        text: `SELECT id, status FROM subscriber
          WHERE email_normalised = $1 AND steam_id64 IS NULL FOR UPDATE`,
        values: [email],
      });
    },
    claim(id: string, now: Date) {
      return db.readOne<PartnerIntakeRow>({
        text: `SELECT * FROM partner_form_intake
          WHERE id = $1 AND next_attempt_at <= $2 AND expires_at > $2
          FOR UPDATE SKIP LOCKED`,
        values: [id, now],
      });
    },
    suppressed(email: string) {
      return db.readOne<{ suppressed: boolean }>({
        text: 'SELECT EXISTS (SELECT 1 FROM suppression WHERE email_normalised = $1) AS suppressed',
        values: [email],
      });
    },
    retry(id: string, next: Date) {
      return db.execute({
        text: 'UPDATE partner_form_intake SET attempts = attempts + 1, next_attempt_at = $2 WHERE id = $1',
        values: [id, next],
      });
    },
    remove(id: string) {
      return db.execute({
        text: 'DELETE FROM partner_form_intake WHERE id = $1',
        values: [id],
      });
    },
    purgeExpired(now: Date, limit: number) {
      return db.execute({
        text: `DELETE FROM partner_form_intake WHERE id IN (
          SELECT id FROM partner_form_intake WHERE expires_at <= $1
          ORDER BY expires_at, id LIMIT $2 FOR UPDATE SKIP LOCKED
        )`,
        values: [now, limit],
      });
    },
    purgeAddress(email: string, limit: number) {
      return db.execute({
        text: `DELETE FROM partner_form_intake WHERE id IN (
          SELECT id FROM partner_form_intake WHERE email_normalised = $1 ORDER BY id LIMIT $2
        )`,
        values: [email, limit],
      });
    },
  };
}
