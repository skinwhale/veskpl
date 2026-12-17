import { dsrCopy } from '../../copy/dsr.ts';
import { emailCopy } from '../../copy/email.ts';
import { partnerDashboardCopy } from '../../copy/partner-dashboard.ts';
import { partnersCopy } from '../../copy/partners.ts';
import { pageCopy } from '../languages/copy.ts';
import type { PageLanguage } from '../languages/routes.ts';

export function emailLayoutCopy(language?: PageLanguage) {
  return pageCopy(language, 'email', { emailCopy }).emailCopy;
}

function dsrTemplate(
  language: PageLanguage | undefined,
  operation: 'export' | 'delete',
) {
  const copy = pageCopy(language, 'dsr', { dsrCopy }).dsrCopy;
  const { subject, preheader, button } = copy[operation];
  return { subject, preheader, button, body: copy.emailBody };
}

function programmeCopy(language?: PageLanguage) {
  return pageCopy(language, 'partners', { partnersCopy }).partnersCopy.email;
}

function dashboardCopy(language?: PageLanguage) {
  return pageCopy(language, 'partner-dashboard', { partnerDashboardCopy })
    .partnerDashboardCopy;
}

/** The copy contract of every queued email, using the same modules as pages. */
export const emailTemplates = {
  verification_test: (language?: PageLanguage) =>
    emailLayoutCopy(language).verify,
  verification_reminder: (language?: PageLanguage) =>
    emailLayoutCopy(language).reminder,
  welcome: (language?: PageLanguage) => emailLayoutCopy(language).welcome,
  milestone_reached: (language?: PageLanguage) =>
    emailLayoutCopy(language).milestone,
  status_link: (language?: PageLanguage) =>
    emailLayoutCopy(language).statusLink,
  giveaway_entry_receipt: (language?: PageLanguage) =>
    emailLayoutCopy(language).receipt,
  giveaway_winner: (language?: PageLanguage) =>
    emailLayoutCopy(language).winner,
  weekly_campaign_update: (language?: PageLanguage) =>
    emailLayoutCopy(language).weekly,
  dsr_export: (language?: PageLanguage) => dsrTemplate(language, 'export'),
  dsr_delete: (language?: PageLanguage) => dsrTemplate(language, 'delete'),
  partner_application_confirm: (language?: PageLanguage) =>
    programmeCopy(language).confirm,
  partner_application_received: (language?: PageLanguage) =>
    programmeCopy(language).received,
  partner_approved: (language?: PageLanguage) =>
    programmeCopy(language).approved,
  partner_rejected: (language?: PageLanguage) =>
    programmeCopy(language).rejected,
  partner_dashboard_link: (language?: PageLanguage) =>
    dashboardCopy(language).mail,
  partner_welcome: (language?: PageLanguage) => dashboardCopy(language).welcome,
  partner_first_signup: (language?: PageLanguage) =>
    programmeCopy(language).firstSignup,
  partner_invite: (language?: PageLanguage) => programmeCopy(language).invite,
  partner_digest: (language?: PageLanguage) => programmeCopy(language).digest,
  partner_announcement: (language?: PageLanguage) =>
    programmeCopy(language).announcement,
} as const;
