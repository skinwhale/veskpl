// German copy from docs/translations/de/copy/marketing.md.

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

export const marketingOptInWordingByVersion = {
  v1: 'Ja, schickt mir wöchentliche Neuigkeiten und Produktnachrichten von Valstara per E-Mail. Ich kann das jederzeit abschalten.',
  v2: 'Ja, schickt mir wöchentliche Neuigkeiten und Produktnachrichten von Valstara per E-Mail. Ich bin 16 Jahre oder älter und kann das jederzeit abschalten.',
  v3: 'Ja, schickt mir wöchentliche Neuigkeiten und Produktnachrichten von Valstara per E-Mail. Abmelden jederzeit möglich.',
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
