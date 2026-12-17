// Spanish copy from docs/translations/es/copy/dsr.md.

export const dsrCopy = {
  title: 'Tus datos',
  description:
    'Pide una copia de tus datos o borra tu registro en la lista de espera.',
  export: {
    heading: 'Descarga tus datos',
    body: 'Confirma para descargar los datos que guardamos sobre tu registro en la lista de espera.',
    button: 'Descargar mis datos',
    subject: 'Tu enlace para descargar tus datos',
    preheader: 'Confirma tu solicitud para descargar tus datos.',
  },
  delete: {
    heading: 'Borra tus datos',
    body: 'Al confirmar, dejamos de tratar tu registro en la lista de espera y pides su borrado. La política de privacidad explica qué registros de la adjudicación de premios, copias de seguridad y registros de envío conservamos.',
    button: 'Pedir el borrado',
    subject: 'Confirma tu solicitud de borrado',
    preheader:
      'Confirma tu solicitud para borrar tu registro en la lista de espera.',
  },
  emailBody:
    'Usa este enlace para confirmar tu solicitud. Es válido durante 24 horas. Si no la has pedido tú, no tienes que hacer nada.',
  accepted:
    'Si esta dirección tiene un registro en la lista de espera, te enviaremos por email un enlace de confirmación.',
  pending:
    'Si confirmaste tu solicitud de borrado, ya hemos dejado de tratar tus datos y el borrado está en curso.',
  exportUsed:
    'Este enlace ya se ha usado. Pide otro enlace si necesitas una copia nueva.',
  invalid:
    'Este enlace no está disponible. Pide otro enlace con tu dirección de email.',
  unavailable:
    'Ahora mismo no podemos completar esta solicitud. Vuelve a intentarlo en unos minutos.',
  rateLimited: 'Demasiados intentos. Vuelve a intentarlo dentro de 15 minutos.',
  challengeFailed: 'No se ha podido enviar. Vuelve a intentarlo.',
  request: 'Enviarme un enlace de confirmación',
  email: 'Dirección de email',
  noJavaScript: 'Activa JavaScript para pedir un enlace de confirmación.',
  privacy: 'Leer la política de privacidad',
} as const;
