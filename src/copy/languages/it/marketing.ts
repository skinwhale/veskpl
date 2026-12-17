// Italian copy from docs/translations/it/copy/marketing.md.

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

export const marketingOptInWordingByVersion = {
  v1: 'Sì, mandami via email aggiornamenti settimanali e novità sui prodotti di Valstara. Posso disattivare queste email in qualsiasi momento.',
  v2: 'Sì, mandami via email aggiornamenti settimanali e novità sui prodotti di Valstara. Ho almeno 16 anni e posso disattivare queste email in qualsiasi momento.',
  v3: "Sì, mandami via email aggiornamenti settimanali e novità sui prodotti di Valstara. Puoi annullare l'iscrizione quando vuoi.",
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
