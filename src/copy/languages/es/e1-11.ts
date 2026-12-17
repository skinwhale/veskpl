// Spanish copy from docs/translations/es/copy/e1-11.md.

export const thinSliceCopy = {
  challengeFailed:
    'No hemos podido verificar este registro. Vuelve a intentarlo.',
  signupTitle: 'Lista de espera de Valstara',
  signupDescription:
    'Únete a la lista de espera de Valstara y confirma tu email para asegurar tu plaza.',
  verifyTitle: 'Confirma tu email',
  verifyDescription:
    'Confirma tu dirección de email para la lista de espera de Valstara.',
  invalidInput: 'Introduce una dirección de email válida.',
  rateLimited:
    'Demasiados intentos. Inténtalo de nuevo dentro de unos minutos.',
  signupComplete: 'Busca el enlace de confirmación en tu bandeja de entrada.',
  signupSubmit: 'Únete a la lista de espera',
  unavailable:
    'La lista de espera no está disponible en este momento. Vuelve a intentarlo pronto.',
  verificationComplete: 'Tu dirección de email está confirmada.',
  verificationInvalid: 'Este enlace de confirmación no está disponible.',
  verificationSubject: 'Confirma tu email para la lista de espera de Valstara',
  verificationText: (verificationUrl: string) =>
    `Confirma tu email para la lista de espera: ${verificationUrl}`,
} as const;
