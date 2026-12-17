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
      'Únete a la lista de espera de Valstara, que vende bienes digitales directamente y los cubre con la Triple garantía.',
  },
  hero: {
    heading: (discount: DiscountRange) =>
      `${discount.minimum}–${discount.maximum}\u00a0% de descuento en suscripciones y herramientas de IA`,
    headingWithoutOffers: 'Suscripciones y herramientas de IA a mejor precio',
    leadProviders: ['ChatGPT', 'Netflix', 'Spotify'],
    lead: (providers: readonly string[], more: number) =>
      `${providers.join(', ')} y ${more}+ productos más por debajo del precio oficial, todos\u00a0cubiertos por nuestra Triple garantía. Lo resolvemos, lo sustituimos o te devolvemos el dinero.`,
    note: 'Unirte es gratis. No necesitas tarjeta de crédito.',
    earlyAccess: (members: string, referrals: number) =>
      `Acceso anticipado para los primeros ${members} miembros o para quien consiga ${referrals} ${referrals === 1 ? 'registro' : 'registros'} con su enlace.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Acceso anticipado para los primeros ${members} miembros.`,
    cards: {
      name: (service: string, plan: string) => `${service} ${plan}`,
      terms: (shortest: number, longest: number) =>
        shortest === longest
          ? `${longest} ${longest === 1 ? 'mes' : 'meses'}`
          : `${shortest}–${longest} meses`,
      discount: (percent: number) => `${percent}\u00a0% de descuento`,
      more: (count: number, discount: DiscountRange) =>
        `Más de ${count} marcas con descuentos del ${percentRange(discount)} sobre el precio oficial`,
      moreWithoutOffers: (count: number) => `Más de ${count} marcas`,
      guarantee:
        'Todos los pedidos están cubiertos por nuestra Triple garantía.',
    },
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
  catalogue: {
    heading: 'Lo que podrás comprar en el lanzamiento.',
    body: 'Herramientas de IA, streaming, apps de diseño y seguridad, todo de un mismo vendedor.',
  },
  seller: {
    heading: 'Nos compras directamente a nosotros',
    supportingLine:
      'Los marketplaces te ponen en contacto con vendedores que no conoces. Aquí, el vendedor es Valstara. Nos pagas a nosotros, entregamos tu pedido y, si algo falla, lo resolvemos.',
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
  trust: {
    heading: 'La Triple garantía.',
    name: 'Triple garantía',
    intro: 'Tres promesas en cada pedido.',
    promises: [
      {
        numeral: 'I',
        title: 'Entrega en 24 horas como máximo.',
        line: 'Preparamos cada pedido a mano, de lunes a viernes, y lo entregamos en un máximo de 24 horas desde la compra.',
      },
      {
        numeral: 'II',
        title: 'Tu pago y tus datos, protegidos.',
        line: 'Cifrado de 256 bits en todo el proceso. Gestión de pagos conforme a la norma PCI. Nunca vendemos tus datos.',
      },
      {
        numeral: 'III',
        title: 'Resuelto, sustituido o reembolsado.',
        line: 'Si algo falla en cualquier momento de tu periodo de suscripción, lo resolvemos. Si no podemos resolverlo, lo sustituimos. Si no podemos sustituirlo, te devolvemos el dinero. En ese orden y sin discusiones.',
      },
    ],
    interfaces: [
      [
        'Pedido pagado',
        'Preparado a mano',
        'Entregado en 24 horas como máximo',
      ],
      [
        'Cifrado de 256 bits',
        'Pagos conforme a la norma PCI',
        'Nunca vendemos tus datos',
      ],
      ['Resuelto', 'Sustituido', 'Reembolsado'],
    ],
    prefix: (numeral: string) => `${numeral}. `,
    link: 'Leer la garantía completa',
  },
  faq: {
    heading: 'Preguntas antes de unirte',
    line: '¿No encuentras tu respuesta? Escríbenos. Leemos todos los mensajes.',
    emailAction: 'Escribir a atención al cliente',
    photoAlt: 'La persona que responde en atención al cliente de Valstara',
    card: {
      title: 'Atención al cliente de Valstara',
      responseTime:
        'Intentamos responder en 24–48 horas; hasta 7 días si hay que investigarlo.',
    },
    links: [
      {
        href: '/legit',
        label: '¿Es fiable Valstara? Mira las pruebas',
      },
      {
        href: '/about',
        label: 'Quiénes somos',
      },
    ],
    questions: {
      price: '¿Cómo podéis vender por debajo del precio oficial?',
      company: '¿Valstara es una empresa real?',
      launch: '¿Cuándo abre Valstara?',
      earlyAccess: '¿Quién tiene acceso anticipado?',
      coupons: '¿Cómo funcionan los cupones?',
      giveaway: '¿Cómo funciona el sorteo?',
      cost: '¿Cuánto cuesta unirse?',
      email: '¿Qué hacéis con mi email?',
      delivery: '¿Cuánto tarda la entrega después del lanzamiento?',
      leave: '¿Puedo salir de la lista de espera?',
    },
    answers: {
      price:
        'Compramos a proveedores verificados o adquirimos los productos directamente. No siempre tendremos el precio más bajo de internet, pero todos los pedidos están cubiertos por nuestra Triple garantía: lo resolvemos, lo sustituimos o te devolvemos el dinero.',
      company: (legalLine: string) =>
        `Sí. ${legalLine} Los datos de registro de la empresa, y cómo comprobarlos por tu cuenta, están en valstara.com/legit.`,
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
      delivery: (promise: string) =>
        `${promise} Es la primera promesa de la Triple garantía.`,
      leave:
        'Sí. Todos los emails que enviamos incluyen un enlace para darte de baja con un solo clic.',
    },
  },
  final: {
    heading: (discount: DiscountRange) =>
      `Consigue un ${percentRange(discount)} de descuento sobre el precio oficial cuando abramos`,
    headingWithoutOffers: 'Únete a la lista de espera de Valstara',
    launch: (publicLaunch: string) =>
      `Abrimos para todo el mundo el ${publicLaunch}. Únete y te avisaremos por email.`,
  },
} as const;
