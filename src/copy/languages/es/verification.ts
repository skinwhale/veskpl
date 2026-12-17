// Spanish copy from docs/translations/es/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Confirma tu dirección de email',
    next: 'Después te mostraremos tu plaza y tu enlace de invitación.',
    submit: 'Confirmar mi email',
  },
  complete: 'Tu dirección de email está confirmada.',
  completeNext:
    'Tu plaza está confirmada. Comparte tu enlace para conseguir recompensas por tus invitaciones.',
  completeNextNoReferral: 'Tu plaza está confirmada.',
  invalid: 'Este enlace de confirmación no está disponible.',
  invalidHeading: 'Pide un enlace nuevo',
  meta: {
    description:
      'Confirma tu dirección de email para la lista de espera de Valstara.',
    title: 'Confirma tu email',
  },
  referral: {
    label: 'Tu enlace de invitación',
    link: 'Comparte tu enlace de invitación',
    linkLabel: 'Enlace de invitación',
    copy: 'Copiar el enlace',
    copied: 'Enlace copiado.',
    copyFailed: 'Selecciona el enlace y cópialo tú.',
    share: 'Compartir el enlace',
  },
  resend: {
    emailLabel: 'Dirección de email',
    javaScriptRequired:
      'Necesitas JavaScript para completar la comprobación de seguridad y pedir un enlace nuevo.',
    submit: 'Pedir un enlace nuevo',
  },
  status: {
    label: 'Tu estado en la lista de espera',
    link: 'Ver tu estado',
  },
  survey: {
    categoryLabel: '¿Qué bienes digitales te interesan?',
    categoryOptions: [
      {
        label: 'Herramientas de IA',
        value: 'ai',
      },
      {
        label: 'Streaming y suscripciones',
        value: 'subscriptions',
      },
      {
        label: 'Software',
        value: 'software',
      },
      {
        label: 'Tarjetas regalo',
        value: 'gift_cards',
      },
      {
        label: 'Claves de juegos',
        value: 'game_keys',
      },
      {
        label: 'Recargas para juegos',
        value: 'game_top_ups',
      },
      {
        label: 'Moneda de juegos',
        value: 'in_game_currency',
      },
    ],
    frequencyLabel: '¿Cada cuánto compras bienes digitales?',
    frequencyOptions: [
      {
        label: 'Cada semana',
        value: 'weekly',
      },
      {
        label: 'Cada mes',
        value: 'monthly',
      },
      {
        label: 'Algunas veces al año',
        value: 'a few times a year',
      },
      {
        label: 'Rara vez',
        value: 'rarely',
      },
    ],
    heading: 'Ayúdanos a preparar el lanzamiento',
    submit: 'Guardar las preferencias',
    skip: 'Omitir',
  },
} as const;
