// French copy from docs/translations/fr/copy/admin.md.

export const adminCopy = {
  authenticationRequired: 'Authentification requise.',
  invalidRequest: "La demande n'a pas pu être traitée.",
  temporarilyUnavailable: "La file d'examen est momentanément indisponible.",
  exportUnavailable: "L'export est momentanément indisponible.",
  healthUnavailable: "La vue d'état du système est momentanément indisponible.",
  referralVoidInvalid:
    "Envoyez un identifiant d'abonné et un motif\u00a0: une ligne de 1 à 200 caractères, sans adresse e-mail ni adresse IP.",
  referralNotFound: "Aucun parrainage n'existe pour cet abonné.",
  referralAlreadyVoided: 'Ce parrainage est déjà annulé.',
  referralNotVoided: "Ce parrainage n'est pas annulé.",
  referralNotChangeable:
    "Ce parrainage ne peut pas être modifié. Il a été refusé, ou son parrain est disqualifié, en cours d'effacement ou effacé.",
  referralVoidUnavailable:
    'La commande de parrainage est momentanément indisponible.',
  partnerInput: {
    partnerId: 'Désignez le partenaire par son identifiant.',
    actor: "Une personne doit être indiquée comme auteur de l'action.",
    date: 'Écrivez la date au format YYYY-MM-DD, avec une date qui existe dans le calendrier.',
    contractVersion:
      "Une version de contrat compte de 1 à 50 lettres, chiffres, points, tirets ou tirets bas, et commence par une lettre ou un chiffre. Elle ne peut pas contenir d'adresse IP.",
    contractReference:
      'Une référence de contrat tient sur une ligne de 1 à 200 caractères, sans adresse e-mail ni adresse IP.',
    signedInFuture: 'Un contrat ne peut pas être signé à une date future.',
    signedBeforeSent:
      "Un contrat ne peut pas être signé avant d'avoir été envoyé.",
    status:
      'Le statut doit être applied, approved, contract_sent, active, paused, terminated ou rejected.',
    type: 'Le type doit être standard, student_ambassador ou creator.',
    university:
      'Un ambassadeur étudiant doit avoir une université\u00a0: une ligne de 1 à 200 caractères, sans adresse e-mail ni adresse IP.',
    universityNotAllowed:
      'Seul un ambassadeur étudiant peut avoir une université.',
    notes:
      'Les notes comptent de 1 à 2000 caractères, sans adresse e-mail ni adresse IP.',
  },
  partnerListInvalid:
    'Filtrez par status, type, since (YYYY-MM-DD), stale=true ou after, chacun au plus une fois.',
  partnerBodyInvalid:
    'Le corps de la demande ne correspond pas à cette commande partenaire.',
  partnerNotFound:
    "Aucune candidature partenaire n'existe avec cet identifiant.",
  partnerPurged:
    'Les données personnelles de cette candidature ont été supprimées. Elle ne peut donc plus être modifiée.',
  partnerWrongStatus: (status: string) =>
    `Cette commande ne s'applique pas à un partenaire dont le statut est ${status}.`,
  partnerCodeRefusal: {
    format: 'Ce code ne compte pas de 4 à 16 lettres et chiffres.',
    blocked: 'Ce code est sur la liste des codes bloqués.',
    taken: 'Ce code est déjà enregistré.',
  },
  partnerCodeAlternatives: (alternatives: readonly string[]) =>
    alternatives.length === 0
      ? 'Aucun code de remplacement disponible.'
      : `Codes disponibles à la place\u00a0: ${alternatives.join(', ')}.`,
  partnerUnavailable: 'La commande partenaire est momentanément indisponible.',
  partnerExportUnavailable:
    "L'export des partenaires est momentanément indisponible.",
  partnerAnnouncement: {
    bodyInvalid:
      'Envoyez { "id": "<announcement id>" } et, pour un essai à blanc, "dry_run": true.',
    notFound:
      "Aucune annonce n'existe avec cet identifiant dans src/content/partner-announcements/.",
    invalid: (problems: readonly string[]) =>
      `Cette annonce ne respecte pas ses règles\u00a0: ${problems.join('; ')}.`,
    flagsOff: (flags: readonly string[]) =>
      `Rien n'a été mis en file d'envoi, car ces flags sont désactivés\u00a0: ${flags.join(', ')}.`,
    unavailable: "La commande d'annonce est momentanément indisponible.",
  },
  trustLedgerFigures: {
    query:
      "Indiquez un seul mois, sous la forme month=YYYY-MM, et rien d'autre.",
    futureMonth:
      "Ce mois n'a pas commencé. Il n'a donc pas encore de chiffres.",
    actor: "Une personne doit être indiquée comme auteur de l'action.",
    unavailable:
      'Les chiffres du Trust Ledger sont momentanément indisponibles.',
  },
  sourceReport: {
    query:
      "Indiquez la période sous la forme from=YYYY-MM-DD et to=YYYY-MM-DD, une fois chacun, et rien d'autre.",
    range:
      'La période doit commencer à une date qui existe dans le calendrier et finir à cette même date ou plus tard.',
    tooManyRows:
      "Cette période contient plus de lignes qu'un rapport ne peut en afficher. Choisissez une période plus courte.",
    actor: "Une personne doit être indiquée comme auteur de l'action.",
    unavailable: 'Le rapport des sources est momentanément indisponible.',
    retention:
      'Les valeurs UTM sont conservées 12 mois. Ce rapport ne couvre donc que les inscriptions dont les valeurs sont encore conservées. Les membres effacés et les effacements en attente ne sont pas comptés.',
  },
} as const;
