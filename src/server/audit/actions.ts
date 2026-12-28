export const auditActions = [
  'subscriber.disqualified',
  'subscriber.disqualification_reversed',
  'subscriber.anonymised',
  'fraud.reviewed',
  'fraud.domain_allowed',
  'referral.counters_repaired',
  'referral.voided',
  'referral.unvoided',
  'flag.changed',
  'flag.enable_refused',
  'export.run',
  'draw.executed',
  'giveaway.top_twenty_reviewed',
  'giveaway.top_twenty_review_invalidated',
  'giveaway.entries_backfilled',
  'giveaway.award_notified',
  'giveaway.award_checked',
  'giveaway.award_replaced',
  'giveaway.substitution_offered',
  'giveaway.substitution_replacement',
  'giveaway.substitution_cash',
  'consent.marketing_granted',
  'consent.marketing_withdrawn',
  'subscriber.unsubscribed',
  'dsr.requested',
  'dsr.fulfilled',
  'handoff.final_reminders_queued',
  'partner.listed',
  'partner.viewed',
  'partner.approved',
  'partner.rejected',
  'partner.contract_sent',
  'partner.contract_signed',
  'partner.paused',
  'partner.terminated',
  'partner.reactivated',
  'partner.type_changed',
  'partner.signup_link_issued',
  'partner.code_changed',
  'partner.note_replaced',
  'partner.exported',
  'partner.optional_email_withdrawn',
  'partner.announcement_run',
  'partner.announcement_queued',
  'report.sources_counted',
  'giveaway.opted_in',
  'subscriber.looked_up',
  'email.launch_announcement_queued',
  // E4-09: the activity check (OQ-18) and its per-entry decisions.
  'giveaway.activity_check_completed',
  'giveaway.entry_kept',
  'giveaway.entry_excluded',
  // E8-03: the activity-check import (D-263 item 1).
  'giveaway.activity_imported',
] as const;

export type AuditAction = (typeof auditActions)[number];

const auditActionSet = new Set<string>(auditActions);

export function isAuditAction(action: string): action is AuditAction {
  return auditActionSet.has(action);
}
