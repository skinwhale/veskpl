// Spanish copy from docs/translations/es/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

export const landingCopy = {
  meta: {
    title: 'Únete a la lista de espera de Valstara',
    description:
      'Únete a la lista de espera de Valstara, que vende bienes digitales directamente.',
  },
  hero: {
    headingWithoutOffers: 'Suscripciones y herramientas de IA a mejor precio',
    note: 'Unirte es gratis. No necesitas tarjeta de crédito.',
  },
  // FOUNDER-INPUT P-010
  countdown: {
    days: 'Días',
    hours: 'Horas',
    minutes: 'Minutos',
    seconds: 'Segundos',
    live: 'Velskins ya está disponible',
    launchingOn: (date: string) => `Lanzamiento el ${date}`,
  },
  form: {
    label: 'Dirección de email',
    placeholder: 'tu@example.com',
    submit: 'Únete a la lista de espera',
  },
  paused: {
    heading: 'Los registros están en pausa',
    body: 'Ahora mismo no aceptamos registros nuevos. Vuelve dentro de un rato: la lista de espera volverá a abrir pronto.',
  },
  how: {
    heading: 'Únete en dos pasos.',
    headingLine: 'Después, comparte tu enlace para ganar recompensas.',
    headingLineWithoutReferrals: 'Después, espera nuestro email.',
    steps: ['Escribe tu dirección de email', 'Confirma tu email'],
    joinLine: 'Unirte es gratis. Sin tarjeta de crédito y sin contraseña.',
    confirmLine: 'Abre el enlace de nuestro email para confirmar tu plaza.',
    illustration: {
      join: 'Unirme',
      confirmSubject: 'Confirma tu plaza',
      confirmSender: 'Lista de espera de Valstara',
      confirm: 'Confirmar',
    },
  },
  rewards: {
    heading: 'Recompensas para miembros.',
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      rules.prizeCount === 1
        ? `${rules.prizeCount} lote valorado en unos ${rules.prizeApproxRetailValueEur.toLocaleString('es-ES')}\u00a0€`
        : `${rules.prizeCount} lotes valorados en unos ${rules.prizeApproxRetailValueEur.toLocaleString('es-ES')}\u00a0€ cada uno`,
    draw: (date: string) => `Sorteo el ${date}`,
    legacyEntries:
      '1 participación al confirmar tu email y 1 más por cada persona invitada que confirme el suyo.',
    legacyOwnEntry: '1 participación al confirmar tu email.',
    legacyOwnEntryCondition:
      'Quienes se unieron con la norma de edad de 13 años o más también tienen que aceptar participar en el sorteo.',
    legacyFriendEntryCondition:
      'Las personas invitadas que se unieron con la norma de edad de 13 años o más tienen que haber aceptado participar en el sorteo, como muy tarde al confirmar su email.',
    optInEntry:
      'Confirma tu email y marca la casilla aparte del sorteo para conseguir 1 participación.',
    friendOptInRequired:
      'Consigue 1 más por cada persona invitada que confirme su email y que, como muy tarde al confirmarlo, haya aceptado participar en el sorteo.',
    friendOptInOptional:
      'Consigue 1 más por cada persona invitada que confirme su email. Para esa persona, participar en el sorteo es opcional.',
    freeEntry: 'Sin obligación de compra',
    age: '18 años o más',
    rulesLink: 'Leer las bases del sorteo',
    verifiedOnly:
      'Una invitación cuenta cuando la persona invitada confirma su email.',
    leaderboardLink: 'Ver la clasificación',
  },
  faq: {
    heading: 'Preguntas antes de unirte',
    line: '¿No encuentras tu respuesta? Escríbenos. Leemos todos los mensajes.',
    emailAction: 'Escribir a atención al cliente',
    questions: {
      launch: '¿Cuándo abre Valstara?',
      giveaway: '¿Cómo funciona el sorteo?',
      cost: '¿Cuánto cuesta unirse?',
      email: '¿Qué hacéis con mi email?',
      leave: '¿Puedo salir de la lista de espera?',
    },
    answers: {
      launch: (month: string) =>
        `El lanzamiento oficial es en ${month}. Únete a la lista de espera y te escribiremos cuando abra la tienda.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Hay ${prizeCount} premios, cada uno un lote de bienes digitales valorado en unos ${valueEur.toLocaleString('es-ES')}\u00a0€. Sin obligación de compra, solo para personas de 18 años o más y un premio por persona. Consulta las bases del sorteo.`,
      cost: 'Nada. Unirte a la lista de espera es gratis y no necesitas tarjeta de crédito.',
      email:
        'Lo guardamos para gestionar tu plaza en la lista de espera y enviarte tu enlace de confirmación y las novedades del lanzamiento. Nuestros proveedores de email lo tratan para entregar esos mensajes. Nuestra política de privacidad explica cómo lo usamos y lo conservamos.',
      leave:
        'Sí. Todos los emails que enviamos incluyen un enlace para darte de baja con un solo clic.',
    },
  },
  final: {
    headingWithoutOffers: 'Únete a la lista de espera de Valstara',
    launch: (month: string) =>
      `Abrimos para todo el mundo en ${month}. Únete y te avisaremos por email.`,
  },
} as const;
