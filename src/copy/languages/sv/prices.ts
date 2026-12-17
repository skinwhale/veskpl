// Swedish copy from docs/translations/sv/copy/prices.md.

const monthNames = [
  'januari',
  'februari',
  'mars',
  'april',
  'maj',
  'juni',
  'juli',
  'augusti',
  'september',
  'oktober',
  'november',
  'december',
] as const;

/** `YYYY-MM-DD` as "14 november 2026". */
function dayText(date: string): string {
  const [year, month, day] = date.split('-');
  return `${Number(day)} ${monthNames[Number(month) - 1]} ${year}`;
}

/** `YYYY-MM-DD` as "november 2026". */
function monthText(date: string): string {
  const [year, month] = date.split('-');
  return `${monthNames[Number(month) - 1]} ${year}`;
}

/** 1 → "1:a", 2 → "2:a", 3 → "3:e", 11 → "11:e", 21 → "21:a". */
function ordinal(value: number): string {
  const lastTwo = value % 100;
  const last = value % 10;
  const suffix =
    (last === 1 || last === 2) && lastTwo !== 11 && lastTwo !== 12 ? 'a' : 'e';
  return `${value}:${suffix}`;
}

function sentenceStart(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

export const swedishMarkets: Readonly<
  Record<string, { readonly name: string }>
> = (() => {
  const rows: readonly (readonly [readonly string[], string])[] = [
    [['the United Kingdom', 'United Kingdom'], 'Storbritannien'],
    [['Germany'], 'Tyskland'],
    [['Spain'], 'Spanien'],
    [['France'], 'Frankrike'],
    [['Italy'], 'Italien'],
    [['Poland'], 'Polen'],
    [['Romania'], 'Rumänien'],
    [['Sweden'], 'Sverige'],
    [['Norway'], 'Norge'],
    [['Denmark'], 'Danmark'],
    [['Finland'], 'Finland'],
    [['Switzerland'], 'Schweiz'],
    [['the Netherlands', 'Netherlands'], 'Nederländerna'],
    [['Croatia'], 'Kroatien'],
    [['Ireland'], 'Irland'],
    [['Austria'], 'Österrike'],
    [['Portugal'], 'Portugal'],
    [['Canada'], 'Kanada'],
    [['the United States', 'United States'], 'USA'],
    [['Australia'], 'Australien'],
  ];
  const entries: [string, { name: string }][] = [];
  for (const [english, name] of rows) {
    const entry = { name };
    for (const key of [...english, name]) entries.push([key, entry]);
  }
  return Object.fromEntries(entries);
})();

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
  return months === 1 ? '1 månad' : `${months} månader`;
}

function hubOrderNote(ranked: number, unranked: number): string {
  if (ranked === 0) {
    return 'Länderna står i bokstavsordning, eftersom vi inte kan jämföra dem än.';
  }
  return unranked === 0
    ? 'Länderna står i ordning från dyrast till billigast.'
    : 'Länderna står i ordning från dyrast till billigast, följda av länderna vi inte kan jämföra än, i bokstavsordning.';
}

