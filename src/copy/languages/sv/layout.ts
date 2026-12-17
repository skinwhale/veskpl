// Swedish copy from docs/translations/sv/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Hoppa till innehållet',
  siteName: 'Valstara',
  headerNavLabel: 'Sidans avsnitt',
  menuLabel: 'Meny',
  languageMenuLabel: 'Språk',
  englishLanguageName: 'English',
  productsMenuLabel: 'Bläddra bland produktgrupper',
  headerLinks: [
    {
      anchor: '#products',
      label: 'Produkter',
    },
    {
      anchor: '#guarantee',
      label: 'Trippelgaranti',
    },
    {
      anchor: '#how',
      label: 'Så går du med',
    },
    {
      anchor: '#rewards',
      label: 'Belöningar',
    },
    {
      anchor: '#faq',
      label: 'Frågor',
    },
  ],
  joinAnchor: '#join',
  joinLabel: 'Gå med i listan',
  footerNavLabel: 'Produkter och företag',
  footerGroups: [
    {
      id: 'products',
      heading: 'Produkter',
    },
    {
      id: 'company',
      heading: 'Företaget',
    },
  ],
  footerBoilerplate: 'Valstara säljer digitala varor med garanti.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Juridik',
  footerLinks: [
    {
      group: 'company',
      href: '/guarantee',
      label: 'Garanti',
    },
    {
      group: 'company',
      href: '/about',
      label: 'Om oss',
    },
    {
      group: 'company',
      href: '/legit',
      label: 'Är Valstara seriöst?',
    },
    {
      group: 'company',
      href: '/prices',
      label: 'Prisindex',
    },
    {
      group: 'company',
      href: '/partners',
      label: 'Partner',
    },
    {
      group: 'legal',
      href: '/privacy',
      label: 'Integritet',
    },
    {
      group: 'legal',
      href: '/terms',
      label: 'Villkor',
    },
    {
      group: 'legal',
      href: '/privacy/storage',
      label: 'Lagring i webbläsaren',
    },
    {
      group: 'legal',
      href: '/giveaway/rules',
      label: 'Regler för utlottningen',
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
    'Valstara är ett handelsnamn för 3NITY Digital Limited, ett bolag registrerat i Hongkong.',
} as const;
