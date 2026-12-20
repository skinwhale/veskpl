// Polish copy from docs/translations/pl/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)
    ? few
    : many;
}

const locativeMonths: Readonly<Record<string, string>> = {
  styczeń: 'styczniu',
  luty: 'lutym',
  marzec: 'marcu',
  kwiecień: 'kwietniu',
  maj: 'maju',
  czerwiec: 'czerwcu',
  lipiec: 'lipcu',
  sierpień: 'sierpniu',
  wrzesień: 'wrześniu',
  październik: 'październiku',
  listopad: 'listopadzie',
  grudzień: 'grudniu',
};

function locativeMonth(month: string): string {
  const [name, year] = month.split(' ');
  if (name === undefined || !Object.hasOwn(locativeMonths, name)) {
    throw new RangeError('Unknown Polish launch month.');
  }
  return `${locativeMonths[name]} ${year}`;
}

export const landingCopy = {
  meta: {
    title: 'Dołącz do listy oczekujących Valstara',
    description:
      'Dołącz do listy oczekujących Valstara, sklepu, który sam sprzedaje dobra cyfrowe.',
  },
  hero: {
    headingWithoutOffers: 'Subskrypcje i narzędzia AI w niższych cenach',
    note: 'Zapis jest bezpłatny. Nie potrzebujesz karty płatniczej.',
  },
  // FOUNDER-INPUT P-010
  countdown: {
    days: 'Dni',
    hours: 'Godziny',
    minutes: 'Minuty',
    seconds: 'Sekundy',
    live: 'Velskins już działa',
    launchingOn: (date: string) => `Start ${date}`,
  },
  form: {
    label: 'Adres e-mail',
    placeholder: 'twoj@example.com',
    submit: 'Dołącz do listy oczekujących',
  },
  paused: {
    heading: 'Zapisy są wstrzymane',
    body: 'Na razie nie przyjmujemy nowych zapisów. Wróć tu za jakiś czas. Lista oczekujących wkrótce znów będzie otwarta.',
  },
  how: {
    heading: 'Dołącz w dwóch krokach.',
    headingLine: 'Potem udostępnij swój link i zdobywaj nagrody.',
    headingLineWithoutReferrals: 'Potem wypatruj naszego e-maila.',
    steps: ['Wpisz adres e-mail', 'Potwierdź adres e-mail'],
    joinLine:
      'Zapis jest bezpłatny. Nie potrzebujesz karty płatniczej ani hasła.',
    confirmLine:
      'Kliknij link w naszym e-mailu, aby potwierdzić swoje miejsce.',
    illustration: {
      join: 'Dołącz',
      confirmSubject: 'Potwierdź swoje miejsce',
      confirmSender: 'Lista oczekujących Valstara',
      confirm: 'Potwierdź',
    },
  },
  rewards: {
    heading: 'Nagrody dla osób zapisanych.',
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      `${rules.prizeCount} ${plural(rules.prizeCount, 'pakiet', 'pakiety', 'pakietów')} o wartości około ${rules.prizeApproxRetailValueEur.toLocaleString('pl-PL')}\u00a0€ każdy`,
    draw: (date: string) => `Losowanie: ${date}`,
    legacyEntries:
      '1 los za potwierdzenie adresu i 1 więcej za każdą poleconą osobę, która potwierdzi swój adres.',
    legacyOwnEntry: '1 los za potwierdzenie adresu.',
    legacyOwnEntryCondition:
      'Osoby zapisane na zasadach 13+ muszą też wyrazić zgodę na udział w losowaniu.',
    legacyFriendEntryCondition:
      'Polecone osoby zapisane na zasadach 13+ muszą wyrazić zgodę na udział w losowaniu najpóźniej przy potwierdzeniu adresu.',
    optInEntry:
      'Potwierdź adres e-mail i zaznacz osobne pole losowania, aby dostać 1 los.',
    friendOptInRequired:
      'Zdobądź 1 los więcej za każdą poleconą osobę, która potwierdzi adres i najpóźniej wtedy zgodzi się na udział w losowaniu.',
    friendOptInOptional:
      'Zdobądź 1 los więcej za każdą poleconą osobę, która potwierdzi adres. Polecona osoba nie musi zgadzać się na udział w losowaniu.',
    freeEntry: 'Zakup nie jest wymagany',
    age: 'Od 18 lat',
    rulesLink: 'Przeczytaj regulamin losowania',
    verifiedOnly:
      'Polecenie liczy się, gdy polecona osoba potwierdzi swój adres e-mail.',
    leaderboardLink: 'Zobacz ranking',
  },
  faq: {
    heading: 'Pytania przed zapisem',
    line: 'Nie znajdujesz odpowiedzi? Napisz do nas. Czytamy każdą wiadomość.',
    emailAction: 'Napisz do obsługi klienta',
    questions: {
      launch: 'Kiedy rusza sklep Valstara?',
      giveaway: 'Jak działa losowanie nagród?',
      cost: 'Ile kosztuje zapis?',
      email: 'Co robicie z moim adresem e-mail?',
      leave: 'Czy mogę zrezygnować z listy oczekujących?',
    },
    answers: {
      launch: (month: string) =>
        `Oficjalny start nastąpi w ${locativeMonth(month)}. Dołącz do listy oczekujących, a napiszemy do ciebie, gdy otworzymy sklep.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Nagród do wygrania: ${prizeCount}. Każda to pakiet dóbr cyfrowych o wartości około ${valueEur.toLocaleString('pl-PL')}\u00a0€. Zakup nie jest wymagany, trzeba mieć ukończone 18 lat, jedna nagroda na osobę. Zobacz regulamin losowania.`,
      cost: 'Nic. Zapis na listę oczekujących jest bezpłatny i nie potrzebujesz karty płatniczej.',
      email:
        'Przechowujemy go, aby obsługiwać twoje miejsce na liście oczekujących i wysyłać ci link potwierdzający oraz informacje o starcie. Nasi dostawcy usług e-mail przetwarzają go, aby dostarczać te wiadomości. Nasza polityka prywatności wyjaśnia, jak go wykorzystujemy i przechowujemy.',
      leave:
        'Tak. W każdym naszym e-mailu jest link, którym wypiszesz się jednym kliknięciem.',
    },
  },
  final: {
    headingWithoutOffers: 'Dołącz do listy oczekujących Valstara',
    launch: (month: string) =>
      `Otwieramy się dla wszystkich w ${locativeMonth(month)}. Dołącz, a napiszemy do ciebie.`,
  },
} as const;
