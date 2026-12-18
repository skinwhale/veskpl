// Italian copy from docs/translations/it/copy/partner-dashboard.md.

export const partnerDashboardCopy = {
  title: 'Pannello partner',
  count: (count: number) => count.toLocaleString('it-IT'),
  description:
    'Vedi gli inviti, le condizioni e le impostazioni del tuo programma partner Valstara.',
  recoveryLink: 'Inviami un nuovo link',
  invalid:
    "Questo link al pannello non è disponibile. Chiedine uno nuovo con l'indirizzo email della tua partnership.",
  paused: 'Il programma partner è in pausa.',
  unavailable:
    'Al momento non riusciamo ad aprire il pannello. Riprova tra qualche minuto.',
  invalidSettings:
    'Questo modulo delle impostazioni è scaduto. Apri di nuovo il link al tuo pannello per avere un modulo nuovo.',
  limitedSettings:
    'Troppi tentativi. Aspetta qualche minuto, poi apri di nuovo il link al tuo pannello.',
  badName:
    'Per mostrare il tuo nome, inserisci un nome visualizzato di massimo 200 caratteri. Non inserire indirizzi email o indirizzi IP.',
  saved: 'Le tue impostazioni partner sono salvate.',
  sharing: {
    heading: 'Il tuo link e codice di invito',
    link: 'Link di invito',
    code: 'Codice di invito',
    paused:
      'Il tuo link partner è in pausa: finché la tua partnership resta in pausa, non ti accredita nuove iscrizioni.',
    inactive:
      'Al momento il tuo link partner non può essere usato per nuovi inviti.',
  },
  stats: {
    heading: 'I tuoi inviti',
    confirmed: 'Confermati',
    pending: 'In attesa di conferma',
    voided: 'Annullati',
    weekly: 'Iscrizioni confermate a settimana',
    week: 'Inizio settimana (UTC)',
    signups: 'Iscrizioni',
    noWeeks: 'Non hai ancora iscrizioni confermate.',
    survey: 'Categorie del sondaggio tra gli inviti confermati',
    category: 'Categoria',
    responses: 'Risposte',
  },
  leaderboard: {
    heading: 'Classifica dei partner',
    rank: 'Posizione',
    partner: 'Partner',
    confirmed: 'Iscrizioni confermate',
    genericName: 'Partner',
    asOf: 'Aggiornata al',
    ownRank: 'La tua posizione',
    unranked: 'In questo aggiornamento non hai una posizione.',
    empty: 'In questo aggiornamento non ci sono posizioni dei partner.',
    unavailable: 'Al momento la classifica non è disponibile.',
  },
  terms: {
    heading: 'Le tue condizioni da partner',
    commission:
      'Guadagni il 10% del valore degli ordini su tutti i prodotti acquistati dai clienti che inviti durante la campagna di prelancio. La percentuale vale per i loro ordini fino a un anno dopo il lancio ufficiale.',
    level:
      'La commissione è a un solo livello e vale per i clienti che inviti direttamente.',
    lock: "La percentuale riservata ai primi partner resta bloccata per te per quell'anno.",
    date: 'Contratto firmato il',
    version: 'Versione del contratto',
  },
  settings: {
    heading: 'Impostazioni',
    displayName: 'Nome visualizzato',
    nameDisclosure:
      'Se salvi un nome visualizzato, gli altri partner vedono le tue iniziali in classifica. Vedono il nome visualizzato completo solo se scegli di condividerlo. Per nascondere entrambi, cancella il nome e salva.',
    confirmName: 'Usa questo nome per la condivisione in classifica',
    showOnLeaderboard:
      'Mostra il mio nome visualizzato nella classifica dei partner',
    nonessentialMail: 'Inviami le email facoltative del programma partner',
    save: 'Salva le impostazioni',
  },
  recovery: {
    title: 'Chiedi un nuovo link al pannello partner',
    description:
      'Chiedi un link che sostituisca il link privato al tuo pannello partner Valstara.',
    line: "Inserisci l'indirizzo email che hai usato per la tua partnership.",
    address: 'Indirizzo email',
    submit: 'Inviami un nuovo link',
    accepted:
      'Se troviamo una partnership idonea collegata al tuo indirizzo, ti mandiamo via email un nuovo link al pannello.',
    challenge: 'Non siamo riusciti a confermare questa richiesta. Riprova.',
    invalid: 'Inserisci un indirizzo email valido.',
    limited: 'Troppe richieste. Riprova tra qualche minuto.',
    unavailable:
      'Al momento non possiamo ricevere richieste di link. Riprova tra qualche minuto.',
  },
  welcome: {
    subject: 'La tua partnership con Valstara è attiva',
    preheader: 'Il tuo pannello, il link, il codice.',
    firstLine:
      'La tua partnership con Valstara è attiva, e ora il tuo link e il tuo codice ti accreditano le nuove iscrizioni.',
    dashboard:
      'Il tuo pannello privato mostra le iscrizioni confermate e le impostazioni. Questo link vale 30 giorni, e puoi chiederne uno nuovo dal pannello in qualsiasi momento.',
    checklist: 'Tre passi per iniziare:',
    steps: [
      '1. Prendi il tuo codice: lo trovi qui sotto e nel tuo pannello.',
      '2. Condividilo una volta.',
      '3. Guarda la tua prima iscrizione confermata: compare nel pannello quando la persona che hai invitato conferma la sua email.',
    ],
    code: (code: string) => `Codice: ${code}`,
    link: (link: string) => `Link: ${link}`,
    action: 'Apri il tuo pannello partner',
  },
  mail: {
    subject: 'Il tuo nuovo link al pannello partner Valstara',
    preheader: 'Apri il tuo pannello partner privato.',
    body: 'Questo link privato vale 30 giorni. Sostituisce il link al pannello che avevi prima.',
    action: 'Apri il tuo pannello partner',
  },
} as const;
