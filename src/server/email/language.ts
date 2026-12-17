import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import {
  type PublishedLanguage,
  type SiteLanguage,
  publishedLanguages,
} from '../languages/config.ts';
import type { LanguageCopy } from '../languages/copy.ts';
import type { PageLanguage } from '../languages/routes.ts';

import type { emailTemplates } from './template-copy.ts';

const partnerProgrammeTemplates = new Set<string>([
  'partner_application_confirm',
  'partner_application_received',
  'partner_approved',
  'partner_rejected',
  'partner_dashboard_link',
  'partner_welcome',
  'partner_first_signup',
  'partner_digest',
  'partner_announcement',
] satisfies (keyof typeof emailTemplates)[]);

export function emailRecipientKind(template: string): 'partner' | 'member' {
  return partnerProgrammeTemplates.has(template) ? 'partner' : 'member';
}

function recipientLanguage(
  kind: ReturnType<typeof emailRecipientKind>,
): SiteLanguage {
  // Founder decision 2026-12-09 (P-040): no language is stored, and every
  // email goes in English.
  const languages = { partner: 'en', member: 'en' } as const;
  return languages[kind];
}

// The native worker and the Astro server both run from the application root.
// Keep the paths literal and load only the selected published module.
const require = createRequire(resolve('package.json'));
const copyLoaders = {
  de: () => require('./src/copy/languages/de.ts'),
  fr: () => require('./src/copy/languages/fr.ts'),
  pl: () => require('./src/copy/languages/pl.ts'),
  sv: () => require('./src/copy/languages/sv.ts'),
  it: () => require('./src/copy/languages/it.ts'),
  es: () => require('./src/copy/languages/es.ts'),
} satisfies Record<PublishedLanguage, () => unknown>;

async function loadCopy(language: PublishedLanguage): Promise<LanguageCopy> {
  const module = copyLoaders[language]() as { default: LanguageCopy };
  return module.default;
}

export async function resolveEmailLanguage(
  language: SiteLanguage,
  isEnabled: () => Promise<boolean>,
  published = publishedLanguages,
  readCopy = loadCopy,
): Promise<PageLanguage | undefined> {
  if (language === 'en' || !published.includes(language)) return undefined;
  if (!(await isEnabled().catch(() => false))) return undefined;
  return { language, published, copy: await readCopy(language) };
}

export function dispatchEmailLanguage(
  template: string,
  isEnabled: () => Promise<boolean>,
  published = publishedLanguages,
) {
  return resolveEmailLanguage(
    recipientLanguage(emailRecipientKind(template)),
    isEnabled,
    published,
  );
}
