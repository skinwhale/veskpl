// Italian copy from docs/translations/it/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Vai al contenuto',
  siteName: 'Valstara',
  headerNavLabel: 'Sezioni della pagina',
  menuLabel: 'Menu',
  languageMenuLabel: 'Lingua',
  englishLanguageName: 'English',
  productsMenuLabel: 'Sfoglia i gruppi di prodotti',
  headerLinks: [
    {
      anchor: '#products',
      label: 'Prodotti',
    },
    {
      anchor: '#guarantee',
      label: 'Tripla garanzia',
    },
    {
      anchor: '#how',
      label: 'Come iscriversi',
    },
    {
      anchor: '#rewards',
      label: 'Ricompense',
    },
    {
      anchor: '#faq',
      label: 'Domande',
    },
  ],
  joinAnchor: '#join',
  joinLabel: 'Iscriviti alla lista',
  footerNavLabel: 'Prodotti e azienda',
  footerGroups: [
    {
      id: 'products',
      heading: 'Prodotti',
    },
    {
      id: 'company',
      heading: 'Azienda',
    },
  ],
  footerBoilerplate: 'Valstara vende beni digitali con garanzia.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Note legali',
  footerLinks: [
    {
      group: 'company',
      href: '/guarantee',
      label: 'Garanzia',
    },
    {
      group: 'company',
      href: '/about',
      label: 'Chi siamo',
    },
    {
      group: 'company',
      href: '/legit',
      label: 'Valstara è affidabile?',
    },
    {
      group: 'company',
      href: '/prices',
      label: 'Indice dei prezzi',
    },
    {
      group: 'company',
      href: '/partners',
      label: 'Partner',
    },
    {
      group: 'legal',
      href: '/privacy',
      label: 'Privacy',
    },
    {
      group: 'legal',
      href: '/terms',
      label: 'Termini',
    },
    {
      group: 'legal',
      href: '/privacy/storage',
      label: 'Dati salvati nel browser',
    },
    {
      group: 'legal',
      href: '/giveaway/rules',
      label: 'Regolamento del giveaway',
    },
  ],
  trustLedgerFooterLink: {
    group: 'company',
    href: '/trust-ledger',
    label: 'Trust Ledger',
  },
  contactHeading: 'Contatti',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara è un marchio commerciale di 3NITY Digital Limited, società registrata a Hong Kong.',
} as const;
