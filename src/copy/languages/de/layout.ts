// German copy from docs/translations/de/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Zum Inhalt springen',
  siteName: 'Valstara',
  headerNavLabel: 'Abschnitte der Seite',
  menuLabel: 'Menü',
  languageMenuLabel: 'Sprache',
  englishLanguageName: 'English',
  headerLinks: [
    {
      anchor: '#how',
      label: 'So trägst du dich ein',
    },
    {
      anchor: '#rewards',
      label: 'Belohnungen',
    },
    {
      anchor: '#faq',
      label: 'Fragen',
    },
  ],
  joinAnchor: '#join',
  joinLabel: 'Zur Warteliste',
  footerNavLabel: 'Produkte und Unternehmen',
  footerGroups: [
    {
      id: 'company',
      heading: 'Unternehmen',
    },
  ],
  footerBoilerplate: 'Valstara verkauft digitale Waren mit Garantie.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Rechtliches',
  footerLinks: [
    {
      group: 'company',
      href: '/partners',
      label: 'Partner',
    },
    {
      group: 'legal',
      href: '/privacy',
      label: 'Datenschutz',
    },
    {
      group: 'legal',
      href: '/terms',
      label: 'Nutzungsbedingungen',
    },
    {
      group: 'legal',
      href: '/privacy/storage',
      label: 'Speicher im Browser',
    },
    {
      group: 'legal',
      href: '/giveaway/rules',
      label: 'Teilnahmebedingungen',
    },
  ],
  contactHeading: 'Kontakt',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara ist eine Handelsmarke der 3NITY Digital Limited, eingetragen in Hongkong.',
} as const;
