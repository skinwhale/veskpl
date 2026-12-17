import {
  isSupportedLanguage,
  type PublishedLanguage,
  publishedLanguages,
} from './config.ts';
import { type LanguageCopy, pageCopy } from './copy.ts';
import type { PageLanguage } from './routes.ts';

/** Only translated forms need the Astro-bundled copy loader. */
export async function readFormLanguage(
  form: FormData,
): Promise<PageLanguage | undefined> {
  const language = form.get('language');
  if (typeof language !== 'string' || language === 'en') return undefined;
  const { submittedPageLanguage } = await import('./runtime.ts');
  return submittedPageLanguage(form);
}

/**
 * The submitted language among the published ones, without reading the
 * `site.languages` flag: for a response a route sends before Turnstile (the
 * signup waiting room's turn-away, E12-06), where a flag-store read would
 * cross the challenge boundary. Text only, so a language switched off by the
 * flag can at worst answer in a published language's words.
 */
export async function readFormLanguageWithoutFlags(
  form: FormData,
  loadCopy: (
    language: PublishedLanguage,
  ) => Promise<LanguageCopy> = loadBundledCopy,
): Promise<PageLanguage | undefined> {
  const fields = form.getAll('language');
  const [language] = fields;
  if (fields.length !== 1 || !isSupportedLanguage(language)) return undefined;
  if (!publishedLanguages.includes(language)) return undefined;
  return {
    language,
    published: publishedLanguages,
    copy: await loadCopy(language),
  };
}

async function loadBundledCopy(language: PublishedLanguage) {
  const { loadLanguageCopy } = await import('./runtime.ts');
  return loadLanguageCopy(language);
}

/** Localize an existing API response using the language sent by its form. */
export async function formCopy<T extends Readonly<Record<string, unknown>>>(
  form: FormData,
  module: string,
  english: T,
): Promise<T> {
  return pageCopy(await readFormLanguage(form), module, english);
}
