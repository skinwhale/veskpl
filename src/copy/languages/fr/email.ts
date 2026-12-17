// French copy from docs/translations/fr/copy/email.md.

import { layoutCopy } from './layout.ts';

export const emailCopy = {
  senderName: 'Valstara',
  wordmark: layoutCopy.siteName,
  footer: {
    legalLine: layoutCopy.legalLine,
    supportEmail: layoutCopy.supportEmail,
  },
  seed: {
    subject: (marker: string) => `Test de distribution Valstara ${marker}`,
    text: (marker: string) =>
      `Test de distribution Valstara ${marker}. Cette boîte aux lettres sert à surveiller la distribution des e-mails.`,
    broadcastText: (marker: string, url: string) =>
      `Test d'envoi groupé Valstara ${marker}. Lien\u00a0: ${url}`,
    broadcastHtml: (marker: string, url: string) =>
      `<p>Test d'envoi groupé Valstara ${marker}.</p><a href="${url}">Valstara</a>`,
  },
  unsubscribe: 'Se désabonner des e-mails de Valstara',
  status: "Voir votre statut sur la liste d'attente",
  referral: 'Votre lien de parrainage',
  trust: 'Comment fonctionne Valstara',
  rules:
    "Lire le règlement du jeu-concours qui s'applique à ces participations",
  verify: {
    subject: 'Confirmez votre adresse e-mail pour Valstara',
    preheader:
      "Confirmez votre adresse e-mail pour rejoindre la liste d'attente.",
    firstLine: 'Confirmez votre adresse e-mail pour Valstara.',
    body: "Utilisez le lien ci-dessous pour confirmer votre place sur la liste d'attente.",
    action: 'Confirmer mon adresse e-mail',
  },
  reminder: {
    subject: 'Rappel\u00a0: confirmez votre adresse e-mail pour Valstara',
    preheader:
      "Confirmez votre adresse si vous voulez toujours rejoindre la liste d'attente.",
    firstLine: "Votre adresse e-mail pour Valstara n'est pas encore confirmée.",
    body: "Utilisez le lien ci-dessous si vous voulez toujours rejoindre la liste d'attente.",
    action: 'Confirmer mon adresse e-mail',
  },
  welcome: {
    subject: "Bienvenue sur la liste d'attente Valstara",
    preheader:
      'Votre lien de suivi, votre lien de parrainage et vos informations actuelles.',
    firstLine: "Votre place sur la liste d'attente Valstara est confirmée.",
    body: 'Vos informations actuelles figurent ci-dessous. Elles peuvent changer à mesure que vos amis parrainés confirment leur adresse.',
    referredByMember:
      "Vous avez rejoint la liste grâce à l'invitation d'un ami. Si vous voulez faire de même, voici votre propre lien.",
  },
  milestone: {
    subject: 'Vos récompenses de parrainage Valstara',
    preheader: 'Vos bons de réduction et votre accès anticipé, à ce jour.',
    firstLine: 'Voici où en sont vos récompenses de parrainage.',
  },
  statusLink: {
    subject: "Votre lien de suivi de la liste d'attente Valstara",
    preheader:
      "Votre lien privé pour consulter votre statut sur la liste d'attente.",
    firstLine: "Voici votre lien privé de suivi sur la liste d'attente.",
    body: "Ce lien expire 30 jours après son émission. S'il a expiré, vous pouvez en demander un autre.",
  },
  receipt: {
    subject: 'Votre reçu de participation au jeu-concours Valstara',
    preheader:
      "Vos participations et la version du règlement qui s'y applique.",
    firstLine: 'Vos participations au jeu-concours sont enregistrées.',
    count: (entries: number, version: string) =>
      `Vous avez ${entries} ${entries > 1 ? 'participations' : 'participation'} selon la version ${version} du règlement.`,
  },
  winner: {
    subject: "Réponse requise pour l'attribution provisoire de votre lot",
    preheader:
      'Effectuez les vérifications prévues pour les gagnants avant la date limite de réponse.',
    firstLine: 'Vous avez provisoirement gagné au jeu-concours Valstara.',
    deadline: (date: Date) =>
      `Répondez au plus tard le ${date.toISOString()} pour effectuer les vérifications prévues pour les gagnants à la section 9 du règlement du jeu-concours.`,
    action: "Répondre à l'attribution provisoire de votre lot",
  },
  weekly: {
    subject: "Votre point hebdomadaire sur la liste d'attente Valstara",
    preheader: 'Le classement de la semaine par parrainages confirmés.',
    firstLine: "Voici le point de la semaine sur la liste d'attente Valstara.",
    leaderboardHeading: 'Les 10 premiers par parrainages confirmés',
    snapshotAsOf: (asOf: string) => `Classement au ${asOf}.`,
    empty: 'Aucun parrainage confirmé ne figure encore au classement.',
    entry: (rank: number, handle: string, count: number) =>
      `${rank}. ${handle}\u00a0: ${count} ${count > 1 ? 'parrainages confirmés' : 'parrainage confirmé'}`,
    noteHeading: 'Un mot du fondateur\u00a0:',
  },
} as const;
