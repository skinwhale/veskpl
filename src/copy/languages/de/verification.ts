// German copy from docs/translations/de/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Bestätige deine E-Mail-Adresse',
    next: 'Danach zeigen wir dir deinen Platz und deinen Einladungslink.',
    submit: 'E-Mail-Adresse bestätigen',
  },
  complete: 'Deine E-Mail-Adresse ist bestätigt.',
  completeNext:
    'Dein Platz ist bestätigt. Teile deinen Link, um Belohnungen für Empfehlungen zu erhalten.',
  completeNextNoReferral: 'Dein Platz ist bestätigt.',
  invalid: 'Dieser Bestätigungslink ist nicht verfügbar.',
  invalidHeading: 'Neuen Link anfordern',
  meta: {
    description: 'Bestätige deine E-Mail-Adresse für die Valstara-Warteliste.',
    title: 'E-Mail-Adresse bestätigen',
  },
  referral: {
    label: 'Dein Einladungslink',
    link: 'Teile deinen Einladungslink',
    linkLabel: 'Einladungslink',
    copy: 'Link kopieren',
    copied: 'Link kopiert.',
    copyFailed: 'Markiere den Link und kopiere ihn selbst.',
    share: 'Link teilen',
  },
  resend: {
    emailLabel: 'E-Mail-Adresse',
    javaScriptRequired:
      'Für die Sicherheitsprüfung und einen neuen Link wird JavaScript benötigt.',
    submit: 'Neuen Link anfordern',
  },
  status: {
    label: 'Dein Status auf der Warteliste',
    link: 'Deinen Status ansehen',
  },
  survey: {
    categoryLabel: 'Welche digitalen Waren interessieren dich?',
    categoryOptions: [
      {
        label: 'KI-Tools',
        value: 'ai',
      },
      {
        label: 'Streaming und Abos',
        value: 'subscriptions',
      },
      {
        label: 'Software',
        value: 'software',
      },
      {
        label: 'Geschenkkarten',
        value: 'gift_cards',
      },
      {
        label: 'Spiele-Keys',
        value: 'game_keys',
      },
      {
        label: 'Spiele-Guthaben',
        value: 'game_top_ups',
      },
      {
        label: 'Spielwährung',
        value: 'in_game_currency',
      },
    ],
    frequencyLabel: 'Wie oft kaufst du digitale Waren?',
    frequencyOptions: [
      {
        label: 'Wöchentlich',
        value: 'weekly',
      },
      {
        label: 'Monatlich',
        value: 'monthly',
      },
      {
        label: 'Ein paar Mal im Jahr',
        value: 'a few times a year',
      },
      {
        label: 'Selten',
        value: 'rarely',
      },
    ],
    heading: 'Hilf uns bei der Vorbereitung auf den Start',
    submit: 'Angaben speichern',
    skip: 'Überspringen',
  },
} as const;
