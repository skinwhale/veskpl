// French copy from docs/translations/fr/copy/partner-dashboard.md.

import { referralLadderCopy } from './referral-ladder.ts';

export const partnerDashboardCopy = {
  title: 'Tableau de bord partenaire',
  count: (count: number) => count.toLocaleString('fr-FR'),
  description:
    'Consultez vos parrainages, vos conditions et vos paramètres de partenaire Valstara.',
  recoveryLink: "M'envoyer un nouveau lien",
  invalid:
    "Ce lien vers le tableau de bord n'est pas disponible. Demandez-en un nouveau avec l'adresse e-mail de votre partenariat.",
  paused: 'Le programme partenaires est suspendu.',
  unavailable:
    'Nous ne pouvons pas ouvrir le tableau de bord pour le moment. Veuillez réessayer dans quelques minutes.',
  invalidSettings:
    'Ce formulaire de paramètres a expiré. Rouvrez le lien de votre tableau de bord pour obtenir un nouveau formulaire.',
  limitedSettings:
    'Trop de tentatives. Patientez quelques minutes, puis rouvrez le lien de votre tableau de bord.',
  badName:
    "Pour afficher votre nom, saisissez un nom d'affichage de 200 caractères maximum. N'y mettez ni adresse e-mail ni adresse IP.",
  saved: 'Vos paramètres de partenaire sont enregistrés.',
  sharing: {
    heading: 'Votre lien et votre code de parrainage',
    link: 'Lien de parrainage',
    code: 'Code de parrainage',
    paused:
      "Tant que votre partenariat est suspendu, votre lien partenaire l'est aussi et ne vous attribue aucune nouvelle inscription.",
    inactive:
      'Votre lien partenaire est actuellement indisponible pour de nouveaux parrainages.',
  },
  stats: {
    heading: 'Vos parrainages',
    confirmed: 'Confirmés',
    pending: 'En attente de confirmation',
    voided: 'Annulés',
    weekly: 'Inscriptions confirmées par semaine',
    week: 'Début de semaine (UTC)',
    signups: 'Inscriptions',
    noWeeks: "Vous n'avez encore aucune inscription confirmée.",
    survey: 'Catégories du questionnaire parmi les parrainages confirmés',
    category: 'Catégorie',
    responses: 'Réponses',
  },
  leaderboard: {
    heading: 'Classement des partenaires',
    rank: 'Rang',
    partner: 'Partenaire',
    confirmed: 'Inscriptions confirmées',
    genericName: 'Partenaire',
    asOf: 'Situation au',
    ownRank: 'Votre rang',
    unranked: "Vous n'avez pas de rang dans le classement à cette date.",
    empty: "Aucun rang de partenaire n'est disponible à cette date.",
    unavailable: 'Le classement est indisponible pour le moment.',
  },
  rewards: {
    heading: 'Vos récompenses de parrainage',
    welcome: (discount: number) =>
      `Les amis que vous parrainez maintenant bénéficient de ${discount}\u00a0% de réduction sur leur première commande.`,
  },
  terms: {
    heading: 'Vos conditions de partenaire',
    commission:
      "Vous recevez 10\u00a0% de la valeur des commandes, sur tous les produits, des clients que vous parrainez pendant la campagne de prélancement. Ce taux s'applique à leurs commandes, de l'accès anticipé jusqu'à un an après le lancement officiel.",
    level:
      "La commission porte sur un seul niveau et s'applique aux clients que vous parrainez directement.",
    lock: "Votre taux fondateur reste fixe pendant cette période d'un an.",
    timing:
      "La commission commence avec les commandes éligibles de l'accès anticipé, à partir du 12 septembre 2027.",
    date: 'Contrat signé le',
    version: 'Version du contrat',
  },
  settings: {
    heading: 'Paramètres',
    displayName: "Nom d'affichage",
    nameDisclosure:
      "Enregistrer un nom d'affichage permet aux autres partenaires de voir vos initiales dans le classement. Ils ne voient votre nom d'affichage complet que si vous choisissez de le partager. Effacez le nom et enregistrez pour masquer les deux.",
    confirmName: 'Utiliser ce nom pour le partage dans le classement',
    showOnLeaderboard:
      "Afficher mon nom d'affichage dans le classement des partenaires",
    nonessentialMail:
      "M'envoyer les e-mails facultatifs du programme partenaires",
    save: 'Enregistrer les paramètres',
  },
  recovery: {
    title: 'Demander un nouveau lien vers votre tableau de bord partenaire',
    description:
      'Demandez un nouveau lien privé vers votre tableau de bord partenaire Valstara.',
    line: "Saisissez l'adresse e-mail utilisée pour votre partenariat.",
    address: 'Adresse e-mail',
    submit: "M'envoyer un nouveau lien",
    accepted:
      'Si votre adresse correspond à un partenariat éligible, nous vous enverrons par e-mail un nouveau lien vers votre tableau de bord.',
    challenge:
      "Nous n'avons pas pu vérifier cette demande. Veuillez réessayer.",
    invalid: 'Saisissez une adresse e-mail valide.',
    limited: 'Trop de demandes. Veuillez réessayer dans quelques minutes.',
    unavailable:
      'Nous ne pouvons pas traiter les demandes de lien pour le moment. Veuillez réessayer dans quelques minutes.',
  },
  kit: {
    heading: 'Votre kit de partage',
    line: 'Partagez votre lien avec un QR code, un flyer imprimé ou un message tout prêt. Chacun contient votre propre lien et votre code.',
    qrHeading: 'QR code',
    qrLabel: (link: string) => `QR code pour ${link}`,
    downloadPng: 'Télécharger le QR code en PNG',
    downloadSvg: 'Télécharger le QR code en SVG',
    flyerHeading: 'Flyer à imprimer',
    flyerLine:
      "Un flyer d'une page avec votre QR code, votre code et l'offre de bienvenue, au format A4 ou US Letter.",
    flyerAction: 'Ouvrir votre flyer à imprimer',
    messagesHeading: 'Modèles de messages',
    messagesLine:
      'Copiez un message et publiez-le partout où vous partagez. Votre lien et votre code y sont déjà insérés.',
    downloadsHeading: 'Fichiers et vidéos',
    fileKind: {
      image: 'Image',
      pdf: 'PDF',
    },
    video: 'Vidéo',
  },
  flyer: {
    title: 'Flyer partenaire',
    description: 'Imprimez votre flyer partenaire Valstara.',
    heading: "Rejoignez la liste d'attente Valstara",
    line: 'Valstara vend directement des biens numériques, couverts par la Triple garantie.',
    scan: 'Scannez le code ou rendez-vous sur',
    code: 'Code de parrainage',
    perk: (percent: number) =>
      `Inscrivez-vous avec ce code et confirmez votre adresse e-mail pour obtenir l'accès anticipé et au moins ${percent}\u00a0% de réduction sur votre première commande. ${referralLadderCopy.earlyAccessOpens}`,
    printHeading: 'Imprimer ce flyer',
    printLine:
      "Imprimez cette page sur du papier A4 ou US Letter. Le flyer tient sur une page, et rien d'autre de cette page n'est imprimé.",
    back: 'Retour à votre tableau de bord',
  },
  welcome: {
    subject: 'Votre partenariat Valstara est actif',
    preheader:
      'Votre tableau de bord, votre lien, votre code et votre kit de partage.',
    firstLine:
      'Votre partenariat Valstara est actif. Votre lien et votre code vous attribuent désormais les nouvelles inscriptions.',
    dashboard:
      'Votre tableau de bord privé affiche vos inscriptions confirmées, votre kit de partage et vos paramètres. Ce lien est valable 30 jours, et vous pouvez à tout moment en demander un nouveau depuis le tableau de bord.',
    checklist: 'Trois étapes pour commencer\u00a0:',
    steps: [
      '1. Récupérez votre code\u00a0: il figure ci-dessous et sur votre tableau de bord.',
      '2. Partagez-le une fois\u00a0: publiez un message de votre kit de partage ou imprimez votre flyer.',
      '3. Voyez votre première inscription confirmée\u00a0: elle apparaît sur votre tableau de bord dès que la personne que vous avez parrainée confirme son adresse e-mail.',
    ],
    kitFiles:
      'Votre tableau de bord propose aussi des fichiers et des vidéos à partager.',
    code: (code: string) => `Code\u00a0: ${code}`,
    link: (link: string) => `Lien\u00a0: ${link}`,
    action: 'Ouvrir votre tableau de bord partenaire',
    flyer: 'Ouvrir votre flyer à imprimer',
  },
  mail: {
    subject: 'Votre nouveau lien vers le tableau de bord partenaire Valstara',
    preheader: 'Ouvrez votre tableau de bord partenaire privé.',
    body: 'Ce lien privé est valable 30 jours. Il remplace votre ancien lien vers le tableau de bord.',
    action: 'Ouvrir votre tableau de bord partenaire',
  },
} as const;
