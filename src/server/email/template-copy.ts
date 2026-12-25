import { dsrCopy } from '../../copy/dsr.ts';
import { emailCopy } from '../../copy/email.ts';
import { partnerDashboardCopy } from '../../copy/partner-dashboard.ts';
import { partnersCopy } from '../../copy/partners.ts';

function dsrTemplate(operation: 'export' | 'delete') {
  const copy = dsrCopy;
  const { subject, preheader, button } = copy[operation];
  return { subject, preheader, button, body: copy.emailBody };
}

/** The copy contract of every queued email, using the same modules as pages. */
export const emailTemplates = {
  verification_test: () => emailCopy.verify,
  verification_reminder: () => emailCopy.reminder,
  welcome: () => emailCopy.welcome,
  giveaway_entry_receipt: () => emailCopy.receipt,
  giveaway_winner: () => emailCopy.winner,
  weekly_campaign_update: () => emailCopy.weekly,
  launch_announcement: () => emailCopy.launch,
  dsr_export: () => dsrTemplate('export'),
  dsr_delete: () => dsrTemplate('delete'),
  partner_application_confirm: () => partnersCopy.email.confirm,
  partner_application_received: () => partnersCopy.email.received,
  partner_approved: () => partnersCopy.email.approved,
  partner_rejected: () => partnersCopy.email.rejected,
  partner_dashboard_link: () => partnerDashboardCopy.mail,
  partner_welcome: () => partnerDashboardCopy.welcome,
  partner_first_signup: () => partnersCopy.email.firstSignup,
  partner_invite: () => partnersCopy.email.invite,
  partner_digest: () => partnersCopy.email.digest,
  partner_announcement: () => partnersCopy.email.announcement,
} as const;
