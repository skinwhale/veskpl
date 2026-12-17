// German copy from docs/translations/de/copy/error-pages.md.

export const errorPagesCopy = {
  notFound: {
    meta: {
      title: 'Seite nicht gefunden',
      description:
        'Diese Seite von Valstara gibt es nicht oder sie ist umgezogen.',
    },
    heading: 'Wir konnten diese Seite nicht finden',
    body: 'Vielleicht enthält der Link einen Tippfehler, oder die Seite ist umgezogen.',
  },
  serverError: {
    meta: {
      title: 'Etwas ist schiefgelaufen',
      description: 'Valstara konnte diese Seite gerade nicht laden.',
    },
    heading: 'Bei uns ist etwas schiefgelaufen',
    body: 'Bitte versuch es in ein paar Minuten noch einmal.',
  },
  home: 'Zur Startseite',
  legit: 'Ist Valstara seriös?',
} as const;
