// German copy from docs/translations/de/copy/admin.md.

export const adminCopy = {
  authenticationRequired: 'Anmeldung erforderlich.',
  invalidRequest: 'Die Anfrage konnte nicht verarbeitet werden.',
  temporarilyUnavailable:
    'Die Prüfwarteschlange ist vorübergehend nicht verfügbar.',
  exportUnavailable: 'Der Export ist vorübergehend nicht verfügbar.',
  healthUnavailable: 'Die Statusansicht ist vorübergehend nicht verfügbar.',
  referralVoidInvalid:
    'Sende eine Subscriber-ID und einen Grund: eine Zeile mit 1 bis 200 Zeichen, ohne E-Mail- oder IP-Adresse.',
  referralNotFound: 'Für diesen Subscriber gibt es keine Empfehlung.',
  referralAlreadyVoided: 'Diese Empfehlung ist bereits ungültig.',
  referralNotVoided: 'Diese Empfehlung ist nicht ungültig.',
  referralNotChangeable:
    'Diese Empfehlung kann nicht geändert werden: Sie wurde abgelehnt, oder die einladende Person ist disqualifiziert, wird gelöscht oder ist gelöscht.',
  referralVoidUnavailable:
    'Der Befehl für Empfehlungen ist vorübergehend nicht verfügbar.',
  partnerInput: {
    partnerId: 'Nenne den Partner über seine ID.',
    actor: 'Eine handelnde Person ist erforderlich.',
    date: 'Schreibe das Datum als YYYY-MM-DD, mit einem echten Kalenderdatum.',
    contractVersion:
      'Eine Vertragsversion besteht aus 1 bis 50 Buchstaben, Ziffern, Punkten, Bindestrichen oder Unterstrichen und beginnt mit einem Buchstaben oder einer Ziffer. Sie darf keine IP-Adresse enthalten.',
    contractReference:
      'Eine Vertragsreferenz ist eine Zeile mit 1 bis 200 Zeichen, ohne E-Mail- oder IP-Adresse.',
    signedInFuture:
      'Ein Vertrag kann nicht in der Zukunft unterschrieben werden.',
    signedBeforeSent:
      'Ein Vertrag kann nicht unterschrieben werden, bevor er verschickt wurde.',
    status:
      'Ein Status ist einer von applied, approved, contract_sent, active, paused, terminated oder rejected.',
    type: 'Ein Typ ist einer von standard, student_ambassador oder creator.',
    university:
      'Ein studentischer Botschafter braucht eine Universität: eine Zeile mit 1 bis 200 Zeichen, ohne E-Mail- oder IP-Adresse.',
    universityNotAllowed:
      'Nur ein studentischer Botschafter hat eine Universität.',
    notes: 'Notizen haben 1 bis 2.000 Zeichen, ohne E-Mail- oder IP-Adresse.',
  },
  partnerListInvalid:
    'Filtere nach status, type, since (YYYY-MM-DD), stale=true oder after, jeweils höchstens einmal.',
  partnerBodyInvalid:
    'Der Inhalt der Anfrage passt nicht zu diesem Partnerbefehl.',
  partnerNotFound: 'Es gibt keine Partnerbewerbung mit dieser ID.',
  partnerPurged:
    'Die personenbezogenen Daten dieser Bewerbung wurden gelöscht, deshalb kann sie sich nicht mehr ändern.',
  partnerWrongStatus: (status: string) =>
    `Dieser Befehl gilt nicht für einen Partner mit dem Status ${status}.`,
  partnerCodeRefusal: {
    format: 'Dieser Code besteht nicht aus 4 bis 16 Buchstaben und Ziffern.',
    blocked: 'Dieser Code steht auf der Sperrliste.',
    taken: 'Dieser Code ist bereits vergeben.',
  },
  partnerCodeAlternatives: (alternatives: readonly string[]) =>
    alternatives.length === 0
      ? 'Es ist keine Alternative verfügbar.'
      : `Stattdessen verfügbar: ${alternatives.join(', ')}.`,
  partnerUnavailable: 'Der Partnerbefehl ist vorübergehend nicht verfügbar.',
  partnerExportUnavailable:
    'Der Export der Partner ist vorübergehend nicht verfügbar.',
  partnerAnnouncement: {
    bodyInvalid:
      'Sende { "id": "<announcement id>" } und, für einen Testlauf, "dry_run": true.',
    notFound:
      'In src/content/partner-announcements/ gibt es keine Mitteilung mit dieser ID.',
    invalid: (problems: readonly string[]) =>
      `Diese Mitteilung verstößt gegen ihre Regeln: ${problems.join('; ')}.`,
    flagsOff: (flags: readonly string[]) =>
      `Es wurde nichts eingereiht: Diese Flags sind aus: ${flags.join(', ')}.`,
    unavailable:
      'Der Befehl für Mitteilungen ist vorübergehend nicht verfügbar.',
  },
  trustLedgerFigures: {
    query: 'Nenne genau einen Monat als month=YYYY-MM und sonst nichts.',
    futureMonth:
      'Dieser Monat hat noch nicht begonnen und hat deshalb noch keine Zahlen.',
    actor: 'Eine handelnde Person ist erforderlich.',
    unavailable:
      'Die Zahlen für den Trust Ledger sind vorübergehend nicht verfügbar.',
  },
  sourceReport: {
    query:
      'Nenne den Zeitraum als from=YYYY-MM-DD und to=YYYY-MM-DD, jeweils einmal, und sonst nichts.',
    range:
      'Der Zeitraum muss an einem echten Kalenderdatum beginnen und am selben oder einem späteren Datum enden.',
    tooManyRows:
      'Dieser Zeitraum enthält mehr Zeilen, als ein Bericht ausgibt. Wähle einen kürzeren Zeitraum.',
    actor: 'Eine handelnde Person ist erforderlich.',
    unavailable: 'Der Quellenbericht ist vorübergehend nicht verfügbar.',
    retention:
      'UTM-Werte werden 12 Monate aufbewahrt, deshalb erfasst dieser Bericht nur Anmeldungen, deren Werte noch gespeichert sind. Gelöschte Mitglieder und ausstehende Löschungen werden nicht gezählt.',
  },
} as const;
