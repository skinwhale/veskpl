// Italian copy from docs/translations/it/copy/partner-dashboard.md.

import { referralLadderCopy } from './referral-ladder.ts';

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
  rewards: {
    heading: 'I premi per i tuoi inviti',
    welcome: (discount: number) =>
      `Chi inviti ora riceve il ${discount}% di sconto sul primo ordine.`,
  },
  terms: {
    heading: 'Le tue condizioni da partner',
    commission:
      "Guadagni il 10% del valore degli ordini su tutti i prodotti acquistati dai clienti che inviti durante la campagna di prelancio. La percentuale vale per i loro ordini dall'accesso anticipato fino a un anno dopo il lancio ufficiale.",
    level:
      'La commissione è a un solo livello e vale per i clienti che inviti direttamente.',
    lock: "La percentuale riservata ai primi partner resta bloccata per te per quell'anno.",
    timing:
      "La commissione parte con gli ordini idonei dell'accesso anticipato, dal 12 settembre 2027.",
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
  kit: {
    heading: 'Il tuo kit di materiali',
    line: 'Condividi il tuo link con un codice QR, un volantino stampato o un messaggio pronto. Ognuno contiene il tuo link e il tuo codice.',
    qrHeading: 'Codice QR',
    qrLabel: (link: string) => `Codice QR per ${link}`,
    downloadPng: 'Scarica il codice QR in PNG',
    downloadSvg: 'Scarica il codice QR in SVG',
    flyerHeading: 'Volantino da stampare',
    flyerLine:
      "Un volantino di una pagina con il tuo codice QR, il tuo codice e l'offerta di benvenuto, per carta A4 o US Letter.",
    flyerAction: 'Apri il tuo volantino da stampare',
    messagesHeading: 'Modelli di messaggio',
    messagesLine:
      'Copia un messaggio e pubblicalo dove condividi. Il tuo link e il tuo codice sono già inseriti.',
    downloadsHeading: 'File e video',
    fileKind: {
      image: 'Immagine',
      pdf: 'PDF',
    },
    video: 'Video',
  },
  flyer: {
    title: 'Volantino partner',
    description: 'Stampa il tuo volantino partner Valstara.',
    heading: "Iscriviti alla lista d'attesa di Valstara",
    line: 'Valstara vende beni digitali direttamente, con la Tripla garanzia.',
    scan: 'Inquadra il codice o visita',
    code: 'Codice di invito',
    perk: (percent: number) =>
      `Iscriviti con questo codice e conferma la tua email: avrai l'accesso anticipato e almeno il ${percent}% di sconto sul primo ordine. ${referralLadderCopy.earlyAccessOpens}`,
    printHeading: 'Stampa questo volantino',
    printLine:
      "Stampa questa pagina su carta A4 o US Letter. Il volantino sta in una pagina, e nient'altro di questa pagina viene stampato.",
    back: 'Torna al tuo pannello',
  },
  welcome: {
    subject: 'La tua partnership con Valstara è attiva',
    preheader: 'Il tuo pannello, il link, il codice e il kit di materiali.',
    firstLine:
      'La tua partnership con Valstara è attiva, e ora il tuo link e il tuo codice ti accreditano le nuove iscrizioni.',
    dashboard:
      'Il tuo pannello privato mostra le iscrizioni confermate, il kit di materiali e le impostazioni. Questo link vale 30 giorni, e puoi chiederne uno nuovo dal pannello in qualsiasi momento.',
    checklist: 'Tre passi per iniziare:',
    steps: [
      '1. Prendi il tuo codice: lo trovi qui sotto e nel tuo pannello.',
      '2. Condividilo una volta: pubblica un messaggio dal kit di materiali o stampa il tuo volantino.',
      '3. Guarda la tua prima iscrizione confermata: compare nel pannello quando la persona che hai invitato conferma la sua email.',
    ],
    kitFiles: 'Nel tuo pannello trovi anche file e video da condividere.',
    code: (code: string) => `Codice: ${code}`,
    link: (link: string) => `Link: ${link}`,
    action: 'Apri il tuo pannello partner',
    flyer: 'Apri il tuo volantino da stampare',
  },
  mail: {
    subject: 'Il tuo nuovo link al pannello partner Valstara',
    preheader: 'Apri il tuo pannello partner privato.',
    body: 'Questo link privato vale 30 giorni. Sostituisce il link al pannello che avevi prima.',
    action: 'Apri il tuo pannello partner',
  },
} as const;
