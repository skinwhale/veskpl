// French copy from docs/translations/fr/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

export const landingCopy = {
  meta: {
    title: "Rejoignez la liste d'attente Valstara",
    description:
      "Rejoignez la liste d'attente de Valstara, un vendeur direct de biens numériques.",
  },
  hero: {
    headingWithoutOffers: "Des abonnements et des outils d'IA moins chers",
    note: 'Inscription gratuite. Aucune carte bancaire requise.',
  },
  // FOUNDER-INPUT P-010
  countdown: {
    days: 'Jours',
    hours: 'Heures',
    minutes: 'Minutes',
    seconds: 'Secondes',
    live: 'Velskins est en ligne',
    launchingOn: (date: string) => `Lancement le ${date}`,
  },
  form: {
    label: 'Adresse e-mail',
    placeholder: 'vous@example.com',
    submit: "Rejoindre la liste d'attente",
  },
  paused: {
    heading: 'Les inscriptions sont suspendues',
    body: "Nous ne prenons pas de nouvelles inscriptions pour le moment. Revenez un peu plus tard, la liste d'attente rouvrira bientôt.",
  },
  how: {
    heading: 'Inscrivez-vous en deux étapes.',
    headingLine: 'Partagez ensuite votre lien pour gagner des récompenses.',
    headingLineWithoutReferrals: 'Guettez ensuite notre e-mail.',
    steps: ['Saisissez votre adresse e-mail', 'Confirmez votre adresse e-mail'],
    joinLine:
      "L'inscription est gratuite. Sans carte bancaire et sans mot de passe.",
    confirmLine: 'Suivez le lien de notre e-mail pour confirmer votre place.',
    illustration: {
      join: "S'inscrire",
      confirmSubject: 'Confirmez votre place',
      confirmSender: "Liste d'attente Valstara",
      confirm: 'Confirmer',
    },
  },
  rewards: {
    heading: 'Des récompenses pour les membres.',
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      `${rules.prizeCount} ${rules.prizeCount > 1 ? 'lots' : 'lot'} d'une valeur d'environ ${rules.prizeApproxRetailValueEur.toLocaleString('fr-FR')}\u00a0€ chacun`,
    draw: (date: string) => `Tirage au sort le ${date}`,
    legacyEntries:
      '1 participation quand vous confirmez, et 1 de plus pour chaque ami qui confirme.',
    legacyOwnEntry: '1 participation quand vous confirmez.',
    legacyOwnEntryCondition:
      'Les membres inscrits sous la règle des 13 ans et plus doivent aussi donner leur accord pour le jeu-concours.',
    legacyFriendEntryCondition:
      'Les amis inscrits sous la règle des 13 ans et plus doivent donner leur accord pour le jeu-concours au plus tard à leur confirmation.',
    optInEntry:
      'Confirmez votre adresse e-mail et cochez la case séparée du jeu-concours pour obtenir 1 participation.',
    friendOptInRequired:
      'Obtenez 1 participation de plus par ami qui confirme et qui a donné son accord au plus tard à sa confirmation.',
    friendOptInOptional:
      "Obtenez 1 participation de plus par ami qui confirme. L'accord de votre ami est facultatif.",
    freeEntry: "Sans obligation d'achat",
    age: '18 ans et plus',
    rulesLink: 'Lire le règlement du jeu-concours',
    verifiedOnly:
      'Un parrainage compte dès que votre ami confirme son adresse e-mail.',
    leaderboardLink: 'Voir le classement',
  },
  faq: {
    heading: 'Vos questions avant de vous inscrire',
    line: 'Vous ne trouvez pas votre réponse\u00a0? Écrivez-nous. Nous lisons chaque message.',
    emailAction: "Écrire à l'assistance",
    questions: {
      launch: 'Quand Valstara ouvre-t-il\u00a0?',
      giveaway: 'Comment fonctionne le jeu-concours\u00a0?',
      cost: "Combien coûte l'inscription\u00a0?",
      email: 'Que faites-vous de mon adresse e-mail\u00a0?',
      leave: "Puis-je quitter la liste d'attente\u00a0?",
    },
    answers: {
      launch: (month: string) =>
        `Le lancement officiel a lieu en ${month}. Rejoignez la liste d'attente et nous vous écrirons à l'ouverture de la boutique.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Il y a ${prizeCount} lots. Chacun est un ensemble de biens numériques d'une valeur d'environ ${valueEur.toLocaleString('fr-FR')}\u00a0€. Sans obligation d'achat, 18 ans et plus, un lot par personne. Consultez le règlement du jeu-concours.`,
      cost: "Rien. L'inscription à la liste d'attente est gratuite, et vous n'avez pas besoin de carte bancaire.",
      email:
        "Nous l'enregistrons pour gérer votre place sur la liste d'attente et vous envoyer votre lien de confirmation et les nouvelles du lancement. Nos prestataires d'e-mail la traitent pour vous remettre ces messages. Notre politique de confidentialité explique comment nous l'utilisons et la conservons.",
      leave:
        'Oui. Chaque e-mail que nous envoyons contient un lien de désabonnement en un clic.',
    },
  },
  final: {
    headingWithoutOffers: "Rejoignez la liste d'attente Valstara",
    launch: (month: string) =>
      `Nous ouvrons à tous en ${month}. Inscrivez-vous et nous vous écrirons.`,
  },
} as const;
