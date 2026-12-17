// French copy from docs/translations/fr/copy/signup.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

export const signupCopy = {
  pending:
    "Merci. S'il y a une prochaine étape, nous vous l'enverrons par e-mail.",
  referralUnavailable: "Nous n'avons pas pu appliquer ce code de parrainage.",
  paused:
    "Nous ne prenons pas de nouvelles inscriptions pour le moment. Revenez un peu plus tard, la liste d'attente rouvrira bientôt.",
  invalidInput: 'Saisissez une adresse e-mail valide.',
  invalidEmail: 'Saisissez une adresse e-mail valide.',
  blockedDomain:
    "Utilisez une adresse e-mail permanente pour rejoindre la liste d'attente.",
  challengeFailed:
    "Nous n'avons pas pu valider cette demande. Veuillez réessayer.",
  rateLimited: 'Trop de tentatives. Réessayez dans quelques minutes.',
  rateLimitedWait: (minutes: number) =>
    `Trop de tentatives. Réessayez dans ${minutes} ${minutes > 1 ? 'minutes' : 'minute'}.`,
  unavailable:
    "Nous ne pouvons pas prendre d'inscriptions pour le moment. Réessayez dans quelques minutes.",
  internal:
    'Un problème est survenu. Veuillez réessayer dans quelques minutes.',
  formChanged:
    "Ce formulaire a changé depuis que vous l'avez ouvert. Rechargez la page pour afficher le formulaire actuel, puis inscrivez-vous à nouveau.",
} as const;

export const signupFormCopy = {
  javaScriptRequired:
    "JavaScript est nécessaire pour effectuer le contrôle de sécurité et rejoindre la liste d'attente.",
  challengePending: 'Contrôle de sécurité en cours…',
  challengeUnavailable:
    "Nous n'avons pas pu effectuer le contrôle de sécurité. Veuillez réessayer.",
  submitting: "Nous vous ajoutons à la liste d'attente…",
  connection:
    "Nous n'avons pas pu joindre la liste d'attente. Vérifiez votre connexion et réessayez.",
  emailRequired: 'Saisissez votre adresse e-mail.',
  referralToggle: 'Vous avez un code de parrainage\u00a0?',
  referralLabel: 'Code de parrainage',
  marketing: marketingOptInCopy,
  giveawayAgeStatement:
    'Le jeu-concours est réservé aux personnes de 18 ans et plus.',
  ageThirteen: {
    ageStatement: 'Ouvert aux personnes de 13 ans et plus.',
    marketing: marketingOptInSixteenCopy,
    giveawayOptIn: "J'ai 18 ans ou plus, inscrivez-moi au jeu-concours",
  },
  freeEntryDisclosure: "Sans obligation d'achat.",
  giveawayRulesLink: 'Voir le règlement du jeu-concours',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Consultez votre boîte de réception',
  successStep:
    "Si un e-mail de Valstara arrive, ouvrez-le et cliquez sur le lien pour confirmer votre adresse. Rien ne compte tant que vous ne l'avez pas fait.",
  differentAddress: 'Utiliser une autre adresse',
  resendLink: 'Renvoyer le lien',
  barLabel: "Rejoindre la liste d'attente",
  barEmailLabel: 'Adresse e-mail',
  barClose: 'Fermer',
  barConfirmation: 'Consultez votre boîte de réception.',
} as const;
