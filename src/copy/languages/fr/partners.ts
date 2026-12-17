// French copy from docs/translations/fr/copy/partners.md.

import { signupCopy, signupFormCopy } from './signup.ts';

export const partnersCopy = {
  programme: {
    eyebrow: 'Programme partenaires',
    cardHeading: 'Postuler pour devenir partenaire',
    cardBody:
      'Dites-nous où vous partageriez Valstara. Le fondateur examine lui-même chaque candidature.',
    apply: 'Postuler au programme partenaires',
  },
  apply: {
    title: 'Postuler au programme partenaires',
    description:
      'Postulez pour faire connaître la campagne de prélancement de Valstara avec votre propre lien et votre propre code.',
    heading: 'Postuler au programme partenaires',
    line: 'Dites-nous comment vous partageriez Valstara. Le fondateur examine lui-même chaque candidature.',
    noJavaScript:
      'Activez JavaScript pour terminer la vérification de sécurité et envoyer votre candidature.',
    summaryLink: 'Découvrir le programme partenaires',
    fields: {
      fullName: 'Nom complet',
      emailAddress: 'Adresse e-mail',
      emailAddressDescription:
        'Nous envoyons un lien de confirmation à cette adresse.',
      country: 'Pays de résidence',
      countryPrompt: 'Choisissez votre pays',
      countryDescription: 'Utilisé uniquement pour le contrat de partenariat.',
      partnerType: 'Type de partenaire',
      typePrompt: 'Choisissez un type',
      types: {
        standard: 'Standard',
        student_ambassador: 'Ambassadeur étudiant',
        creator: 'Créateur de contenu',
      },
      channels: 'Principaux canaux de promotion',
      channelOptions: {
        tiktok: 'TikTok',
        youtube: 'YouTube',
        instagram: 'Instagram',
        x: 'X',
        discord: 'Discord',
        telegram_whatsapp: 'Groupes Telegram ou WhatsApp',
        newsletter_blog: 'Newsletter ou blog',
        campus_offline: 'Campus ou hors ligne',
        other: 'Autre',
      },
      handles: 'Pseudos ou liens',
      handlesDescription:
        'Au moins un. Pour en indiquer plusieurs, séparez-les par des virgules ou des espaces.',
      audienceSize: 'Taille approximative de votre audience',
      audiencePrompt: 'Choisissez une tranche',
      audienceOptions: {
        under_1k: 'Moins de 1\u00a0000',
        '1k_10k': 'De 1\u00a0000 à 10\u00a0000',
        '10k_50k': 'De 10\u00a0000 à 50\u00a0000',
        '50k_150k': 'De 50\u00a0000 à 150\u00a0000',
        '150k_plus': '150\u00a0000 ou plus',
      },
      promotionPlan: 'Comment allez-vous promouvoir Valstara\u00a0?',
      promotionPlanDescription: '500 caractères maximum.',
      requestedCode: 'Code souhaité',
      requestedCodeDescription:
        'De 4 à 16 lettres et chiffres. Le fondateur peut le modifier en approuvant votre candidature.',
      university: 'Université ou école',
      universityDescription: 'Obligatoire pour les ambassadeurs étudiants.',
      studentEmail: 'Adresse e-mail étudiante',
      studentEmailDescription: 'Facultatif, pour les ambassadeurs étudiants.',
      companyName: "Nom de l'entreprise",
      companyNameDescription:
        "Facultatif, si vous postulez au nom d'une entreprise.",
      age: "J'ai 18 ans ou plus.",
      terms:
        "J'accepte le résumé du programme partenaires et la politique de confidentialité.",
      privacyLink: 'Lire la politique de confidentialité',
    },
    membership: {
      waitlist:
        "En confirmant votre candidature, vous rejoignez aussi la liste d'attente de Valstara.",
      waitlistAndGiveaway:
        "En confirmant votre candidature, vous rejoignez aussi la liste d'attente de Valstara et vous participez au jeu-concours.",
      waitlistThenGiveaway:
        "En confirmant votre candidature, vous rejoignez aussi la liste d'attente de Valstara. Cette confirmation ne vous fait pas participer au jeu-concours, réservé aux personnes de 18 ans et plus\u00a0: une fois votre candidature confirmée, vous pourrez y participer depuis votre page de suivi.",
    },
    ageStatement: 'Ouvert aux personnes de 18 ans et plus.',
    freeEntryDisclosure: signupFormCopy.freeEntryDisclosure,
    giveawayRulesLink: signupFormCopy.giveawayRulesLink,
    giveawayRulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    submit: 'Envoyer ma candidature',
    errors: {
      required: 'Remplissez ce champ.',
      too_long: 'Ce texte dépasse la longueur autorisée par le formulaire.',
      invalid: 'Vérifiez ce champ.',
      blocked_domain: signupCopy.blockedDomain,
      format: 'Utilisez de 4 à 16 lettres et chiffres, sans espace.',
      blocked: 'Ce code ne peut pas être utilisé.',
      taken: 'Ce code est déjà utilisé.',
    },
    alternatives: 'Ces codes sont disponibles\u00a0:',
    refused:
      'Vérifiez les champs signalés et envoyez à nouveau votre candidature.',
    challengeFailed:
      "Nous n'avons pas pu valider cette demande. Veuillez réessayer.",
    rateLimited:
      'Trop de candidatures depuis cette connexion. Patientez quelques minutes, puis réessayez.',
    unavailable:
      'Nous ne pouvons pas recevoir de candidatures pour le moment. Veuillez réessayer dans quelques minutes.',
    paused:
      'Les candidatures au programme partenaires sont suspendues. Revenez plus tard.',
    pausedHeading: 'Les candidatures sont suspendues',
    accepted: {
      heading: 'Consultez vos e-mails',
      line: 'Si cette adresse peut postuler, nous lui avons envoyé un lien de confirmation. Votre candidature compte dès que vous la confirmez.',
    },
    confirm: {
      heading: 'Confirmez votre candidature',
      line: "Confirmez pour envoyer votre candidature au fondateur, qui l'examinera.",
      button: 'Confirmer ma candidature',
    },
    confirmed: {
      heading: 'Candidature reçue',
      line: 'Merci. Le fondateur examine lui-même chaque candidature et vous répond par e-mail.',
    },
    invalid: {
      heading: "Ce lien n'est pas disponible",
      line: 'Postulez à nouveau pour recevoir un nouveau lien de confirmation.',
      apply: 'Postuler à nouveau',
    },
  },
  email: {
    confirm: {
      subject: 'Confirmez votre candidature de partenaire Valstara',
      preheader:
        'Confirmez votre adresse e-mail pour envoyer votre candidature.',
      firstLine: 'Confirmez votre candidature de partenaire Valstara.',
      body: "Utilisez le lien ci-dessous pour confirmer votre adresse e-mail. Votre candidature compte dès que c'est fait, et cette confirmation vous fait aussi rejoindre la liste d'attente de Valstara. Si vous n'avez pas postulé, ignorez cet e-mail.",
      action: 'Confirmer ma candidature',
    },
    received: {
      subject: 'Nous avons bien reçu votre candidature de partenaire Valstara',
      preheader: 'Le fondateur examine lui-même chaque candidature.',
      firstLine: 'Votre candidature de partenaire nous est bien parvenue.',
      body: "Le fondateur examine lui-même chaque candidature et vous répond par e-mail. Vous n'avez rien d'autre à faire pour le moment.",
      action: 'Découvrir le programme partenaires',
    },
    approved: {
      subject: 'Votre candidature de partenaire Valstara est acceptée',
      preheader: 'La prochaine étape est votre contrat de partenariat.',
      firstLine: 'Votre candidature de partenaire est acceptée.',
      body: 'Vous recevrez bientôt votre contrat par e-mail, envoyé par signfree.io. Votre code et votre lien seront activés dès que votre contrat signé sera enregistré, et nous vous préviendrons par e-mail à ce moment-là.',
      action: 'Découvrir le programme partenaires',
    },
    rejected: {
      subject: 'Votre candidature de partenaire Valstara',
      preheader: "Merci d'avoir postulé au programme partenaires.",
      firstLine: "Merci d'avoir postulé au programme partenaires de Valstara.",
      body: "Nous ne pouvons pas vous proposer de partenariat cette fois-ci. Votre place sur la liste d'attente ne change pas, et vous pourrez postuler à nouveau plus tard si vous le souhaitez.",
    },
    invite: {
      subject: 'Une invitation à postuler au programme partenaires de Valstara',
      preheader:
        'Vous pouvez postuler pour faire connaître Valstara avec votre propre code.',
      firstLine: (threshold: number) =>
        `${threshold} personnes que vous avez parrainées ont confirmé leur place sur la liste d'attente de Valstara.`,
      body: "Nous vous invitons à postuler au programme partenaires de Valstara. Les partenaires font connaître Valstara avec leur propre lien et leur propre code, et peuvent toucher une commission dès l'ouverture de l'accès anticipé. La page du programme en présente les conditions.",
      review:
        'Le lien de candidature préremplit votre adresse e-mail. Le fondateur examine lui-même chaque candidature.',
      action: 'Postuler au programme partenaires',
      programme: 'Découvrir le programme partenaires',
    },
    firstSignup: {
      subject: 'Votre première inscription confirmée en tant que partenaire',
      preheader:
        'Une personne que vous avez parrainée a confirmé son adresse e-mail.',
      firstLine:
        'Vous avez votre première inscription confirmée en tant que partenaire.',
      body: 'Une personne inscrite avec votre lien ou votre code partenaire a confirmé son adresse e-mail. Elle compte donc désormais dans vos inscriptions confirmées.',
      dashboard:
        "Votre tableau de bord privé affiche vos chiffres. Vous l'ouvrez avec le lien de votre e-mail de bienvenue partenaire. Si vous n'avez plus ce lien, vous pouvez en demander un nouveau.",
      action: 'Demander un nouveau lien vers le tableau de bord',
    },
    digest: {
      subject: (period: string) =>
        `Votre bilan partenaire Valstara\u00a0: ${period}`,
      preheader:
        "Vos inscriptions confirmées, votre rang et la croissance de la liste d'attente, avec un mot du fondateur.",
      firstLine: (period: string) =>
        `Voici votre bilan partenaire Valstara (${period}).`,
      monthLabel: (month: string, year: number) => `${month} ${year}`,
      weekLabel: (week: number, year: number) => `semaine ${week} de ${year}`,
      months: [
        'janvier',
        'février',
        'mars',
        'avril',
        'mai',
        'juin',
        'juillet',
        'août',
        'septembre',
        'octobre',
        'novembre',
        'décembre',
      ],
      noteHeading: 'Un mot du fondateur\u00a0:',
      confirmedInPeriod: (period: string, count: number) =>
        `Inscriptions confirmées (${period})\u00a0: ${count.toLocaleString('fr-FR')}`,
      confirmedTotal: (count: number) =>
        `Inscriptions confirmées au total\u00a0: ${count.toLocaleString('fr-FR')}`,
      rank: (rank: number, asOf: string) =>
        `Votre rang au classement des partenaires\u00a0: ${rank} (situation au ${asOf})`,
      unranked: (asOf: string) =>
        `Vous n'avez pas de rang au classement des partenaires (situation au ${asOf}).`,
      rankUnavailable:
        'Le classement des partenaires est indisponible pour le moment.',
      categories:
        'Catégories du questionnaire parmi vos inscriptions confirmées\u00a0:',
      category: (label: string, count: number) =>
        `${label}\u00a0: ${count.toLocaleString('fr-FR')}`,
      waitlistInPeriod: (period: string, count: number) =>
        `Personnes ayant confirmé leur place sur la liste d'attente (${period})\u00a0: ${count.toLocaleString('fr-FR')}`,
      waitlistTotal: (count: number) =>
        `Personnes ayant une place confirmée sur la liste d'attente\u00a0: ${count.toLocaleString('fr-FR')}`,
      dashboard:
        "Votre tableau de bord privé affiche vos chiffres. Vous l'ouvrez avec le lien de votre e-mail de bienvenue partenaire. Si vous n'avez plus ce lien, vous pouvez en demander un nouveau.",
      choice:
        "Vous recevez ce bilan parce que vous avez choisi de recevoir les e-mails facultatifs du programme partenaires. Vous désabonner de ce bilan désactive uniquement ce choix\u00a0: votre partenariat, votre place sur la liste d'attente et vos autres e-mails de partenaire restent inchangés.",
      action: 'Demander un nouveau lien vers le tableau de bord',
    },
    announcement: {
      preheader: 'Une annonce du programme partenaires de Valstara.',
      dashboard:
        "Votre tableau de bord privé affiche vos chiffres. Vous l'ouvrez avec le lien de votre e-mail de bienvenue partenaire. Si vous n'avez plus ce lien, vous pouvez en demander un nouveau.",
      choice:
        "Vous recevez cette annonce parce que vous avez choisi de recevoir les e-mails facultatifs du programme partenaires. Vous désabonner de ces annonces désactive uniquement ce choix\u00a0: votre partenariat, votre place sur la liste d'attente et vos autres e-mails de partenaire restent inchangés.",
      action: 'Demander un nouveau lien vers le tableau de bord',
    },
  },
} as const;
