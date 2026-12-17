// Italian copy from docs/translations/it/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

interface DiscountRange {
  readonly minimum: number;
  readonly maximum: number;
}

const percentRange = ({ minimum, maximum }: DiscountRange) =>
  `${minimum}–\u2060${maximum}%`;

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
    earlyAccess: (members: string, referrals: number) =>
      `Accesso anticipato per i primi ${members} membri, o per chi fa iscrivere ${referrals} ${referrals === 1 ? 'persona' : 'amici'}.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Accesso anticipato per i primi ${members} membri.`,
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
    steps: [
      'Inserisci il tuo indirizzo email',
      'Conferma la tua email',
      'Condividi il tuo link',
    ],
    joinLine:
      "L'iscrizione è gratuita. Niente carta di credito e niente password.",
    confirmLine: 'Apri il link nella nostra email per confermare il tuo posto.',
    shareLine: (target: number, members: string) =>
      `Non sei tra i primi ${members}? Invita ${target} ${target === 1 ? 'persona che conferma' : 'amici che confermano'} e avrai anche tu l'accesso anticipato.`,
    inboxHeading: "Tieni d'occhio la posta",
    inboxLine: "Ti scriviamo quando si apre l'accesso anticipato.",
    illustration: {
      join: 'Iscriviti',
      confirmSubject: 'Conferma il tuo posto',
      confirmSender: "Lista d'attesa Valstara",
      confirm: 'Conferma',
      progress: (count: number, target: number) =>
        `Amici confermati: ${count} su ${target}`,
      earlyAccessSubject: "L'accesso anticipato è aperto",
    },
  },
  rewards: {
    heading: 'Ricompense per i membri.',
    supporting: {
      referrals: (discount: DiscountRange) =>
        `Tutti hanno il ${percentRange(discount)} di sconto sul prezzo di listino. Invita amici per ottenere ancora di più.`,
      referralsWithoutOffers:
        "Invita amici per avere l'accesso anticipato e sconti extra.",
      giveaway: 'Accesso anticipato e un giveaway.',
      access: 'Accesso anticipato.',
    },
    accessHeading: "Ottieni l'accesso anticipato",
    accessLine:
      'Puoi ordinare prima del lancio ufficiale in due modi. Te ne basta uno.',
    accessLineAlone: 'Ordina prima del lancio ufficiale.',
    firstMembers: (members: string) => `Rientra tra i primi ${members} membri`,
    firstMembersLine: 'Iscriviti e conferma la tua email.',
    or: 'oppure',
    referralAccess: (count: number) =>
      count === 1 ? 'Invita 1 persona' : `Invita ${count} amici`,
    referralAccessLine:
      'Si iscrivono con il tuo link e confermano la loro email.',
    couponHeading: (maximum: number) => `Fino al ${maximum}% di sconto extra`,
    couponLine:
      'Invita amici per ottenere coupon che si sommano ai nostri prezzi già scontati.',
    couponEquation: {
      price: 'Il nostro prezzo scontato',
      coupon: (maximum: number) => `Coupon, fino al ${maximum}% di sconto`,
      total: 'Paghi ancora meno',
    },
    couponScale: 'Inviti confermati',
    couponStep: (count: number, percent: string) =>
      `${percent} con ${count} inviti confermati`,
    couponAt: (count: number) => `${count} inviti`,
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
      earlyAccess: "Chi ottiene l'accesso anticipato?",
      coupons: 'Come funzionano i coupon?',
      giveaway: 'Come funziona il giveaway?',
      cost: 'Quanto costa iscriversi?',
      email: 'Cosa fate con la mia email?',
      leave: "Posso uscire dalla lista d'attesa?",
    },
    answers: {
      launch: (dates: { earlyAccess: string; publicLaunch: string }) =>
        `L'accesso anticipato si apre ${onDate(dates.earlyAccess)}. Il lancio ufficiale è ${onDate(dates.publicLaunch)}. Iscriviti alla lista d'attesa e ti scriveremo quando il negozio apre.`,
      earlyAccess: (members: number) =>
        `I primi ${members.toLocaleString('it-IT')} membri che si iscrivono e confermano la loro email.`,
      earlyAccessReferrals: (threshold: number) =>
        `Puoi entrare anche invitando ${threshold} amici che confermano. Ti basta una delle due strade.`,
      couponsFirst: (threshold: number, percent: number) =>
        `${threshold} inviti confermati ti danno il Coupon 1: ${percent}% di sconto extra.`,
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
    launch: (publicLaunch: string) =>
      `Apriamo a tutti ${onDate(publicLaunch)}. Iscriviti e ti scriveremo.`,
  },
} as const;
