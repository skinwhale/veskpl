// Swedish copy from docs/translations/sv/copy/marketing.md.

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

export const marketingOptInWordingByVersion = {
  v1: 'Ja, mejla mig veckovisa uppdateringar och produktnyheter från Valstara. Jag kan stänga av det när som helst.',
  v2: 'Ja, mejla mig veckovisa uppdateringar och produktnyheter från Valstara. Jag är 16 år eller äldre, och jag kan stänga av det när som helst.',
  v3: 'Ja, mejla mig veckovisa uppdateringar och produktnyheter från Valstara. Avregistrera dig när du vill.',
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
