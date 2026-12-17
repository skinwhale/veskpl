// Spanish copy from docs/translations/es/copy/member-status.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';
import { signupFormCopy } from './signup.ts';

export const memberStatusCopy = {
  authenticated: {
    body: 'Esta página privada muestra los datos de la lista de espera vinculados a este enlace.',
    confirmedReferrals: 'Invitaciones confirmadas',
    entries: 'Participaciones en el sorteo',
    giveaway: 'Sorteo',
    notEntered: 'No participas',
    heading: 'Tu estado en la lista de espera',
    rank: 'Tu puesto',
    rankUnavailable: 'Sin puesto por ahora',
    status: 'Estado',
    statusValues: {
      verified: 'Email confirmado',
    },
    wave: 'Tu acceso',
    earlyAccess: 'Acceso anticipado',
    earlyAccessNotYet: 'Todavía no',
    wavePending: 'Pendiente de asignar',
  },
  referral: {
    copied: 'Enlace de invitación copiado.',
    copy: 'Copiar el enlace de invitación',
    copyFailed: 'No se ha podido copiar. Selecciona el enlace y cópialo tú.',
    heading: 'Tu enlace de invitación',
    linkLabel: 'Enlace de invitación',
    share: 'Compartir el enlace',
  },
  rewards: {
    heading: 'Tus cupones',
    empty: (threshold: number) =>
      `Aún no tienes cupones. El primero se desbloquea con ${threshold} invitaciones confirmadas.`,
  },
  preferences: {
    heading: 'Preferencias',
  },
  survey: {
    heading: 'Actualiza tus preferencias para el lanzamiento',
    submit: 'Guardar las preferencias actualizadas',
  },
  marketing: {
    heading: 'Emails promocionales',
    enabled: 'Activados',
    disabled: 'Desactivados',
    wording: marketingOptInCopy.wording,
    turnOn: 'Activar los emails promocionales',
    turnOff: 'Desactivar los emails promocionales',
    saved: 'Hemos actualizado tu preferencia de emails promocionales.',
    paused:
      'Esta preferencia no está disponible en este momento. Inténtalo de nuevo más tarde.',
    invalidInput: 'Elige una preferencia de email e inténtalo de nuevo.',
    challengeFailed:
      'La comprobación de seguridad no ha funcionado. Inténtalo de nuevo.',
    rateLimited:
      'Demasiados intentos. Inténtalo de nuevo dentro de unos minutos.',
    unavailable:
      'No hemos podido guardar esta preferencia ahora mismo. Inténtalo de nuevo más tarde.',
    javaScriptRequired:
      'Necesitas JavaScript para completar la comprobación de seguridad.',
    sixteen: {
      wording: marketingOptInSixteenCopy.wording,
      affirmation: 'Tengo 16 años o más',
      required:
        'Para activar los emails promocionales, confirma que tienes 16 años o más.',
    },
    grantPaused: 'Ahora mismo no puedes activar los emails promocionales.',
  },
  giveaway: {
    heading: 'El sorteo',
    body: 'No participas en el sorteo. El sorteo es solo para personas de 18 años o más.',
    bodyHeld:
      'Conservas las participaciones que ya tienes. Para conseguir participaciones nuevas, marca la casilla de abajo. El sorteo es solo para personas de 18 años o más.',
    optIn: signupFormCopy.ageThirteen.giveawayOptIn,
    submit: 'Participar en el sorteo',
    saved: 'Ya participas en el sorteo.',
    rulesLink: signupFormCopy.giveawayRulesLink,
    rulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    freeEntry: signupFormCopy.freeEntryDisclosure,
    closed: 'El plazo para participar en el sorteo ha terminado.',
    paused:
      'Ahora mismo no puedes participar en el sorteo. Inténtalo de nuevo más tarde.',
    invalidInput: 'Marca la casilla para participar en el sorteo.',
    challengeFailed:
      'La comprobación de seguridad no ha funcionado. Inténtalo de nuevo.',
    rateLimited:
      'Demasiados intentos. Inténtalo de nuevo dentro de unos minutos.',
    unavailable:
      'No hemos podido guardar tu elección ahora mismo. Inténtalo de nuevo más tarde.',
    javaScriptRequired:
      'Necesitas JavaScript para completar la comprobación de seguridad.',
  },
  dataRights: {
    heading: 'Tus datos',
  },
  leave: {
    heading: 'Salir de la lista de espera',
    body: 'Con esto dejamos de enviar emails de Valstara a esta dirección.',
    submit: 'Salir de la lista de espera y dejar de recibir emails',
    saved:
      'Has salido de la lista de espera. No volveremos a escribir a esta dirección.',
    invalidInput: 'No podemos usar esta solicitud.',
    challengeFailed:
      'La comprobación de seguridad no ha funcionado. Inténtalo de nuevo.',
    rateLimited:
      'Demasiados intentos. Inténtalo de nuevo dentro de unos minutos.',
    unavailable: 'No hemos guardado tu elección. Inténtalo de nuevo.',
    javaScriptRequired:
      'Necesitas JavaScript para completar la comprobación de seguridad.',
  },
  left: {
    heading: 'Has salido de la lista de espera',
    body: 'No enviaremos más emails a esta dirección.',
  },
  disabled: {
    body: 'La página personal no está disponible en este momento. Tu plaza en la lista de espera no cambia.',
    heading: 'Página personal no disponible',
  },
  meta: {
    description: 'Consulta tu estado en la lista de espera de Valstara.',
    title: 'Tu estado en la lista de espera',
  },
  recovery: {
    body: 'Pide un nuevo enlace privado por email.',
    challengeFailed:
      'La comprobación de seguridad no ha funcionado. Inténtalo de nuevo.',
    heading: 'Pide un nuevo enlace personal',
    javaScriptRequired:
      'Necesitas JavaScript para completar la comprobación de seguridad.',
    sent: 'Si este enlace se puede renovar, te llegará uno nuevo por email.',
    submit: 'Enviarme un enlace nuevo por email',
  },
} as const;
