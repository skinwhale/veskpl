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

/**
 * The flag the language menu shows beside each language (founder,
 * 2026-12-08): a market code with a file in public/images/flags/.
 */
export const languageFlags: Readonly<Record<SiteLanguage, string>> = {
  en: 'GB',
  de: 'DE',
  fr: 'FR',
  pl: 'PL',
  sv: 'SE',
  it: 'IT',
  es: 'ES',
};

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
