// Polish copy from docs/translations/pl/copy/partner-dashboard.md.

import { referralLadderCopy } from './referral-ladder.ts';

export const partnerDashboardCopy = {
  title: 'Panel partnera',
  count: (count: number) => count.toLocaleString('pl-PL'),
  description:
    'Zobacz swoje polecenia, warunki i ustawienia w programie partnerskim Valstara.',
  recoveryLink: 'Wyślij mi nowy link',
  invalid:
    'Ten link do panelu jest niedostępny. Poproś o nowy, podając adres e-mail przypisany do twojego partnerstwa.',
  paused: 'Program partnerski jest wstrzymany.',
  unavailable:
    'Nie możemy teraz otworzyć panelu. Spróbuj ponownie za kilka minut.',
  invalidSettings:
    'Ten formularz ustawień wygasł. Otwórz ponownie link do panelu, aby dostać nowy formularz.',
  limitedSettings:
    'Zbyt wiele prób. Odczekaj kilka minut, a potem otwórz ponownie link do panelu.',
  badName:
    'Aby pokazać swoją nazwę, wpisz nazwę wyświetlaną do 200 znaków. Nie podawaj adresów e-mail ani adresów IP.',
  saved: 'Zapisano ustawienia partnera.',
  sharing: {
    heading: 'Twój link i kod polecający',
    link: 'Link polecający',
    code: 'Kod polecający',
    paused:
      'Twój link partnerski jest wstrzymany i nie przypisuje nowych zapisów, dopóki twoje partnerstwo jest wstrzymane.',
    inactive: 'Twój link partnerski jest teraz niedostępny dla nowych poleceń.',
  },
  stats: {
    heading: 'Twoje polecenia',
    confirmed: 'Potwierdzone',
    pending: 'Czekają na potwierdzenie',
    voided: 'Unieważnione',
    weekly: 'Potwierdzone zapisy w kolejnych tygodniach',
    week: 'Początek tygodnia (UTC)',
    signups: 'Zapisy',
    noWeeks: 'Nie masz jeszcze potwierdzonych zapisów.',
    survey: 'Kategorie z ankiety wśród potwierdzonych poleceń',
    category: 'Kategoria',
    responses: 'Odpowiedzi',
  },
  leaderboard: {
    heading: 'Ranking partnerów',
    rank: 'Miejsce',
    partner: 'Partner',
    confirmed: 'Potwierdzone zapisy',
    genericName: 'Partner',
    asOf: 'Stan na',
    ownRank: 'Twoje miejsce',
    unranked: 'Nie masz miejsca w tym zestawieniu.',
    empty: 'To zestawienie nie zawiera miejsc partnerów.',
    unavailable: 'Ranking jest teraz niedostępny.',
  },
  rewards: {
    heading: 'Twoje nagrody za polecenia',
    welcome: (discount: number) =>
      `Osoby, które teraz polecisz, dostają ${discount}% rabatu na pierwsze zamówienie.`,
  },
  terms: {
    heading: 'Twoje warunki partnerskie',
    commission:
      'Dostajesz 10% wartości zamówień na wszystkie produkty od klientów, których polecasz w czasie kampanii przed startem. Ta stawka obejmuje ich zamówienia od wcześniejszego dostępu do roku po oficjalnym starcie.',
    level:
      'Prowizja jest jednopoziomowa i dotyczy klientów, których polecasz bezpośrednio.',
    lock: 'Twoja stawka pierwszych partnerów jest stała przez ten jeden rok.',
    timing:
      'Prowizja zaczyna się od kwalifikujących się zamówień z wcześniejszego dostępu, od 12 września 2027.',
    date: 'Data podpisania umowy',
    version: 'Wersja umowy',
  },
  settings: {
    heading: 'Ustawienia',
    displayName: 'Nazwa wyświetlana',
    nameDisclosure:
      'Zapisanie nazwy wyświetlanej pozwala innym partnerom widzieć twoje inicjały w rankingu. Pełną nazwę wyświetlaną widzą tylko wtedy, gdy zdecydujesz się ją udostępnić. Aby ukryć jedno i drugie, usuń nazwę i zapisz zmiany.',
    confirmName: 'Używaj tej nazwy przy udostępnianiu w rankingu',
    showOnLeaderboard: 'Pokazuj moją nazwę wyświetlaną w rankingu partnerów',
    nonessentialMail: 'Wysyłaj mi opcjonalne e-maile programu partnerskiego',
    save: 'Zapisz ustawienia',
  },
  recovery: {
    title: 'Poproś o nowy link do panelu partnera',
    description:
      'Poproś o nowy link do swojego prywatnego panelu partnera Valstara.',
    line: 'Wpisz adres e-mail, którego używasz w programie partnerskim.',
    address: 'Adres e-mail',
    submit: 'Wyślij mi nowy link',
    accepted:
      'Jeśli twój adres pasuje do uprawnionego partnerstwa, wyślemy ci e-mailem nowy link do panelu.',
    challenge: 'Nie udało nam się zweryfikować tej prośby. Spróbuj ponownie.',
    invalid: 'Wpisz poprawny adres e-mail.',
    limited: 'Zbyt wiele próśb. Spróbuj ponownie za kilka minut.',
    unavailable:
      'Nie możemy teraz przyjmować próśb o link. Spróbuj ponownie za kilka minut.',
  },
  kit: {
    heading: 'Twój zestaw materiałów',
    line: 'Udostępniaj swój link kodem QR, wydrukowaną ulotką albo gotową wiadomością. Każdy z tych materiałów zawiera twój własny link i kod.',
    qrHeading: 'Kod QR',
    qrLabel: (link: string) => `Kod QR dla ${link}`,
    downloadPng: 'Pobierz kod QR jako PNG',
    downloadSvg: 'Pobierz kod QR jako SVG',
    flyerHeading: 'Ulotka do druku',
    flyerLine:
      'Jednostronicowa ulotka z twoim kodem QR, kodem i ofertą powitalną, na papier A4 lub US Letter.',
    flyerAction: 'Otwórz ulotkę do druku',
    messagesHeading: 'Szablony wiadomości',
    messagesLine:
      'Skopiuj wiadomość i opublikuj ją tam, gdzie polecasz. Twój link i kod są już wpisane.',
    downloadsHeading: 'Pliki i filmy',
    fileKind: {
      image: 'Obraz',
      pdf: 'PDF',
    },
    video: 'Film',
  },
  flyer: {
    title: 'Ulotka partnera',
    description: 'Wydrukuj swoją ulotkę partnera Valstara.',
    heading: 'Dołącz do listy oczekujących Valstara',
    line: 'Valstara sprzedaje dobra cyfrowe bezpośrednio i daje na nie Potrójną gwarancję.',
    scan: 'Zeskanuj kod lub wejdź na',
    code: 'Kod polecający',
    perk: (percent: number) =>
      `Dołącz z tym kodem i potwierdź adres e-mail, aby dostać wcześniejszy dostęp i co najmniej ${percent}% rabatu na pierwsze zamówienie. ${referralLadderCopy.earlyAccessOpens}`,
    printHeading: 'Wydrukuj tę ulotkę',
    printLine:
      'Wydrukuj tę stronę na papierze A4 lub US Letter. Ulotka mieści się na jednej stronie, a reszta tej strony nie trafia na wydruk.',
    back: 'Wróć do panelu',
  },
  welcome: {
    subject: 'Twoje partnerstwo w programie Valstara jest aktywne',
    preheader: 'Twój panel, link, kod i zestaw materiałów.',
    firstLine:
      'Twoje partnerstwo w programie Valstara jest aktywne, a twój link i kod przypisują ci już nowe zapisy.',
    dashboard:
      'Twój prywatny panel pokazuje potwierdzone zapisy, zestaw materiałów i ustawienia. Ten link jest ważny przez 30 dni, a o nowy możesz w każdej chwili poprosić w panelu.',
    checklist: 'Trzy kroki na start:',
    steps: [
      '1. Odbierz kod: znajdziesz go poniżej i w panelu.',
      '2. Udostępnij go raz: opublikuj wiadomość z zestawu materiałów albo wydrukuj ulotkę.',
      '3. Zobacz pierwszy potwierdzony zapis: pojawi się w panelu, gdy polecona osoba potwierdzi swój adres e-mail.',
    ],
    kitFiles: 'W panelu znajdziesz też pliki i filmy do udostępniania.',
    code: (code: string) => `Kod: ${code}`,
    link: (link: string) => `Link: ${link}`,
    action: 'Otwórz panel partnera',
    flyer: 'Otwórz ulotkę do druku',
  },
  mail: {
    subject: 'Twój nowy link do panelu partnera Valstara',
    preheader: 'Otwórz swój prywatny panel partnera.',
    body: 'Ten prywatny link jest ważny przez 30 dni. Zastępuje twój poprzedni link do panelu.',
    action: 'Otwórz panel partnera',
  },
} as const;
