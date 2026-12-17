// German copy from docs/translations/de/copy/trust-ledger.md.

export const trustLedgerCopy = {
  sections: {
    introduction: 'Einleitung',
    waitlist: 'Warteliste',
    buildProgress: 'Fortschritt der Entwicklung',
    supplyReadiness: 'Stand der Beschaffung',
    partnerProgramme: 'Partnerprogramm',
    policyChanges: 'Änderungen unserer Regeln',
    corrections: 'Korrekturen',
    launchStatus: 'Stand des Starts',
    whatWentWrong: 'Was schiefgelaufen ist',
    whatWeChanged: 'Was wir geändert haben',
    focusForNextMonth: 'Schwerpunkt im nächsten Monat',
    howWeCountChanges: 'Änderungen an unserer Zählweise',
  },
  figure: (label: string, value: string) => `${label}: ${value}`,
  share: (part: string, whole: string) => `${part} von ${whole}`,
  datedItem: (date: string, text: string) => `${date}: ${text}`,
  waitlist: {
    countedOn: (date: string) => `Gezählt am ${date}.`,
    total: 'Gesamt',
    newThisMonth: 'Neu in diesem Monat',
    joinedThroughReferral: 'Über eine Empfehlung dazugekommen',
  },
  supply: {
    evaluated: 'Geprüfte Lieferanten',
    verified: 'Bestätigt',
    rejected: 'Abgelehnt',
    evaluatedThisMonth: 'In diesem Monat geprüfte Lieferanten',
    verifiedThisMonth: 'In diesem Monat bestätigt',
    rejectedThisMonth: 'In diesem Monat abgelehnt',
    launchProducts: 'Produkte zum Start',
    withVerifiedSupply: 'Produkte zum Start mit bestätigter Lieferung',
  },
  partners: {
    applicationsReceived: 'Eingegangene Bewerbungen',
    approved: 'Angenommen',
    active: 'Aktiv',
  },
  link: {
    lead: 'Wir veröffentlichen jeden Monat unsere echten Zahlen, auch die schlechten, im ',
    label: 'Trust Ledger',
    end: '.',
  },
} as const;
