// Polish copy from docs/translations/pl/copy/admin.md.

export const adminCopy = {
  authenticationRequired: 'Wymagane uwierzytelnienie.',
  invalidRequest: 'Nie udało się przetworzyć żądania.',
  temporarilyUnavailable: 'Kolejka do sprawdzenia jest chwilowo niedostępna.',
  exportUnavailable: 'Eksport jest chwilowo niedostępny.',
  healthUnavailable: 'Widok stanu systemu jest chwilowo niedostępny.',
  referralVoidInvalid:
    'Wyślij id osoby zapisanej i powód: jeden wiersz od 1 do 200 znaków, bez adresu e-mail i adresu IP.',
  referralNotFound: 'Ta osoba zapisana nie ma żadnego polecenia.',
  referralAlreadyVoided: 'To polecenie jest już unieważnione.',
  referralNotVoided: 'To polecenie nie jest unieważnione.',
  referralNotChangeable:
    'Tego polecenia nie można zmienić. Zostało odrzucone albo osoba polecająca jest zdyskwalifikowana, w trakcie usuwania lub usunięta.',
  referralVoidUnavailable: 'Operacja na poleceniach jest chwilowo niedostępna.',
  partnerInput: {
    partnerId: 'Wskaż partnera po jego id.',
    actor: 'Trzeba podać osobę, która wykonuje działanie.',
    date: 'Wpisz datę w formacie YYYY-MM-DD. Musi to być data, która istnieje w kalendarzu.',
    contractVersion:
      'Wersja umowy ma od 1 do 50 znaków: liter, cyfr, kropek, łączników lub podkreślników, i zaczyna się od litery albo cyfry. Nie może zawierać adresu IP.',
    contractReference:
      'Numer referencyjny umowy to jeden wiersz od 1 do 200 znaków, bez adresu e-mail i adresu IP.',
    signedInFuture: 'Data podpisania umowy nie może być datą przyszłą.',
    signedBeforeSent: 'Umowy nie można podpisać przed jej wysłaniem.',
    status:
      'Status musi mieć jedną z wartości: applied, approved, contract_sent, active, paused, terminated albo rejected.',
    type: 'Typ musi mieć jedną z wartości: standard, student_ambassador albo creator.',
    university:
      'Ambasador studencki musi mieć podaną uczelnię: jeden wiersz od 1 do 200 znaków, bez adresu e-mail i adresu IP.',
    universityNotAllowed:
      'Uczelnię podaje się tylko dla ambasadora studenckiego.',
    notes: 'Notatki mają od 1 do 2000 znaków, bez adresu e-mail i adresu IP.',
  },
  partnerListInvalid:
    'Filtruj według status, type, since (YYYY-MM-DD), stale=true albo after, każdego najwyżej raz.',
  partnerBodyInvalid: 'Treść żądania nie pasuje do tej operacji dla partnerów.',
  partnerNotFound: 'Nie ma zgłoszenia partnerskiego o tym id.',
  partnerPurged:
    'Dane osobowe z tego zgłoszenia zostały trwale usunięte, więc zgłoszenia nie można już zmienić.',
  partnerWrongStatus: (status: string) =>
    `Ta operacja nie dotyczy partnera o statusie ${status}.`,
  partnerCodeRefusal: {
    format: 'Ten kod nie składa się z 4 do 16 liter i cyfr.',
    blocked: 'Ten kod jest na liście zablokowanych kodów.',
    taken: 'Ten kod jest już zarejestrowany.',
  },
  partnerCodeAlternatives: (alternatives: readonly string[]) =>
    alternatives.length === 0
      ? 'Brak dostępnych kodów zastępczych.'
      : `Zamiast niego dostępne są: ${alternatives.join(', ')}.`,
  partnerUnavailable: 'Operacja dla partnerów jest chwilowo niedostępna.',
  partnerExportUnavailable: 'Eksport partnerów jest chwilowo niedostępny.',
  partnerAnnouncement: {
    bodyInvalid:
      'Wyślij { "id": "<announcement id>" }, a dla próby bez wysyłki dodaj "dry_run": true.',
    notFound:
      'W src/content/partner-announcements/ nie ma ogłoszenia o tym id.',
    invalid: (problems: readonly string[]) =>
      `To ogłoszenie łamie swoje zasady: ${problems.join('; ')}.`,
    flagsOff: (flags: readonly string[]) =>
      `Nic nie trafiło do kolejki, bo te flagi są wyłączone: ${flags.join(', ')}.`,
    unavailable: 'Operacja ogłoszeń jest chwilowo niedostępna.',
  },
  trustLedgerFigures: {
    query: 'Podaj jeden miesiąc jako month=YYYY-MM i nic więcej.',
    futureMonth:
      'Ten miesiąc jeszcze się nie zaczął, więc nie ma jeszcze danych.',
    actor: 'Trzeba podać osobę, która wykonuje działanie.',
    unavailable: 'Dane do rejestru Trust Ledger są chwilowo niedostępne.',
  },
  sourceReport: {
    query:
      'Podaj zakres jako from=YYYY-MM-DD i to=YYYY-MM-DD, każde raz, i nic więcej.',
    range:
      'Zakres musi zaczynać się od daty, która istnieje w kalendarzu, i kończyć tego samego dnia albo później.',
    tooManyRows:
      'Ten zakres ma więcej wierszy, niż mieści jeden raport. Wybierz krótszy zakres.',
    actor: 'Trzeba podać osobę, która wykonuje działanie.',
    unavailable: 'Raport źródeł jest chwilowo niedostępny.',
    retention:
      'Wartości UTM przechowujemy przez 12 miesięcy, więc ten raport obejmuje tylko zapisy, których wartości wciąż mamy. Nie liczymy usuniętych osób zapisanych ani usunięć w toku.',
  },
} as const;
