// Polish copy from docs/translations/pl/copy/unsubscribe.md.

export const unsubscribeCopy = {
  meta: {
    title: 'Ustawienia e-maili',
    description: 'Wybierz, jakie e-maile wysyła ci Valstara.',
  },
  confirm: {
    heading: 'Wybierz, co chcesz wyłączyć',
    body: 'Link z e-maila marketingowego wyłącza e-maile marketingowe. Link z e-maila serwisowego wyłącza wszystkie e-maile. Możesz też całkowicie zrezygnować z listy oczekujących.',
    message: 'Wypisz się z tych e-maili',
    leave: 'Zrezygnuj z listy oczekujących i wyłącz wszystkie e-maile',
  },
  complete: {
    heading: 'Twój wybór jest zapisany',
    body: 'Zaktualizowaliśmy twoje ustawienia e-maili.',
  },
  invalid: {
    heading: 'Ten link jest niedostępny',
    body: 'Ten link do ustawień e-maili wygasł albo jest nieprawidłowy.',
  },
  unavailable: {
    heading: 'Nie udało się',
    body: 'Nie zapisaliśmy twojego wyboru. Spróbuj ponownie.',
    retry: 'Spróbuj ponownie',
  },
  rateLimitedHeading: 'Poczekaj chwilę',
  rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
  invalidInput: 'Nie udało się obsłużyć tej prośby.',
} as const;
