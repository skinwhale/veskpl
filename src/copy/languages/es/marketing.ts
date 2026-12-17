// Spanish copy from docs/translations/es/copy/marketing.md.

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

export const marketingOptInWordingByVersion = {
  v1: 'Sí, envíame por email novedades semanales y noticias sobre los productos de Valstara. Puedo desactivarlo en cualquier momento.',
  v2: 'Sí, envíame por email novedades semanales y noticias sobre los productos de Valstara. Tengo 16 años o más y puedo desactivarlo en cualquier momento.',
  v3: 'Sí, envíame por email novedades semanales y noticias sobre los productos de Valstara. Puedes darte de baja cuando quieras.',
} as const;

export const marketingOptInVersionsByAgePolicy = {
  '18_plus': ['v1', 'v3'],
  '13_plus': ['v2'],
} as const satisfies Record<'18_plus' | '13_plus', MarketingOptInVersion[]>;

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
