// Spanish copy from docs/translations/es/copy/prices.md.

const monthNames = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

/** `YYYY-MM-DD` as "14 de noviembre de 2026"; the first of the month is "1". */
function dayText(date: string): string {
  const [year, month, day] = date.split('-');
  return `${Number(day)} de ${monthNames[Number(month) - 1]} de ${year}`;
}

/** `YYYY-MM-DD` as "noviembre de 2026". */
function monthText(date: string): string {
  const [year, month] = date.split('-');
  return `${monthNames[Number(month) - 1]} de ${year}`;
}

/** A date with its article: "el 14 de noviembre de 2026". */
function onDay(date: string): string {
  return `el ${dayText(date)}`;
}

/** 1 → "1.º", 3 → "3.º". */
function ordinal(value: number): string {
  return `${value}.º`;
}

function sentenceStart(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

export const spanishMarkets: Readonly<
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
      'Reino Unido',
      'El Reino Unido',
      'en el Reino Unido',
      false,
    ],
    [['Germany'], 'Alemania', 'Alemania', 'en Alemania', false],
    [['Spain'], 'España', 'España', 'en España', false],
    [['France'], 'Francia', 'Francia', 'en Francia', false],
    [['Italy'], 'Italia', 'Italia', 'en Italia', false],
    [['Poland'], 'Polonia', 'Polonia', 'en Polonia', false],
    [['Romania'], 'Rumanía', 'Rumanía', 'en Rumanía', false],
    [['Sweden'], 'Suecia', 'Suecia', 'en Suecia', false],
    [['Norway'], 'Noruega', 'Noruega', 'en Noruega', false],
    [['Denmark'], 'Dinamarca', 'Dinamarca', 'en Dinamarca', false],
    [['Finland'], 'Finlandia', 'Finlandia', 'en Finlandia', false],
    [['Switzerland'], 'Suiza', 'Suiza', 'en Suiza', false],
    [
      ['the Netherlands', 'Netherlands'],
      'Países Bajos',
      'Los Países Bajos',
      'en los Países Bajos',
      true,
    ],
    [['Croatia'], 'Croacia', 'Croacia', 'en Croacia', false],
    [['Ireland'], 'Irlanda', 'Irlanda', 'en Irlanda', false],
    [['Austria'], 'Austria', 'Austria', 'en Austria', false],
    [['Portugal'], 'Portugal', 'Portugal', 'en Portugal', false],
    [['Canada'], 'Canadá', 'Canadá', 'en Canadá', false],
    [
      ['the United States', 'United States'],
      'Estados Unidos',
      'Estados Unidos',
      'en Estados Unidos',
      false,
    ],
    [['Australia'], 'Australia', 'Australia', 'en Australia', false],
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
  // Configured names reach the templates already in Spanish (E11.10-06a). A
  // market's English ledger name keeps its spelling (D-155 Q2).
  const entry = spanishMarkets[market];
  return entry?.name === market ? entry.in : `en ${market}`;
}

function marketSubject(market: string): { text: string; plural: boolean } {
  const entry = spanishMarkets[market];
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
  return months === 1 ? '1 mes' : `${months} meses`;
}

function hubOrderNote(ranked: number, unranked: number): string {
  if (ranked === 0) {
    return 'Los países aparecen por orden alfabético, porque aún no podemos compararlos.';
  }
  return unranked === 0
    ? 'Los países van del más caro al más barato.'
    : 'Los países van del más caro al más barato. Después aparecen, por orden alfabético, los que aún no podemos comparar.';
}

