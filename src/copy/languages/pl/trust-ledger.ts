// Polish copy from docs/translations/pl/copy/trust-ledger.md.

export const trustLedgerCopy = {
  sections: {
    introduction: 'Wstęp',
    waitlist: 'Lista oczekujących',
    buildProgress: 'Postęp prac',
    supplyReadiness: 'Gotowość zaopatrzenia',
    partnerProgramme: 'Program partnerski',
    policyChanges: 'Zmiany zasad',
    corrections: 'Poprawki',
    launchStatus: 'Status startu',
    whatWentWrong: 'Co poszło nie tak',
    whatWeChanged: 'Co zmieniliśmy',
    focusForNextMonth: 'Priorytety na następny miesiąc',
    howWeCountChanges: 'Zmiany w sposobie liczenia',
  },
  figure: (label: string, value: string) => `${label}: ${value}`,
  share: (part: string, whole: string) => `${part} z ${whole}`,
  datedItem: (date: string, text: string) => `${date}: ${text}`,
  waitlist: {
    countedOn: (date: string) => `Stan na ${date}.`,
    total: 'Łącznie',
    newThisMonth: 'Nowe osoby w tym miesiącu',
    joinedThroughReferral: 'Z polecenia',
  },
  supply: {
    evaluated: 'Ocenieni dostawcy',
    verified: 'Zweryfikowani',
    rejected: 'Odrzuceni',
    evaluatedThisMonth: 'Dostawcy ocenieni w tym miesiącu',
    verifiedThisMonth: 'Zweryfikowani w tym miesiącu',
    rejectedThisMonth: 'Odrzuceni w tym miesiącu',
    launchProducts: 'Produkty na start',
    withVerifiedSupply: 'Produkty na start ze zweryfikowanym zaopatrzeniem',
  },
  partners: {
    applicationsReceived: 'Otrzymane zgłoszenia',
    approved: 'Zaakceptowane',
    active: 'Aktywni',
  },
  link: {
    lead: 'Co miesiąc publikujemy nasze prawdziwe liczby, także te złe, w ',
    label: 'Trust Ledger',
    end: ', naszym publicznym rejestrze.',
  },
} as const;
