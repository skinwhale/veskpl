import languages from '../../../config/languages.json' with { type: 'json' };

export const supportedLanguages = {
  de: 'Deutsch',
  fr: 'Français',
  pl: 'Polski',
  sv: 'Svenska',
  it: 'Italiano',
  es: 'Español',
} as const;

export type PublishedLanguage = keyof typeof supportedLanguages;
export type SiteLanguage = 'en' | PublishedLanguage;

export function isSupportedLanguage(code: unknown): code is PublishedLanguage {
  return typeof code === 'string' && Object.hasOwn(supportedLanguages, code);
}

export function readPublishedLanguages(
  input: unknown,
): readonly PublishedLanguage[] {
  if (!Array.isArray(input))
    throw new Error('Published languages must be an array.');
  const published = new Set<PublishedLanguage>();
  for (const code of input) {
    if (!isSupportedLanguage(code)) {
      throw new Error(
        'The language configuration contains an unsupported code.',
      );
    }
    if (published.has(code))
      throw new Error(`Duplicate published language: ${code}`);
    published.add(code);
  }
  return Object.freeze([...published]);
}

export const publishedLanguages = readPublishedLanguages(languages);
