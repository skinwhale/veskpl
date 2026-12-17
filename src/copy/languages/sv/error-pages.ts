// Swedish copy from docs/translations/sv/copy/error-pages.md.

export const errorPagesCopy = {
  notFound: {
    meta: {
      title: 'Sidan hittades inte',
      description: 'Den här sidan på Valstara finns inte eller har flyttats.',
    },
    heading: 'Vi hittade inte sidan',
    body: 'Länken kan vara felskriven, eller så har sidan flyttats.',
  },
  serverError: {
    meta: {
      title: 'Något gick fel',
      description: 'Valstara kunde inte läsa in sidan just nu.',
    },
    heading: 'Något gick fel hos oss',
    body: 'Försök igen om några minuter.',
  },
  home: 'Gå till startsidan',
  legit: 'Är Valstara seriöst?',
} as const;
