// Italian copy from docs/translations/it/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

/** A long date with its article: "il 30 settembre 2026", "l'8 ottobre 2026", "l'11 ottobre 2026". */
function onDate(date: string): string {
  return `${/^(8|11)\b/.test(date) ? "l'" : 'il '}${date}`;
}

export const landingCopy = {
  meta: {
    title: "Iscriviti alla lista d'attesa di Valstara",
    description:
      "Iscriviti alla lista d'attesa di Valstara, che vende beni digitali direttamente.",
  },
  hero: {
    headingWithoutOffers: 'Abbonamenti e strumenti di IA a prezzi più bassi',
    note: 'Iscrizione gratuita. Non serve la carta di credito.',
  },
  // FOUNDER-INPUT P-010
  countdown: {
    days: 'Giorni',
    hours: 'Ore',
    minutes: 'Minuti',
    seconds: 'Secondi',
    live: 'Velskins è online',
    launchingOn: (date: string) => `Lancio ${onDate(date)}`,
  },
  form: {
    label: 'Indirizzo email',
    placeholder: 'tu@example.com',
    submit: "Iscriviti alla lista d'attesa",
  },
  paused: {
    heading: 'Le iscrizioni sono sospese',
    body: "Al momento non accettiamo nuove iscrizioni. Torna tra poco: la lista d'attesa riaprirà presto.",
  },
  how: {
    heading: 'Iscriviti in due passaggi.',
    headingLine: 'Poi condividi il tuo link per ottenere ricompense.',
    headingLineWithoutReferrals: 'Poi aspetta la nostra email.',
    steps: ['Inserisci il tuo indirizzo email', 'Conferma la tua email'],
    joinLine:
      "L'iscrizione è gratuita. Niente carta di credito e niente password.",
    confirmLine: 'Apri il link nella nostra email per confermare il tuo posto.',
    illustration: {
      join: 'Iscriviti',
      confirmSubject: 'Conferma il tuo posto',
      confirmSender: "Lista d'attesa Valstara",
      confirm: 'Conferma',
    },
  },
  rewards: {
    heading: 'Ricompense per i membri.',
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      rules.prizeCount === 1
        ? `${rules.prizeCount} pacchetto dal valore di circa ${rules.prizeApproxRetailValueEur.toLocaleString('it-IT')}\u00a0€`
        : `${rules.prizeCount} pacchetti dal valore di circa ${rules.prizeApproxRetailValueEur.toLocaleString('it-IT')}\u00a0€ ciascuno`,
    draw: (date: string) => `Estrazione ${onDate(date)}`,
    legacyEntries:
      '1 partecipazione quando confermi la tua email, e 1 in più per ogni persona invitata che conferma.',
    legacyOwnEntry: '1 partecipazione quando confermi la tua email.',
    legacyOwnEntryCondition:
      'I membri entrati nella lista quando il limite di età era 13 anni devono anche aver scelto di partecipare al giveaway.',
    legacyFriendEntryCondition:
      'Le persone invitate entrate nella lista quando il limite di età era 13 anni devono aver scelto di partecipare al giveaway entro la conferma.',
    optInEntry:
      'Conferma la tua email e spunta la casella separata del giveaway per avere 1 partecipazione.',
    friendOptInRequired:
      'Ottieni 1 partecipazione in più per ogni persona invitata che conferma e che ha scelto di partecipare al giveaway entro la conferma.',
    friendOptInOptional:
      'Ottieni 1 partecipazione in più per ogni persona invitata che conferma. Per chi inviti, aderire al giveaway è facoltativo.',
    freeEntry: 'Nessun acquisto necessario',
    age: 'Dai 18 anni in su',
    rulesLink: 'Leggi il regolamento del giveaway',
    verifiedOnly:
      'Un invito conta quando la persona invitata conferma la sua email.',
    leaderboardLink: 'Vedi la classifica',
  },
  faq: {
    heading: 'Domande prima di iscriverti',
    line: 'Non trovi la risposta? Scrivici. Leggiamo ogni messaggio.',
    emailAction: "Scrivi all'assistenza",
    questions: {
      launch: 'Quando apre Valstara?',
      giveaway: 'Come funziona il giveaway?',
      cost: 'Quanto costa iscriversi?',
      email: 'Cosa fate con la mia email?',
      leave: "Posso uscire dalla lista d'attesa?",
    },
    answers: {
      launch: (month: string) =>
        `Il lancio ufficiale è a ${month}. Iscriviti alla lista d'attesa e ti scriveremo quando il negozio apre.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Ci sono ${prizeCount} premi, ognuno è un pacchetto di beni digitali dal valore di circa ${valueEur.toLocaleString('it-IT')}\u00a0€. Nessun acquisto necessario, dai 18 anni in su, un premio per persona. Leggi il regolamento del giveaway.`,
      cost: "Niente. L'iscrizione alla lista d'attesa è gratuita e non serve la carta di credito.",
      email:
        "La conserviamo per gestire il tuo posto in lista d'attesa e per inviarti il link di conferma e le novità sul lancio. I nostri fornitori di servizi email la trattano per consegnare quei messaggi. La nostra informativa sulla privacy spiega come la usiamo e per quanto la conserviamo.",
      leave:
        "Sì. Ogni email che inviamo contiene un link per annullare l'iscrizione con un clic.",
    },
  },
  final: {
    headingWithoutOffers: "Iscriviti alla lista d'attesa di Valstara",
    launch: (month: string) =>
      `Apriamo a tutti a ${month}. Iscriviti e ti scriveremo.`,
  },
} as const;
