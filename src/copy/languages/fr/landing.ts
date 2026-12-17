// French copy from docs/translations/fr/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

interface DiscountRange {
  readonly minimum: number;
  readonly maximum: number;
}

const percentRange = ({ minimum, maximum }: DiscountRange) =>
  `${minimum}–\u2060${maximum}\u00a0%`;

export const landingCopy = {
  meta: {
    title: "Rejoignez la liste d'attente Valstara",
    description:
      "Rejoignez la liste d'attente de Valstara, un vendeur direct de biens numériques qui offre la Triple garantie.",
  },
  hero: {
    heading: (discount: DiscountRange) =>
      `${discount.minimum}–${discount.maximum}\u00a0% de réduction sur les abonnements et les outils d'IA`,
    headingWithoutOffers: "Des abonnements et des outils d'IA moins chers",
    leadProviders: ['ChatGPT', 'Netflix', 'Spotify'],
    lead: (providers: readonly string[], more: number) =>
      `${providers.join(', ')} et ${more}+ autres produits sous le prix public, tous\u00a0couverts par notre Triple garantie. Nous résolvons le problème, remplaçons le produit ou vous remboursons.`,
    note: 'Inscription gratuite. Aucune carte bancaire requise.',
    earlyAccess: (members: string, referrals: number) =>
      `Accès anticipé pour les ${members} premiers membres, ou pour toute personne qui parraine ${referrals} ${referrals > 1 ? 'amis' : 'ami'}.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Accès anticipé pour les ${members} premiers membres.`,
    cards: {
      name: (service: string, plan: string) => `${service} ${plan}`,
      terms: (shortest: number, longest: number) =>
        shortest === longest
          ? `${longest} mois`
          : `${shortest}–${longest} mois`,
      discount: (percent: number) => `${percent}\u00a0% de réduction`,
      more: (count: number, discount: DiscountRange) =>
        `Plus de ${count} marques, ${percentRange(discount)} sous le prix public`,
      moreWithoutOffers: (count: number) => `Plus de ${count} marques`,
      guarantee: 'Chaque commande est couverte par notre Triple garantie.',
    },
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
  catalogue: {
    heading: 'Ce que vous pourrez acheter au lancement.',
    body: "Outils d'IA, streaming, applications de design et sécurité, le tout chez un seul vendeur.",
  },
  seller: {
    heading: 'Vous achetez directement chez nous',
    supportingLine:
      "Les places de marché vous mettent en relation avec des vendeurs que vous ne connaissez pas. Ici, le vendeur, c'est Valstara. Vous nous payez, nous livrons votre commande et, en cas de problème, nous le résolvons.",
  },
  how: {
    heading: 'Inscrivez-vous en deux étapes.',
    headingLine: 'Partagez ensuite votre lien pour gagner des récompenses.',
    headingLineWithoutReferrals: 'Guettez ensuite notre e-mail.',
    steps: [
      'Saisissez votre adresse e-mail',
      'Confirmez votre adresse e-mail',
      'Partagez votre lien',
    ],
    joinLine:
      "L'inscription est gratuite. Sans carte bancaire et sans mot de passe.",
    confirmLine: 'Suivez le lien de notre e-mail pour confirmer votre place.',
    shareLine: (target: number, members: string) =>
      `Vous n'êtes pas parmi les ${members} premiers\u00a0? Parrainez ${target} ${target > 1 ? 'amis qui confirment' : 'ami qui confirme'} et vous aurez vous aussi l'accès anticipé.`,
    inboxHeading: 'Surveillez votre boîte de réception',
    inboxLine: "Nous vous écrivons dès l'ouverture de l'accès anticipé.",
    illustration: {
      join: "S'inscrire",
      confirmSubject: 'Confirmez votre place',
      confirmSender: "Liste d'attente Valstara",
      confirm: 'Confirmer',
      progress: (count: number, target: number) =>
        `Amis confirmés\u00a0: ${count} sur ${target}`,
      earlyAccessSubject: "L'accès anticipé est ouvert",
    },
  },
  rewards: {
    heading: 'Des récompenses pour les membres.',
    supporting: {
      referrals: (discount: DiscountRange) =>
        `Tout le monde profite de ${percentRange(discount)} de réduction sur le prix public. Parrainez des amis pour obtenir encore plus.`,
      referralsWithoutOffers:
        "Parrainez des amis pour obtenir l'accès anticipé et des réductions supplémentaires.",
      giveaway: "L'accès anticipé et un jeu-concours.",
      access: "L'accès anticipé.",
    },
    accessHeading: "Obtenez l'accès anticipé",
    accessLine:
      'Il existe deux façons de commander avant le lancement officiel. Une seule suffit.',
    accessLineAlone: 'Commandez avant le lancement officiel.',
    firstMembers: (members: string) =>
      `Faites partie des ${members} premiers membres`,
    firstMembersLine: 'Inscrivez-vous et confirmez votre adresse e-mail.',
    or: 'ou',
    referralAccess: (count: number) =>
      count === 1 ? 'Parrainez 1 ami' : `Parrainez ${count} amis`,
    referralAccessLine:
      "Vos amis s'inscrivent avec votre lien et confirment leur adresse e-mail.",
    couponHeading: (maximum: number) =>
      `Jusqu'à ${maximum}\u00a0% de réduction en plus`,
    couponLine:
      'Parrainez des amis pour gagner des bons de réduction, en plus de nos prix déjà réduits.',
    couponEquation: {
      price: 'Notre prix réduit',
      coupon: (maximum: number) =>
        `Bon de réduction, jusqu'à ${maximum}\u00a0% en moins`,
      total: 'Vous payez encore moins',
    },
    couponScale: 'Parrainages confirmés',
    couponStep: (count: number, percent: string) =>
      `${percent} dès ${count} parrainages confirmés`,
    couponAt: (count: number) => `${count} parrainages`,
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
  trust: {
    heading: 'La Triple garantie.',
    name: 'Triple garantie',
    intro: 'Trois promesses pour chaque commande.',
    promises: [
      {
        numeral: 'I',
        title: 'Livré sous 24 heures.',
        line: "Nous préparons chaque commande à la main, du lundi au vendredi, et la livrons dans les 24 heures qui suivent l'achat.",
      },
      {
        numeral: 'II',
        title: 'Votre paiement et vos données, protégés.',
        line: 'Chiffrement 256 bits à chaque étape. Traitement des paiements conforme à la norme PCI. Nous ne vendons jamais vos données.',
      },
      {
        numeral: 'III',
        title: 'Résolu, remplacé ou remboursé.',
        line: "Si un problème survient à n'importe quel moment de votre période d'abonnement, nous le résolvons. Si nous ne pouvons pas le résoudre, nous remplaçons le produit. Si nous ne pouvons pas le remplacer, nous vous remboursons. Dans cet ordre, sans discussion.",
      },
    ],
    interfaces: [
      ['Commande payée', 'Préparée à la main', 'Livrée sous 24 heures'],
      [
        'Chiffrement 256 bits',
        'Paiements conformes PCI',
        'Vos données ne sont jamais vendues',
      ],
      ['Résolu', 'Remplacé', 'Remboursé'],
    ],
    prefix: (numeral: string) => `${numeral}. `,
    link: 'Lire la garantie complète',
  },
  faq: {
    heading: 'Vos questions avant de vous inscrire',
    line: 'Vous ne trouvez pas votre réponse\u00a0? Écrivez-nous. Nous lisons chaque message.',
    emailAction: "Écrire à l'assistance",
    photoAlt: "La personne qui répond à l'assistance Valstara",
    card: {
      title: 'Assistance Valstara',
      responseTime:
        "Nous visons une réponse sous 24 à 48 heures\u00a0; jusqu'à 7 jours si une vérification est nécessaire.",
    },
    links: [
      {
        href: '/legit',
        label: 'Valstara est-il fiable\u00a0? Voir les preuves',
      },
      {
        href: '/about',
        label: 'Qui nous sommes',
      },
    ],
    questions: {
      price: 'Comment pouvez-vous vendre sous le prix public\u00a0?',
      company: 'Y a-t-il une vraie entreprise derrière Valstara\u00a0?',
      launch: 'Quand Valstara ouvre-t-il\u00a0?',
      earlyAccess: "Qui obtient l'accès anticipé\u00a0?",
      coupons: 'Comment fonctionnent les bons de réduction\u00a0?',
      giveaway: 'Comment fonctionne le jeu-concours\u00a0?',
      cost: "Combien coûte l'inscription\u00a0?",
      email: 'Que faites-vous de mon adresse e-mail\u00a0?',
      delivery: 'En combien de temps livrez-vous après le lancement\u00a0?',
      leave: "Puis-je quitter la liste d'attente\u00a0?",
    },
    answers: {
      price:
        "Nous achetons auprès de fournisseurs vérifiés ou nous nous procurons les produits directement. Nous n'aurons pas toujours le prix le plus bas d'Internet, mais chaque commande est couverte par notre Triple garantie\u00a0: nous résolvons le problème, remplaçons le produit ou vous remboursons.",
      company: (legalLine: string) =>
        `Oui. ${legalLine} Les informations d'immatriculation de la société, et la façon de nous vérifier vous-même, se trouvent sur valstara.com/legit.`,
      launch: (dates: { earlyAccess: string; publicLaunch: string }) =>
        `L'accès anticipé ouvre le ${dates.earlyAccess}. Le lancement officiel a lieu le ${dates.publicLaunch}. Rejoignez la liste d'attente et nous vous écrirons à l'ouverture de la boutique.`,
      earlyAccess: (members: number) =>
        `Les ${members.toLocaleString('fr-FR')} premiers membres qui s'inscrivent et confirment leur adresse e-mail.`,
      earlyAccessReferrals: (threshold: number) =>
        `Vous pouvez aussi l'obtenir en parrainant ${threshold} amis qui confirment. Une seule des deux conditions suffit.`,
      couponsFirst: (threshold: number, percent: number) =>
        `${threshold} parrainages confirmés vous donnent le bon de réduction 1\u00a0: ${percent}\u00a0% de réduction en plus.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Il y a ${prizeCount} lots. Chacun est un ensemble de biens numériques d'une valeur d'environ ${valueEur.toLocaleString('fr-FR')}\u00a0€. Sans obligation d'achat, 18 ans et plus, un lot par personne. Consultez le règlement du jeu-concours.`,
      cost: "Rien. L'inscription à la liste d'attente est gratuite, et vous n'avez pas besoin de carte bancaire.",
      email:
        "Nous l'enregistrons pour gérer votre place sur la liste d'attente et vous envoyer votre lien de confirmation et les nouvelles du lancement. Nos prestataires d'e-mail la traitent pour vous remettre ces messages. Notre politique de confidentialité explique comment nous l'utilisons et la conservons.",
      delivery: (promise: string) =>
        `${promise} C'est la première promesse de la Triple garantie.`,
      leave:
        'Oui. Chaque e-mail que nous envoyons contient un lien de désabonnement en un clic.',
    },
  },
  final: {
    heading: (discount: DiscountRange) =>
      `Obtenez ${percentRange(discount)} de réduction sur le prix public dès notre ouverture`,
    headingWithoutOffers: "Rejoignez la liste d'attente Valstara",
    launch: (publicLaunch: string) =>
      `Nous ouvrons à tous le ${publicLaunch}. Inscrivez-vous et nous vous écrirons.`,
  },
} as const;