export const pricesCopy = {
  dayText,
  monthText,
  ordinal,
  planLabel,
  marketName: (englishName: string) =>
    Object.hasOwn(spanishMarkets, englishName)
      ? spanishMarkets[englishName]!.name
      : englishName,
  breadcrumbLabel: 'Ruta de navegación',
  home: 'Valstara',
  page: {
    heading: (service: string, market: string, newest: string) =>
      `${service}: precio ${inMarket(market)} (${monthText(newest)})`,
    title: (service: string, market: string, newest: string) =>
      `${service}: precio ${inMarket(market)} (${monthText(newest)}) — Valstara`,
    cardTitle: (service: string, market: string, newest: string) =>
      `${service}: precio ${inMarket(market)} (${monthText(newest)})`,
    description: (service: string, market: string, newest: string) =>
      `¿Cuánto cuesta ${service} ${inMarket(market)}? Precios oficiales en moneda local, comprobados ${onDay(newest)}.`,
    name: (service: string, market: string) =>
      `${service}: precio ${inMarket(market)}`,
    tableCaption: (service: string, market: string) =>
      `${service}: planes y precios oficiales ${inMarket(market)}`,
    columns: {
      plan: 'Plan',
      price: 'Precio oficial',
      verified: 'Última comprobación',
    },
    price,
    period: {
      month: 'al mes',
      year: 'al año',
    },
    socialCardLine: (plan: string, price: string, period: string) =>
      `${plan} · ${price} ${period}`,
    verifiedOn: (date: string) => `Precios comprobados ${onDay(date)}.`,
    verifiedBetween: (oldest: string, newest: string) =>
      `Precios comprobados entre ${onDay(oldest)} y ${onDay(newest)}.`,
    methodologyLink: 'Cómo recogemos y comprobamos estos precios',
    notAffiliated: (service: string) =>
      `Valstara es un vendedor independiente. No está afiliada a ${service} ni cuenta con su respaldo, y los nombres de los servicios pertenecen a sus propietarios.`,
    history: {
      heading: 'Historial de precios',
      raised: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Subida en ${monthText(detectedOn)}: de ${oldPrice} a ${newPrice}.`,
      lowered: (oldPrice: string, newPrice: string, detectedOn: string) =>
        `Bajada en ${monthText(detectedOn)}: de ${oldPrice} a ${newPrice}.`,
    },
    comparison: {
      heading: 'Comparación con nuestros otros países',
      rank: (
        market: string,
        rank: number,
        tied: boolean,
        markets: number,
        plan: string,
      ) => {
        const { text, plural } = marketSubject(market);
        const place =
          rank === 1 ? 'país más caro' : `${ordinal(rank)} país más caro`;
        return tied
          ? `${text} ${plural ? 'comparten' : 'comparte'} el puesto de ${place} de nuestros ${markets} países para ${plan}.`
          : `${text} ${plural ? 'son' : 'es'} el ${place} de nuestros ${markets} países para ${plan}.`;
      },
      tableCaption: (markets: number, plan: string) =>
        `${plan}: el país más caro y el más barato de nuestros ${markets} países`,
      columns: {
        position: 'Posición',
        market: 'País',
        price: 'Precio oficial',
      },
      mostExpensive: 'El más caro',
      cheapest: 'El más barato',
    },
    related: {
      heading: (market: string) => `Servicios relacionados ${inMarket(market)}`,
    },
    faq: {
      heading: 'Preguntas sobre estos precios',
      priceQuestion: (service: string, market: string) =>
        `¿Cuánto cuesta ${service} ${inMarket(market)}?`,
      priceAnswer: (plan: string, amount: string, period: string) =>
        `${plan} cuesta ${amount} ${period}.`,
      comparisonQuestion: (service: string, market: string) =>
        `¿Cómo es el precio de ${service} ${inMarket(market)} frente a otros países?`,
      historyQuestion: (service: string, market: string) =>
        `¿Ha cambiado el precio de ${service} ${inMarket(market)}?`,
      historyAnswer: {
        raised: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `En ${monthText(detectedOn)}, el precio de ${plan} subió de ${oldPrice} a ${newPrice}.`,
        lowered: (
          plan: string,
          oldPrice: string,
          newPrice: string,
          detectedOn: string,
        ) =>
          `En ${monthText(detectedOn)}, el precio de ${plan} bajó de ${oldPrice} a ${newPrice}.`,
      },
    },
    valstara: {
      heading: 'El precio de Valstara',
      tableCaption: (service: string, market: string) =>
        `${service}: precios oficiales y precios de Valstara ${inMarket(market)}`,
      columns: {
        plan: 'Plan',
        term: 'Duración',
        list: 'Precio oficial',
        valstara: 'Precio de Valstara',
        below: 'Por debajo del precio oficial',
      },
      term: termText,
      below: (percent: string) =>
        `${decimal(percent)}\u00a0% por debajo del precio oficial`,
      basis: (plan: string, months: number, monthly: string) =>
        `Para ${termText(months)} de ${plan}, el precio oficial que mostramos es el precio oficial mensual, ${monthly}, multiplicado por ${months}.`,
    },
    cta: {
      heading: 'Únete a la lista de espera de Valstara',
      body: 'Únete a la lista de espera para entrar antes en Valstara, una tienda que vende bienes digitales directamente y los respalda con la Triple garantía.',
    },
    signupPaused: {
      heading: 'Los registros están en pausa',
      body: 'Ahora mismo no aceptamos registros nuevos. Vuelve dentro de un rato: la lista de espera volverá a abrir pronto.',
    },
  },
  unavailable: {
    heading: (service: string, market: string) =>
      `${service}: precio ${inMarket(market)}`,
    title: (service: string, market: string) =>
      `${service}: precio ${inMarket(market)} no disponible por ahora — Valstara`,
    description: (service: string, market: string) =>
      `El precio de ${service} ${inMarket(market)} no está disponible en Valstara por ahora.`,
    note: 'Este precio no está disponible por ahora. Solo mostramos un precio cuando lo hemos comprobado, y ahora mismo esta página no tiene ninguno.',
  },
  hubs: {
    pricesCrumb: 'Precios',
    notAffiliated:
      'Valstara es un vendedor independiente. No está afiliada a los servicios de esta lista ni cuenta con su respaldo, y los nombres de los servicios pertenecen a sus propietarios.',
    columns: {
      market: 'País',
      plan: 'Plan',
      price: 'Precio oficial',
      verified: 'Última comprobación',
    },
    categories: {
      ai: 'Herramientas de IA',
      streaming: 'Streaming',
      music: 'Música',
      productivity: 'Productividad',
      learning: 'Aprendizaje',
      fitness: 'Fitness',
    },
    index: {
      heading: 'Precios de suscripciones por servicio y país',
      title: 'Precios de suscripciones por servicio y país — Valstara',
      cardTitle: 'Precios de suscripciones por servicio y país',
      description:
        'Precios oficiales de las suscripciones que sigue Valstara, por servicio y por país, en moneda local.',
      intro:
        'Cada precio es el precio oficial en la moneda local de su país, con la fecha de nuestra última comprobación.',
      servicesHeading: 'Precios por servicio',
      marketsHeading: 'Precios por país',
      empty:
        'Aún no hemos publicado ningún precio. Solo publicamos un precio después de comprobarlo.',
    },
    service: {
      heading: (service: string, newest: string) =>
        `${service}: precios por país (${monthText(newest)})`,
      title: (service: string, newest: string) =>
        `${service}: precios por país (${monthText(newest)}) — Valstara`,
      cardTitle: (service: string, newest: string) =>
        `${service}: precios por país (${monthText(newest)})`,
      description: (service: string, newest: string) =>
        `¿Cuánto cuesta ${service} en cada país que seguimos? Precios oficiales en moneda local, comprobados ${onDay(newest)}.`,
      name: (service: string) => `${service}: precios por país`,
      tableCaption: (plan: string) => `${plan}: precios oficiales por país`,
      orderNote: hubOrderNote,
    },
    market: {
      heading: (market: string, newest: string) =>
        `Precios de suscripciones ${inMarket(market)} (${monthText(newest)})`,
      title: (market: string, newest: string) =>
        `Precios de suscripciones ${inMarket(market)} (${monthText(newest)}) — Valstara`,
      cardTitle: (market: string, newest: string) =>
        `Precios de suscripciones ${inMarket(market)} (${monthText(newest)})`,
      description: (market: string, newest: string) =>
        `Precios oficiales de las suscripciones que seguimos ${inMarket(market)}, en moneda local, comprobados ${onDay(newest)}.`,
      name: (market: string) => `Precios de suscripciones ${inMarket(market)}`,
      tableCaption: (category: string, market: string) =>
        `${category}: precios oficiales ${inMarket(market)}`,
    },
    pageLinksHeading: 'Más precios',
  },
  priceIndex: {
    crumb: 'Índice de precios',
    dataset: {
      name: 'Índice de precios de suscripciones de Valstara',
      description:
        'Precios oficiales de las suscripciones que sigue Valstara, en cada país donde vende, en moneda local. Los recogemos una vez al mes de listas de precios públicas y, cuando hace falta, los comprobamos a mano en las páginas de precios de las propias marcas.',
    },
    reportsHeading: 'Informes mensuales',
    noReports: 'Aún no hemos publicado ningún informe mensual.',
    reportLink: (month: string) => sentenceStart(monthText(`${month}-01`)),
    pricesLink: 'Ver precios por servicio y país',
  },
  monthly: {
    name: (month: string) =>
      `Informe del índice de precios: ${monthText(`${month}-01`)}`,
    title: (month: string) =>
      `Informe del índice de precios: ${monthText(`${month}-01`)} — Valstara`,
    cardTitle: (month: string) =>
      `Informe del índice de precios: ${monthText(`${month}-01`)}`,
    description: (month: string) =>
      `Los cambios de precio oficial de nuestro índice en ${monthText(`${month}-01`)}, y nuestros países más caros y menos caros, en moneda local.`,
    intro: (markets: number, builtOn: string) =>
      `Precios oficiales en ${markets === 1 ? `nuestro ${markets} país` : `nuestros ${markets} países`}, según el índice de precios actualizado ${onDay(builtOn)}. Cada precio está en la moneda de su país.`,
    changesHeading: 'Cambios de precio',
    changesCaption: (month: string) =>
      `Cambios de precio oficial en ${monthText(`${month}-01`)}, de mayor a menor`,
    columns: {
      plan: 'Plan',
      market: 'País',
      was: 'Antes',
      now: 'Ahora',
      change: 'Cambio',
    },
    noChanges: (month: string) =>
      `Ningún precio oficial que seguimos cambió en ${monthText(`${month}-01`)}.`,
    percent: (signed: string) =>
      signed.startsWith('-')
        ? `${decimal(signed)}\u00a0%`
        : `+${decimal(signed)}\u00a0%`,
    directionHeading: 'Subidas y bajadas',
    rose: (count: number, of: number) =>
      ` subió en ${count} de ${of} ${of === 1 ? 'país' : 'países'}.`,
    fell: (count: number, of: number) =>
      ` bajó en ${count} de ${of} ${of === 1 ? 'país' : 'países'}.`,
    noDirection: 'Este mes ningún plan subió ni bajó.',
    extremesHeading: 'Países más caros y menos caros',
    extremesBasis:
      'Ordenamos los países por precio sobre una base común y mostramos cada precio en la moneda de su país.',
    extremes: {
      most: '. Precio más alto: ',
      least: '. Precio más bajo: ',
      price: (price: string) => ` (${price})`,
      end: '.',
    },
    noExtremes:
      'Ningún plan tiene un precio publicado en dos o más países para comparar.',
    unranked: (plans: number) =>
      plans === 1
        ? `Hay ${plans} plan más con un precio publicado en menos de dos países comparables, así que no entra en la clasificación.`
        : `Hay ${plans} planes más con un precio publicado en menos de dos países comparables, así que no entran en la clasificación.`,
  },
  paused: {
    meta: {
      title: 'Precios no disponibles por ahora — Valstara',
      description:
        'Las páginas de precios de Valstara no están disponibles por ahora.',
    },
    heading: 'Precios no disponibles por ahora',
    body: 'Nuestras páginas de precios están fuera de servicio durante un rato. Vuelve más tarde.',
    home: 'Ir a la página de inicio',
  },
} as const;
