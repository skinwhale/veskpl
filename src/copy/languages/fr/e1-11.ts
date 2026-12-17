// French copy from docs/translations/fr/copy/e1-11.md.

export const thinSliceCopy = {
  challengeFailed:
    "Nous n'avons pas pu valider cette inscription. Veuillez réessayer.",
  signupTitle: "Liste d'attente Valstara",
  signupDescription:
    "Rejoignez la liste d'attente Valstara et confirmez votre adresse e-mail pour valider votre place.",
  verifyTitle: 'Confirmez votre adresse e-mail',
  verifyDescription:
    "Confirmez votre adresse e-mail pour la liste d'attente Valstara.",
  invalidInput: 'Saisissez une adresse e-mail valide.',
  rateLimited: 'Trop de tentatives. Réessayez dans quelques minutes.',
  signupComplete:
    'Cherchez votre lien de confirmation dans votre boîte de réception.',
  signupSubmit: "Rejoindre la liste d'attente",
  unavailable:
    "La liste d'attente est temporairement indisponible. Veuillez réessayer bientôt.",
  verificationComplete: 'Votre adresse e-mail est confirmée.',
  verificationInvalid: "Ce lien de confirmation n'est pas disponible.",
  verificationSubject:
    "Confirmez votre adresse e-mail pour la liste d'attente Valstara",
  verificationText: (verificationUrl: string) =>
    `Confirmez votre adresse e-mail pour la liste d'attente\u00a0: ${verificationUrl}`,
} as const;
