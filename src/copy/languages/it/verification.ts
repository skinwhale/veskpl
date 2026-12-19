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
} as const;
