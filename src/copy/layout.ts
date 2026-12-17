export const layoutCopy = {
  skipToContent: 'Skip to content',
  siteName: 'Valstara',
  headerNavLabel: 'Page sections',
  menuLabel: 'Menu',
  languageMenuLabel: 'Language',
  englishLanguageName: 'English',
  productsMenuLabel: 'Browse product groups',
  headerLinks: [
    { anchor: '#products', label: 'Products' },
    { anchor: '#guarantee', label: 'Triple Guarantee' },
    { anchor: '#how', label: 'How to join' },
    { anchor: '#rewards', label: 'Rewards' },
    { anchor: '#faq', label: 'Questions' },
  ],
  joinAnchor: '#join',
  joinLabel: 'Join the waitlist',
  footerNavLabel: 'Products and company',
  footerGroups: [
    { id: 'products', heading: 'Products' },
    { id: 'company', heading: 'Company' },
  ],
  footerBoilerplate: 'Valstara sells digital goods with a guarantee.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Legal',
  footerLinks: [
    { group: 'company', href: '/guarantee', label: 'Guarantee' },
    { group: 'company', href: '/about', label: 'About' },
    { group: 'company', href: '/legit', label: 'Is Valstara legit?' },
    // D-098 Q3: kept when the price index serves its paused page as well.
    { group: 'company', href: '/prices', label: 'Price index' },
    { group: 'company', href: '/partners', label: 'Partners' },
    { group: 'legal', href: '/privacy', label: 'Privacy' },
    { group: 'legal', href: '/terms', label: 'Terms' },
    { group: 'legal', href: '/privacy/storage', label: 'Storage' },
    { group: 'legal', href: '/giveaway/rules', label: 'Giveaway rules' },
  ],
  // E11.8-01: follows committed entries, including when the page is paused.
  trustLedgerFooterLink: {
    group: 'company',
    href: '/trust-ledger',
    label: 'Trust Ledger',
  },
  contactHeading: 'Contact',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara is a trading brand of 3NITY Digital Limited, registered in Hong Kong.',
} as const;
