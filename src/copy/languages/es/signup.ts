// Spanish copy from docs/translations/es/copy/signup.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

export const signupCopy = {
  pending: 'Gracias. Si hay algún paso más, te lo diremos por email.',
  referralUnavailable: 'No hemos podido aplicar este código de invitación.',
  paused:
    'Ahora mismo no aceptamos registros nuevos. Vuelve dentro de un rato: la lista de espera volverá a abrir pronto.',
  invalidInput: 'Introduce una dirección de email válida.',
  invalidEmail: 'Introduce una dirección de email válida.',
  blockedDomain:
    'Usa una dirección de email permanente para unirte a la lista de espera.',
  challengeFailed:
    'No hemos podido confirmar esta solicitud. Inténtalo de nuevo.',
  rateLimited:
    'Demasiados intentos. Inténtalo de nuevo dentro de unos minutos.',
  rateLimitedWait: (minutes: number) =>
    `Demasiados intentos. Inténtalo de nuevo dentro de ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`,
  unavailable:
    'Ahora mismo no podemos aceptar registros. Inténtalo de nuevo dentro de unos minutos.',
  internal: 'Algo ha fallado. Inténtalo de nuevo dentro de unos minutos.',
  formChanged:
    'Este formulario ha cambiado desde que lo abriste. Vuelve a cargar la página para ver el formulario actual y únete de nuevo.',
} as const;

export const signupFormCopy = {
  javaScriptRequired:
    'Necesitas JavaScript para completar la comprobación de seguridad y unirte a la lista de espera.',
  challengePending: 'Completando la comprobación de seguridad…',
  challengeUnavailable:
    'No hemos podido completar la comprobación de seguridad. Inténtalo de nuevo.',
  submitting: 'Te estamos añadiendo a la lista de espera…',
  connection:
    'No hemos podido conectar con la lista de espera. Comprueba tu conexión e inténtalo de nuevo.',
  emailRequired: 'Introduce tu dirección de email.',
  referralToggle: '¿Tienes un código de invitación?',
  referralLabel: 'Código de invitación',
  marketing: marketingOptInCopy,
  giveawayAgeStatement: 'El sorteo es solo para personas de 18 años o más.',
  ageThirteen: {
    ageStatement: 'Abierto a personas de 13 años o más.',
    marketing: marketingOptInSixteenCopy,
    giveawayOptIn: 'Tengo 18 años o más, apúntame al sorteo',
  },
  freeEntryDisclosure: 'Sin obligación de compra.',
  giveawayRulesLink: 'Consulta las bases del sorteo',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Revisa tu bandeja de entrada',
  successStep:
    'Si te llega un email de Valstara, ábrelo y haz clic en el enlace para confirmar tu dirección. Hasta que lo hagas, nada cuenta.',
  differentAddress: 'Usar otra dirección',
  resendLink: 'Enviar el enlace otra vez',
  barLabel: 'Únete a la lista de espera',
  barEmailLabel: 'Dirección de email',
  barClose: 'Cerrar',
  barConfirmation: 'Revisa tu bandeja de entrada.',
} as const;
