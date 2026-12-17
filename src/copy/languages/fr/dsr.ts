// French copy from docs/translations/fr/copy/dsr.md.

export const dsrCopy = {
  title: 'Vos données',
  description:
    "Demandez une copie de vos données ou l'effacement de votre inscription sur la liste d'attente.",
  export: {
    heading: 'Télécharger vos données',
    body: "Confirmez pour télécharger les données que nous détenons sur votre inscription à la liste d'attente.",
    button: 'Télécharger mes données',
    subject: 'Votre lien pour télécharger vos données',
    preheader: 'Confirmez votre demande de téléchargement de vos données.',
  },
  delete: {
    heading: 'Effacer vos données',
    body: "Confirmez pour arrêter le traitement de votre inscription sur la liste d'attente et demander son effacement. La politique de confidentialité explique ce que nous conservons\u00a0: les enregistrements d'attribution des lots, les sauvegardes et les journaux de remise des e-mails.",
    button: "Demander l'effacement",
    subject: "Confirmez votre demande d'effacement",
    preheader:
      "Confirmez votre demande d'effacement de votre inscription sur la liste d'attente.",
  },
  emailBody:
    "Utilisez ce lien pour confirmer votre demande. Il est valable 24 heures. Si vous n'avez rien demandé, vous n'avez rien à faire.",
  accepted:
    "Si cette adresse est inscrite sur la liste d'attente, nous lui enverrons un lien de confirmation par e-mail.",
  pending:
    "Si votre demande d'effacement a été confirmée, le traitement est arrêté et la suppression est en cours.",
  exportUsed:
    "Ce lien a déjà été utilisé. Demandez un autre lien si vous avez besoin d'une nouvelle copie.",
  invalid:
    "Ce lien n'est pas disponible. Demandez un autre lien avec votre adresse e-mail.",
  unavailable:
    'Nous ne pouvons pas traiter cette demande pour le moment. Réessayez dans quelques instants.',
  rateLimited: 'Trop de tentatives. Réessayez dans 15 minutes.',
  challengeFailed: "Cela n'a pas fonctionné. Réessayez.",
  request: "M'envoyer un lien de confirmation",
  email: 'Adresse e-mail',
  noJavaScript: 'Activez JavaScript pour demander un lien de confirmation.',
  privacy: 'Lire la politique de confidentialité',
} as const;
