// Spanish copy from docs/translations/es/copy/admin.md.

export const adminCopy = {
  authenticationRequired: 'Hace falta autenticarse.',
  invalidRequest: 'No se ha podido procesar la solicitud.',
  temporarilyUnavailable:
    'La cola de revisión no está disponible en este momento.',
  exportUnavailable: 'La exportación no está disponible en este momento.',
  healthUnavailable:
    'La vista del estado del sistema no está disponible en este momento.',
  referralVoidInvalid:
    'Envía el id de un suscriptor y un motivo: una línea de 1 a 200 caracteres, sin direcciones de email ni IP.',
  referralNotFound: 'No existe ninguna invitación para ese suscriptor.',
  referralAlreadyVoided: 'Esa invitación ya está anulada.',
  referralNotVoided: 'Esa invitación no está anulada.',
  referralNotChangeable:
    'Esa invitación no se puede cambiar: se rechazó, o quien la envió está descalificado, en proceso de borrado o ya borrado.',
  referralVoidUnavailable:
    'El comando de invitaciones no está disponible en este momento.',
  partnerInput: {
    partnerId: 'Indica el partner por su id.',
    actor: 'Hace falta una persona responsable de la acción.',
    date: 'Escribe la fecha como YYYY-MM-DD, con una fecha real del calendario.',
    contractVersion:
      'Una versión de contrato tiene de 1 a 50 letras, cifras, puntos, guiones o guiones bajos, y empieza por una letra o una cifra. No puede contener una dirección IP.',
    contractReference:
      'Una referencia de contrato es una línea de 1 a 200 caracteres, sin direcciones de email ni IP.',
    signedInFuture: 'Un contrato no puede firmarse en una fecha futura.',
    signedBeforeSent: 'Un contrato no puede firmarse antes de haberse enviado.',
    status:
      'Un estado es uno de estos: applied, approved, contract_sent, active, paused, terminated o rejected.',
    type: 'Un tipo es uno de estos: standard, student_ambassador o creator.',
    university:
      'Un student ambassador necesita una universidad: una línea de 1 a 200 caracteres, sin direcciones de email ni IP.',
    universityNotAllowed: 'Solo un student ambassador lleva universidad.',
    notes:
      'Las notas tienen de 1 a 2000 caracteres, sin direcciones de email ni IP.',
  },
  partnerListInvalid:
    'Filtra por status, type, since (YYYY-MM-DD), stale=true o after, cada uno como máximo una vez.',
  partnerBodyInvalid:
    'El cuerpo de la solicitud no corresponde a este comando de partner.',
  partnerNotFound: 'No existe ninguna solicitud de partner con ese id.',
  partnerPurged:
    'Los datos personales de esa solicitud se han eliminado, así que ya no puede cambiar.',
  partnerWrongStatus: (status: string) =>
    `Ese comando no se aplica a un partner con el estado ${status}.`,
  partnerCodeRefusal: {
    format: 'Ese código no tiene de 4 a 16 letras y cifras.',
    blocked: 'Ese código está en la lista de códigos bloqueados.',
    taken: 'Ese código ya está registrado.',
  },
  partnerCodeAlternatives: (alternatives: readonly string[]) =>
    alternatives.length === 0
      ? 'No hay ninguna alternativa disponible.'
      : `Disponibles en su lugar: ${alternatives.join(', ')}.`,
  partnerUnavailable:
    'El comando de partners no está disponible en este momento.',
  partnerExportUnavailable:
    'La exportación de partners no está disponible en este momento.',
  partnerAnnouncement: {
    bodyInvalid:
      'Envía { "id": "<announcement id>" } y, para una prueba sin envío, "dry_run": true.',
    notFound:
      'No existe ningún anuncio con ese id en src/content/partner-announcements/.',
    invalid: (problems: readonly string[]) =>
      `Ese anuncio incumple sus reglas: ${problems.join('; ')}.`,
    flagsOff: (flags: readonly string[]) =>
      `No se ha puesto nada en cola: estos flags están desactivados: ${flags.join(', ')}.`,
    unavailable: 'El comando de anuncios no está disponible en este momento.',
  },
  trustLedgerFigures: {
    query: 'Indica un solo mes como month=YYYY-MM, y nada más.',
    futureMonth: 'Ese mes aún no ha empezado, así que todavía no tiene cifras.',
    actor: 'Hace falta una persona responsable de la acción.',
    unavailable:
      'Las cifras del Trust Ledger no están disponibles en este momento.',
  },
  sourceReport: {
    query:
      'Indica el intervalo como from=YYYY-MM-DD y to=YYYY-MM-DD, cada uno una vez, y nada más.',
    range:
      'El intervalo debe ir de una fecha real del calendario a esa misma fecha o a una posterior.',
    tooManyRows:
      'Ese intervalo tiene más filas de las que caben en un informe. Elige un intervalo más corto.',
    actor: 'Hace falta una persona responsable de la acción.',
    unavailable:
      'El informe de procedencias no está disponible en este momento.',
    retention:
      'Guardamos los valores UTM durante 12 meses, así que este informe solo cubre los registros cuyos valores aún conservamos. No cuenta los miembros borrados ni los borrados pendientes.',
  },
} as const;
