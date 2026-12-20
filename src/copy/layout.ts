export const layoutCopy = {
  skipToContent: 'Skip to content',
  siteName: 'Valstara',
  headerNavLabel: 'Page sections',
  menuLabel: 'Menu',
  headerLinks: [
    { anchor: '#how', label: 'How to join' },
    { anchor: '#rewards', label: 'Rewards' },
    { anchor: '#faq', label: 'Questions' },
  ],
  joinAnchor: '#join',
  joinLabel: 'Join the waitlist',
  footerNavLabel: 'Products and company',
  footerGroups: [{ id: 'company', heading: 'Company' }],
  footerBoilerplate: 'Valstara sells digital goods with a guarantee.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Legal',
  footerLinks: [
    { group: 'company', href: '/partners', label: 'Partners' },
    { group: 'legal', href: '/privacy', label: 'Privacy' },
    { group: 'legal', href: '/terms', label: 'Terms' },
    { group: 'legal', href: '/privacy/storage', label: 'Storage' },
    { group: 'legal', href: '/giveaway/rules', label: 'Giveaway rules' },
  ],
  contactHeading: 'Contact',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara is a trading brand of 3NITY Digital Limited, registered in Hong Kong.',
} as const;
