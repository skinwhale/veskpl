// Italian copy from docs/translations/it/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Conferma il tuo indirizzo email',
    next: 'Poi ti mostreremo il tuo posto e il tuo link di invito.',
    submit: "Conferma l'indirizzo email",
  },
  complete: 'Il tuo indirizzo email è confermato.',
  completeNext:
    'Il tuo posto è confermato. Condividi il tuo link per ottenere le ricompense degli inviti.',
  completeNextNoReferral: 'Il tuo posto è confermato.',
  invalid: 'Questo link di conferma non è disponibile.',
  invalidHeading: 'Richiedi un nuovo link',
  meta: {
    description:
      "Conferma il tuo indirizzo email per la lista d'attesa di Valstara.",
    title: 'Conferma la tua email',
  },
  referral: {
    label: 'Il tuo link di invito',
    link: 'Condividi il tuo link di invito',
    linkLabel: 'Link di invito',
    copy: 'Copia il link',
    copied: 'Link copiato.',
    copyFailed: 'Seleziona il link e copialo a mano.',
    share: 'Condividi il link',
  },
  resend: {
    emailLabel: 'Indirizzo email',
    javaScriptRequired:
      'Serve JavaScript per completare il controllo di sicurezza e richiedere un nuovo link.',
    submit: 'Richiedi un nuovo link',
  },
  status: {
    label: "Il tuo stato nella lista d'attesa",
    link: 'Vedi il tuo stato',
  },
  survey: {
    categoryLabel: 'Quali beni digitali ti interessano?',
    categoryOptions: [
      {
        label: 'Strumenti di IA',
        value: 'ai',
      },
      {
        label: 'Streaming e abbonamenti',
        value: 'subscriptions',
      },
      {
        label: 'Software',
        value: 'software',
      },
      {
        label: 'Carte regalo',
        value: 'gift_cards',
      },
      {
        label: 'Chiavi di gioco',
        value: 'game_keys',
      },
      {
        label: 'Ricariche per giochi',
        value: 'game_top_ups',
      },
      {
        label: 'Valuta di gioco',
        value: 'in_game_currency',
      },
    ],
    frequencyLabel: 'Quanto spesso compri beni digitali?',
    frequencyOptions: [
      {
        label: 'Ogni settimana',
        value: 'weekly',
      },
      {
        label: 'Ogni mese',
        value: 'monthly',
      },
      {
        label: "Qualche volta all'anno",
        value: 'a few times a year',
      },
      {
        label: 'Raramente',
        value: 'rarely',
      },
    ],
    heading: 'Aiutaci a prepararci al lancio',
    submit: 'Salva le preferenze',
    skip: 'Salta',
  },
} as const;
