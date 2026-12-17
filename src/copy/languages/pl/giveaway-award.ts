// Polish copy from docs/translations/pl/copy/giveaway-award.md.

export const giveawayAwardCopy = {
  meta: {
    title: 'Nagroda w losowaniu',
    description:
      'Odpowiedz w sprawie wstępnie przyznanej nagrody w losowaniu Valstara.',
  },
  heading: 'Twoja nagroda w losowaniu',
  unavailable:
    'Ten link do nagrody jest niedostępny. Sprawdź link w e-mailu od nas.',
  paused:
    'Na razie nie można odpowiadać w sprawie nagród. Spróbuj ponownie później.',
  challengeFailed:
    'Weryfikacja bezpieczeństwa się nie powiodła. Spróbuj ponownie.',
  rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
  invalidInput: 'Sprawdź swoją odpowiedź i spróbuj ponownie.',
  saved: 'Zapisaliśmy twoją odpowiedź.',
  replaced:
    'Zgodnie z opublikowanym regulaminem nie spełniasz warunków otrzymania tej nagrody.',
  checks: {
    heading: 'Potwierdź, że spełniasz warunki',
    country: 'Kraj zamieszkania (dwuliterowy kod kraju)',
    age: 'Potwierdzam, że mam ukończone 18 lat.',
    skill: 'Jeśli mieszkasz w Kanadzie: ile to jest (8 × 7) − 6?',
    publicity:
      'Osobno wyrażam zgodę na wykorzystanie przekazanego przeze mnie zdjęcia lub opinii.',
    submit: 'Wyślij odpowiedź',
  },
  substitution: {
    heading: 'Wybierz zamiennik',
    body: 'Jeden z produktów w twoim pakiecie jest niedostępny. Wybierz produkty zastępcze, aby pakiet zachował co najmniej podaną wartość według oficjalnej ceny, albo zrezygnuj z zamienników i otrzymaj w gotówce wartość niedostępnego produktu według oficjalnej ceny.',
    replacement: 'Wybierz te produkty zastępcze',
    decline:
      'Nie chcę produktów zastępczych; proszę o wypłatę w gotówce wartości niedostępnego produktu według oficjalnej ceny.',
    deadline: (at: Date) =>
      `Wybierz do ${at.toISOString()}. Jeśli nic nie wybierzesz, obowiązuje opcja gotówkowa.`,
    product: (name: string, cents: number) =>
      `${name}: ${(cents / 100).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`,
  },
  confirmed: 'Twoja nagroda jest potwierdzona.',
  cash: 'Zapisaliśmy zamianę tej nagrody na gotówkę.',
  replacement: 'Zapisaliśmy twój wybór zamiennika.',
  exhausted: 'Dla tej nagrody nie ma już osób z listy rezerwowej.',
  javaScriptRequired:
    'Do weryfikacji bezpieczeństwa potrzebny jest JavaScript.',
} as const;
