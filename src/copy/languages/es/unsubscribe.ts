// Spanish copy from docs/translations/es/copy/unsubscribe.md.

export const unsubscribeCopy = {
  meta: {
    title: 'Preferencias de email',
    description: 'Elige qué emails recibes de Valstara.',
  },
  confirm: {
    heading: 'Elige qué quieres dejar de recibir',
    body: 'El enlace de un email promocional detiene los emails promocionales. El enlace de un email de servicio detiene todos los emails. También puedes salir por completo de la lista de espera.',
    message: 'Darme de baja de estos emails',
    leave: 'Salir de la lista de espera y dejar de recibir emails',
  },
  complete: {
    heading: 'Hemos guardado tu elección',
    body: 'Hemos actualizado tu preferencia de email.',
  },
  invalid: {
    heading: 'Este enlace no está disponible',
    body: 'Este enlace de preferencias de email ha caducado o no es válido.',
  },
  unavailable: {
    heading: 'No ha funcionado',
    body: 'No hemos guardado tu elección. Inténtalo de nuevo.',
    retry: 'Volver a intentarlo',
  },
  rateLimitedHeading: 'Espera un momento',
  rateLimited:
    'Demasiados intentos. Inténtalo de nuevo dentro de unos minutos.',
  invalidInput: 'No podemos usar esta solicitud.',
} as const;
