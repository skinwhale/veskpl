// Italian copy from docs/translations/it/copy/trust-ledger.md.

export const trustLedgerCopy = {
  sections: {
    introduction: 'Introduzione',
    waitlist: "Lista d'attesa",
    buildProgress: 'Avanzamento dei lavori',
    supplyReadiness: 'Fornitori pronti',
    partnerProgramme: 'Programma partner',
    policyChanges: 'Modifiche alle regole',
    corrections: 'Correzioni',
    launchStatus: 'Stato del lancio',
    whatWentWrong: 'Cosa è andato storto',
    whatWeChanged: 'Cosa abbiamo cambiato',
    focusForNextMonth: 'Obiettivi del mese prossimo',
    howWeCountChanges: 'Modifiche al modo in cui contiamo',
  },
  figure: (label: string, value: string) => `${label}: ${value}`,
  share: (part: string, whole: string) => `${part} su ${whole}`,
  datedItem: (date: string, text: string) => `${date}: ${text}`,
  waitlist: {
    countedOn: (date: string) => `Conteggio: ${date}.`,
    total: 'Totale',
    newThisMonth: 'Nuovi questo mese',
    joinedThroughReferral: 'Iscritti tramite un invito',
  },
  supply: {
    evaluated: 'Fornitori valutati',
    verified: 'Verificati',
    rejected: 'Respinti',
    evaluatedThisMonth: 'Fornitori valutati questo mese',
    verifiedThisMonth: 'Verificati questo mese',
    rejectedThisMonth: 'Respinti questo mese',
    launchProducts: 'Prodotti per il lancio',
    withVerifiedSupply: 'Prodotti per il lancio con fornitura verificata',
  },
  partners: {
    applicationsReceived: 'Candidature ricevute',
    approved: 'Approvate',
    active: 'Attivi',
  },
  link: {
    lead: 'Ogni mese pubblichiamo i nostri numeri reali, anche quelli negativi, nel nostro registro pubblico, ',
    label: 'il Trust Ledger',
    end: '.',
  },
} as const;
