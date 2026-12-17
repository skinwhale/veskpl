// Swedish copy from docs/translations/sv/copy/trust-ledger.md.

export const trustLedgerCopy = {
  sections: {
    introduction: 'Inledning',
    waitlist: 'Väntelista',
    buildProgress: 'Framsteg i arbetet',
    supplyReadiness: 'Leverantörsberedskap',
    partnerProgramme: 'Partnerprogrammet',
    policyChanges: 'Ändrade riktlinjer',
    corrections: 'Rättelser',
    launchStatus: 'Lanseringsstatus',
    whatWentWrong: 'Vad som gick fel',
    whatWeChanged: 'Vad vi ändrade',
    focusForNextMonth: 'Fokus nästa månad',
    howWeCountChanges: 'Ändringar i hur vi räknar',
  },
  figure: (label: string, value: string) => `${label}: ${value}`,
  share: (part: string, whole: string) => `${part} av ${whole}`,
  datedItem: (date: string, text: string) => `${date}: ${text}`,
  waitlist: {
    countedOn: (date: string) => `Räknat den ${date}.`,
    total: 'Totalt',
    newThisMonth: 'Nya den här månaden',
    joinedThroughReferral: 'Gick med via en värvning',
  },
  supply: {
    evaluated: 'Utvärderade leverantörer',
    verified: 'Verifierade',
    rejected: 'Avvisade',
    evaluatedThisMonth: 'Leverantörer utvärderade den här månaden',
    verifiedThisMonth: 'Verifierade den här månaden',
    rejectedThisMonth: 'Avvisade den här månaden',
    launchProducts: 'Produkter vid lanseringen',
    withVerifiedSupply:
      'Produkter vid lanseringen med verifierade leverantörer',
  },
  partners: {
    applicationsReceived: 'Mottagna ansökningar',
    approved: 'Godkända',
    active: 'Aktiva',
  },
  link: {
    lead: 'Vi publicerar våra verkliga siffror varje månad, även de dåliga, i ',
    label: 'Trust Ledger',
    end: ', vår offentliga redovisning.',
  },
} as const;
