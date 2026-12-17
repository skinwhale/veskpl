// Polish copy from docs/translations/pl/copy/dsr.md.

export const dsrCopy = {
  title: 'Twoje dane',
  description:
    'Poproś o kopię swoich danych lub usuń swój wpis na liście oczekujących.',
  export: {
    heading: 'Pobierz swoje dane',
    body: 'Potwierdź, aby pobrać dane przechowywane w związku z twoim wpisem na liście oczekujących.',
    button: 'Pobierz moje dane',
    subject: 'Twój link do eksportu danych',
    preheader: 'Potwierdź prośbę o pobranie swoich danych.',
  },
  delete: {
    heading: 'Usuń swoje dane',
    body: 'Potwierdź, aby zatrzymać przetwarzanie twojego wpisu na liście oczekujących i poprosić o jego usunięcie. Polityka prywatności opisuje zachowywane zapisy dotyczące nagród, kopie zapasowe i logi doręczeń.',
    button: 'Poproś o usunięcie',
    subject: 'Potwierdź prośbę o usunięcie danych',
    preheader:
      'Potwierdź prośbę o usunięcie swojego wpisu z listy oczekujących.',
  },
  emailBody:
    'Użyj tego linku, aby potwierdzić swoją prośbę. Jest ważny przez 24 godziny. Jeśli to nie twoja prośba, nie musisz nic robić.',
  accepted:
    'Jeśli ten adres ma wpis na liście oczekujących, wyślemy na niego e-mail z linkiem potwierdzającym.',
  pending:
    'Jeśli twoja prośba o usunięcie została potwierdzona, przetwarzanie zostało zatrzymane, a usuwanie danych trwa.',
  exportUsed:
    'Ten link został już użyty. Poproś o nowy link, jeśli potrzebujesz kolejnej kopii.',
  invalid:
    'Ten link jest niedostępny. Poproś o nowy link, podając swój adres e-mail.',
  unavailable:
    'Nie możemy teraz zrealizować tej prośby. Spróbuj ponownie za chwilę.',
  rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za 15 minut.',
  challengeFailed: 'Nie udało się. Spróbuj ponownie.',
  request: 'Wyślij mi link potwierdzający',
  email: 'Adres e-mail',
  noJavaScript: 'Włącz JavaScript, aby poprosić o link potwierdzający.',
  privacy: 'Przeczytaj politykę prywatności',
} as const;
