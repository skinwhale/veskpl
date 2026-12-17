// Polish copy from docs/translations/pl/copy/error-pages.md.

export const errorPagesCopy = {
  notFound: {
    meta: {
      title: 'Nie znaleziono strony',
      description: 'Ta strona Valstara nie istnieje albo została przeniesiona.',
    },
    heading: 'Nie możemy znaleźć tej strony',
    body: 'Link może zawierać literówkę albo strona została przeniesiona.',
  },
  serverError: {
    meta: {
      title: 'Coś poszło nie tak',
      description: 'Valstara nie może teraz wczytać tej strony.',
    },
    heading: 'Coś poszło nie tak po naszej stronie',
    body: 'Spróbuj ponownie za kilka minut.',
  },
  home: 'Przejdź na stronę główną',
  legit: 'Czy Valstara jest wiarygodna?',
} as const;
