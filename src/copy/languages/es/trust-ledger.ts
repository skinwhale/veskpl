// Spanish copy from docs/translations/es/copy/trust-ledger.md.

export const trustLedgerCopy = {
  sections: {
    introduction: 'Introducción',
    waitlist: 'Lista de espera',
    buildProgress: 'Avance del trabajo',
    supplyReadiness: 'Proveedores listos',
    partnerProgramme: 'Programa de partners',
    policyChanges: 'Cambios en las normas',
    corrections: 'Correcciones',
    launchStatus: 'Estado del lanzamiento',
    whatWentWrong: 'Qué salió mal',
    whatWeChanged: 'Qué hemos cambiado',
    focusForNextMonth: 'Prioridades del mes que viene',
    howWeCountChanges: 'Cambios en cómo contamos',
  },
  figure: (label: string, value: string) => `${label}: ${value}`,
  share: (part: string, whole: string) => `${part} de ${whole}`,
  datedItem: (date: string, text: string) => `${date}: ${text}`,
  waitlist: {
    countedOn: (date: string) => `Recuento del ${date}.`,
    total: 'Total',
    newThisMonth: 'Nuevos este mes',
    joinedThroughReferral: 'Unidos por una invitación',
  },
  supply: {
    evaluated: 'Proveedores evaluados',
    verified: 'Verificados',
    rejected: 'Rechazados',
    evaluatedThisMonth: 'Proveedores evaluados este mes',
    verifiedThisMonth: 'Verificados este mes',
    rejectedThisMonth: 'Rechazados este mes',
    launchProducts: 'Productos para el lanzamiento',
    withVerifiedSupply:
      'Productos para el lanzamiento con proveedor verificado',
  },
  partners: {
    applicationsReceived: 'Solicitudes recibidas',
    approved: 'Aprobadas',
    active: 'Activos',
  },
  link: {
    lead: 'Cada mes publicamos nuestras cifras reales, también las malas, en nuestro registro público, ',
    label: 'el Trust Ledger',
    end: '.',
  },
} as const;
