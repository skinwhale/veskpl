// Polish copy from docs/translations/pl/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Przejdź do treści',
  siteName: 'Valstara',
  headerNavLabel: 'Sekcje strony',
  menuLabel: 'Menu',
  languageMenuLabel: 'Język',
  englishLanguageName: 'English',
  productsMenuLabel: 'Przeglądaj grupy produktów',
  headerLinks: [
    {
      anchor: '#products',
      label: 'Produkty',
    },
    {
      anchor: '#guarantee',
      label: 'Potrójna gwarancja',
    },
    {
      anchor: '#how',
      label: 'Jak dołączyć',
    },
    {
      anchor: '#rewards',
      label: 'Nagrody',
    },
    {
      anchor: '#faq',
      label: 'Pytania',
    },
  ],
  joinAnchor: '#join',
  joinLabel: 'Dołącz do listy',
  footerNavLabel: 'Produkty i firma',
  footerGroups: [
    {
      id: 'products',
      heading: 'Produkty',
    },
    {
      id: 'company',
      heading: 'Firma',
    },
  ],
  footerBoilerplate: 'Valstara sprzedaje dobra cyfrowe z gwarancją.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Informacje prawne',
  footerLinks: [
    {
      group: 'company',
      href: '/guarantee',
      label: 'Gwarancja',
    },
    {
      group: 'company',
      href: '/about',
      label: 'O nas',
    },
    {
      group: 'company',
      href: '/legit',
      label: 'Czy Valstara jest wiarygodna?',
    },
    {
      group: 'company',
      href: '/prices',
      label: 'Indeks cen',
    },
    {
      group: 'company',
      href: '/partners',
      label: 'Partnerzy',
    },
    {
      group: 'legal',
      href: '/privacy',
      label: 'Prywatność',
    },
    {
      group: 'legal',
      href: '/terms',
      label: 'Regulamin',
    },
    {
      group: 'legal',
      href: '/privacy/storage',
      label: 'Dane w przeglądarce',
    },
    {
      group: 'legal',
      href: '/giveaway/rules',
      label: 'Regulamin losowania',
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
    'Valstara jest marką handlową spółki 3NITY Digital Limited, zarejestrowanej w Hongkongu.',
} as const;
