// Spanish copy from docs/translations/es/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

interface DiscountRange {
  readonly minimum: number;
  readonly maximum: number;
}

// "40–80 %". The word joiner keeps the range on one line, and the no-break
// space keeps the percent sign with its number.
const percentRange = ({ minimum, maximum }: DiscountRange) =>
  `${minimum}–\u2060${maximum}\u00a0%`;

export const landingCopy = {
  meta: {
    title: 'Únete a la lista de espera de Valstara',
    description:
      'Únete a la lista de espera de Valstara, que vende bienes digitales directamente.',
  },
  hero: {
    headingWithoutOffers: 'Suscripciones y herramientas de IA a mejor precio',
    note: 'Unirte es gratis. No necesitas tarjeta de crédito.',
    earlyAccess: (members: string, referrals: number) =>
      `Acceso anticipado para los primeros ${members} miembros o para quien consiga ${referrals} ${referrals === 1 ? 'registro' : 'registros'} con su enlace.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Acceso anticipado para los primeros ${members} miembros.`,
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
    steps: [
      'Escribe tu dirección de email',
      'Confirma tu email',
      'Comparte tu enlace',
    ],
    joinLine: 'Unirte es gratis. Sin tarjeta de crédito y sin contraseña.',
    confirmLine: 'Abre el enlace de nuestro email para confirmar tu plaza.',
    shareLine: (target: number, members: string) =>
      `¿No estás entre los primeros ${members}? Invita a ${target} ${target === 1 ? 'persona que confirme su email' : 'amigos que confirmen su email'} y también tendrás acceso anticipado.`,
    inboxHeading: 'Revisa tu bandeja de entrada',
    inboxLine: 'Te escribimos cuando se abra el acceso anticipado.',
    illustration: {
      join: 'Unirme',
      confirmSubject: 'Confirma tu plaza',
      confirmSender: 'Lista de espera de Valstara',
      confirm: 'Confirmar',
      progress: (count: number, target: number) =>
        `${count} de ${target} amigos han confirmado`,
      earlyAccessSubject: 'Ya está abierto el acceso anticipado',
    },
  },
  rewards: {
    heading: 'Recompensas para miembros.',
    supporting: {
      referrals: (discount: DiscountRange) =>
        `Todos los miembros tienen un ${percentRange(discount)} de descuento sobre el precio oficial. Invita a tus amigos y consigue aún más.`,
      referralsWithoutOffers:
        'Invita a tus amigos para conseguir acceso anticipado y descuentos extra.',
      giveaway: 'Acceso anticipado y un sorteo.',
      access: 'Acceso anticipado.',
    },
    accessHeading: 'Consigue acceso anticipado',
    accessLine:
      'Hay dos formas de comprar antes del lanzamiento oficial. Te basta con una.',
    accessLineAlone: 'Compra antes del lanzamiento oficial.',
    firstMembers: (members: string) =>
      `Entra entre los primeros ${members} miembros`,
    firstMembersLine: 'Únete y confirma tu email.',
    or: 'o',
    referralAccess: (count: number) =>
      count === 1 ? 'Invita a 1 persona' : `Invita a ${count} amigos`,
    referralAccessLine: 'Se unen con tu enlace y confirman su email.',
    couponHeading: (maximum: number) =>
      `Hasta un ${maximum}\u00a0% de descuento extra`,
    couponLine:
      'Invita a tus amigos y gana cupones que se suman a nuestros precios ya rebajados.',
    couponEquation: {
      price: 'Nuestro precio rebajado',
      coupon: (maximum: number) =>
        `Cupón de hasta un ${maximum}\u00a0% de descuento`,
      total: 'Pagas todavía menos',
    },
    couponScale: 'Invitaciones confirmadas',
    couponStep: (count: number, percent: string) =>
      `${percent} con ${count} invitaciones confirmadas`,
    couponAt: (count: number) => `${count} invitaciones`,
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
      earlyAccess: '¿Quién tiene acceso anticipado?',
      coupons: '¿Cómo funcionan los cupones?',
      giveaway: '¿Cómo funciona el sorteo?',
      cost: '¿Cuánto cuesta unirse?',
      email: '¿Qué hacéis con mi email?',
      leave: '¿Puedo salir de la lista de espera?',
    },
    answers: {
      launch: (dates: { earlyAccess: string; publicLaunch: string }) =>
        `El acceso anticipado se abre el ${dates.earlyAccess}. El lanzamiento oficial es el ${dates.publicLaunch}. Únete a la lista de espera y te escribiremos cuando abra la tienda.`,
      earlyAccess: (members: number) =>
        `Los primeros ${members.toLocaleString('es-ES')} miembros que se unan y confirmen su email.`,
      earlyAccessReferrals: (threshold: number) =>
        `También puedes entrar si invitas a ${threshold} amigos que confirmen su email. Te basta con una de las dos formas.`,
      couponsFirst: (threshold: number, percent: number) =>
        `Con ${threshold} invitaciones confirmadas consigues el Cupón 1: un ${percent}\u00a0% de descuento extra.`,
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
    launch: (publicLaunch: string) =>
      `Abrimos para todo el mundo el ${publicLaunch}. Únete y te avisaremos por email.`,
  },
} as const;
