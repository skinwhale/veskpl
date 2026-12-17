// French copy from docs/translations/fr/copy/giveaway-award.md.

export const giveawayAwardCopy = {
  meta: {
    title: 'Lot du jeu-concours',
    description:
      "Répondez à l'attribution provisoire de votre lot au jeu-concours Valstara.",
  },
  heading: 'Votre lot du jeu-concours',
  unavailable:
    "Ce lien d'attribution n'est pas disponible. Vérifiez le lien reçu par e-mail.",
  paused:
    'Vous ne pouvez pas répondre à une attribution de lot pour le moment. Réessayez plus tard.',
  challengeFailed: "Le contrôle de sécurité n'a pas abouti. Réessayez.",
  rateLimited: 'Trop de tentatives. Réessayez dans quelques minutes.',
  invalidInput: 'Vérifiez votre réponse, puis réessayez.',
  saved: 'Votre réponse est enregistrée.',
  replaced:
    'Selon le règlement publié, vous ne remplissez pas les conditions pour recevoir ce lot.',
  checks: {
    heading: 'Confirmez que vous remplissez les conditions',
    country: 'Pays de résidence (code pays à deux lettres)',
    age: 'Je confirme avoir 18 ans ou plus.',
    skill: 'Si vous habitez au Canada\u00a0: combien font (8 × 7) − 6\u00a0?',
    publicity:
      "J'autorise séparément l'utilisation d'une photo ou d'un témoignage que je fournis.",
    submit: 'Envoyer ma réponse',
  },
  substitution: {
    heading: 'Choisir un remplacement',
    body: "Un produit de votre lot n'est pas disponible. Choisissez des biens de remplacement pour que votre lot garde au moins sa valeur au prix public annoncée, ou refusez les remplacements pour recevoir en argent la valeur au prix public du produit indisponible.",
    replacement: 'Choisir ces biens de remplacement',
    decline:
      'Je ne veux pas de biens de remplacement\u00a0; versez-moi en argent la valeur au prix public du produit indisponible.',
    deadline: (at: Date) =>
      `Choisissez au plus tard le ${at.toISOString()}. Sans choix de votre part, l'option en argent s'applique.`,
    product: (name: string, cents: number) =>
      `${name}\u00a0: ${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`,
  },
  confirmed: 'Votre lot est confirmé.',
  cash: 'Le remplacement par un versement en argent est enregistré pour ce lot.',
  replacement: 'Votre choix de remplacement est enregistré.',
  exhausted: 'Il ne reste plus de réserve pour ce lot.',
  javaScriptRequired:
    'JavaScript est nécessaire pour effectuer le contrôle de sécurité.',
} as const;
