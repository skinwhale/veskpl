// French copy from docs/translations/fr/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Confirmez votre adresse e-mail',
    next: 'Nous vous montrerons ensuite votre place et votre lien de parrainage.',
    submit: "Confirmer l'adresse e-mail",
  },
  complete: 'Votre adresse e-mail est confirmée.',
  completeNext:
    'Votre place est confirmée. Partagez votre lien pour gagner des récompenses de parrainage.',
  completeNextNoReferral: 'Votre place est confirmée.',
  invalid: "Ce lien de confirmation n'est pas disponible.",
  invalidHeading: 'Demander un nouveau lien',
  meta: {
    description:
      "Confirmez votre adresse e-mail pour la liste d'attente Valstara.",
    title: 'Confirmez votre adresse e-mail',
  },
  referral: {
    label: 'Votre lien de parrainage',
    link: 'Partagez votre lien de parrainage',
    linkLabel: 'Lien de parrainage',
    copy: 'Copier le lien',
    copied: 'Lien copié.',
    copyFailed: 'Sélectionnez le lien et copiez-le vous-même.',
    share: 'Partager le lien',
  },
  resend: {
    emailLabel: 'Adresse e-mail',
    javaScriptRequired:
      'JavaScript est nécessaire pour effectuer le contrôle de sécurité et demander un nouveau lien.',
    submit: 'Demander un nouveau lien',
  },
  status: {
    label: "Votre statut sur la liste d'attente",
    link: 'Voir votre statut',
  },
} as const;