export const pricesCopy = {
  dayText,
  monthText,
  ordinal,
  planLabel,
  marketName: (englishName: string) =>
    Object.hasOwn(swedishMarkets, englishName)
      ? swedishMarkets[englishName]!.name
      : englishName,
  breadcrumbLabel: 'Brödsmulor',
  home: 'Valstara',
  page: {
    heading: (service: string, market: string, newest: string) =>
      `${service} pris i ${market} (${monthText(newest)})`,
    title: (service: string, market: string, newest: string) =>
      `${service} pris i ${market} (${monthText(newest)}) — Valstara`,
    cardTitle: (service: string, market: string, newest: string) =>
      `${service} pris i ${market} (${monthText(newest)})`,
    description: (service: string, market: string, newest: string) =>
      `Vad kostar ${service} i ${market}? Se ordinarie priser i lokal valuta, senast kontrollerade ${dayText(newest)}.`,
    name: (service: string, market: string) => `${service} pris i ${market}`,
    tableCaption: (service: string, market: string) =>
      `${service}: abonnemang och ordinarie priser i ${market}`,
    columns: {
      plan: 'Abonnemang',
      price: 'Ordinarie pris',
      verified: 'Senast kontrollerat',
    },
    price,
    period: {
      month: 'per månad',
      year: 'per år',
    },
    socialCardLine: (plan: string, price: string, period: string) =>
      `${plan} · ${price} ${period}`,
    verifiedOn: (date: string) => `Vi kontrollerade priserna ${dayText(date)}.`,
    verifiedBetween: (oldest: string, newest: string) =>
      `Vi kontrollerade priserna mellan ${dayText(oldest)} och ${dayText(newest)}.`,
    methodologyLink: 'Så samlar vi in och kontrollerar priserna',
    notAffiliated: (service: string) =>
      `Valstara är en oberoende återförsäljare. Vi har ingen koppling till ${service}, och ${service} står inte bakom oss. Tjänsternas namn tillhör sina ägare.`,
    history: {
      heading: 'Prishistorik',
      raised: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Höjt från ${oldPrice} till ${newPrice} i ${monthText(detectedOn)}.`,
      lowered: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Sänkt från ${oldPrice} till ${newPrice} i ${monthText(detectedOn)}.`,
    },
    comparison: {
      heading: 'Jämfört med våra andra länder',
      rank: (
        market: string,
        rank: number,
        tied: boolean,
        markets: number,
        plan: string,
      ) =>
        `${sentenceStart(market)} ${tied ? 'delar platsen som' : 'är'} ${rank === 1 ? 'dyrast' : `det ${ordinal(rank)} dyraste`} av våra ${markets} länder för ${plan}.`,
      tableCaption: (markets: number, plan: string) =>
        `${plan}: dyrast och billigast av våra ${markets} länder`,
      columns: {
        position: 'Placering',
        market: 'Land',
        price: 'Ordinarie pris',
      },
      mostExpensive: 'Dyrast',
      cheapest: 'Billigast',
    },
    related: {
      heading: (market: string) => `Liknande tjänster i ${market}`,
    },
    faq: {
      heading: 'Frågor om priserna',
      priceQuestion: (service: string, market: string) =>
        `Vad kostar ${service} i ${market}?`,
      priceAnswer: (plan: string, amount: string, period: string) =>
        `${plan} kostar ${amount} ${period}.`,
      comparisonQuestion: (service: string, market: string) =>
        `Hur står sig priset på ${service} i ${market} mot andra länder?`,
      historyQuestion: (service: string, market: string) =>
        `Har priset på ${service} i ${market} ändrats?`,
      historyAnswer: {
        raised: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `Priset på ${plan} steg från ${oldPrice} till ${newPrice} i ${monthText(detectedOn)}.`,
        lowered: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `Priset på ${plan} sjönk från ${oldPrice} till ${newPrice} i ${monthText(detectedOn)}.`,
      },
    },
    valstara: {
      heading: 'Valstaras pris',
      tableCaption: (service: string, market: string) =>
        `${service}: ordinarie priser och Valstaras priser i ${market}`,
      columns: {
        plan: 'Abonnemang',
        term: 'Period',
        list: 'Ordinarie pris',
        valstara: 'Valstaras pris',
        below: 'Under ordinarie pris',
      },
      term: termText,
      below: (percent: string) =>
        `${decimal(percent)}\u00a0% under ordinarie pris`,
      basis: (plan: string, months: number, monthly: string) =>
        `För ${plan} i ${termText(months)} är det ordinarie priset som visas det ordinarie månadspriset, ${monthly}, gånger ${months}.`,
    },
    cta: {
      heading: 'Gå med i Valstaras väntelista',
      body: 'Gå med i väntelistan för att få tidigare tillgång till Valstara. Vi säljer digitala varor direkt till dig, och Trippelgarantin gäller varje beställning.',
    },
    signupPaused: {
      heading: 'Anmälningarna är pausade',
      body: 'Vi tar inte emot nya anmälningar just nu. Titta in igen om en stund. Väntelistan öppnar snart igen.',
    },
  },
  unavailable: {
    heading: (service: string, market: string) => `${service} pris i ${market}`,
    title: (service: string, market: string) =>
      `${service} pris i ${market}: tillfälligt otillgängligt — Valstara`,
    description: (service: string, market: string) =>
      `Priset på ${service} i ${market} är tillfälligt otillgängligt på Valstara.`,
    note: 'Det här priset är tillfälligt otillgängligt. Vi visar bara ett pris när vi har kontrollerat det, så den här sidan har inget pris just nu.',
  },
  hubs: {
    pricesCrumb: 'Priser',
    notAffiliated:
      'Valstara är en oberoende återförsäljare. Vi har ingen koppling till tjänsterna i listan, och de står inte bakom oss. Tjänsternas namn tillhör sina ägare.',
    columns: {
      market: 'Land',
      plan: 'Abonnemang',
      price: 'Ordinarie pris',
      verified: 'Senast kontrollerat',
    },
    categories: {
      ai: 'AI-verktyg',
      streaming: 'Streaming',
      music: 'Musik',
      productivity: 'Produktivitet',
      learning: 'Utbildning',
      fitness: 'Träning',
    },
    index: {
      heading: 'Abonnemangspriser per tjänst och land',
      title: 'Abonnemangspriser per tjänst och land — Valstara',
      cardTitle: 'Abonnemangspriser per tjänst och land',
      description:
        'Ordinarie priser för de abonnemang som Valstara följer, per tjänst och land, i lokal valuta.',
      intro:
        'Varje pris är ett ordinarie pris i landets egen valuta, med datumet då vi senast kontrollerade det.',
      servicesHeading: 'Priser per tjänst',
      marketsHeading: 'Priser per land',
      empty:
        'Vi har inte publicerat några priser än. Vi publicerar ett pris först när vi har kontrollerat det.',
    },
    service: {
      heading: (service: string, newest: string) =>
        `${service} priser per land (${monthText(newest)})`,
      title: (service: string, newest: string) =>
        `${service} priser per land (${monthText(newest)}) — Valstara`,
      cardTitle: (service: string, newest: string) =>
        `${service} priser per land (${monthText(newest)})`,
      description: (service: string, newest: string) =>
        `Vad kostar ${service} i varje land vi följer? Se ordinarie priser i lokal valuta, senast kontrollerade ${dayText(newest)}.`,
      name: (service: string) => `${service} priser per land`,
      tableCaption: (plan: string) => `${plan}: ordinarie priser per land`,
      orderNote: hubOrderNote,
    },
    market: {
      heading: (market: string, newest: string) =>
        `Abonnemangspriser i ${market} (${monthText(newest)})`,
      title: (market: string, newest: string) =>
        `Abonnemangspriser i ${market} (${monthText(newest)}) — Valstara`,
      cardTitle: (market: string, newest: string) =>
        `Abonnemangspriser i ${market} (${monthText(newest)})`,
      description: (market: string, newest: string) =>
        `Ordinarie priser för de abonnemang vi följer i ${market}, i lokal valuta, senast kontrollerade ${dayText(newest)}.`,
      name: (market: string) => `Abonnemangspriser i ${market}`,
      tableCaption: (category: string, market: string) =>
        `${category}: ordinarie priser i ${market}`,
    },
    pageLinksHeading: 'Fler priser',
  },
  priceIndex: {
    crumb: 'Prisindex',
    dataset: {
      name: 'Valstaras prisindex för abonnemang',
      description:
        'Tjänsternas egna ordinarie priser för de abonnemang som Valstara följer, i varje land där Valstara säljer, i lokal valuta. Vi samlar in dem en gång i månaden från offentliga prislistor och kontrollerar dem för hand mot tjänsternas egna prissidor när det behövs.',
    },
    reportsHeading: 'Månadsrapporter',
    noReports: 'Vi har inte publicerat någon månadsrapport än.',
    reportLink: (month: string) => sentenceStart(monthText(`${month}-01`)),
    pricesLink: 'Se priser per tjänst och land',
  },
  monthly: {
    name: (month: string) => `Prisindexrapport: ${monthText(`${month}-01`)}`,
    title: (month: string) =>
      `Prisindexrapport: ${monthText(`${month}-01`)} — Valstara`,
    cardTitle: (month: string) =>
      `Prisindexrapport: ${monthText(`${month}-01`)}`,
    description: (month: string) =>
      `Ändringar av ordinarie priser i vårt prisindex i ${monthText(`${month}-01`)}, och länderna med högst och lägst pris, i lokal valuta.`,
    intro: (markets: number, builtOn: string) =>
      `Ordinarie priser i ${markets === 1 ? `vårt ${markets} land` : `våra ${markets} länder`}, från prisindexet som det uppdaterades ${dayText(builtOn)}. Varje pris anges i landets egen valuta.`,
    changesHeading: 'Prisändringar',
    changesCaption: (month: string) =>
      `Ändringar av ordinarie priser i ${monthText(`${month}-01`)}, störst först`,
    columns: {
      plan: 'Abonnemang',
      market: 'Land',
      was: 'Före',
      now: 'Nu',
      change: 'Ändring',
    },
    noChanges: (month: string) =>
      `Inget ordinarie pris som vi följer ändrades i ${monthText(`${month}-01`)}.`,
    percent: (signed: string) =>
      signed.startsWith('-')
        ? `${decimal(signed)}\u00a0%`
        : `+${decimal(signed)}\u00a0%`,
    directionHeading: 'Höjningar och sänkningar',
    rose: (count: number, of: number) =>
      ` blev dyrare i ${count} av ${of} ${of === 1 ? 'land' : 'länder'}.`,
    fell: (count: number, of: number) =>
      ` blev billigare i ${count} av ${of} ${of === 1 ? 'land' : 'länder'}.`,
    noDirection:
      'Inget abonnemang blev dyrare eller billigare den här månaden.',
    extremesHeading: 'Länder med högst och lägst pris',
    extremesBasis:
      'Vi rangordnar länderna efter pris på en gemensam grund och visar varje pris i landets egen valuta.',
    extremes: {
      most: ': högst i ',
      least: ', lägst i ',
      price: (price: string) => ` (${price})`,
      end: '.',
    },
    noExtremes:
      'Inget abonnemang har ett publicerat pris i två eller fler länder att jämföra.',
    unranked: (plans: number) =>
      `Ytterligare ${plans} abonnemang har ett publicerat pris i färre än två jämförbara länder, så ${plans === 1 ? 'det är inte rangordnat' : 'de är inte rangordnade'}.`,
  },
  paused: {
    meta: {
      title: 'Priserna är tillfälligt otillgängliga — Valstara',
      description: 'Valstaras prissidor är tillfälligt otillgängliga.',
    },
    heading: 'Priserna är tillfälligt otillgängliga',
    body: 'Våra prissidor är nere en kort stund. Titta in igen senare.',
    home: 'Gå till startsidan',
  },
} as const;
