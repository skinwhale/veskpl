// French copy from docs/translations/fr/copy/marketing.md.

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

export const marketingOptInWordingByVersion = {
  v1: 'Oui, envoyez-moi par e-mail le point hebdomadaire et les actualités produits de Valstara. Je peux désactiver cette option à tout moment.',
  v2: "Oui, envoyez-moi par e-mail le point hebdomadaire et les actualités produits de Valstara. J'ai 16 ans ou plus, et je peux désactiver cette option à tout moment.",
  v3: 'Oui, envoyez-moi par e-mail le point hebdomadaire et les actualités produits de Valstara. Désabonnement possible à tout moment.',
} as const;

export const marketingOptInVersionsByAgePolicy = {
  '18_plus': ['v1', 'v3'],
  '13_plus': ['v2'],
} as const;

export const marketingOptInCopy = {
  version: 'v3',
  wording: marketingOptInWordingByVersion.v3,
} as const;

export const marketingOptInSixteenCopy = {
  version: 'v2',
  wording: marketingOptInWordingByVersion.v2,
} as const;

export function marketingOptInCopyFor(
  agePolicy: '18_plus' | '13_plus',
): typeof marketingOptInCopy | typeof marketingOptInSixteenCopy {
  return agePolicy === '13_plus'
    ? marketingOptInSixteenCopy
    : marketingOptInCopy;
}
