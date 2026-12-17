// Italian copy from docs/translations/it/copy/admin.md.

export const adminCopy = {
  authenticationRequired: "Serve l'autenticazione.",
  invalidRequest: 'Non è stato possibile elaborare la richiesta.',
  temporarilyUnavailable:
    'La coda di revisione è temporaneamente non disponibile.',
  exportUnavailable: "L'esportazione è temporaneamente non disponibile.",
  healthUnavailable:
    'La vista sullo stato del sistema è temporaneamente non disponibile.',
  referralVoidInvalid:
    "Invia l'id di un iscritto e un motivo: una riga da 1 a 200 caratteri, senza indirizzi email o IP.",
  referralNotFound: 'Non esiste nessun invito per questo iscritto.',
  referralAlreadyVoided: 'Questo invito è già annullato.',
  referralNotVoided: 'Questo invito non è annullato.',
  referralNotChangeable:
    "Questo invito non si può modificare: è stato respinto, oppure chi l'ha inviato è squalificato, in fase di cancellazione o già cancellato.",
  referralVoidUnavailable:
    'Il comando sugli inviti è temporaneamente non disponibile.',
  partnerInput: {
    partnerId: 'Indica il partner con il suo id.',
    actor: 'Serve un operatore umano.',
    date: 'Scrivi la data nel formato YYYY-MM-DD, con una data di calendario reale.',
    contractVersion:
      'Una versione del contratto ha da 1 a 50 lettere, cifre, punti, trattini o trattini bassi, e inizia con una lettera o una cifra. Non può contenere un indirizzo IP.',
    contractReference:
      'Un riferimento del contratto è una riga da 1 a 200 caratteri, senza indirizzi email o IP.',
    signedInFuture: 'Un contratto non può essere firmato in una data futura.',
    signedBeforeSent:
      'Un contratto non può essere firmato prima di essere stato inviato.',
    status:
      'Uno stato è uno tra applied, approved, contract_sent, active, paused, terminated o rejected.',
    type: 'Un tipo è uno tra standard, student_ambassador o creator.',
    university:
      "Uno student ambassador deve indicare un'università: una riga da 1 a 200 caratteri, senza indirizzi email o IP.",
    universityNotAllowed:
      "Solo uno student ambassador può indicare un'università.",
    notes: 'Le note hanno da 1 a 2.000 caratteri, senza indirizzi email o IP.',
  },
  partnerListInvalid:
    'Filtra per status, type, since (YYYY-MM-DD), stale=true o after, ognuno al massimo una volta.',
  partnerBodyInvalid:
    'Il corpo della richiesta non corrisponde a questo comando partner.',
  partnerNotFound: 'Non esiste nessuna candidatura partner con questo id.',
  partnerPurged:
    'I dati personali di questa candidatura sono stati eliminati, quindi non può cambiare.',
  partnerWrongStatus: (status: string) =>
    `Questo comando non vale per un partner con stato ${status}.`,
  partnerCodeRefusal: {
    format: 'Questo codice non ha da 4 a 16 lettere e cifre.',
    blocked: 'Questo codice è nella lista dei codici bloccati.',
    taken: 'Questo codice è già registrato.',
  },
  partnerCodeAlternatives: (alternatives: readonly string[]) =>
    alternatives.length === 0
      ? 'Non ci sono alternative disponibili.'
      : `Disponibili al suo posto: ${alternatives.join(', ')}.`,
  partnerUnavailable: 'Il comando partner è temporaneamente non disponibile.',
  partnerExportUnavailable:
    "L'esportazione dei partner è temporaneamente non disponibile.",
  partnerAnnouncement: {
    bodyInvalid:
      'Invia { "id": "<announcement id>" } e, per una prova senza invio, "dry_run": true.',
    notFound:
      'In src/content/partner-announcements/ non esiste nessun annuncio con questo id.',
    invalid: (problems: readonly string[]) =>
      `Questo annuncio non rispetta le sue regole: ${problems.join('; ')}.`,
    flagsOff: (flags: readonly string[]) =>
      `Nessun invio in coda: questi flag sono disattivati: ${flags.join(', ')}.`,
    unavailable: 'Il comando sugli annunci è temporaneamente non disponibile.',
  },
  trustLedgerFigures: {
    query: "Indica un solo mese come month=YYYY-MM, e nient'altro.",
    futureMonth:
      'Questo mese non è ancora iniziato, quindi non ha ancora dati.',
    actor: 'Serve un operatore umano.',
    unavailable:
      'I dati del Trust Ledger sono temporaneamente non disponibili.',
  },
  sourceReport: {
    query:
      "Indica l'intervallo come from=YYYY-MM-DD e to=YYYY-MM-DD, ognuno una volta, e nient'altro.",
    range:
      "L'intervallo deve andare da una data di calendario reale alla stessa data o a una successiva.",
    tooManyRows:
      'Questo intervallo ha più righe di quante ne stampi un solo report. Scegli un intervallo più breve.',
    actor: 'Serve un operatore umano.',
    unavailable:
      'Il report sulle provenienze è temporaneamente non disponibile.',
    retention:
      'Conserviamo i valori UTM per 12 mesi, quindi questo report copre solo le iscrizioni di cui conserviamo ancora i valori. Non conta i membri cancellati né le cancellazioni in corso.',
  },
} as const;
