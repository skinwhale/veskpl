// French copy from docs/translations/fr/copy/trust-ledger.md.

export const trustLedgerCopy = {
  sections: {
    introduction: 'Introduction',
    waitlist: "Liste d'attente",
    buildProgress: 'Avancement du développement',
    supplyReadiness: "Préparation de l'approvisionnement",
    partnerProgramme: 'Programme partenaires',
    policyChanges: 'Changements de nos règles',
    corrections: 'Corrections',
    launchStatus: 'État du lancement',
    whatWentWrong: "Ce qui n'a pas marché",
    whatWeChanged: 'Ce que nous avons changé',
    focusForNextMonth: 'Priorités du mois prochain',
    howWeCountChanges: 'Changements dans notre façon de compter',
  },
  figure: (label: string, value: string) => `${label}\u00a0: ${value}`,
  share: (part: string, whole: string) => `${part} sur ${whole}`,
  datedItem: (date: string, text: string) => `${date}\u00a0: ${text}`,
  waitlist: {
    countedOn: (date: string) => `Décompte du ${date}.`,
    total: 'Total',
    newThisMonth: 'Nouveaux ce mois-ci',
    joinedThroughReferral: 'Arrivés par un parrainage',
  },
  supply: {
    evaluated: 'Fournisseurs évalués',
    verified: 'Vérifiés',
    rejected: 'Refusés',
    evaluatedThisMonth: 'Fournisseurs évalués ce mois-ci',
    verifiedThisMonth: 'Vérifiés ce mois-ci',
    rejectedThisMonth: 'Refusés ce mois-ci',
    launchProducts: 'Produits du lancement',
    withVerifiedSupply:
      'Produits du lancement avec un approvisionnement vérifié',
  },
  partners: {
    applicationsReceived: 'Candidatures reçues',
    approved: 'Acceptées',
    active: 'Actifs',
  },
  link: {
    lead: 'Chaque mois, nous publions nos vrais chiffres, y compris les mauvais, dans ',
    label: 'le Trust Ledger',
    end: ', notre registre public.',
  },
} as const;
