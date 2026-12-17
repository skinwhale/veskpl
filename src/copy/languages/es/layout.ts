// Spanish copy from docs/translations/es/copy/layout.md.

export const layoutCopy = {
  skipToContent: 'Ir al contenido',
  siteName: 'Valstara',
  headerNavLabel: 'Secciones de la página',
  menuLabel: 'Menú',
  languageMenuLabel: 'Idioma',
  englishLanguageName: 'English',
  headerLinks: [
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
  contactHeading: 'Contacto',
  supportEmail: 'support@valstara.com',
  legalLine:
    'Valstara es una marca comercial de 3NITY Digital Limited, sociedad registrada en Hong Kong.',
} as const;
