// Polish copy from docs/translations/pl/copy/partners.md.

import { signupCopy, signupFormCopy } from './signup.ts';

export const partnersCopy = {
  programme: {
    eyebrow: 'Program partnerski',
    cardHeading: 'Zgłoś się jako partner',
    cardBody:
      'Napisz nam, gdzie chcesz polecać sklep Valstara. Założyciel sam rozpatruje każde zgłoszenie.',
    apply: 'Zgłoś się do programu partnerskiego',
  },
  apply: {
    title: 'Zgłoś się do programu partnerskiego',
    description:
      'Zgłoś się, aby promować kampanię przed startem Valstara własnym linkiem i kodem.',
    heading: 'Zgłoś się do programu partnerskiego',
    line: 'Napisz nam, jak chcesz polecać sklep Valstara. Założyciel sam rozpatruje każde zgłoszenie.',
    noJavaScript:
      'Włącz JavaScript, aby przejść weryfikację bezpieczeństwa i wysłać zgłoszenie.',
    summaryLink: 'Przeczytaj o programie partnerskim',
    fields: {
      fullName: 'Imię i nazwisko',
      emailAddress: 'Adres e-mail',
      emailAddressDescription: 'Na ten adres wyślemy link potwierdzający.',
      country: 'Kraj zamieszkania',
      countryPrompt: 'Wybierz kraj',
      countryDescription: 'Używamy go tylko do umowy partnerskiej.',
      partnerType: 'Typ partnera',
      typePrompt: 'Wybierz typ',
      types: {
        standard: 'Standardowy',
        student_ambassador: 'Ambasador studencki',
        creator: 'Twórca treści',
      },
      channels: 'Główne kanały promocji',
      channelOptions: {
        tiktok: 'TikTok',
        youtube: 'YouTube',
        instagram: 'Instagram',
        x: 'X',
        discord: 'Discord',
        telegram_whatsapp: 'Grupy Telegram lub WhatsApp',
        newsletter_blog: 'Newsletter lub blog',
        campus_offline: 'Uczelnia lub poza internetem',
        other: 'Inne',
      },
      handles: 'Nazwy profili lub linki',
      handlesDescription:
        'Co najmniej jedna pozycja. Kilka pozycji oddziel przecinkami lub spacjami.',
      audienceSize: 'Przybliżona liczba odbiorców',
      audiencePrompt: 'Wybierz przedział',
      audienceOptions: {
        under_1k: 'Poniżej 1000',
        '1k_10k': 'Od 1000 do 10\u00a0000',
        '10k_50k': 'Od 10\u00a0000 do 50\u00a0000',
        '50k_150k': 'Od 50\u00a0000 do 150\u00a0000',
        '150k_plus': '150\u00a0000 lub więcej',
      },
      promotionPlan: 'Jak będziesz promować sklep Valstara?',
      promotionPlanDescription: 'Maksymalnie 500 znaków.',
      requestedCode: 'Preferowany kod',
      requestedCodeDescription:
        'Od 4 do 16 liter i cyfr. Założyciel może go zmienić przy akceptacji zgłoszenia.',
      university: 'Uczelnia lub szkoła',
      universityDescription: 'Wymagane dla ambasadorów studenckich.',
      studentEmail: 'Studencki adres e-mail',
      studentEmailDescription: 'Opcjonalnie, dla ambasadorów studenckich.',
      companyName: 'Nazwa firmy',
      companyNameDescription: 'Opcjonalnie, jeśli zgłaszasz się jako firma.',
      age: 'Mam ukończone 18 lat.',
      terms:
        'Akceptuję podsumowanie programu partnerskiego i politykę prywatności.',
      privacyLink: 'Przeczytaj politykę prywatności',
    },
    membership: {
      waitlist:
        'Potwierdzenie zgłoszenia zapisuje cię też na listę oczekujących Valstara.',
      waitlistAndGiveaway:
        'Potwierdzenie zgłoszenia zapisuje cię też na listę oczekujących Valstara i daje ci udział w losowaniu nagród.',
      waitlistThenGiveaway:
        'Potwierdzenie zgłoszenia zapisuje cię też na listę oczekujących Valstara. Nie daje ci udziału w losowaniu nagród, które jest dla osób od 18 lat: po potwierdzeniu możesz dołączyć do losowania na swojej stronie statusu.',
    },
    ageStatement: 'Dla osób od 18 lat.',
    freeEntryDisclosure: signupFormCopy.freeEntryDisclosure,
    giveawayRulesLink: signupFormCopy.giveawayRulesLink,
    giveawayRulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    submit: 'Wyślij zgłoszenie',
    errors: {
      required: 'Uzupełnij to pole.',
      too_long: 'Ten tekst jest dłuższy, niż pozwala formularz.',
      invalid: 'Sprawdź to pole.',
      blocked_domain: signupCopy.blockedDomain,
      format: 'Użyj od 4 do 16 liter i cyfr, bez spacji.',
      blocked: 'Tego kodu nie można użyć.',
      taken: 'Ten kod jest już zajęty.',
    },
    alternatives: 'Te kody są wolne:',
    refused: 'Sprawdź zaznaczone pola i wyślij zgłoszenie jeszcze raz.',
    challengeFailed:
      'Nie udało nam się zweryfikować tej prośby. Spróbuj ponownie.',
    rateLimited:
      'Z tego połączenia wysłano zbyt wiele zgłoszeń. Odczekaj kilka minut i spróbuj ponownie.',
    unavailable:
      'Nie możemy teraz przyjmować zgłoszeń. Spróbuj ponownie za kilka minut.',
    paused:
      'Przyjmowanie zgłoszeń do programu partnerskiego jest wstrzymane. Zajrzyj tu później.',
    pausedHeading: 'Zgłoszenia są wstrzymane',
    accepted: {
      heading: 'Sprawdź skrzynkę e-mail',
      line: 'Jeśli ten adres może się zgłosić, wysłaliśmy na niego link potwierdzający. Twoje zgłoszenie liczy się od chwili, gdy je potwierdzisz.',
    },
    confirm: {
      heading: 'Potwierdź zgłoszenie',
      line: 'Potwierdź, aby przekazać zgłoszenie założycielowi do oceny.',
      button: 'Potwierdź zgłoszenie',
    },
    confirmed: {
      heading: 'Zgłoszenie otrzymane',
      line: 'Dziękujemy. Założyciel sam rozpatruje każde zgłoszenie i odpowiada e-mailem.',
    },
    invalid: {
      heading: 'Ten link jest niedostępny',
      line: 'Zgłoś się ponownie, aby dostać nowy link potwierdzający.',
      apply: 'Zgłoś się ponownie',
    },
  },
  email: {
    confirm: {
      subject: 'Potwierdź zgłoszenie do programu partnerskiego Valstara',
      preheader: 'Potwierdź adres e-mail, aby wysłać zgłoszenie.',
      firstLine:
        'Potwierdź swoje zgłoszenie do programu partnerskiego Valstara.',
      body: 'Kliknij link poniżej, aby potwierdzić adres e-mail. Od tej chwili twoje zgłoszenie się liczy, a potwierdzenie zapisuje cię też na listę oczekujących Valstara. Jeśli zgłoszenie nie pochodzi od ciebie, zignoruj ten e-mail.',
      action: 'Potwierdź zgłoszenie',
    },
    received: {
      subject:
        'Otrzymaliśmy twoje zgłoszenie do programu partnerskiego Valstara',
      preheader: 'Założyciel sam rozpatruje każde zgłoszenie.',
      firstLine: 'Mamy twoje zgłoszenie do programu partnerskiego.',
      body: 'Założyciel sam rozpatruje każde zgłoszenie i odpowiada e-mailem. Na razie nie musisz nic więcej robić.',
      action: 'Przeczytaj o programie partnerskim',
    },
    approved: {
      subject:
        'Przyjęliśmy twoje zgłoszenie do programu partnerskiego Valstara',
      preheader: 'Następny krok to umowa partnerska.',
      firstLine: 'Przyjęliśmy twoje zgłoszenie do programu partnerskiego.',
      body: 'Wkrótce dostaniesz umowę e-mailem z serwisu signfree.io. Twój kod i link zaczną działać, gdy zarejestrujemy twoją podpisaną umowę. Wtedy damy ci znać e-mailem.',
      action: 'Przeczytaj o programie partnerskim',
    },
    rejected: {
      subject: 'Twoje zgłoszenie do programu partnerskiego Valstara',
      preheader: 'Dziękujemy za zgłoszenie do programu partnerskiego.',
      firstLine: 'Dziękujemy za zgłoszenie do programu partnerskiego Valstara.',
      body: 'Tym razem nie możemy zaproponować ci współpracy partnerskiej. Twoje miejsce na liście oczekujących się nie zmienia, a później możesz zgłosić się ponownie.',
    },
    invite: {
      subject: 'Zaproszenie: zgłoś się do programu partnerskiego Valstara',
      preheader:
        'Możesz zgłosić się, aby promować sklep Valstara własnym kodem.',
      firstLine: (threshold: number) =>
        `${threshold} – tyle osób z twojego polecenia potwierdziło miejsce na liście oczekujących Valstara.`,
      body: 'Zapraszamy cię do zgłoszenia się do programu partnerskiego Valstara. Partnerzy promują sklep Valstara własnym linkiem i kodem, a po otwarciu wcześniejszego dostępu mogą zarabiać prowizję. Warunki opisuje strona programu.',
      review:
        'Link do zgłoszenia wpisuje za ciebie adres e-mail. Założyciel sam rozpatruje każde zgłoszenie.',
      action: 'Zgłoś się do programu partnerskiego',
      programme: 'Przeczytaj o programie partnerskim',
    },
    firstSignup: {
      subject: 'Twój pierwszy potwierdzony zapis z polecenia',
      preheader: 'Osoba z twojego polecenia potwierdziła adres e-mail.',
      firstLine: 'Masz pierwszy potwierdzony zapis z polecenia partnerskiego.',
      body: 'Osoba, która zapisała się przez twój link lub kod partnerski, potwierdziła adres e-mail, więc liczy się już w twoich potwierdzonych zapisach.',
      dashboard:
        'Twoje wyniki znajdziesz w prywatnym panelu partnera. Otwiera go link z powitalnego e-maila dla partnerów. Jeśli nie masz już tego linku, możesz poprosić o nowy.',
      action: 'Poproś o nowy link do panelu',
    },
    digest: {
      subject: (period: string) =>
        `Twoje podsumowanie partnerskie Valstara za ${period}`,
      preheader:
        'Twoje potwierdzone zapisy, miejsce w rankingu i wzrost listy oczekujących, a do tego kilka słów od założyciela.',
      firstLine: (period: string) =>
        `Oto twoje podsumowanie partnerskie Valstara za ${period}.`,
      monthLabel: (month: string, year: number) => `${month} ${year}`,
      weekLabel: (week: number, year: number) => `tydzień ${week} roku ${year}`,
      months: [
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
      ],
      noteHeading: 'Kilka słów od założyciela:',
      confirmedInPeriod: (period: string, count: number) =>
        `Potwierdzone zapisy za ${period}: ${count.toLocaleString('pl-PL')}`,
      confirmedTotal: (count: number) =>
        `Potwierdzone zapisy łącznie: ${count.toLocaleString('pl-PL')}`,
      rank: (rank: number, asOf: string) =>
        `Twoje miejsce w rankingu partnerów: ${rank} (stan na ${asOf})`,
      unranked: (asOf: string) =>
        `Nie masz miejsca w rankingu partnerów (stan na ${asOf}).`,
      rankUnavailable: 'Ranking partnerów jest teraz niedostępny.',
      categories: 'Kategorie z ankiety wśród twoich potwierdzonych zapisów:',
      category: (label: string, count: number) =>
        `${label}: ${count.toLocaleString('pl-PL')}`,
      waitlistInPeriod: (period: string, count: number) =>
        `Osoby, które potwierdziły miejsce na liście oczekujących (${period}): ${count.toLocaleString('pl-PL')}`,
      waitlistTotal: (count: number) =>
        `Osoby z potwierdzonym miejscem na liście oczekujących: ${count.toLocaleString('pl-PL')}`,
      dashboard:
        'Twoje wyniki znajdziesz w prywatnym panelu partnera. Otwiera go link z powitalnego e-maila dla partnerów. Jeśli nie masz już tego linku, możesz poprosić o nowy.',
      choice:
        'Dostajesz to podsumowanie, ponieważ masz zaznaczoną zgodę na opcjonalne e-maile programu partnerskiego. Wypisanie się z niego wyłącza tylko tę zgodę: twoje partnerstwo, twoje miejsce na liście oczekujących i pozostałe e-maile dla partnerów się nie zmieniają.',
      action: 'Poproś o nowy link do panelu',
    },
    announcement: {
      preheader: 'Ogłoszenie z programu partnerskiego Valstara.',
      dashboard:
        'Twoje wyniki znajdziesz w prywatnym panelu partnera. Otwiera go link z powitalnego e-maila dla partnerów. Jeśli nie masz już tego linku, możesz poprosić o nowy.',
      choice:
        'Dostajesz to ogłoszenie, ponieważ masz zaznaczoną zgodę na opcjonalne e-maile programu partnerskiego. Wypisanie się z tych ogłoszeń wyłącza tylko tę zgodę: twoje partnerstwo, twoje miejsce na liście oczekujących i pozostałe e-maile dla partnerów się nie zmieniają.',
      action: 'Poproś o nowy link do panelu',
    },
  },
} as const;
