// Spanish copy from docs/translations/es/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Ir al contenido',
  siteName: 'Valstara',
  headerNavLabel: 'Secciones de la página',
  menuLabel: 'Menú',
  languageMenuLabel: 'Idioma',
  englishLanguageName: 'English',
  productsMenuLabel: 'Ver los grupos de productos',
  headerLinks: [
    {
      anchor: '#products',
      label: 'Productos',
    },
    {
      anchor: '#guarantee',
      label: 'Triple garantía',
    },
    {
      anchor: '#how',
      label: 'Cómo unirte',
    },
    {
      anchor: '#rewards',
      label: 'Recompensas',
    },
    {
      anchor: '#faq',
      label: 'Preguntas',
    },
  ],
  joinAnchor: '#join',
  joinLabel: 'Únete a la lista',
  footerNavLabel: 'Productos y empresa',
  footerGroups: [
    {
      id: 'products',
      heading: 'Productos',
    },
    {
      id: 'company',
      heading: 'Empresa',
    },
  ],
  footerBoilerplate: 'Valstara vende bienes digitales con garantía.',
  footerCopyright: (year: number) => `© ${year} 3NITY Digital Limited`,
  footerLegalLabel: 'Información legal',
  footerLinks: [
    {
      group: 'company',
      href: '/guarantee',
      label: 'Garantía',
    },
    {
      group: 'company',
      href: '/about',
      label: 'Quiénes somos',
    },
    {
      group: 'company',
      href: '/legit',
      label: '¿Es fiable Valstara?',
    },
    {
      group: 'company',
      href: '/prices',
      label: 'Índice de precios',
    },
    {
      group: 'company',
      href: '/partners',
      label: 'Partners',
    },
    {
      group: 'legal',
      href: '/privacy',
      label: 'Privacidad',
    },
    {
      group: 'legal',
      href: '/terms',
      label: 'Condiciones',
    },
    {
      group: 'legal',
      href: '/privacy/storage',
      label: 'Datos guardados en el navegador',
    },
    {
      group: 'legal',
      href: '/giveaway/rules',
      label: 'Bases del sorteo',
    },
  ],
  trustLedgerFooterLink: {
    group: 'company',
    href: '/trust-ledger',
    label: 'Trust Ledger',
  },
  contactHeading: 'Contacto',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara es una marca comercial de 3NITY Digital Limited, sociedad registrada en Hong Kong.',
} as const;
