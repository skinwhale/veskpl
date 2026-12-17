// French copy from docs/translations/fr/copy/unsubscribe.md.

export const unsubscribeCopy = {
  meta: {
    title: 'Préférences e-mail',
    description: 'Choisissez les e-mails que vous recevez de Valstara.',
  },
  confirm: {
    heading: 'Choisissez ce que vous arrêtez',
    body: "Le lien d'un e-mail promotionnel arrête les e-mails promotionnels. Le lien d'un e-mail de service arrête tous les e-mails. Vous pouvez aussi quitter complètement la liste d'attente.",
    message: 'Se désabonner de cet e-mail',
    leave: "Quitter la liste d'attente et arrêter tous les e-mails",
  },
  complete: {
    heading: 'Votre choix est enregistré',
    body: 'Nous avons mis à jour votre préférence e-mail.',
  },
  invalid: {
    heading: "Ce lien n'est pas disponible",
    body: "Ce lien de préférences e-mail a expiré ou n'est pas valide.",
  },
  unavailable: {
    heading: "Cela n'a pas fonctionné",
    body: "Votre choix n'a pas été enregistré. Veuillez réessayer.",
    retry: 'Réessayer',
  },
  rateLimitedHeading: 'Veuillez patienter un instant',
  rateLimited: 'Trop de tentatives. Veuillez réessayer dans quelques minutes.',
  invalidInput: "Nous n'avons pas pu traiter cette demande.",
} as const;
