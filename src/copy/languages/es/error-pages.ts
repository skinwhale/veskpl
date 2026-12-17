// Spanish copy from docs/translations/es/copy/error-pages.md.

export const errorPagesCopy = {
  notFound: {
    meta: {
      title: 'Página no encontrada',
      description:
        'Esta página de Valstara no existe o ha cambiado de dirección.',
    },
    heading: 'No encontramos esta página',
    body: 'Puede que el enlace tenga una errata o que la página haya cambiado de dirección.',
  },
  serverError: {
    meta: {
      title: 'Algo ha fallado',
      description: 'Ahora mismo Valstara no puede cargar esta página.',
    },
    heading: 'Algo ha fallado por nuestra parte',
    body: 'Vuelve a intentarlo dentro de unos minutos.',
  },
  home: 'Ir a la página de inicio',
  legit: '¿Es fiable Valstara?',
} as const;
