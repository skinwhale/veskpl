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
} as const;
