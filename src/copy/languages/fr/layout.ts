// French copy from docs/translations/fr/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Aller au contenu',
  siteName: 'Valstara',
  headerNavLabel: 'Sections de la page',
  menuLabel: 'Menu',
  languageMenuLabel: 'Langue',
  englishLanguageName: 'English',
  productsMenuLabel: 'Parcourir les catégories de produits',
  headerLinks: [
    {
      anchor: '#products',
      label: 'Produits',
    },
    {
      anchor: '#guarantee',
      label: 'Triple garantie',
    },
    {
      anchor: '#how',
      label: "Comment s'inscrire",
    },
    {
      anchor: '#rewards',
      label: 'Récompenses',
    },
    {
      anchor: '#faq',
      label: 'Questions',
    },
  ],
  joinAnchor: '#join',
  joinLabel: 'Rejoindre la liste',
  footerNavLabel: 'Produits et société',
  footerGroups: [
    {
      id: 'products',
      heading: 'Produits',
    },
    {
      id: 'company',
      heading: 'Société',
    },
  ],
  footerBoilerplate: 'Valstara vend des biens numériques avec une garantie.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Informations légales',
  footerLinks: [
    {
      group: 'company',
      href: '/guarantee',
      label: 'Garantie',
    },
    {
      group: 'company',
      href: '/about',
      label: 'À propos',
    },
    {
      group: 'company',
      href: '/legit',
      label: 'Valstara est-il fiable\u00a0?',
    },
    {
      group: 'company',
      href: '/prices',
      label: 'Indice des prix',
    },
    {
      group: 'company',
      href: '/partners',
      label: 'Partenaires',
    },
    {
      group: 'legal',
      href: '/privacy',
      label: 'Confidentialité',
    },
    {
      group: 'legal',
      href: '/terms',
      label: "Conditions d'utilisation",
    },
    {
      group: 'legal',
      href: '/privacy/storage',
      label: 'Stockage dans le navigateur',
    },
    {
      group: 'legal',
      href: '/giveaway/rules',
      label: 'Règlement du jeu-concours',
    },
  ],
  trustLedgerFooterLink: {
    group: 'company',
    href: '/trust-ledger',
    label: 'Trust Ledger',
  },
  contactHeading: 'Contact',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara est une marque commerciale de 3NITY Digital Limited, société immatriculée à Hong Kong.',
} as const;
