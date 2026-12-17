// Spanish copy from docs/translations/es/copy/partner-dashboard.md.

import { referralLadderCopy } from './referral-ladder.ts';

export const partnerDashboardCopy = {
  title: 'Panel de partner',
  count: (count: number) => count.toLocaleString('es-ES'),
  description:
    'Consulta las invitaciones, las condiciones y los ajustes de tu colaboración como partner de Valstara.',
  recoveryLink: 'Enviarme un enlace nuevo',
  invalid:
    'Este enlace al panel no está disponible. Pide uno nuevo con la dirección de email de tu colaboración como partner.',
  paused: 'El programa de partners está en pausa.',
  unavailable:
    'Ahora mismo no podemos abrir el panel. Inténtalo de nuevo dentro de unos minutos.',
  invalidSettings:
    'Este formulario de ajustes ha caducado. Vuelve a abrir el enlace de tu panel para tener uno nuevo.',
  limitedSettings:
    'Demasiados intentos. Espera unos minutos y vuelve a abrir el enlace de tu panel.',
  badName:
    'Para mostrar tu nombre, escribe un nombre visible de 200 caracteres como máximo. No incluyas direcciones de email ni direcciones IP.',
  saved: 'Hemos guardado tus ajustes de partner.',
  sharing: {
    heading: 'Tu enlace y tu código de invitación',
    link: 'Enlace de invitación',
    code: 'Código de invitación',
    paused:
      'Tu enlace de partner está en pausa: mientras tu colaboración esté en pausa, no te suma registros nuevos.',
    inactive:
      'Ahora mismo tu enlace de partner no se puede usar para invitaciones nuevas.',
  },
  stats: {
    heading: 'Tus invitaciones',
    confirmed: 'Confirmadas',
    pending: 'Pendientes de confirmar',
    voided: 'Anuladas',
    weekly: 'Registros confirmados por semana',
    week: 'Semana que empieza el (UTC)',
    signups: 'Registros',
    noWeeks: 'Aún no tienes registros confirmados.',
    survey: 'Categorías de la encuesta entre las invitaciones confirmadas',
    category: 'Categoría',
    responses: 'Respuestas',
  },
  leaderboard: {
    heading: 'Clasificación de partners',
    rank: 'Puesto',
    partner: 'Partner',
    confirmed: 'Registros confirmados',
    genericName: 'Partner',
    asOf: 'A fecha de',
    ownRank: 'Tu puesto',
    unranked: 'En esta actualización no tienes puesto.',
    empty: 'En esta actualización no hay posiciones de partners.',
    unavailable: 'Ahora mismo la clasificación no está disponible.',
  },
  rewards: {
    heading: 'Las recompensas por tus invitaciones',
    welcome: (discount: number) =>
      `Las personas que invites ahora reciben un ${discount}\u00a0% de descuento en su primer pedido.`,
  },
  terms: {
    heading: 'Tus condiciones de partner',
    commission:
      'Ganas el 10\u00a0% del valor de los pedidos, en todos los productos, de los clientes que invites durante la campaña previa al lanzamiento. Ese porcentaje se aplica a sus pedidos desde el acceso anticipado hasta un año después del lanzamiento oficial.',
    level:
      'La comisión es de un solo nivel y se aplica a los clientes que invitas directamente.',
    lock: 'Tu comisión reservada a los primeros partners queda fijada durante ese año.',
    timing:
      'La comisión empieza con los pedidos válidos del acceso anticipado, a partir del 12 de septiembre de 2027.',
    date: 'Contrato firmado el',
    version: 'Versión del contrato',
  },
  settings: {
    heading: 'Ajustes',
    displayName: 'Nombre visible',
    nameDisclosure:
      'Si guardas un nombre visible, los demás partners ven tus iniciales en la clasificación. Solo ven tu nombre visible completo si decides compartirlo. Para ocultar las dos cosas, borra el nombre y guarda.',
    confirmName: 'Usar este nombre al compartirlo en la clasificación',
    showOnLeaderboard:
      'Mostrar mi nombre visible en la clasificación de partners',
    nonessentialMail: 'Enviarme los emails opcionales del programa de partners',
    save: 'Guardar ajustes',
  },
  recovery: {
    title: 'Pide un enlace nuevo a tu panel de partner',
    description:
      'Pide un enlace que sustituya el enlace privado a tu panel de partner de Valstara.',
    line: 'Escribe la dirección de email que usaste para tu colaboración como partner.',
    address: 'Dirección de email',
    submit: 'Enviarme un enlace nuevo',
    accepted:
      'Si tu dirección corresponde a una colaboración válida, te enviaremos por email un enlace nuevo a tu panel.',
    challenge: 'No hemos podido confirmar esa petición. Inténtalo de nuevo.',
    invalid: 'Introduce una dirección de email válida.',
    limited:
      'Demasiadas peticiones. Inténtalo de nuevo dentro de unos minutos.',
    unavailable:
      'Ahora mismo no podemos recibir peticiones de enlace. Inténtalo de nuevo dentro de unos minutos.',
  },
  kit: {
    heading: 'Tu kit de materiales',
    line: 'Comparte tu enlace con un código QR, un folleto impreso o un mensaje ya escrito. Todos llevan tu propio enlace y tu propio código.',
    qrHeading: 'Código QR',
    qrLabel: (link: string) => `Código QR de ${link}`,
    downloadPng: 'Descargar el código QR en PNG',
    downloadSvg: 'Descargar el código QR en SVG',
    flyerHeading: 'Folleto para imprimir',
    flyerLine:
      'Un folleto de una página con tu código QR, tu código y la oferta de bienvenida, para papel A4 o US Letter.',
    flyerAction: 'Abrir mi folleto para imprimir',
    messagesHeading: 'Mensajes ya escritos',
    messagesLine:
      'Copia un mensaje y publícalo donde compartas. Tu enlace y tu código ya están puestos.',
    downloadsHeading: 'Archivos y vídeos',
    fileKind: {
      image: 'Imagen',
      pdf: 'PDF',
    },
    video: 'Vídeo',
  },
  flyer: {
    title: 'Folleto de partner',
    description: 'Imprime tu folleto de partner de Valstara.',
    heading: 'Únete a la lista de espera de Valstara',
    line: 'Valstara vende bienes digitales directamente, con la Triple garantía.',
    scan: 'Escanea el código o visita',
    code: 'Código de invitación',
    perk: (percent: number) =>
      `Únete con este código y confirma tu email para conseguir acceso anticipado y al menos un ${percent}\u00a0% de descuento en tu primer pedido. ${referralLadderCopy.earlyAccessOpens}`,
    printHeading: 'Imprime este folleto',
    printLine:
      'Imprime esta página en papel A4 o US Letter. El folleto cabe en una página, y no se imprime nada más de esta página.',
    back: 'Volver a tu panel',
  },
  welcome: {
    subject: 'Tu colaboración como partner de Valstara está activa',
    preheader: 'Tu panel, tu enlace, tu código y tu kit de materiales.',
    firstLine:
      'Tu colaboración como partner de Valstara está activa, y tu enlace y tu código ya cuentan los nuevos registros a tu favor.',
    dashboard:
      'Tu panel privado muestra tus registros confirmados, tu kit de materiales y tus ajustes. Este enlace es válido durante 30 días, y puedes pedir uno nuevo desde el panel cuando quieras.',
    checklist: 'Tres pasos para empezar:',
    steps: [
      '1. Consigue tu código: lo tienes abajo y en tu panel.',
      '2. Compártelo una vez: publica un mensaje de tu kit de materiales o imprime tu folleto.',
      '3. Mira tu primer registro confirmado: aparece en tu panel cuando la persona a la que has invitado confirme su email.',
    ],
    kitFiles: 'En tu panel también tienes archivos y vídeos para compartir.',
    code: (code: string) => `Código: ${code}`,
    link: (link: string) => `Enlace: ${link}`,
    action: 'Abrir mi panel de partner',
    flyer: 'Abrir mi folleto para imprimir',
  },
  mail: {
    subject: 'Tu nuevo enlace al panel de partner de Valstara',
    preheader: 'Abre tu panel de partner privado.',
    body: 'Este enlace privado es válido durante 30 días. Sustituye el enlace al panel que tenías antes.',
    action: 'Abrir mi panel de partner',
  },
} as const;
