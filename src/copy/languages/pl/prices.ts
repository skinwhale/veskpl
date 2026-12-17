// Polish copy from docs/translations/pl/copy/prices.md.

const monthNames = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
] as const;

const monthNamesOf = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
] as const;

const monthNamesIn = [
  'styczniu',
  'lutym',
  'marcu',
  'kwietniu',
  'maju',
  'czerwcu',
  'lipcu',
  'sierpniu',
  'wrześniu',
  'październiku',
  'listopadzie',
  'grudniu',
] as const;

/** `YYYY-MM-DD` as "14 listopada 2026". */
function dayText(date: string): string {
  const [year, month, day] = date.split('-');
  return `${Number(day)} ${monthNamesOf[Number(month) - 1]} ${year}`;
}

/** `YYYY-MM-DD` as "listopad 2026". */
function monthText(date: string): string {
  const [year, month] = date.split('-');
  return `${monthNames[Number(month) - 1]} ${year}`;
}

/** `YYYY-MM-DD` as "listopadzie 2026", for "w listopadzie 2026". */
function monthIn(date: string): string {
  const [year, month] = date.split('-');
  return `${monthNamesIn[Number(month) - 1]} ${year}`;
}

/** 1 → "1.", 2 → "2.": Polish writes an ordinal as the number and a full stop. */
function ordinal(value: number): string {
  return `${value}.`;
}

function sentenceStart(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)
    ? few
    : many;
}

export const polishMarkets: Readonly<
  Record<string, { readonly name: string; readonly in: string }>
> = (() => {
  const rows: readonly (readonly [readonly string[], string, string])[] = [
    [
      ['the United Kingdom', 'United Kingdom'],
      'Wielka Brytania',
      'w Wielkiej Brytanii',
    ],
    [['Germany'], 'Niemcy', 'w Niemczech'],
    [['Spain'], 'Hiszpania', 'w Hiszpanii'],
    [['France'], 'Francja', 'we Francji'],
    [['Italy'], 'Włochy', 'we Włoszech'],
    [['Poland'], 'Polska', 'w Polsce'],
    [['Romania'], 'Rumunia', 'w Rumunii'],
    [['Sweden'], 'Szwecja', 'w Szwecji'],
    [['Norway'], 'Norwegia', 'w Norwegii'],
    [['Denmark'], 'Dania', 'w Danii'],
    [['Finland'], 'Finlandia', 'w Finlandii'],
    [['Switzerland'], 'Szwajcaria', 'w Szwajcarii'],
    [['the Netherlands', 'Netherlands'], 'Holandia', 'w Holandii'],
    [['Croatia'], 'Chorwacja', 'w Chorwacji'],
    [['Ireland'], 'Irlandia', 'w Irlandii'],
    [['Austria'], 'Austria', 'w Austrii'],
    [['Portugal'], 'Portugalia', 'w Portugalii'],
    [['Canada'], 'Kanada', 'w Kanadzie'],
    [
      ['the United States', 'United States'],
      'Stany Zjednoczone',
      'w Stanach Zjednoczonych',
    ],
    [['Australia'], 'Australia', 'w Australii'],
  ];
  const entries: [string, { name: string; in: string }][] = [];
  for (const [english, name, inPhrase] of rows) {
    const entry = { name, in: inPhrase };
    for (const key of [...english, name]) entries.push([key, entry]);
  }
  return Object.fromEntries(entries);
})();

function inMarket(market: string): string {
  // Configured names reach the templates already in Polish (E11.10-06a). A
  // market's English ledger name keeps its spelling (D-155 Q2).
  const entry = polishMarkets[market];
  return entry?.name === market ? entry.in : `w ${market}`;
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
  return `${months} ${plural(months, 'miesiąc', 'miesiące', 'miesięcy')}`;
}

function hubOrderNote(ranked: number, unranked: number): string {
  if (ranked === 0) {
    return 'Kraje są w kolejności alfabetycznej, bo nie możemy ich jeszcze porównać.';
  }
  return unranked === 0
    ? 'Kraje są ułożone od najdroższego do najtańszego.'
    : 'Kraje są ułożone od najdroższego do najtańszego, a po nich, alfabetycznie, kraje, których nie możemy jeszcze porównać.';
}

