// Swedish copy from docs/translations/sv/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Bekräfta din e-postadress',
    next: 'Sedan visar vi din plats och din värvningslänk.',
    submit: 'Bekräfta e-postadressen',
  },
  complete: 'Din e-postadress är bekräftad.',
  completeNext:
    'Din plats är bekräftad. Dela din länk för att få belöningar för värvningar.',
  completeNextNoReferral: 'Din plats är bekräftad.',
  invalid: 'Den här bekräftelselänken går inte att använda.',
  invalidHeading: 'Be om en ny länk',
  meta: {
    description: 'Bekräfta e-postadressen du angav för Valstaras väntelista.',
    title: 'Bekräfta din e-postadress',
  },
  referral: {
    label: 'Din värvningslänk',
    link: 'Dela din värvningslänk',
    linkLabel: 'Värvningslänk',
    copy: 'Kopiera länken',
    copied: 'Länken är kopierad.',
    copyFailed: 'Markera och kopiera länken själv i stället.',
    share: 'Dela länken',
  },
  resend: {
    emailLabel: 'E-postadress',
    javaScriptRequired:
      'JavaScript krävs för att göra säkerhetskontrollen och be om en ny länk.',
    submit: 'Be om en ny länk',
  },
  status: {
    label: 'Din status på väntelistan',
    link: 'Visa din status',
  },
  survey: {
    categoryLabel: 'Vilka digitala varor är du intresserad av?',
    categoryOptions: [
      {
        label: 'AI-verktyg',
        value: 'ai',
      },
      {
        label: 'Streaming och abonnemang',
        value: 'subscriptions',
      },
      {
        label: 'Programvara',
        value: 'software',
      },
      {
        label: 'Presentkort',
        value: 'gift_cards',
      },
      {
        label: 'Spelnycklar',
        value: 'game_keys',
      },
      {
        label: 'Påfyllning i spel',
        value: 'game_top_ups',
      },
      {
        label: 'Spelvaluta',
        value: 'in_game_currency',
      },
    ],
    frequencyLabel: 'Hur ofta köper du digitala varor?',
    frequencyOptions: [
      {
        label: 'Varje vecka',
        value: 'weekly',
      },
      {
        label: 'Varje månad',
        value: 'monthly',
      },
      {
        label: 'Några gånger om året',
        value: 'a few times a year',
      },
      {
        label: 'Sällan',
        value: 'rarely',
      },
    ],
    heading: 'Hjälp oss att förbereda lanseringen',
    submit: 'Spara dina val',
    skip: 'Hoppa över',
  },
} as const;
