// German copy from docs/translations/de/copy/prices.md.

const monthNames = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const;

function dayText(date: string): string {
  const [year, month, day] = date.split('-');
  return `${Number(day)}. ${monthNames[Number(month) - 1]} ${year}`;
}

function monthText(date: string): string {
  const [year, month] = date.split('-');
  return `${monthNames[Number(month) - 1]} ${year}`;
}

function ordinal(value: number): string {
  return `${value}.`;
}

export const germanMarkets: Readonly<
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
      'Vereinigtes Königreich',
      'Das Vereinigte Königreich',
      'im Vereinigten Königreich',
      false,
    ],
    [['Germany'], 'Deutschland', 'Deutschland', 'in Deutschland', false],
    [['Spain'], 'Spanien', 'Spanien', 'in Spanien', false],
    [['France'], 'Frankreich', 'Frankreich', 'in Frankreich', false],
    [['Italy'], 'Italien', 'Italien', 'in Italien', false],
    [['Poland'], 'Polen', 'Polen', 'in Polen', false],
    [['Romania'], 'Rumänien', 'Rumänien', 'in Rumänien', false],
    [['Sweden'], 'Schweden', 'Schweden', 'in Schweden', false],
    [['Norway'], 'Norwegen', 'Norwegen', 'in Norwegen', false],
    [['Denmark'], 'Dänemark', 'Dänemark', 'in Dänemark', false],
    [['Finland'], 'Finnland', 'Finnland', 'in Finnland', false],
    [['Switzerland'], 'Schweiz', 'Die Schweiz', 'in der Schweiz', false],
    [
      ['the Netherlands', 'Netherlands'],
      'Niederlande',
      'Die Niederlande',
      'in den Niederlanden',
      true,
    ],
    [['Croatia'], 'Kroatien', 'Kroatien', 'in Kroatien', false],
    [['Ireland'], 'Irland', 'Irland', 'in Irland', false],
    [['Austria'], 'Österreich', 'Österreich', 'in Österreich', false],
    [['Portugal'], 'Portugal', 'Portugal', 'in Portugal', false],
    [['Canada'], 'Kanada', 'Kanada', 'in Kanada', false],
    [
      ['the United States', 'United States'],
      'USA',
      'Die USA',
      'in den USA',
      true,
    ],
    [['Australia'], 'Australien', 'Australien', 'in Australien', false],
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
  // Configured names have already been localized. An English ledger
  // fallback must keep its spelling on unavailable routes.
  const entry = germanMarkets[market];
  return entry?.name === market ? entry.in : `in ${market}`;
}

function marketSubject(market: string): { text: string; plural: boolean } {
  const entry = germanMarkets[market];
  return entry === undefined
    ? {
        text: `${market.charAt(0).toUpperCase()}${market.slice(1)}`,
        plural: false,
      }
    : { text: entry.subject, plural: entry.plural };
}

function decimal(value: string): string {
  return value.replace('.', ',');
}

function price(amount: string, currency: string): string {
  return `${decimal(amount)} ${currency}`;
}

function planLabel(service: string, plan: string): string {
  return `${service} — ${plan}`;
}

function termText(months: number): string {
  return months === 1 ? '1 Monat' : `${months} Monate`;
}

function hubOrderNote(ranked: number, unranked: number): string {
  if (ranked === 0) {
    return 'Alphabetisch sortiert, weil wir diese Länder noch nicht vergleichen können.';
  }
  return unranked === 0
    ? 'Sortiert vom teuersten Land bis zum günstigsten.'
    : 'Sortiert vom teuersten Land bis zum günstigsten, danach alphabetisch die Länder, die wir noch nicht vergleichen können.';
}

