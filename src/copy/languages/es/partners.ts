// Spanish copy from docs/translations/es/copy/partners.md.

import { signupCopy, signupFormCopy } from './signup.ts';

export const partnersCopy = {
  programme: {
    eyebrow: 'Programa de partners',
    cardHeading: 'Solicita ser partner',
    cardBody:
      'Cuéntanos dónde compartirías Valstara. Quien fundó Valstara revisa a mano cada solicitud.',
    apply: 'Solicita entrar en el programa de partners',
  },
  apply: {
    title: 'Solicita entrar en el programa de partners',
    description:
      'Solicita promocionar la campaña previa al lanzamiento de Valstara con tu propio enlace y tu propio código.',
    heading: 'Solicita entrar en el programa de partners',
    line: 'Cuéntanos cómo compartirías Valstara. Quien fundó Valstara revisa a mano cada solicitud.',
    noJavaScript:
      'Activa JavaScript para completar la comprobación de seguridad y enviar tu solicitud.',
    summaryLink: 'Leer cómo funciona el programa de partners',
    fields: {
      fullName: 'Nombre y apellidos',
      emailAddress: 'Dirección de email',
      emailAddressDescription:
        'Te enviamos un enlace de confirmación a esta dirección.',
      country: 'País de residencia',
      countryPrompt: 'Elige tu país',
      countryDescription: 'Solo lo usamos para el contrato de partner.',
      partnerType: 'Tipo de partner',
      typePrompt: 'Elige un tipo',
      types: {
        standard: 'Estándar',
        student_ambassador: 'Ambassador estudiantil',
        creator: 'Creator',
      },
      channels: 'Canales principales de promoción',
      channelOptions: {
        tiktok: 'TikTok',
        youtube: 'YouTube',
        instagram: 'Instagram',
        x: 'X',
        discord: 'Discord',
        telegram_whatsapp: 'Grupos de Telegram o WhatsApp',
        newsletter_blog: 'Newsletter o blog',
        campus_offline: 'Campus o en persona',
        other: 'Otro',
      },
      handles: 'Perfiles o enlaces',
      handlesDescription:
        'Al menos uno. Si son varios, sepáralos con comas o espacios.',
      audienceSize: 'Tamaño aproximado de tu audiencia',
      audiencePrompt: 'Elige un rango',
      audienceOptions: {
        under_1k: 'Menos de 1000',
        '1k_10k': 'De 1000 a 10.000',
        '10k_50k': 'De 10.000 a 50.000',
        '50k_150k': 'De 50.000 a 150.000',
        '150k_plus': '150.000 o más',
      },
      promotionPlan: '¿Cómo vas a promocionar Valstara?',
      promotionPlanDescription: 'Hasta 500 caracteres.',
      requestedCode: 'Código que prefieres',
      requestedCodeDescription:
        'De 4 a 16 letras y números. Quien fundó Valstara puede cambiarlo al aprobar tu solicitud.',
      university: 'Universidad o centro de estudios',
      universityDescription: 'Obligatorio para ambassadors estudiantiles.',
      studentEmail: 'Email de estudiante',
      studentEmailDescription: 'Opcional, para ambassadors estudiantiles.',
      companyName: 'Nombre de la empresa',
      companyNameDescription: 'Opcional, si lo solicitas como empresa.',
      age: 'Tengo 18 años o más.',
      terms:
        'Acepto el resumen del programa de partners y la política de privacidad.',
      privacyLink: 'Leer la política de privacidad',
    },
    membership: {
      waitlist:
        'Al confirmar tu solicitud, también te unes a la lista de espera de Valstara.',
      waitlistAndGiveaway:
        'Al confirmar tu solicitud, también te unes a la lista de espera de Valstara y participas en el sorteo.',
      waitlistThenGiveaway:
        'Al confirmar tu solicitud, también te unes a la lista de espera de Valstara. No participas en el sorteo, que es solo para personas de 18 años o más: cuando hayas confirmado, puedes participar desde tu página personal.',
    },
    ageStatement: 'Para personas de 18 años o más.',
    freeEntryDisclosure: signupFormCopy.freeEntryDisclosure,
    giveawayRulesLink: signupFormCopy.giveawayRulesLink,
    giveawayRulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    submit: 'Enviar solicitud',
    errors: {
      required: 'Rellena este campo.',
      too_long: 'El texto es más largo de lo que permite el formulario.',
      invalid: 'Revisa este campo.',
      blocked_domain: signupCopy.blockedDomain,
      format: 'Usa de 4 a 16 letras y números, sin espacios.',
      blocked: 'Este código no se puede usar.',
      taken: 'Este código ya está en uso.',
    },
    alternatives: 'Estos códigos están disponibles:',
    refused: 'Revisa los campos marcados y vuelve a enviar tu solicitud.',
    challengeFailed:
      'No hemos podido confirmar esa petición. Inténtalo de nuevo.',
    rateLimited:
      'Hay demasiadas solicitudes desde esta conexión. Espera unos minutos e inténtalo de nuevo.',
    unavailable:
      'Ahora mismo no podemos recibir solicitudes. Inténtalo de nuevo dentro de unos minutos.',
    paused:
      'Las solicitudes al programa de partners están en pausa. Vuelve más tarde.',
    pausedHeading: 'Las solicitudes están en pausa',
    accepted: {
      heading: 'Revisa tu email',
      line: 'Si esta dirección puede presentar una solicitud, le hemos enviado un enlace de confirmación. Tu solicitud cuenta en cuanto la confirmas.',
    },
    confirm: {
      heading: 'Confirma tu solicitud',
      line: 'Confírmala para enviar tu solicitud a quien fundó Valstara, que la revisará.',
      button: 'Confirmar mi solicitud',
    },
    confirmed: {
      heading: 'Solicitud recibida',
      line: 'Gracias. Quien fundó Valstara revisa a mano cada solicitud y responde por email.',
    },
    invalid: {
      heading: 'Este enlace no está disponible',
      line: 'Vuelve a presentar tu solicitud para recibir un enlace de confirmación nuevo.',
      apply: 'Volver a solicitar',
    },
  },
  email: {
    confirm: {
      subject: 'Confirma tu solicitud de partner de Valstara',
      preheader: 'Confirma tu dirección de email para enviar tu solicitud.',
      firstLine: 'Confirma tu solicitud de partner de Valstara.',
      body: 'Usa el enlace de abajo para confirmar tu dirección de email. Tu solicitud cuenta en cuanto lo hagas, y al confirmar también te unes a la lista de espera de Valstara. Si no has enviado ninguna solicitud, ignora este email.',
      action: 'Confirmar mi solicitud',
    },
    received: {
      subject: 'Hemos recibido tu solicitud de partner de Valstara',
      preheader: 'Quien fundó Valstara revisa a mano cada solicitud.',
      firstLine: 'Tenemos tu solicitud de partner.',
      body: 'Quien fundó Valstara revisa a mano cada solicitud y responde por email. Por ahora no tienes que hacer nada más.',
      action: 'Leer cómo funciona el programa de partners',
    },
    approved: {
      subject: 'Tu solicitud de partner de Valstara está aprobada',
      preheader: 'El siguiente paso es tu contrato de partner.',
      firstLine: 'Tu solicitud de partner está aprobada.',
      body: 'En breve recibirás tu contrato por email desde signfree.io. Tu código y tu enlace se activan cuando registremos tu contrato firmado, y te avisaremos por email cuando ocurra.',
      action: 'Leer cómo funciona el programa de partners',
    },
    rejected: {
      subject: 'Tu solicitud de partner de Valstara',
      preheader: 'Gracias por presentar tu solicitud al programa de partners.',
      firstLine:
        'Gracias por presentar tu solicitud al programa de partners de Valstara.',
      body: 'Esta vez no podemos ofrecerte una colaboración. Tu plaza en la lista de espera no cambia, y puedes volver a presentar tu solicitud más adelante.',
    },
    invite: {
      subject:
        'Una invitación para solicitar entrar en el programa de partners de Valstara',
      preheader: 'Puedes solicitar promocionar Valstara con tu propio código.',
      firstLine: (threshold: number) =>
        `${threshold} personas a las que has invitado han confirmado su plaza en la lista de espera de Valstara.`,
      body: 'Te invitamos a solicitar entrar en el programa de partners de Valstara. Los partners promocionan Valstara con su propio enlace y su propio código, y pueden ganar una comisión cuando se abra el acceso anticipado. La página del programa explica las condiciones.',
      review:
        'El enlace para presentar tu solicitud ya rellena tu dirección de email. Quien fundó Valstara revisa a mano cada solicitud.',
      action: 'Solicitar entrar en el programa de partners',
      programme: 'Leer cómo funciona el programa de partners',
    },
    firstSignup: {
      subject: 'Tu primer registro confirmado como partner',
      preheader:
        'Una persona a la que has invitado ha confirmado su dirección de email.',
      firstLine: 'Ya tienes tu primer registro confirmado como partner.',
      body: 'Una persona que se registró con tu enlace o tu código de partner ha confirmado su dirección de email, así que ya cuenta en tus registros confirmados.',
      dashboard:
        'Tu panel privado muestra tus cifras. Lo abres con el enlace de tu email de bienvenida como partner. Si ya no tienes ese enlace, puedes pedir uno nuevo.',
      action: 'Pedir un enlace nuevo a mi panel',
    },
    digest: {
      subject: (period: string) =>
        `Tu resumen de partner de Valstara: ${period}`,
      preheader:
        'Tus registros confirmados, tu puesto y cómo crece la lista de espera, con unas líneas de quien fundó Valstara.',
      firstLine: (period: string) =>
        `Aquí tienes tu resumen de partner de Valstara: ${period}.`,
      monthLabel: (month: string, year: number) => `${month} de ${year}`,
      weekLabel: (week: number, year: number) => `semana ${week} de ${year}`,
      months: [
        'enero',
        'febrero',
        'marzo',
        'abril',
        'mayo',
        'junio',
        'julio',
        'agosto',
        'septiembre',
        'octubre',
        'noviembre',
        'diciembre',
      ],
      noteHeading: 'Unas líneas de quien fundó Valstara:',
      confirmedInPeriod: (period: string, count: number) =>
        `Registros confirmados (${period}): ${count.toLocaleString('es-ES')}`,
      confirmedTotal: (count: number) =>
        `Registros confirmados en total: ${count.toLocaleString('es-ES')}`,
      rank: (rank: number, asOf: string) =>
        `Tu puesto en la clasificación de partners: ${rank} (a fecha de ${asOf})`,
      unranked: (asOf: string) =>
        `No tienes puesto en la clasificación de partners (a fecha de ${asOf}).`,
      rankUnavailable:
        'Ahora mismo la clasificación de partners no está disponible.',
      categories: 'Categorías de la encuesta entre tus registros confirmados:',
      category: (label: string, count: number) =>
        `${label}: ${count.toLocaleString('es-ES')}`,
      waitlistInPeriod: (period: string, count: number) =>
        `Personas que confirmaron su plaza en la lista de espera (${period}): ${count.toLocaleString('es-ES')}`,
      waitlistTotal: (count: number) =>
        `Personas con una plaza confirmada en la lista de espera: ${count.toLocaleString('es-ES')}`,
      dashboard:
        'Tu panel privado muestra tus cifras. Lo abres con el enlace de tu email de bienvenida como partner. Si ya no tienes ese enlace, puedes pedir uno nuevo.',
      choice:
        'Recibes este resumen porque elegiste recibir los emails opcionales del programa de partners. Si te das de baja, solo desactivas esa opción: tu colaboración como partner, tu plaza en la lista de espera y tus demás emails de partner no cambian.',
      action: 'Pedir un enlace nuevo a mi panel',
    },
    announcement: {
      preheader: 'Un aviso del programa de partners de Valstara.',
      dashboard:
        'Tu panel privado muestra tus cifras. Lo abres con el enlace de tu email de bienvenida como partner. Si ya no tienes ese enlace, puedes pedir uno nuevo.',
      choice:
        'Recibes este aviso porque elegiste recibir los emails opcionales del programa de partners. Si te das de baja, solo desactivas esa opción: tu colaboración como partner, tu plaza en la lista de espera y tus demás emails de partner no cambian.',
      action: 'Pedir un enlace nuevo a mi panel',
    },
  },
} as const;
