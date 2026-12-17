// German copy from docs/translations/de/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Zum Inhalt springen',
  siteName: 'Valstara',
  headerNavLabel: 'Abschnitte der Seite',
  menuLabel: 'Menü',
  languageMenuLabel: 'Sprache',
  englishLanguageName: 'English',
  productsMenuLabel: 'Produktgruppen ansehen',
  headerLinks: [
    {
      anchor: '#products',
      label: 'Produkte',
    },
    {
      anchor: '#guarantee',
      label: 'Dreifach-Garantie',
    },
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
      id: 'products',
      heading: 'Produkte',
    },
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
      href: '/guarantee',
      label: 'Garantie',
    },
    {
      group: 'company',
      href: '/about',
      label: 'Über uns',
    },
    {
      group: 'company',
      href: '/legit',
      label: 'Ist Valstara seriös?',
    },
    {
      group: 'company',
      href: '/prices',
      label: 'Preisindex',
    },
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
  trustLedgerFooterLink: {
    group: 'company',
    href: '/trust-ledger',
    label: 'Trust Ledger',
  },
  contactHeading: 'Kontakt',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara ist eine Handelsmarke der 3NITY Digital Limited, eingetragen in Hongkong.',
} as const;