export const pricesCopy = {
  dayText: dayText,
  monthText: monthText,
  ordinal: ordinal,
  planLabel: planLabel,
  marketName: (englishName: string) =>
    Object.hasOwn(germanMarkets, englishName)
      ? germanMarkets[englishName]!.name
      : englishName,
  breadcrumbLabel: 'Brotkrümelnavigation',
  home: 'Valstara',
  page: {
    heading: (service: string, market: string, newest: string) =>
      `${service}: Preise ${inMarket(market)} (${monthText(newest)})`,
    title: (service: string, market: string, newest: string) =>
      `${service}: Preise ${inMarket(market)} (${monthText(newest)}) — Valstara`,
    cardTitle: (service: string, market: string, newest: string) =>
      `${service}: Preise ${inMarket(market)} (${monthText(newest)})`,
    description: (service: string, market: string, newest: string) =>
      `Was ${service} ${inMarket(market)} kostet: Listenpreise in Landeswährung, zuletzt geprüft am ${dayText(newest)}.`,
    name: (service: string, market: string) =>
      `${service}: Preise ${inMarket(market)}`,
    tableCaption: (service: string, market: string) =>
      `${service}: Tarife und Listenpreise ${inMarket(market)}`,
    columns: {
      plan: 'Tarif',
      price: 'Listenpreis',
      verified: 'Zuletzt geprüft',
    },
    price: price,
    period: {
      month: 'pro Monat',
      year: 'pro Jahr',
    },
    socialCardLine: (plan: string, price: string, period: string) =>
      `${plan} · ${price} ${period}`,
    verifiedOn: (date: string) => `Preise geprüft am ${dayText(date)}.`,
    verifiedBetween: (oldest: string, newest: string) =>
      `Preise geprüft zwischen dem ${dayText(oldest)} und dem ${dayText(newest)}.`,
    methodologyLink: 'So erheben und prüfen wir diese Preise',
    notAffiliated: (service: string) =>
      `Valstara ist ein unabhängiger Verkäufer. Valstara ist nicht mit ${service} verbunden und wird nicht von ${service} unterstützt. Die Namen der Dienste gehören ihren Inhabern.`,
    history: {
      heading: 'Preisverlauf',
      raised: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Im ${monthText(detectedOn)} von ${oldPrice} auf ${newPrice} erhöht.`,
      lowered: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Im ${monthText(detectedOn)} von ${oldPrice} auf ${newPrice} gesenkt.`,
    },
    comparison: {
      heading: 'Im Vergleich mit unseren anderen Ländern',
      rank: (
        market: string,
        rank: number,
        tied: boolean,
        markets: number,
        plan: string,
      ) => {
        const { text, plural } = marketSubject(market);
        if (tied)
          return `${text} ${plural ? 'teilen' : 'teilt'} sich für ${plan} Platz ${rank} der teuersten unserer ${markets} Länder.`;
        return rank === 1
          ? `${text} ${plural ? 'sind' : 'ist'} für ${plan} das teuerste unserer ${markets} Länder.`
          : `${text} ${plural ? 'liegen' : 'liegt'} für ${plan} auf Platz ${rank} der teuersten unserer ${markets} Länder.`;
      },
      tableCaption: (markets: number, plan: string) =>
        `${plan}: das teuerste und das günstigste unserer ${markets} Länder`,
      columns: {
        position: 'Position',
        market: 'Land',
        price: 'Listenpreis',
      },
      mostExpensive: 'Am teuersten',
      cheapest: 'Am günstigsten',
    },
    related: {
      heading: (market: string) => `Ähnliche Dienste ${inMarket(market)}`,
    },
    faq: {
      heading: 'Fragen zu diesen Preisen',
      priceQuestion: (service: string, market: string) =>
        `Was kostet ${service} ${inMarket(market)}?`,
      priceAnswer: (plan: string, amount: string, period: string) =>
        `${plan} kostet ${amount} ${period}.`,
      comparisonQuestion: (service: string, market: string) =>
        `Wie liegt der Preis von ${service} ${inMarket(market)} im Vergleich zu anderen Ländern?`,
      historyQuestion: (service: string, market: string) =>
        `Hat sich der Preis von ${service} ${inMarket(market)} geändert?`,
      historyAnswer: {
        raised: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `${plan} stieg im ${monthText(detectedOn)} von ${oldPrice} auf ${newPrice}.`,
        lowered: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `${plan} sank im ${monthText(detectedOn)} von ${oldPrice} auf ${newPrice}.`,
      },
    },
    valstara: {
      heading: 'Der Valstara-Preis',
      tableCaption: (service: string, market: string) =>
        `${service}: Listenpreise und Valstara-Preise ${inMarket(market)}`,
      columns: {
        plan: 'Tarif',
        term: 'Laufzeit',
        list: 'Listenpreis',
        valstara: 'Valstara-Preis',
        below: 'Unter dem Listenpreis',
      },
      term: termText,
      below: (percent: string) =>
        `${decimal(percent)}\u00a0% unter dem Listenpreis`,
      basis: (plan: string, months: number, monthly: string) =>
        `Für ${termText(months)} ${plan} ist der angezeigte Listenpreis der monatliche Listenpreis von ${monthly} mal ${months}.`,
    },
    cta: {
      heading: 'Auf die Valstara-Warteliste',
      body: 'Trag dich in die Warteliste ein und bekomme früher Zugang zu Valstara, einem Direktverkäufer digitaler Waren mit Dreifach-Garantie.',
    },
    signupPaused: {
      heading: 'Anmeldungen sind pausiert',
      body: 'Wir nehmen gerade keine neuen Anmeldungen an. Schau bald wieder vorbei, die Warteliste öffnet in Kürze wieder.',
    },
  },
  unavailable: {
    heading: (service: string, market: string) =>
      `${service}: Preise ${inMarket(market)}`,
    title: (service: string, market: string) =>
      `${service}: Preise ${inMarket(market)} vorübergehend nicht verfügbar — Valstara`,
    description: (service: string, market: string) =>
      `Die Preise von ${service} ${inMarket(market)} sind auf Valstara vorübergehend nicht verfügbar.`,
    note: 'Dieser Preis ist vorübergehend nicht verfügbar. Wir zeigen einen Preis nur, solange wir einen geprüften haben, und für diese Seite haben wir gerade keinen.',
  },
  hubs: {
    pricesCrumb: 'Preise',
    notAffiliated:
      'Valstara ist ein unabhängiger Verkäufer. Valstara ist mit keinem der aufgeführten Dienste verbunden und wird von keinem unterstützt. Die Namen der Dienste gehören ihren Inhabern.',
    columns: {
      market: 'Land',
      plan: 'Tarif',
      price: 'Listenpreis',
      verified: 'Zuletzt geprüft',
    },
    categories: {
      ai: 'KI-Tools',
      streaming: 'Streaming',
      music: 'Musik',
      productivity: 'Produktivität',
      learning: 'Lernen',
      fitness: 'Fitness',
    },
    index: {
      heading: 'Abo-Preise nach Dienst und Land',
      title: 'Abo-Preise nach Dienst und Land — Valstara',
      cardTitle: 'Abo-Preise nach Dienst und Land',
      description:
        'Listenpreise der Abos, die Valstara verfolgt, nach Dienst und nach Land, in Landeswährung.',
      intro:
        'Jeder Preis ist ein Listenpreis in der Landeswährung seines Landes, mit dem Datum unserer letzten Prüfung.',
      servicesHeading: 'Preise nach Dienst',
      marketsHeading: 'Preise nach Land',
      empty:
        'Noch sind keine Preise veröffentlicht. Wir veröffentlichen einen Preis erst, wenn wir ihn geprüft haben.',
    },
    service: {
      heading: (service: string, newest: string) =>
        `${service}: Preise nach Land (${monthText(newest)})`,
      title: (service: string, newest: string) =>
        `${service}: Preise nach Land (${monthText(newest)}) — Valstara`,
      cardTitle: (service: string, newest: string) =>
        `${service}: Preise nach Land (${monthText(newest)})`,
      description: (service: string, newest: string) =>
        `Was ${service} in jedem unserer Länder kostet: Listenpreise in Landeswährung, zuletzt geprüft am ${dayText(newest)}.`,
      name: (service: string) => `${service}: Preise nach Land`,
      tableCaption: (plan: string) => `${plan}: Listenpreise nach Land`,
      orderNote: hubOrderNote,
    },
    market: {
      heading: (market: string, newest: string) =>
        `Abo-Preise ${inMarket(market)} (${monthText(newest)})`,
      title: (market: string, newest: string) =>
        `Abo-Preise ${inMarket(market)} (${monthText(newest)}) — Valstara`,
      cardTitle: (market: string, newest: string) =>
        `Abo-Preise ${inMarket(market)} (${monthText(newest)})`,
      description: (market: string, newest: string) =>
        `Listenpreise der Abos, die wir ${inMarket(market)} verfolgen, in Landeswährung, zuletzt geprüft am ${dayText(newest)}.`,
      name: (market: string) => `Abo-Preise ${inMarket(market)}`,
      tableCaption: (category: string, market: string) =>
        `${category}: Listenpreise ${inMarket(market)}`,
    },
    pageLinksHeading: 'Weitere Preise',
  },
  priceIndex: {
    crumb: 'Preisindex',
    dataset: {
      name: 'Valstara-Preisindex für Abos',
      description:
        'Offizielle Listenpreise der Abos, die Valstara verfolgt, in jedem Land, das Valstara beliefert, in Landeswährung. Wir erheben sie einmal im Monat aus öffentlichen Preisübersichten und prüfen sie bei Bedarf von Hand mit den Preisseiten der Anbieter.',
    },
    reportsHeading: 'Monatsberichte',
    noReports: 'Noch ist kein Monatsbericht veröffentlicht.',
    reportLink: (month: string) => monthText(`${month}-01`),
    pricesLink: 'Preise nach Dienst und Land ansehen',
  },
  monthly: {
    name: (month: string) => `Preisindex-Bericht: ${monthText(`${month}-01`)}`,
    title: (month: string) =>
      `Preisindex-Bericht: ${monthText(`${month}-01`)} — Valstara`,
    cardTitle: (month: string) =>
      `Preisindex-Bericht: ${monthText(`${month}-01`)}`,
    description: (month: string) =>
      `Die Änderungen der Listenpreise in unserem Preisindex im ${monthText(`${month}-01`)} und die Länder mit den höchsten und niedrigsten Preisen, in Landeswährung.`,
    intro: (markets: number, builtOn: string) =>
      `Listenpreise in ${markets === 1 ? 'unserem 1 Land' : `unseren ${markets} Ländern`}, aus dem Preisindex mit Stand vom ${dayText(builtOn)}. Jeder Preis steht in der Währung seines Landes.`,
    changesHeading: 'Preisänderungen',
    changesCaption: (month: string) =>
      `Änderungen der Listenpreise im ${monthText(`${month}-01`)}, die größten zuerst`,
    columns: {
      plan: 'Tarif',
      market: 'Land',
      was: 'Vorher',
      now: 'Jetzt',
      change: 'Änderung',
    },
    noChanges: (month: string) =>
      `Im ${monthText(`${month}-01`)} hat sich keiner der Listenpreise, die wir verfolgen, geändert.`,
    percent: (signed: string) =>
      signed.startsWith('-')
        ? `${decimal(signed)}\u00a0%`
        : `+${decimal(signed)}\u00a0%`,
    directionHeading: 'Erhöhungen und Senkungen',
    rose: (count: number, of: number) =>
      ` stieg in ${count} von ${of} ${of === 1 ? 'Land' : 'Ländern'}.`,
    fell: (count: number, of: number) =>
      ` sank in ${count} von ${of} ${of === 1 ? 'Land' : 'Ländern'}.`,
    noDirection: 'In diesem Monat ist kein Tarif gestiegen oder gesunken.',
    extremesHeading: 'Länder mit den höchsten und niedrigsten Preisen',
    extremesBasis:
      'Wir ordnen die Länder nach dem Preis auf einer gemeinsamen Grundlage und zeigen jeden Preis in der Währung seines Landes.',
    extremes: {
      most: '. Am teuersten: ',
      least: '. Am günstigsten: ',
      price: (price: string) => ` (${price})`,
      end: '.',
    },
    noExtremes:
      'Kein Tarif hat einen veröffentlichten Preis in zwei oder mehr Ländern, den wir vergleichen könnten.',
    unranked: (plans: number) =>
      plans === 1
        ? '1 weiterer Tarif hat einen veröffentlichten Preis in weniger als zwei vergleichbaren Ländern und wird deshalb nicht eingeordnet.'
        : `${plans} weitere Tarife haben einen veröffentlichten Preis in weniger als zwei vergleichbaren Ländern und werden deshalb nicht eingeordnet.`,
  },
  paused: {
    meta: {
      title: 'Preise vorübergehend nicht verfügbar — Valstara',
      description:
        'Die Preisseiten von Valstara sind vorübergehend nicht verfügbar.',
    },
    heading: 'Preise vorübergehend nicht verfügbar',
    body: 'Unsere Preisseiten sind kurz offline. Schau bitte später wieder vorbei.',
    home: 'Zur Startseite',
  },
} as const;
