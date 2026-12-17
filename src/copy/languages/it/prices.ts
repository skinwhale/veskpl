// Italian copy from docs/translations/it/copy/prices.md.

const monthNames = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre',
] as const;

/** `YYYY-MM-DD` as "14 novembre 2026"; the first of the month is "1º". */
function dayText(date: string): string {
  const [year, month, day] = date.split('-');
  const dayNumber = Number(day);
  return `${dayNumber === 1 ? '1º' : dayNumber} ${monthNames[Number(month) - 1]} ${year}`;
}

/** `YYYY-MM-DD` as "novembre 2026". */
function monthText(date: string): string {
  const [year, month] = date.split('-');
  return `${monthNames[Number(month) - 1]} ${year}`;
}

/** A date with its article: "il 14 novembre 2026", "l'8 novembre 2026", "l'11 novembre 2026". */
function onDay(date: string): string {
  const dayNumber = Number(date.split('-')[2]);
  return `${dayNumber === 8 || dayNumber === 11 ? "l'" : 'il '}${dayText(date)}`;
}

/** 1 → "1º", 3 → "3º". */
function ordinal(value: number): string {
  return `${value}º`;
}

function sentenceStart(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

export const italianMarkets: Readonly<
  Record<
    string,
    {
      readonly name: string;
      readonly subject: string;
      readonly in: string;
      readonly plural: boolean;
    }
  >
> = (() => {
  const rows: readonly (readonly [
    readonly string[],
    string,
    string,
    string,
    boolean,
  ])[] = [
    [
      ['the United Kingdom', 'United Kingdom'],
      'Regno Unito',
      'Il Regno Unito',
      'nel Regno Unito',
      false,
    ],
    [['Germany'], 'Germania', 'La Germania', 'in Germania', false],
    [['Spain'], 'Spagna', 'La Spagna', 'in Spagna', false],
    [['France'], 'Francia', 'La Francia', 'in Francia', false],
    [['Italy'], 'Italia', "L'Italia", 'in Italia', false],
    [['Poland'], 'Polonia', 'La Polonia', 'in Polonia', false],
    [['Romania'], 'Romania', 'La Romania', 'in Romania', false],
    [['Sweden'], 'Svezia', 'La Svezia', 'in Svezia', false],
    [['Norway'], 'Norvegia', 'La Norvegia', 'in Norvegia', false],
    [['Denmark'], 'Danimarca', 'La Danimarca', 'in Danimarca', false],
    [['Finland'], 'Finlandia', 'La Finlandia', 'in Finlandia', false],
    [['Switzerland'], 'Svizzera', 'La Svizzera', 'in Svizzera', false],
    [
      ['the Netherlands', 'Netherlands'],
      'Paesi Bassi',
      'I Paesi Bassi',
      'nei Paesi Bassi',
      true,
    ],
    [['Croatia'], 'Croazia', 'La Croazia', 'in Croazia', false],
    [['Ireland'], 'Irlanda', "L'Irlanda", 'in Irlanda', false],
    [['Austria'], 'Austria', "L'Austria", 'in Austria', false],
    [['Portugal'], 'Portogallo', 'Il Portogallo', 'in Portogallo', false],
    [['Canada'], 'Canada', 'Il Canada', 'in Canada', false],
    [
      ['the United States', 'United States'],
      'Stati Uniti',
      'Gli Stati Uniti',
      'negli Stati Uniti',
      true,
    ],
    [['Australia'], 'Australia', "L'Australia", 'in Australia', false],
  ];
  const entries: [
    string,
    { name: string; subject: string; in: string; plural: boolean },
  ][] = [];
  for (const [english, name, subject, inPhrase, plural] of rows) {
    const entry = { name, subject, in: inPhrase, plural };
    for (const key of [...english, name]) entries.push([key, entry]);
  }
  return Object.fromEntries(entries);
})();

function inMarket(market: string): string {
  // Configured names reach the templates already in Italian (E11.10-06a). A
  // market's English ledger name keeps its spelling (D-155 Q2).
  const entry = italianMarkets[market];
  return entry?.name === market ? entry.in : `in ${market}`;
}

function marketSubject(market: string): { text: string; plural: boolean } {
  const entry = italianMarkets[market];
  return entry === undefined
    ? { text: sentenceStart(market), plural: false }
    : { text: entry.subject, plural: entry.plural };
}

function decimal(value: string): string {
  return value.replace('.', ',');
}

function price(amount: string, currency: string): string {
  return `${decimal(amount)}\u00a0${currency}`;
}

function planLabel(service: string, plan: string): string {
  return `${service} — ${plan}`;
}

function termText(months: number): string {
  return months === 1 ? '1 mese' : `${months} mesi`;
}

function hubOrderNote(ranked: number, unranked: number): string {
  if (ranked === 0) {
    return 'I paesi sono in ordine alfabetico, perché non possiamo ancora confrontarli.';
  }
  return unranked === 0
    ? 'I paesi vanno dal più caro al più economico.'
    : 'I paesi vanno dal più caro al più economico. Seguono, in ordine alfabetico, quelli che non possiamo ancora confrontare.';
}

/** `YYYY-MM-DD` as "14 november 2026". */

/** `YYYY-MM-DD` as "november 2026". */

/** 1 → "1:a", 2 → "2:a", 3 → "3:e", 11 → "11:e", 21 → "21:a". */

export const pricesCopy = {
  dayText,
  monthText,
  ordinal,
  planLabel,
  marketName: (englishName: string) =>
    Object.hasOwn(italianMarkets, englishName)
      ? italianMarkets[englishName]!.name
      : englishName,
  breadcrumbLabel: 'Percorso di navigazione',
  home: 'Valstara',
  page: {
    heading: (service: string, market: string, newest: string) =>
      `${service}: prezzo ${inMarket(market)} (${monthText(newest)})`,
    title: (service: string, market: string, newest: string) =>
      `${service}: prezzo ${inMarket(market)} (${monthText(newest)}) — Valstara`,
    cardTitle: (service: string, market: string, newest: string) =>
      `${service}: prezzo ${inMarket(market)} (${monthText(newest)})`,
    description: (service: string, market: string, newest: string) =>
      `Quanto costa ${service} ${inMarket(market)}? Prezzi di listino in valuta locale, verificati ${onDay(newest)}.`,
    name: (service: string, market: string) =>
      `${service}: prezzo ${inMarket(market)}`,
    tableCaption: (service: string, market: string) =>
      `${service}: piani e prezzi di listino ${inMarket(market)}`,
    columns: {
      plan: 'Piano',
      price: 'Prezzo di listino',
      verified: 'Ultima verifica',
    },
    price,
    period: {
      month: 'al mese',
      year: "all'anno",
    },
    socialCardLine: (plan: string, price: string, period: string) =>
      `${plan} · ${price} ${period}`,
    verifiedOn: (date: string) => `Prezzi verificati ${onDay(date)}.`,
    verifiedBetween: (oldest: string, newest: string) =>
      `Prezzi verificati tra ${onDay(oldest)} e ${onDay(newest)}.`,
    methodologyLink: 'Come raccogliamo e verifichiamo questi prezzi',
    notAffiliated: (service: string) =>
      `Valstara è un venditore indipendente. Non è affiliata a ${service} né approvata da ${service}, e i nomi dei servizi appartengono ai rispettivi proprietari.`,
    history: {
      heading: 'Storico dei prezzi',
      raised: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Aumento a ${monthText(detectedOn)}: da ${oldPrice} a ${newPrice}.`,
      lowered: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Riduzione a ${monthText(detectedOn)}: da ${oldPrice} a ${newPrice}.`,
    },
    comparison: {
      heading: 'Confronto con gli altri nostri paesi',
      rank: (
        market: string,
        rank: number,
        tied: boolean,
        markets: number,
        plan: string,
      ) => {
        const { text, plural } = marketSubject(market);
        const place =
          rank === 1
            ? 'il paese più caro'
            : `il ${ordinal(rank)} paese più caro`;
        return `${text} ${plural ? 'sono' : 'è'}${tied ? ', a pari merito,' : ''} ${place} tra i nostri ${markets} paesi per ${plan}.`;
      },
      tableCaption: (markets: number, plan: string) =>
        `${plan}: il paese più caro e il più economico tra i nostri ${markets} paesi`,
      columns: {
        position: 'Posizione',
        market: 'Paese',
        price: 'Prezzo di listino',
      },
      mostExpensive: 'Il più caro',
      cheapest: 'Il più economico',
    },
    related: {
      heading: (market: string) => `Servizi simili ${inMarket(market)}`,
    },
    faq: {
      heading: 'Domande su questi prezzi',
      priceQuestion: (service: string, market: string) =>
        `Quanto costa ${service} ${inMarket(market)}?`,
      priceAnswer: (plan: string, amount: string, period: string) =>
        `${plan} costa ${amount} ${period}.`,
      comparisonQuestion: (service: string, market: string) =>
        `Com'è il prezzo di ${service} ${inMarket(market)} rispetto agli altri paesi?`,
      historyQuestion: (service: string, market: string) =>
        `Il prezzo di ${service} ${inMarket(market)} è cambiato?`,
      historyAnswer: {
        raised: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `A ${monthText(detectedOn)} il prezzo di ${plan} è salito da ${oldPrice} a ${newPrice}.`,
        lowered: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `A ${monthText(detectedOn)} il prezzo di ${plan} è sceso da ${oldPrice} a ${newPrice}.`,
      },
    },
    valstara: {
      heading: 'Il prezzo Valstara',
      tableCaption: (service: string, market: string) =>
        `${service}: prezzi di listino e prezzi Valstara ${inMarket(market)}`,
      columns: {
        plan: 'Piano',
        term: 'Durata',
        list: 'Prezzo di listino',
        valstara: 'Prezzo Valstara',
        below: 'Sotto il prezzo di listino',
      },
      term: termText,
      below: (percent: string) =>
        `${decimal(percent)}% sotto il prezzo di listino`,
      basis: (plan: string, months: number, monthly: string) =>
        `Per ${termText(months)} di ${plan}, il prezzo di listino indicato è quello mensile, ${monthly}, moltiplicato per ${months}.`,
    },
    cta: {
      heading: "Iscriviti alla lista d'attesa di Valstara",
      body: "Iscriviti alla lista d'attesa per accedere prima a Valstara, che vende beni digitali direttamente e li copre con la Tripla garanzia.",
    },
    signupPaused: {
      heading: 'Le iscrizioni sono sospese',
      body: "Al momento non accettiamo nuove iscrizioni. Torna tra poco: la lista d'attesa riaprirà presto.",
    },
  },
  unavailable: {
    heading: (service: string, market: string) =>
      `${service}: prezzo ${inMarket(market)}`,
    title: (service: string, market: string) =>
      `${service}: prezzo ${inMarket(market)} non disponibile per ora — Valstara`,
    description: (service: string, market: string) =>
      `Il prezzo di ${service} ${inMarket(market)} è temporaneamente non disponibile su Valstara.`,
    note: 'Questo prezzo è temporaneamente non disponibile. Mostriamo un prezzo solo quando ne abbiamo uno verificato, e al momento questa pagina non ne ha.',
  },
  hubs: {
    pricesCrumb: 'Prezzi',
    notAffiliated:
      'Valstara è un venditore indipendente. Non è affiliata ai servizi elencati né approvata da loro, e i nomi dei servizi appartengono ai rispettivi proprietari.',
    columns: {
      market: 'Paese',
      plan: 'Piano',
      price: 'Prezzo di listino',
      verified: 'Ultima verifica',
    },
    categories: {
      ai: 'Strumenti di IA',
      streaming: 'Streaming',
      music: 'Musica',
      productivity: 'Produttività',
      learning: 'Formazione',
      fitness: 'Fitness',
    },
    index: {
      heading: 'Prezzi degli abbonamenti per servizio e paese',
      title: 'Prezzi degli abbonamenti per servizio e paese — Valstara',
      cardTitle: 'Prezzi degli abbonamenti per servizio e paese',
      description:
        'I prezzi di listino degli abbonamenti che Valstara monitora, per servizio e per paese, in valuta locale.',
      intro:
        'Ogni prezzo è un prezzo di listino nella valuta locale del suo paese, con la data della nostra ultima verifica.',
      servicesHeading: 'Prezzi per servizio',
      marketsHeading: 'Prezzi per paese',
      empty:
        'Non abbiamo ancora pubblicato prezzi. Pubblichiamo un prezzo solo dopo averlo verificato.',
    },
    service: {
      heading: (service: string, newest: string) =>
        `${service}: prezzi per paese (${monthText(newest)})`,
      title: (service: string, newest: string) =>
        `${service}: prezzi per paese (${monthText(newest)}) — Valstara`,
      cardTitle: (service: string, newest: string) =>
        `${service}: prezzi per paese (${monthText(newest)})`,
      description: (service: string, newest: string) =>
        `Quanto costa ${service} in ogni paese che seguiamo? Prezzi di listino in valuta locale, verificati ${onDay(newest)}.`,
      name: (service: string) => `${service}: prezzi per paese`,
      tableCaption: (plan: string) => `${plan}: prezzi di listino per paese`,
      orderNote: hubOrderNote,
    },
    market: {
      heading: (market: string, newest: string) =>
        `Prezzi abbonamenti ${inMarket(market)} (${monthText(newest)})`,
      title: (market: string, newest: string) =>
        `Prezzi abbonamenti ${inMarket(market)} (${monthText(newest)}) — Valstara`,
      cardTitle: (market: string, newest: string) =>
        `Prezzi abbonamenti ${inMarket(market)} (${monthText(newest)})`,
      description: (market: string, newest: string) =>
        `I prezzi di listino degli abbonamenti che monitoriamo ${inMarket(market)}, in valuta locale, verificati ${onDay(newest)}.`,
      name: (market: string) => `Prezzi abbonamenti ${inMarket(market)}`,
      tableCaption: (category: string, market: string) =>
        `${category}: prezzi di listino ${inMarket(market)}`,
    },
    pageLinksHeading: 'Altri prezzi',
  },
  priceIndex: {
    crumb: 'Indice dei prezzi',
    dataset: {
      name: 'Indice Valstara dei prezzi degli abbonamenti',
      description:
        'I prezzi di listino ufficiali degli abbonamenti che Valstara monitora, in ogni paese in cui Valstara vende, in valuta locale. Li raccogliamo una volta al mese dai listini pubblici e, quando serve, li verifichiamo a mano sulle pagine dei prezzi dei marchi stessi.',
    },
    reportsHeading: 'Rapporti mensili',
    noReports: 'Non abbiamo ancora pubblicato un rapporto mensile.',
    reportLink: (month: string) => sentenceStart(monthText(`${month}-01`)),
    pricesLink: 'Vedi i prezzi per servizio e paese',
  },
  monthly: {
    name: (month: string) =>
      `Rapporto sull'indice dei prezzi: ${monthText(`${month}-01`)}`,
    title: (month: string) =>
      `Rapporto sull'indice dei prezzi: ${monthText(`${month}-01`)} — Valstara`,
    cardTitle: (month: string) =>
      `Rapporto sull'indice dei prezzi: ${monthText(`${month}-01`)}`,
    description: (month: string) =>
      `Le variazioni dei prezzi di listino nel nostro indice a ${monthText(`${month}-01`)}, e i nostri paesi più cari e più economici, in valuta locale.`,
    intro: (markets: number, builtOn: string) =>
      `Prezzi di listino ${markets === 1 ? `nel nostro ${markets} paese` : `nei nostri ${markets} paesi`}, secondo l'indice dei prezzi aggiornato ${onDay(builtOn)}. Ogni prezzo è nella valuta del suo paese.`,
    changesHeading: 'Variazioni di prezzo',
    changesCaption: (month: string) =>
      `Variazioni dei prezzi di listino a ${monthText(`${month}-01`)}, dalla più ampia`,
    columns: {
      plan: 'Piano',
      market: 'Paese',
      was: 'Prima',
      now: 'Ora',
      change: 'Variazione',
    },
    noChanges: (month: string) =>
      `Nessun prezzo di listino che monitoriamo è cambiato a ${monthText(`${month}-01`)}.`,
    percent: (signed: string) =>
      signed.startsWith('-') ? `${decimal(signed)}%` : `+${decimal(signed)}%`,
    directionHeading: 'Aumenti e riduzioni',
    rose: (count: number, of: number) =>
      ` è aumentato in ${count} ${count === 1 ? 'paese' : 'paesi'} su ${of}.`,
    fell: (count: number, of: number) =>
      ` è diminuito in ${count} ${count === 1 ? 'paese' : 'paesi'} su ${of}.`,
    noDirection: 'Questo mese nessun piano è aumentato o diminuito.',
    extremesHeading: 'I paesi più cari e più economici',
    extremesBasis:
      'Classifichiamo i paesi per prezzo su una base comune e mostriamo ogni prezzo nella valuta del suo paese.',
    extremes: {
      most: '. Prezzo più alto: ',
      least: '. Prezzo più basso: ',
      price: (price: string) => ` (${price})`,
      end: '.',
    },
    noExtremes:
      'Nessun piano ha un prezzo pubblicato in almeno due paesi da confrontare.',
    unranked: (plans: number) =>
      plans === 1
        ? `${plans} altro piano ha un prezzo pubblicato in meno di due paesi confrontabili, quindi non è in classifica.`
        : `Altri ${plans} piani hanno un prezzo pubblicato in meno di due paesi confrontabili, quindi non sono in classifica.`,
  },
  paused: {
    meta: {
      title: 'Prezzi temporaneamente non disponibili — Valstara',
      description:
        'Le pagine dei prezzi di Valstara sono temporaneamente non disponibili.',
    },
    heading: 'Prezzi temporaneamente non disponibili',
    body: 'Le nostre pagine dei prezzi sono offline per poco tempo. Torna più tardi.',
    home: 'Vai alla home page',
  },
} as const;
