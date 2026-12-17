// Polish copy from docs/translations/pl/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Potwierdź adres e-mail',
    next: 'Potem pokażemy ci twoje miejsce i link polecający.',
    submit: 'Potwierdź adres e-mail',
  },
  complete: 'Twój adres e-mail jest potwierdzony.',
  completeNext:
    'Twoje miejsce jest potwierdzone. Udostępnij swój link i zdobywaj nagrody za polecenia.',
  completeNextNoReferral: 'Twoje miejsce jest potwierdzone.',
  invalid: 'Ten link potwierdzający jest niedostępny.',
  invalidHeading: 'Poproś o nowy link',
  meta: {
    description:
      'Potwierdź adres e-mail podany na liście oczekujących Valstara.',
    title: 'Potwierdź adres e-mail',
  },
  referral: {
    label: 'Twój link polecający',
    link: 'Udostępnij swój link polecający',
    linkLabel: 'Link polecający',
    copy: 'Kopiuj link',
    copied: 'Link skopiowany.',
    copyFailed: 'Zaznacz link i skopiuj go ręcznie.',
    share: 'Udostępnij link',
  },
  resend: {
    emailLabel: 'Adres e-mail',
    javaScriptRequired:
      'Do przejścia weryfikacji bezpieczeństwa i wysłania prośby o nowy link potrzebny jest JavaScript.',
    submit: 'Poproś o nowy link',
  },
  status: {
    label: 'Twój status na liście oczekujących',
    link: 'Zobacz swój status',
  },
  survey: {
    categoryLabel: 'Jakie dobra cyfrowe cię interesują?',
    categoryOptions: [
      {
        label: 'Narzędzia AI',
        value: 'ai',
      },
      {
        label: 'Streaming i subskrypcje',
        value: 'subscriptions',
      },
      {
        label: 'Oprogramowanie',
        value: 'software',
      },
      {
        label: 'Karty podarunkowe',
        value: 'gift_cards',
      },
      {
        label: 'Klucze do gier',
        value: 'game_keys',
      },
      {
        label: 'Doładowania w grach',
        value: 'game_top_ups',
      },
      {
        label: 'Waluta w grach',
        value: 'in_game_currency',
      },
    ],
    frequencyLabel: 'Jak często kupujesz dobra cyfrowe?',
    frequencyOptions: [
      {
        label: 'Co tydzień',
        value: 'weekly',
      },
      {
        label: 'Co miesiąc',
        value: 'monthly',
      },
      {
        label: 'Kilka razy w roku',
        value: 'a few times a year',
      },
      {
        label: 'Rzadko',
        value: 'rarely',
      },
    ],
    heading: 'Pomóż nam przygotować start',
    submit: 'Zapisz preferencje',
    skip: 'Pomiń',
  },
} as const;
