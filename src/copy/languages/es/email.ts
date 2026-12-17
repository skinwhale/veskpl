// Spanish copy from docs/translations/es/copy/email.md.

import { layoutCopy } from './layout.ts';

export const emailCopy = {
  senderName: 'Valstara',
  wordmark: layoutCopy.siteName,
  footer: {
    legalLine: layoutCopy.legalLine,
    supportEmail: layoutCopy.supportEmail,
  },
  seed: {
    subject: (marker: string) => `Prueba de entrega de Valstara ${marker}`,
    text: (marker: string) =>
      `Prueba de entrega de Valstara ${marker}. Usamos este buzón para comprobar que nuestros emails llegan.`,
    broadcastText: (marker: string, url: string) =>
      `Prueba de envío de Valstara ${marker}. Enlace: ${url}`,
    broadcastHtml: (marker: string, url: string) =>
      `<p>Prueba de envío de Valstara ${marker}.</p><a href="${url}">Valstara</a>`,
  },
  unsubscribe: 'Darme de baja de los emails de Valstara',
  status: 'Ver mi estado en la lista de espera',
  referral: 'Tu enlace de invitación',
  trust: 'Cómo funciona Valstara',
  rules: 'Leer las bases del sorteo que se aplican a estas participaciones',
  verify: {
    subject: 'Confirma tu dirección de email para Valstara',
    preheader:
      'Confirma tu dirección de email para unirte a la lista de espera.',
    firstLine: 'Confirma tu dirección de email para Valstara.',
    body: 'Usa el enlace de abajo para confirmar tu plaza en la lista de espera.',
    action: 'Confirmar mi email',
  },
  reminder: {
    subject: 'Recordatorio: confirma tu dirección de email para Valstara',
    preheader:
      'Confirma tu dirección si aún quieres unirte a la lista de espera.',
    firstLine: 'Tu dirección de email para Valstara aún no está confirmada.',
    body: 'Usa el enlace de abajo si aún quieres unirte a la lista de espera.',
    action: 'Confirmar mi email',
  },
  welcome: {
    subject: 'Te damos la bienvenida a la lista de espera de Valstara',
    preheader:
      'Tu enlace personal, tu enlace de invitación y tus datos actuales.',
    firstLine: 'Tu plaza en la lista de espera de Valstara está confirmada.',
    body: 'Abajo tienes tus datos actuales. Pueden cambiar cuando las personas a las que has invitado confirmen su email.',
    referredByMember:
      'Te has unido porque te ha invitado una persona amiga. Si quieres hacer lo mismo, aquí tienes tu propio enlace.',
  },
  milestone: {
    subject: 'Tus recompensas de Valstara por invitar',
    preheader: 'Tus cupones y tu acceso anticipado, tal como están hoy.',
    firstLine: 'Así van tus recompensas por invitar.',
  },
  statusLink: {
    subject: 'Tu enlace personal para la lista de espera de Valstara',
    preheader: 'Tu enlace privado para ver tu estado en la lista de espera.',
    firstLine:
      'Aquí tienes tu enlace privado para ver tu estado en la lista de espera.',
    body: 'Este enlace caduca 30 días después de crearse. Si caduca, puedes pedir otro.',
  },
  receipt: {
    subject: 'El comprobante de tus participaciones en el sorteo de Valstara',
    preheader:
      'Tus participaciones y la versión de las bases que se les aplica.',
    firstLine: 'Hemos registrado tus participaciones en el sorteo.',
    count: (entries: number, version: string) =>
      `Tienes ${entries} ${entries === 1 ? 'participación' : 'participaciones'} según la versión ${version} de las bases.`,
  },
  winner: {
    subject: 'Necesitamos tu respuesta sobre tu premio provisional del sorteo',
    preheader:
      'Completa las comprobaciones de la persona ganadora antes de que termine el plazo para responder.',
    firstLine: 'Has ganado de forma provisional en el sorteo de Valstara.',
    deadline: (date: Date) =>
      `Tienes hasta ${date.toISOString()} para responder y completar las comprobaciones de la persona ganadora que recoge la sección 9 de las bases del sorteo.`,
    action: 'Responder sobre mi premio provisional',
  },
  weekly: {
    subject: 'Tu resumen semanal de la lista de espera de Valstara',
    preheader: 'La clasificación de esta semana por invitaciones confirmadas.',
    firstLine:
      'Aquí tienes el resumen de esta semana de la lista de espera de Valstara.',
    leaderboardHeading: 'Los 10 primeros por invitaciones confirmadas',
    snapshotAsOf: (asOf: string) => `Clasificación a fecha de ${asOf}.`,
    empty: 'Todavía no hay invitaciones confirmadas en la clasificación.',
    entry: (rank: number, handle: string, count: number) =>
      `${rank}. ${handle}: ${count} ${count === 1 ? 'invitación confirmada' : 'invitaciones confirmadas'}`,
    noteHeading: 'Unas líneas de quien fundó Valstara:',
  },
} as const;
