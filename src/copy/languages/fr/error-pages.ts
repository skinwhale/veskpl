// French copy from docs/translations/fr/copy/error-pages.md.

export const errorPagesCopy = {
  notFound: {
    meta: {
      title: 'Page introuvable',
      description: "Cette page de Valstara n'existe pas ou a été déplacée.",
    },
    heading: "Nous n'avons pas trouvé cette page",
    body: 'Le lien contient peut-être une faute de frappe, ou la page a peut-être été déplacée.',
  },
  serverError: {
    meta: {
      title: 'Un problème est survenu',
      description: "Valstara n'a pas pu charger cette page pour le moment.",
    },
    heading: 'Un problème est survenu de notre côté',
    body: 'Veuillez réessayer dans quelques minutes.',
  },
  home: "Aller à la page d'accueil",
  legit: 'Valstara est-il fiable\u00a0?',
} as const;
