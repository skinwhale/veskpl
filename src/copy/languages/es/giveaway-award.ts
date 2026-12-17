// Spanish copy from docs/translations/es/copy/giveaway-award.md.

export const giveawayAwardCopy = {
  meta: {
    title: 'Premio del sorteo',
    description: 'Responde sobre tu premio provisional del sorteo de Valstara.',
  },
  heading: 'Tu premio del sorteo',
  unavailable:
    'Este enlace del premio no está disponible. Revisa el enlace de tu email.',
  paused:
    'Ahora mismo no se puede responder sobre los premios. Vuelve a intentarlo más tarde.',
  challengeFailed:
    'La comprobación de seguridad no ha funcionado. Inténtalo de nuevo.',
  rateLimited:
    'Demasiados intentos. Inténtalo de nuevo dentro de unos minutos.',
  invalidInput: 'Revisa tu respuesta y vuelve a intentarlo.',
  saved: 'Hemos guardado tu respuesta.',
  replaced:
    'Según las bases publicadas, no cumples los requisitos para este premio.',
  checks: {
    heading: 'Confirma que cumples los requisitos',
    country: 'País de residencia (código de país de dos letras)',
    age: 'Confirmo que tengo 18 años o más.',
    skill: 'Si vives en Canadá: ¿cuánto es (8 × 7) − 6?',
    publicity:
      'Autorizo por separado el uso de una foto o un testimonio que yo aporte.',
    submit: 'Enviar mi respuesta',
  },
  substitution: {
    heading: 'Elige una sustitución',
    body: 'Un producto de tu lote no está disponible. Elige bienes de sustitución para que tu lote mantenga al menos el valor de venta al público indicado, o rechaza las sustituciones y recibe en efectivo el valor de venta al público del producto que falta.',
    replacement: 'Elegir estos bienes de sustitución',
    decline:
      'No quiero bienes de sustitución; pagadme en efectivo el valor de venta al público del producto que no está disponible.',
    deadline: (at: Date) =>
      `Elige antes del ${at.toISOString()}. Si no eliges, se aplica la opción en efectivo.`,
    product: (name: string, cents: number) =>
      `${name}: ${(cents / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`,
  },
  confirmed: 'Tu premio está confirmado.',
  cash: 'Hemos registrado la sustitución en efectivo de este premio.',
  replacement: 'Hemos registrado tu elección de sustitución.',
  exhausted: 'No quedan reservas para este premio.',
  javaScriptRequired:
    'Necesitas JavaScript para completar la comprobación de seguridad.',
} as const;
