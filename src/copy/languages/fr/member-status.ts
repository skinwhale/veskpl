// French copy from docs/translations/fr/copy/member-status.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

import { signupFormCopy } from './signup.ts';

export const memberStatusCopy = {
  authenticated: {
    body: "Cette page privée affiche les informations de liste d'attente liées à ce lien.",
    confirmedReferrals: 'Parrainages confirmés',
    entries: 'Participations au jeu-concours',
    giveaway: 'Jeu-concours',
    notEntered: 'Aucune participation',
    heading: "Votre statut sur la liste d'attente",
    rank: 'Votre rang',
    rankUnavailable: 'Pas de rang pour le moment',
    status: 'Statut',
    statusValues: {
      verified: 'Adresse confirmée',
    },
    wave: 'Votre accès',
    earlyAccess: 'Accès anticipé',
    earlyAccessNotYet: 'Pas encore',
    wavePending: 'Pas encore attribué',
  },
  referral: {
    copied: 'Lien de parrainage copié.',
    copy: 'Copier le lien de parrainage',
    copyFailed:
      'La copie a échoué. Sélectionnez le lien et copiez-le vous-même.',
    heading: 'Votre lien de parrainage',
    linkLabel: 'Lien de parrainage',
    share: 'Partager le lien',
  },
  rewards: {
    heading: 'Vos bons de réduction',
    empty: (threshold: number) =>
      `Pas encore de bon de réduction. Le premier se débloque à partir de ${threshold} parrainages confirmés.`,
  },
  preferences: {
    heading: 'Préférences',
  },
  survey: {
    heading: 'Mettre à jour vos préférences pour le lancement',
    submit: 'Enregistrer les préférences mises à jour',
  },
  marketing: {
    heading: 'E-mails promotionnels',
    enabled: 'Activés',
    disabled: 'Désactivés',
    wording: marketingOptInCopy.wording,
    turnOn: 'Activer les e-mails promotionnels',
    turnOff: 'Désactiver les e-mails promotionnels',
    saved: 'Votre préférence pour les e-mails promotionnels est mise à jour.',
    paused:
      "Cette préférence n'est pas disponible pour le moment. Réessayez plus tard.",
    invalidInput: "Choisissez une préférence d'e-mail, puis réessayez.",
    challengeFailed: "Le contrôle de sécurité n'a pas abouti. Réessayez.",
    rateLimited: 'Trop de tentatives. Réessayez dans quelques minutes.',
    unavailable:
      "Nous n'avons pas pu enregistrer cette préférence pour le moment. Réessayez plus tard.",
    javaScriptRequired:
      'JavaScript est nécessaire pour effectuer le contrôle de sécurité.',
    sixteen: {
      wording: marketingOptInSixteenCopy.wording,
      affirmation: "J'ai 16 ans ou plus",
      required:
        'Confirmez que vous avez 16 ans ou plus pour activer les e-mails promotionnels.',
    },
    grantPaused:
      'Vous ne pouvez pas activer les e-mails promotionnels pour le moment.',
  },
  giveaway: {
    heading: 'Le jeu-concours',
    body: 'Vous ne participez pas au jeu-concours. Le jeu-concours est réservé aux personnes de 18 ans et plus.',
    bodyHeld:
      'Vous gardez les participations que vous avez déjà. Pour obtenir de nouvelles participations, cochez la case ci-dessous. Le jeu-concours est réservé aux personnes de 18 ans et plus.',
    optIn: signupFormCopy.ageThirteen.giveawayOptIn,
    submit: 'Participer au jeu-concours',
    saved: 'Vous participez au jeu-concours.',
    rulesLink: signupFormCopy.giveawayRulesLink,
    rulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    freeEntry: signupFormCopy.freeEntryDisclosure,
    closed: 'Les participations au jeu-concours sont closes.',
    paused:
      'Vous ne pouvez pas participer au jeu-concours pour le moment. Réessayez plus tard.',
    invalidInput: 'Cochez la case pour participer au jeu-concours.',
    challengeFailed: "Le contrôle de sécurité n'a pas abouti. Réessayez.",
    rateLimited: 'Trop de tentatives. Réessayez dans quelques minutes.',
    unavailable:
      "Nous n'avons pas pu enregistrer votre choix pour le moment. Réessayez plus tard.",
    javaScriptRequired:
      'JavaScript est nécessaire pour effectuer le contrôle de sécurité.',
  },
  dataRights: {
    heading: 'Vos données',
  },
  leave: {
    heading: "Quitter la liste d'attente",
    body: "Valstara n'enverra alors plus aucun e-mail à cette adresse.",
    submit: "Quitter la liste d'attente et arrêter tous les e-mails",
    saved:
      "Vous avez quitté la liste d'attente. Nous n'enverrons plus d'e-mail à cette adresse.",
    invalidInput: "Nous n'avons pas pu traiter cette demande.",
    challengeFailed: "Le contrôle de sécurité n'a pas abouti. Réessayez.",
    rateLimited:
      'Trop de tentatives. Veuillez réessayer dans quelques minutes.',
    unavailable: "Votre choix n'a pas été enregistré. Veuillez réessayer.",
    javaScriptRequired:
      'JavaScript est nécessaire pour effectuer le contrôle de sécurité.',
  },
  left: {
    heading: "Vous avez quitté la liste d'attente",
    body: "Nous n'enverrons plus d'e-mail à cette adresse.",
  },
  disabled: {
    body: "La page membre n'est pas disponible pour le moment. Votre place sur la liste d'attente ne change pas.",
    heading: 'Page membre indisponible',
  },
  meta: {
    description: "Consultez votre statut sur la liste d'attente Valstara.",
    title: "Votre statut sur la liste d'attente",
  },
  recovery: {
    body: 'Demandez un nouveau lien privé par e-mail.',
    challengeFailed: "Le contrôle de sécurité n'a pas abouti. Réessayez.",
    heading: 'Demander un nouveau lien de suivi',
    javaScriptRequired:
      'JavaScript est nécessaire pour effectuer le contrôle de sécurité.',
    sent: 'Si ce lien peut être renouvelé, vous recevrez un nouveau lien par e-mail.',
    submit: 'Recevoir un nouveau lien par e-mail',
  },
} as const;
