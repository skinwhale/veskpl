// Swedish copy from docs/translations/sv/copy/admin.md.

export const adminCopy = {
  authenticationRequired: 'Autentisering krävs.',
  invalidRequest: 'Begäran kunde inte behandlas.',
  temporarilyUnavailable: 'Granskningskön är tillfälligt otillgänglig.',
  exportUnavailable: 'Exporten är tillfälligt otillgänglig.',
  healthUnavailable: 'Vyn för systemets hälsa är tillfälligt otillgänglig.',
  referralVoidInvalid:
    'Skicka en medlems id och ett skäl: en rad på 1 till 200 tecken, utan e-postadress eller IP-adress.',
  referralNotFound: 'Det finns ingen värvning för den medlemmen.',
  referralAlreadyVoided: 'Den värvningen är redan ogiltigförklarad.',
  referralNotVoided: 'Den värvningen är inte ogiltigförklarad.',
  referralNotChangeable:
    'Den värvningen kan inte ändras: den avvisades, eller så är värvaren diskvalificerad, håller på att raderas eller redan raderad.',
  referralVoidUnavailable:
    'Åtgärden för värvningar är tillfälligt otillgänglig.',
  partnerInput: {
    partnerId: 'Ange partnern med dess id.',
    actor: 'En person måste anges som utförare.',
    date: 'Skriv datumet som YYYY-MM-DD, med ett datum som finns i kalendern.',
    contractVersion:
      'En avtalsversion består av 1 till 50 bokstäver, siffror, punkter, bindestreck eller understreck och börjar med en bokstav eller siffra. Den får inte innehålla en IP-adress.',
    contractReference:
      'En avtalsreferens är en rad på 1 till 200 tecken, utan e-postadress eller IP-adress.',
    signedInFuture: 'Ett avtal kan inte vara undertecknat i framtiden.',
    signedBeforeSent: 'Ett avtal kan inte undertecknas innan det har skickats.',
    status:
      'En status är en av applied, approved, contract_sent, active, paused, terminated eller rejected.',
    type: 'En typ är en av standard, student_ambassador eller creator.',
    university:
      'En studentambassadör behöver ett universitet: en rad på 1 till 200 tecken, utan e-postadress eller IP-adress.',
    universityNotAllowed: 'Bara en studentambassadör kan ha ett universitet.',
    notes:
      'Anteckningar är 1 till 2 000 tecken, utan e-postadress eller IP-adress.',
  },
  partnerListInvalid:
    'Filtrera på status, type, since (YYYY-MM-DD), stale=true eller after, var och en högst en gång.',
  partnerBodyInvalid:
    'Innehållet i begäran passar inte den här partneråtgärden.',
  partnerNotFound: 'Det finns ingen partneransökan med det id:t.',
  partnerPurged:
    'Personuppgifterna i den ansökan har raderats permanent, så den kan inte ändras.',
  partnerWrongStatus: (status: string) =>
    `Den åtgärden gäller inte en partner med status ${status}.`,
  partnerCodeRefusal: {
    format: 'Den koden består inte av 4 till 16 bokstäver och siffror.',
    blocked: 'Den koden står på spärrlistan.',
    taken: 'Den koden är redan registrerad.',
  },
  partnerCodeAlternatives: (alternatives: readonly string[]) =>
    alternatives.length === 0
      ? 'Det finns inget alternativ.'
      : `Tillgängliga i stället: ${alternatives.join(', ')}.`,
  partnerUnavailable: 'Åtgärden för partner är tillfälligt otillgänglig.',
  partnerExportUnavailable: 'Partnerexporten är tillfälligt otillgänglig.',
  partnerAnnouncement: {
    bodyInvalid:
      'Skicka { "id": "<announcement id>" } och, för en provkörning utan utskick, "dry_run": true.',
    notFound:
      'Det finns inget meddelande med det id:t i src/content/partner-announcements/.',
    invalid: (problems: readonly string[]) =>
      `Det meddelandet bryter mot sina regler: ${problems.join('; ')}.`,
    flagsOff: (flags: readonly string[]) =>
      `Inget lades i kön, eftersom de här flaggorna är avstängda: ${flags.join(', ')}.`,
    unavailable: 'Åtgärden för meddelanden är tillfälligt otillgänglig.',
  },
  trustLedgerFigures: {
    query: 'Ange en månad som month=YYYY-MM, och inget annat.',
    futureMonth: 'Den månaden har inte börjat, så den har inga siffror än.',
    actor: 'En person måste anges som utförare.',
    unavailable: 'Siffrorna för Trust Ledger är tillfälligt otillgängliga.',
  },
  sourceReport: {
    query:
      'Ange intervallet som from=YYYY-MM-DD och to=YYYY-MM-DD, vart och ett en gång, och inget annat.',
    range:
      'Intervallet måste börja på ett datum som finns i kalendern och sluta samma dag eller senare.',
    tooManyRows:
      'Det intervallet innehåller fler rader än en rapport skriver ut. Välj ett kortare intervall.',
    actor: 'En person måste anges som utförare.',
    unavailable: 'Källrapporten är tillfälligt otillgänglig.',
    retention:
      'UTM-värden sparas i 12 månader, så den här rapporten omfattar bara registreringar vars värden fortfarande finns kvar. Raderade medlemmar och väntande raderingar räknas inte.',
  },
} as const;
