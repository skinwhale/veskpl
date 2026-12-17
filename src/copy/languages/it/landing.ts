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
      "Iscriviti alla lista d'attesa di Valstara, che vende beni digitali direttamente e li copre con la Tripla garanzia.",
  },
  hero: {
    heading: (discount: DiscountRange) =>
      `${discount.minimum}–${discount.maximum}% di sconto su abbonamenti e strumenti di IA`,
    headingWithoutOffers: 'Abbonamenti e strumenti di IA a prezzi più bassi',
    leadProviders: ['ChatGPT', 'Netflix', 'Spotify'],
    lead: (providers: readonly string[], more: number) =>
      `${providers.join(', ')} e altri ${more}+ prodotti sotto il prezzo di listino, tutti\u00a0coperti dalla nostra Tripla garanzia. Risolviamo il problema, sostituiamo il prodotto o ti rimborsiamo.`,
    note: 'Iscrizione gratuita. Non serve la carta di credito.',
    earlyAccess: (members: string, referrals: number) =>
      `Accesso anticipato per i primi ${members} membri, o per chi fa iscrivere ${referrals} ${referrals === 1 ? 'persona' : 'amici'}.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Accesso anticipato per i primi ${members} membri.`,
    cards: {
      name: (service: string, plan: string) => `${service} ${plan}`,
      terms: (shortest: number, longest: number) =>
        shortest === longest
          ? `${longest} ${longest === 1 ? 'mese' : 'mesi'}`
          : `${shortest}–${longest} mesi`,
      discount: (percent: number) => `${percent}% di sconto`,
      more: (count: number, discount: DiscountRange) =>
        `Oltre ${count} marchi con il ${percentRange(discount)} di sconto sul prezzo di listino`,
      moreWithoutOffers: (count: number) => `Oltre ${count} marchi`,
      guarantee: 'Ogni ordine è coperto dalla nostra Tripla garanzia.',
    },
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
  catalogue: {
    heading: 'Cosa potrai comprare al lancio.',
    body: 'Strumenti di IA, streaming, app di design e sicurezza, tutto da un unico venditore.',
  },
  seller: {
    heading: 'Compri direttamente da noi',
    supportingLine:
      'I marketplace ti mettono in contatto con venditori che non conosci. Qui il venditore è Valstara. Paghi noi, noi consegniamo il tuo ordine e, se qualcosa va storto, lo risolviamo.',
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
  trust: {
    heading: 'La Tripla garanzia.',
    name: 'Tripla garanzia',
    intro: 'Tre promesse su ogni ordine.',
    promises: [
      {
        numeral: 'I',
        title: 'Consegna entro 24 ore.',
        line: "Prepariamo ogni ordine a mano, dal lunedì al venerdì, e lo consegniamo entro 24 ore dall'acquisto.",
      },
      {
        numeral: 'II',
        title: 'Pagamento e dati protetti.',
        line: 'Crittografia a 256 bit in ogni passaggio. Pagamenti gestiti secondo lo standard PCI. Non vendiamo mai i tuoi dati.',
      },
      {
        numeral: 'III',
        title: 'Risolto, sostituito o rimborsato.',
        line: "Se qualcosa va storto in qualsiasi momento del tuo periodo di abbonamento, lo risolviamo. Se non riusciamo a risolverlo, lo sostituiamo. Se non riusciamo a sostituirlo, ti rimborsiamo. In quest'ordine, senza discussioni.",
      },
    ],
    interfaces: [
      ['Ordine pagato', 'Preparato a mano', 'Consegnato entro 24 ore'],
      [
        'Crittografia a 256 bit',
        'Pagamenti conformi PCI',
        'Non vendiamo mai i tuoi dati',
      ],
      ['Risolto', 'Sostituito', 'Rimborsato'],
    ],
    prefix: (numeral: string) => `${numeral}. `,
    link: 'Leggi la garanzia completa',
  },
  faq: {
    heading: 'Domande prima di iscriverti',
    line: 'Non trovi la risposta? Scrivici. Leggiamo ogni messaggio.',
    emailAction: "Scrivi all'assistenza",
    photoAlt: "La persona che risponde all'assistenza Valstara",
    card: {
      title: 'Assistenza Valstara',
      responseTime:
        "Cerchiamo di rispondere entro 24–48 ore; fino a 7 giorni se serve un'indagine.",
    },
    links: [
      {
        href: '/legit',
        label: 'Valstara è affidabile? Guarda le prove',
      },
      {
        href: '/about',
        label: 'Chi siamo',
      },
    ],
    questions: {
      price: 'Come fate a vendere sotto il prezzo di listino?',
      company: "Valstara è un'azienda vera?",
      launch: 'Quando apre Valstara?',
      earlyAccess: "Chi ottiene l'accesso anticipato?",
      coupons: 'Come funzionano i coupon?',
      giveaway: 'Come funziona il giveaway?',
      cost: 'Quanto costa iscriversi?',
      email: 'Cosa fate con la mia email?',
      delivery: 'Quanto è veloce la consegna dopo il lancio?',
      leave: "Posso uscire dalla lista d'attesa?",
    },
    answers: {
      price:
        'Compriamo da fornitori verificati o acquistiamo i prodotti direttamente. Non avremo sempre il prezzo più basso di internet, ma ogni ordine è coperto dalla nostra Tripla garanzia: risolviamo il problema, sostituiamo il prodotto o ti rimborsiamo.',
      company: (legalLine: string) =>
        `Sì. ${legalLine} I dati di registrazione dell'azienda, e come verificarci di persona, sono su valstara.com/legit.`,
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
      delivery: (promise: string) =>
        `${promise} È la prima promessa della nostra Tripla garanzia.`,
      leave:
        "Sì. Ogni email che inviamo contiene un link per annullare l'iscrizione con un clic.",
    },
  },
  final: {
    heading: (discount: DiscountRange) =>
      `Ottieni il ${percentRange(discount)} di sconto sul prezzo di listino quando apriamo`,
    headingWithoutOffers: "Iscriviti alla lista d'attesa di Valstara",
    launch: (publicLaunch: string) =>
      `Apriamo a tutti ${onDate(publicLaunch)}. Iscriviti e ti scriveremo.`,
  },
} as const;
