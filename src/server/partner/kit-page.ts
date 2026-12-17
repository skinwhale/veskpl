import kitDocument from '../../content/partner-kit.json' with { type: 'json' };
import messageDocument from '../../content/partner-message-templates.json' with { type: 'json' };
import { partnerDashboardCopy } from '../../copy/partner-dashboard.ts';
import { languageDocument } from '../languages/content.ts';
import type { PageLanguage } from '../languages/routes.ts';
import { parsePartnerKit, parsePartnerMessageTemplates } from './kit.ts';
import { presentPartnerKit } from './kit-presentation.ts';

export function partnerKitForPage(
  context: PageLanguage | undefined,
  row: Parameters<typeof presentPartnerKit>[0],
  bearer: string,
  referralEnabled: boolean,
  copy: typeof partnerDashboardCopy,
) {
  if (context === undefined || context.language === 'en')
    return presentPartnerKit(row, bearer, referralEnabled);
  const kit = languageDocument(context, 'partner-kit.json', kitDocument);
  const messages = languageDocument(
    context,
    'partner-message-templates.json',
    messageDocument,
  );
  return presentPartnerKit(
    row,
    bearer,
    referralEnabled,
    parsePartnerKit(kit),
    parsePartnerMessageTemplates(messages),
    copy,
  );
}
