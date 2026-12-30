import type { DatabaseConnection } from './pool.ts';
import { dsrBatchSize } from './dsr.ts';

// This registry is reconciled to the migrated schema and the data model by test.
// to_jsonb includes every column; projection only removes third-party identities.
const handle =
  "substr(translate(encode(sha256(convert_to($1::text,'UTF8')),'base64'),'+/','-_'),1,12)";
const snapshotIds = `SELECT id FROM leaderboard_snapshot WHERE EXISTS
    (SELECT 1 FROM jsonb_array_elements(entries) item WHERE item->>'display_handle'=${handle})`;
export const subjectExportTables = {
  subscriber: 'id=$1',
  member_session:
    'steam_id64=(SELECT steam_id64 FROM subscriber WHERE id=$1::uuid)',
  // E4-03 decision 17: the stored avatar whose hash the subject holds; the
  // table has no member link. Erasure deletes it (decision 10).
  steam_avatar:
    'avatar_hash=(SELECT steam_avatar_ref FROM subscriber WHERE id=$1::uuid)',
  verification_token: 'subscriber_id=$1',
  referral_edge: 'referrer_id=$1 OR referred_id=$1',
  // E11.7-01: the member's code in the shared registry, and since E11.7-06
  // the partner code registered for any of the member's applications.
  // Erasure retires both rows and clears their owners, so an erased subject
  // has nothing here.
  referral_code: `(owner_kind='member' AND owner_id=$1) OR (owner_kind='partner'
    AND owner_id IN (SELECT id FROM partner WHERE subscriber_id=$1::uuid))`,
  // E11.7-05: the member's partner applications, with the founder's notes
  // and the contract record since E11.7-06. Erasure clears every personal
  // field and the member link, so an erased subject has none here.
  partner: 'subscriber_id=$1',
  partner_form_intake:
    'email_normalised=(SELECT email_normalised FROM subscriber WHERE id=$1::uuid AND verified_at IS NOT NULL AND steam_id64 IS NULL)',
  partner_leaderboard_rank:
    'partner_id IN (SELECT id FROM partner WHERE subscriber_id=$1::uuid)',
  giveaway_entry: 'subscriber_id=$1',
  // E4-08: the member's X post link (decision 9). Erasure deletes these rows.
  giveaway_social_entry: 'subscriber_id=$1',
  // E4-14: the member's answer to the entry step (country, time, rules
  // version and hash). Erasure deletes the row.
  giveaway_entry_country: 'subscriber_id=$1',
  giveaway_draw_snapshot_row: 'subscriber_id=$1',
  // E8-05: the member's random pseudonym in each draw (D-271 item 3).
  // Erasure keeps the rows, as it keeps the snapshot rows.
  giveaway_draw_pseudonym: 'subscriber_id=$1',
  giveaway_draw_selection: 'subscriber_id=$1',
  giveaway_award: 'subscriber_id=$1',
  giveaway_award_candidate: 'subscriber_id=$1',
  // The activity check's decision on the member's referral entries, with any
  // reason the founder typed (E4-09 item 31). Included and kept at erasure
  // (founder decision 2026-12-29, P-052).
  giveaway_entry_review:
    'entry_id IN (SELECT id FROM giveaway_entry WHERE subscriber_id=$1::uuid)',
  // The identity and trade checks on the member's prize (P-052).
  giveaway_winner_check:
    'award_id IN (SELECT id FROM giveaway_award WHERE subscriber_id=$1::uuid)',
  // That one of the member's referral entries is on the activity-check list
  // (E8-03; founder decision 2026-12-29, P-053). Nothing from the marketplace file is kept,
  // and the friend's SteamID64 is not exported. Erasure keeps the rows.
  giveaway_activity_list:
    'entry_id IN (SELECT id FROM giveaway_entry WHERE subscriber_id=$1::uuid)',
  // The outcome recorded on the member's winning X post (P-053).
  giveaway_x_post_check:
    'award_id IN (SELECT id FROM giveaway_award WHERE subscriber_id=$1::uuid)',
  giveaway_draw_void: 'subscriber_id=$1',
  fraud_flag: `subscriber_id=$1 OR (kind='duplicate_identity'
    AND detail->'matched_subscriber_ids' @> jsonb_build_array($1::text))`,
  email_send: 'subscriber_id=$1',
  top_twenty_review: 'subscriber_id=$1',
  top_twenty_review_batch:
    'id IN (SELECT batch_id FROM top_twenty_review WHERE subscriber_id=$1::uuid)',
  leaderboard_snapshot: `id IN (${snapshotIds})`,
  leaderboard_served_snapshot: `snapshot_id IN (${snapshotIds})`,
  suppression:
    'email_normalised=(SELECT email_normalised FROM subscriber WHERE id=$1::uuid AND verified_at IS NOT NULL)',
  brevo_contact_sync: 'subscriber_id=$1',
  dsr_erasure: 'subscriber_id=$1',
  erasure_ledger: 'subscriber_id=$1',
  rate_limit_bucket: `CASE WHEN starts_with(key, 'resend-verification:member:')
      THEN split_part(key, ':', 3) = $1::text
      ELSE position($1::text in key)>0 OR position(
        (SELECT email_normalised FROM subscriber WHERE id=$1::uuid AND verified_at IS NOT NULL) in key)>0
      END`,
  giveaway_draw:
    'id IN (SELECT draw_id FROM giveaway_draw_snapshot_row WHERE subscriber_id=$1::uuid)',
  audit_log: `subject_id=$1::text OR subject_id IN (
    SELECT id::text FROM verification_token WHERE subscriber_id=$1::uuid
    UNION SELECT id::text FROM referral_edge WHERE referrer_id=$1::uuid OR referred_id=$1::uuid
    UNION SELECT id::text FROM partner WHERE subscriber_id=$1::uuid
    UNION SELECT id::text FROM giveaway_entry WHERE subscriber_id=$1::uuid
    UNION SELECT id::text FROM giveaway_draw WHERE id IN
      (SELECT draw_id FROM giveaway_draw_snapshot_row WHERE subscriber_id=$1::uuid)
    UNION SELECT id::text FROM giveaway_award WHERE subscriber_id=$1::uuid
    UNION SELECT id::text FROM fraud_flag WHERE subscriber_id=$1::uuid
    UNION SELECT id::text FROM email_send WHERE subscriber_id=$1::uuid
    UNION SELECT batch_id::text FROM top_twenty_review WHERE subscriber_id=$1::uuid
  )`,
} as const;
export type SubjectExportTable = keyof typeof subjectExportTables;
export function exportSubjectPage(
  db: DatabaseConnection,
  table: SubjectExportTable,
  id: string,
  offset: number,
) {
  return db.list<{ data: Record<string, unknown> }>(
    {
      text: `SELECT to_jsonb(t) AS data FROM ${table} t WHERE ${subjectExportTables[table]} ORDER BY to_jsonb(t)::text OFFSET $2`,
      values: [id, offset],
    },
    dsrBatchSize,
  );
}
