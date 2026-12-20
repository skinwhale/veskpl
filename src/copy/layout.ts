export const layoutCopy = {
  skipToContent: 'Skip to content',
  siteName: 'Velskins', // BG §2.4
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
  footerBoilerplate: 'Peer-to-peer CS2 skins marketplace.', // design spec §4.14
  // FOUNDER-INPUT P-004
  footerCopyright: (year: number) => `© ${year} Velskins`,
  footerLegalLabel: 'Legal',
  footerLinks: [
    { group: 'company', href: '/partners', label: 'Partners' },
    { group: 'legal', href: '/privacy', label: 'Privacy' },
    { group: 'legal', href: '/terms', label: 'Terms' },
    { group: 'legal', href: '/privacy/storage', label: 'Storage' },
    { group: 'legal', href: '/giveaway/rules', label: 'Giveaway rules' },
  ],
  contactHeading: 'Contact',
} as const;