export const pricesCopy = {
  dayText: dayText,
  monthText: monthText,
  ordinal: ordinal,
  planLabel: planLabel,
  marketName: (englishName: string) =>
    Object.hasOwn(polishMarkets, englishName)
      ? polishMarkets[englishName]!.name
      : englishName,
  breadcrumbLabel: 'Ścieżka nawigacji',
  home: 'Valstara',
  page: {
    heading: (service: string, market: string, newest: string) =>
      `${service}: cena ${inMarket(market)} (${monthText(newest)})`,
    title: (service: string, market: string, newest: string) =>
      `${service}: cena ${inMarket(market)} (${monthText(newest)}) — Valstara`,
    cardTitle: (service: string, market: string, newest: string) =>
      `${service}: cena ${inMarket(market)} (${monthText(newest)})`,
    description: (service: string, market: string, newest: string) =>
      `Ile kosztuje ${service} ${inMarket(market)}? Cennik z oficjalnymi cenami w lokalnej walucie, sprawdzonymi ${dayText(newest)}.`,
    name: (service: string, market: string) =>
      `${service}: cena ${inMarket(market)}`,
    tableCaption: (service: string, market: string) =>
      `${service}: plany i oficjalne ceny ${inMarket(market)}`,
    columns: {
      plan: 'Plan',
      price: 'Oficjalna cena',
      verified: 'Ostatnio sprawdzona',
    },
    price: price,
    period: {
      month: 'miesięcznie',
      year: 'rocznie',
    },
    socialCardLine: (plan: string, price: string, period: string) =>
      `${plan} · ${price} ${period}`,
    verifiedOn: (date: string) => `Ceny sprawdzone ${dayText(date)}.`,
    verifiedBetween: (oldest: string, newest: string) =>
      `Ceny sprawdzone między ${dayText(oldest)} a ${dayText(newest)}.`,
    methodologyLink: 'Jak zbieramy i sprawdzamy te ceny',
    notAffiliated: (service: string) =>
      `Valstara jest niezależnym sprzedawcą. Nie jest powiązana z marką ${service} ani przez nią rekomendowana, a nazwy serwisów należą do ich właścicieli.`,
    history: {
      heading: 'Historia cen',
      raised: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Podwyżka z ${oldPrice} do ${newPrice} w ${monthIn(detectedOn)}.`,
      lowered: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Obniżka z ${oldPrice} do ${newPrice} w ${monthIn(detectedOn)}.`,
    },
    comparison: {
      heading: 'Na tle naszych innych krajów',
      rank: (
        market: string,
        rank: number,
        tied: boolean,
        markets: number,
        plan: string,
      ) =>
        `${sentenceStart(market)} to${tied ? ' ex aequo' : ''} ${rank === 1 ? 'najdroższy' : `${ordinal(rank)} najdroższy`} z naszych ${markets} krajów dla planu ${plan}.`,
      tableCaption: (markets: number, plan: string) =>
        `${plan}: najdroższy i najtańszy z naszych ${markets} krajów`,
      columns: {
        position: 'Miejsce',
        market: 'Kraj',
        price: 'Oficjalna cena',
      },
      mostExpensive: 'Najdroższy',
      cheapest: 'Najtańszy',
    },
    related: {
      heading: (market: string) => `Podobne serwisy ${inMarket(market)}`,
    },
    faq: {
      heading: 'Pytania o te ceny',
      priceQuestion: (service: string, market: string) =>
        `Ile kosztuje ${service} ${inMarket(market)}?`,
      priceAnswer: (plan: string, amount: string, period: string) =>
        `${plan} kosztuje ${amount} ${period}.`,
      comparisonQuestion: (service: string, market: string) =>
        `Jak cena ${service} ${inMarket(market)} wypada na tle innych krajów?`,
      historyQuestion: (service: string, market: string) =>
        `Czy cena ${service} ${inMarket(market)} się zmieniła?`,
      historyAnswer: {
        raised: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `Cena planu ${plan} wzrosła w ${monthIn(detectedOn)} z ${oldPrice} do ${newPrice}.`,
        lowered: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `Cena planu ${plan} spadła w ${monthIn(detectedOn)} z ${oldPrice} do ${newPrice}.`,
      },
    },
    valstara: {
      heading: 'Cena Valstara',
      tableCaption: (service: string, market: string) =>
        `${service}: oficjalne ceny i ceny Valstara ${inMarket(market)}`,
      columns: {
        plan: 'Plan',
        term: 'Okres',
        list: 'Oficjalna cena',
        valstara: 'Cena Valstara',
        below: 'Poniżej oficjalnej ceny',
      },
      term: termText,
      below: (percent: string) =>
        `${decimal(percent)}% poniżej oficjalnej ceny`,
      basis: (plan: string, months: number, monthly: string) =>
        `Dla planu ${plan} na ${termText(months)} podana oficjalna cena to miesięczna oficjalna cena, ${monthly}, pomnożona przez ${months}.`,
    },
    cta: {
      heading: 'Dołącz do listy oczekujących Valstara',
      body: 'Dołącz do listy oczekujących, aby wcześniej dostać się do sklepu Valstara, bezpośredniego sprzedawcy dóbr cyfrowych z Potrójną gwarancją.',
    },
    signupPaused: {
      heading: 'Zapisy są wstrzymane',
      body: 'Teraz nie przyjmujemy nowych zapisów. Wróć za jakiś czas, lista oczekujących wkrótce znów się otworzy.',
    },
  },
  unavailable: {
    heading: (service: string, market: string) =>
      `${service}: cena ${inMarket(market)}`,
    title: (service: string, market: string) =>
      `${service}: cena ${inMarket(market)} chwilowo niedostępna — Valstara`,
    description: (service: string, market: string) =>
      `Cena ${service} ${inMarket(market)} jest chwilowo niedostępna na stronie Valstara.`,
    note: 'Ta cena jest chwilowo niedostępna. Pokazujemy cenę tylko wtedy, gdy mamy ją sprawdzoną, więc na tej stronie na razie jej nie ma.',
  },
  hubs: {
    pricesCrumb: 'Ceny',
    notAffiliated:
      'Valstara jest niezależnym sprzedawcą. Nie jest powiązana z wymienionymi markami ani przez nie rekomendowana, a nazwy serwisów należą do ich właścicieli.',
    columns: {
      market: 'Kraj',
      plan: 'Plan',
      price: 'Oficjalna cena',
      verified: 'Ostatnio sprawdzona',
    },
    categories: {
      ai: 'Narzędzia AI',
      streaming: 'Streaming',
      music: 'Muzyka',
      productivity: 'Produktywność',
      learning: 'Nauka',
      fitness: 'Fitness',
    },
    index: {
      heading: 'Ceny subskrypcji według serwisów i krajów',
      title: 'Ceny subskrypcji według serwisów i krajów — Valstara',
      cardTitle: 'Ceny subskrypcji według serwisów i krajów',
      description:
        'Oficjalne ceny subskrypcji, które śledzi Valstara, według serwisów i krajów, w lokalnej walucie.',
      intro:
        'Każda cena to oficjalna cena w lokalnej walucie danego kraju, z datą, kiedy ostatnio ją sprawdziliśmy.',
      servicesHeading: 'Ceny według serwisów',
      marketsHeading: 'Ceny według krajów',
      empty:
        'Nie opublikowaliśmy jeszcze żadnych cen. Publikujemy cenę dopiero wtedy, gdy ją sprawdzimy.',
    },
    service: {
      heading: (service: string, newest: string) =>
        `${service}: ceny według krajów (${monthText(newest)})`,
      title: (service: string, newest: string) =>
        `${service}: ceny według krajów (${monthText(newest)}) — Valstara`,
      cardTitle: (service: string, newest: string) =>
        `${service}: ceny według krajów (${monthText(newest)})`,
      description: (service: string, newest: string) =>
        `Ile kosztuje ${service} w każdym z naszych krajów? Cennik z oficjalnymi cenami w lokalnej walucie, sprawdzonymi ${dayText(newest)}.`,
      name: (service: string) => `${service}: ceny według krajów`,
      tableCaption: (plan: string) => `${plan}: oficjalne ceny według krajów`,
      orderNote: hubOrderNote,
    },
    market: {
      heading: (market: string, newest: string) =>
        `Ceny subskrypcji ${inMarket(market)} (${monthText(newest)})`,
      title: (market: string, newest: string) =>
        `Ceny subskrypcji ${inMarket(market)} (${monthText(newest)}) — Valstara`,
      cardTitle: (market: string, newest: string) =>
        `Ceny subskrypcji ${inMarket(market)} (${monthText(newest)})`,
      description: (market: string, newest: string) =>
        `Oficjalne ceny subskrypcji, które śledzimy ${inMarket(market)}, w lokalnej walucie, sprawdzone ${dayText(newest)}.`,
      name: (market: string) => `Ceny subskrypcji ${inMarket(market)}`,
      tableCaption: (category: string, market: string) =>
        `${category}: oficjalne ceny ${inMarket(market)}`,
    },
    pageLinksHeading: 'Więcej cen',
  },
  priceIndex: {
    crumb: 'Indeks cen',
    dataset: {
      name: 'Indeks cen subskrypcji Valstara',
      description:
        'Oficjalne ceny subskrypcji, które śledzi Valstara, w każdym kraju, w którym sprzedaje, w lokalnej walucie. Zbieramy je raz w miesiącu z publicznych cenników, a w razie potrzeby sprawdzamy ręcznie na stronach z cenami samych marek.',
    },
    reportsHeading: 'Raporty miesięczne',
    noReports: 'Nie opublikowaliśmy jeszcze żadnego raportu miesięcznego.',
    reportLink: (month: string) => sentenceStart(monthText(`${month}-01`)),
    pricesLink: 'Zobacz ceny według serwisów i krajów',
  },
  monthly: {
    name: (month: string) => `Raport indeksu cen: ${monthText(`${month}-01`)}`,
    title: (month: string) =>
      `Raport indeksu cen: ${monthText(`${month}-01`)} — Valstara`,
    cardTitle: (month: string) =>
      `Raport indeksu cen: ${monthText(`${month}-01`)}`,
    description: (month: string) =>
      `Zmiany oficjalnych cen w naszym indeksie w ${monthIn(`${month}-01`)} oraz nasze najdroższe i najtańsze kraje, w lokalnej walucie.`,
    intro: (markets: number, builtOn: string) =>
      `Oficjalne ceny w ${markets === 1 ? `naszym ${markets} kraju` : `naszych ${markets} krajach`}, według indeksu cen zaktualizowanego ${dayText(builtOn)}. Każda cena jest w walucie swojego kraju.`,
    changesHeading: 'Zmiany cen',
    changesCaption: (month: string) =>
      `Zmiany oficjalnych cen w ${monthIn(`${month}-01`)}, od największej`,
    columns: {
      plan: 'Plan',
      market: 'Kraj',
      was: 'Było',
      now: 'Jest',
      change: 'Zmiana',
    },
    noChanges: (month: string) =>
      `W ${monthIn(`${month}-01`)} nie zmieniła się żadna oficjalna cena, którą śledzimy.`,
    percent: (signed: string) =>
      signed.startsWith('-') ? `${decimal(signed)}%` : `+${decimal(signed)}%`,
    directionHeading: 'Podwyżki i obniżki',
    rose: (count: number, of: number) =>
      `: podwyżka w ${count} z ${of} ${of === 1 ? 'kraju' : 'krajów'}.`,
    fell: (count: number, of: number) =>
      `: obniżka w ${count} z ${of} ${of === 1 ? 'kraju' : 'krajów'}.`,
    noDirection: 'W tym miesiącu żaden plan nie podrożał ani nie potaniał.',
    extremesHeading: 'Najdroższe i najtańsze kraje',
    extremesBasis:
      'Kraje porównujemy według ceny przeliczonej na wspólną podstawę, a każdą cenę pokazujemy w walucie jej kraju.',
    extremes: {
      most: '. Najdrożej: ',
      least: '. Najtaniej: ',
      price: (price: string) => ` (${price})`,
      end: '.',
    },
    noExtremes:
      'Żaden plan nie ma opublikowanej ceny w co najmniej dwóch krajach, które można porównać.',
    unranked: (plans: number) =>
      `Jeszcze ${plans} ${plural(plans, 'plan ma', 'plany mają', 'planów ma')} opublikowaną cenę w mniej niż dwóch porównywalnych krajach, więc ${plans === 1 ? 'nie jest uwzględniony' : 'nie są uwzględnione'} w rankingu.`,
  },
  paused: {
    meta: {
      title: 'Ceny są chwilowo niedostępne — Valstara',
      description: 'Strony z cenami Valstara są chwilowo niedostępne.',
    },
    heading: 'Ceny są chwilowo niedostępne',
    body: 'Nasze strony z cenami są na chwilę wyłączone. Wróć trochę później.',
    home: 'Przejdź do strony głównej',
  },
} as const;
