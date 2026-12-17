// Polish copy from docs/translations/pl/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

interface DiscountRange {
  readonly minimum: number;
  readonly maximum: number;
}

const percentRange = ({ minimum, maximum }: DiscountRange) =>
  `${minimum}–\u2060${maximum}%`;

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)
    ? few
    : many;
}

export const landingCopy = {
  meta: {
    title: 'Dołącz do listy oczekujących Valstara',
    description:
      'Dołącz do listy oczekujących Valstara, sklepu, który sam sprzedaje dobra cyfrowe i daje na nie Potrójną gwarancję.',
  },
  hero: {
    heading: (discount: DiscountRange) =>
      `${discount.minimum}–${discount.maximum}% zniżki na subskrypcje i narzędzia AI`,
    headingWithoutOffers: 'Subskrypcje i narzędzia AI w niższych cenach',
    leadProviders: ['ChatGPT', 'Netflix', 'Spotify'],
    lead: (providers: readonly string[], more: number) =>
      `${providers.join(', ')} i ${more}+ innych produktów poniżej oficjalnej ceny. Nasza Potrójna gwarancja obejmuje je\u00a0wszystkie. Rozwiążemy problem, wymienimy produkt albo zwrócimy ci pieniądze.`,
    note: 'Zapis jest bezpłatny. Nie potrzebujesz karty płatniczej.',
    earlyAccess: (members: string, referrals: number) =>
      `Wcześniejszy dostęp dla pierwszych ${members} zapisanych osób albo dla każdego, kto namówi do zapisu ${referrals} ${plural(referrals, 'osobę', 'osoby', 'osób')}.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Wcześniejszy dostęp dla pierwszych ${members} zapisanych osób.`,
    cards: {
      name: (service: string, plan: string) => `${service} ${plan}`,
      terms: (shortest: number, longest: number) =>
        shortest === longest
          ? `${longest} ${plural(longest, 'miesiąc', 'miesiące', 'miesięcy')}`
          : `${shortest}–${longest} miesięcy`,
      discount: (percent: number) => `${percent}% zniżki`,
      more: (count: number, discount: DiscountRange) =>
        `Ponad ${count} marek w cenach o ${percentRange(discount)} niższych od oficjalnych`,
      moreWithoutOffers: (count: number) => `Ponad ${count} marek`,
      guarantee: 'Nasza Potrójna gwarancja obejmuje każde zamówienie.',
    },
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
  catalogue: {
    heading: 'Co kupisz, gdy ruszymy.',
    body: 'Narzędzia AI, streaming, aplikacje do projektowania i bezpieczeństwo, wszystko u jednego sprzedawcy.',
  },
  seller: {
    heading: 'Kupujesz bezpośrednio od nas',
    supportingLine:
      'Platformy sprzedażowe łączą cię ze sprzedawcami, których nie znasz. Tutaj sprzedawcą jest Valstara. Płacisz nam, my dostarczamy zamówienie, a jeśli coś pójdzie nie tak, rozwiązujemy problem.',
  },
  how: {
    heading: 'Dołącz w dwóch krokach.',
    headingLine: 'Potem udostępnij swój link i zdobywaj nagrody.',
    headingLineWithoutReferrals: 'Potem wypatruj naszego e-maila.',
    steps: [
      'Wpisz adres e-mail',
      'Potwierdź adres e-mail',
      'Udostępnij swój link',
    ],
    joinLine:
      'Zapis jest bezpłatny. Nie potrzebujesz karty płatniczej ani hasła.',
    confirmLine:
      'Kliknij link w naszym e-mailu, aby potwierdzić swoje miejsce.',
    shareLine: (target: number, members: string) =>
      `Nie ma cię wśród pierwszych ${members}? Poleć ${target} ${plural(target, 'osobę, która potwierdzi adres', 'osoby, które potwierdzą adres', 'osób, które potwierdzą adres')}, a ty też dostaniesz wcześniejszy dostęp.`,
    inboxHeading: 'Sprawdzaj skrzynkę',
    inboxLine: 'Napiszemy do ciebie, gdy ruszy wcześniejszy dostęp.',
    illustration: {
      join: 'Dołącz',
      confirmSubject: 'Potwierdź swoje miejsce',
      confirmSender: 'Lista oczekujących Valstara',
      confirm: 'Potwierdź',
      progress: (count: number, target: number) =>
        `Potwierdzone polecenia: ${count} z ${target}`,
      earlyAccessSubject: 'Wcześniejszy dostęp jest otwarty',
    },
  },
  rewards: {
    heading: 'Nagrody dla osób zapisanych.',
    supporting: {
      referrals: (discount: DiscountRange) =>
        `Każdy kupuje o ${percentRange(discount)} taniej niż po oficjalnych cenach. Polecaj znajomych, a zyskasz jeszcze więcej.`,
      referralsWithoutOffers:
        'Polecaj znajomych, aby dostać wcześniejszy dostęp i dodatkowe zniżki.',
      giveaway: 'Wcześniejszy dostęp i losowanie nagród.',
      access: 'Wcześniejszy dostęp.',
    },
    accessHeading: 'Zdobądź wcześniejszy dostęp',
    accessLine:
      'Zamówienie przed oficjalnym startem możesz złożyć na dwa sposoby. Wystarczy jeden.',
    accessLineAlone: 'Zamawiaj przed oficjalnym startem.',
    firstMembers: (members: string) =>
      `Znajdź się wśród pierwszych ${members} zapisanych osób`,
    firstMembersLine: 'Dołącz i potwierdź adres e-mail.',
    or: 'albo',
    referralAccess: (count: number) =>
      `Poleć ${count} ${plural(count, 'osobę', 'osoby', 'osób')}`,
    referralAccessLine:
      'Polecone osoby dołączają przez twój link i potwierdzają swój adres e-mail.',
    couponHeading: (maximum: number) => `Do ${maximum}% dodatkowej zniżki`,
    couponLine:
      'Polecaj znajomych i zdobywaj kupony, które działają na nasze i tak już obniżone ceny.',
    couponEquation: {
      price: 'Nasza obniżona cena',
      coupon: (maximum: number) => `Kupon, do ${maximum}% zniżki`,
      total: 'Płacisz jeszcze mniej',
    },
    couponScale: 'Potwierdzone polecenia',
    couponStep: (count: number, percent: string) =>
      `${percent} po ${count} potwierdzonych poleceniach`,
    couponAt: (count: number) => `Poleceń: ${count}`,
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
  trust: {
    heading: 'Potrójna gwarancja.',
    name: 'Potrójna gwarancja',
    intro: 'Trzy obietnice przy każdym zamówieniu.',
    promises: [
      {
        numeral: 'I',
        title: 'Dostawa w ciągu 24 godzin.',
        line: 'Każde zamówienie przygotowujemy ręcznie, od poniedziałku do piątku, i dostarczamy je w ciągu 24 godzin od zakupu.',
      },
      {
        numeral: 'II',
        title: 'Twoja płatność i dane pod ochroną.',
        line: 'Szyfrowanie 256-bitowe na każdym etapie. Obsługa płatności zgodna ze standardem PCI. Nigdy nie sprzedajemy twoich danych.',
      },
      {
        numeral: 'III',
        title: 'Rozwiązanie problemu, wymiana albo zwrot pieniędzy.',
        line: 'Jeśli w dowolnym momencie okresu subskrypcji coś pójdzie nie tak, rozwiążemy problem. Jeśli nie zdołamy go rozwiązać, wymienimy produkt. Jeśli nie zdołamy go wymienić, zwrócimy ci pieniądze. W tej kolejności, bez dyskusji.',
      },
    ],
    interfaces: [
      [
        'Zamówienie opłacone',
        'Przygotowane ręcznie',
        'Dostarczone w ciągu 24 godzin',
      ],
      [
        'Szyfrowanie 256-bitowe',
        'Płatności zgodne z PCI',
        'Nigdy nie sprzedajemy twoich danych',
      ],
      ['Rozwiązanie problemu', 'Wymiana', 'Zwrot pieniędzy'],
    ],
    prefix: (numeral: string) => `${numeral}. `,
    link: 'Przeczytaj pełną gwarancję',
  },
  faq: {
    heading: 'Pytania przed zapisem',
    line: 'Nie znajdujesz odpowiedzi? Napisz do nas. Czytamy każdą wiadomość.',
    emailAction: 'Napisz do obsługi klienta',
    photoAlt:
      'Osoba, która odpowiada na wiadomości do obsługi klienta Valstara',
    card: {
      title: 'Obsługa klienta Valstara',
      responseTime:
        'Staramy się odpowiadać w ciągu 24–48 godzin; do 7 dni, jeśli sprawa wymaga sprawdzenia.',
    },
    links: [
      {
        href: '/legit',
        label: 'Czy Valstara jest wiarygodna? Zobacz dowody',
      },
      {
        href: '/about',
        label: 'Kim jesteśmy',
      },
    ],
    questions: {
      price: 'Jak możecie sprzedawać poniżej oficjalnej ceny?',
      company: 'Czy Valstara to prawdziwa firma?',
      launch: 'Kiedy rusza sklep Valstara?',
      earlyAccess: 'Kto dostanie wcześniejszy dostęp?',
      coupons: 'Jak działają kupony?',
      giveaway: 'Jak działa losowanie nagród?',
      cost: 'Ile kosztuje zapis?',
      email: 'Co robicie z moim adresem e-mail?',
      delivery: 'Jak szybko dostarczacie zamówienia po starcie?',
      leave: 'Czy mogę zrezygnować z listy oczekujących?',
    },
    answers: {
      price:
        'Kupujemy od zweryfikowanych dostawców albo pozyskujemy produkty bezpośrednio. Nie zawsze będziemy mieć najniższą cenę w internecie, ale nasza Potrójna gwarancja obejmuje każde zamówienie: rozwiążemy problem, wymienimy produkt albo zwrócimy ci pieniądze.',
      company: (legalLine: string) =>
        `Tak. ${legalLine} Dane rejestrowe spółki i opis, jak samodzielnie nas sprawdzić, znajdziesz na valstara.com/legit.`,
      launch: (dates: { earlyAccess: string; publicLaunch: string }) =>
        `Wcześniejszy dostęp ruszy ${dates.earlyAccess}. Oficjalny start nastąpi ${dates.publicLaunch}. Dołącz do listy oczekujących, a napiszemy do ciebie, gdy otworzymy sklep.`,
      earlyAccess: (members: number) =>
        `Pierwszych ${members.toLocaleString('pl-PL')} osób, które dołączą i potwierdzą adres e-mail.`,
      earlyAccessReferrals: (threshold: number) =>
        `Wcześniejszy dostęp dostaniesz też po ${threshold} potwierdzonych poleceniach. Wystarczy jeden z tych dwóch sposobów.`,
      couponsFirst: (threshold: number, percent: number) =>
        `Po ${threshold} potwierdzonych poleceniach dostajesz Kupon 1: ${percent}% dodatkowej zniżki.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Nagród do wygrania: ${prizeCount}. Każda to pakiet dóbr cyfrowych o wartości około ${valueEur.toLocaleString('pl-PL')}\u00a0€. Zakup nie jest wymagany, trzeba mieć ukończone 18 lat, jedna nagroda na osobę. Zobacz regulamin losowania.`,
      cost: 'Nic. Zapis na listę oczekujących jest bezpłatny i nie potrzebujesz karty płatniczej.',
      email:
        'Przechowujemy go, aby obsługiwać twoje miejsce na liście oczekujących i wysyłać ci link potwierdzający oraz informacje o starcie. Nasi dostawcy usług e-mail przetwarzają go, aby dostarczać te wiadomości. Nasza polityka prywatności wyjaśnia, jak go wykorzystujemy i przechowujemy.',
      delivery: (promise: string) =>
        `${promise} To pierwsza obietnica, którą daje Potrójna gwarancja.`,
      leave:
        'Tak. W każdym naszym e-mailu jest link, którym wypiszesz się jednym kliknięciem.',
    },
  },
  final: {
    heading: (discount: DiscountRange) =>
      `Zyskaj ${percentRange(discount)} zniżki od oficjalnych cen, gdy ruszymy`,
    headingWithoutOffers: 'Dołącz do listy oczekujących Valstara',
    launch: (publicLaunch: string) =>
      `Otwieramy się dla wszystkich ${publicLaunch}. Dołącz, a napiszemy do ciebie.`,
  },
} as const;
