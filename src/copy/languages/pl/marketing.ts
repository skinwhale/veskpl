// Polish copy from docs/translations/pl/copy/marketing.md.

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

export const marketingOptInWordingByVersion = {
  v1: 'Tak, chcę dostawać e-mailem cotygodniowe aktualności i nowości produktowe od sklepu Valstara. Mogę to wyłączyć w każdej chwili.',
  v2: 'Tak, chcę dostawać e-mailem cotygodniowe aktualności i nowości produktowe od sklepu Valstara. Mam ukończone 16 lat i mogę to wyłączyć w każdej chwili.',
  v3: 'Tak, chcę dostawać e-mailem cotygodniowe aktualności i nowości produktowe od sklepu Valstara. Wypisać się można w każdej chwili.',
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
