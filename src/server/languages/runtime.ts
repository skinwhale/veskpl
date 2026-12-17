import { getFlagService } from '../flags/app-service.ts';
import {
  isSupportedLanguage,
  type PublishedLanguage,
  publishedLanguages,
} from './config.ts';
import type { LanguageCopy } from './copy.ts';
import type { PageLanguage } from './routes.ts';

const modules = import.meta.glob<LanguageCopy>('/src/copy/languages/*.ts', {
  import: 'default',
});

export function loadLanguageCopy(language: PublishedLanguage) {
  const load = modules[`/src/copy/languages/${language}.ts`];
  if (load === undefined) throw new Error(`Missing copy for ${language}`);
  return load();
}

export async function activeLanguages() {
  if (publishedLanguages.length === 0) return publishedLanguages;
  try {
    return (await getFlagService().isEnabled('site.languages'))
      ? publishedLanguages
      : [];
  } catch {
    return [];
  }
}

/** For existing API endpoints that receive a form from a language page. */
export async function submittedPageLanguage(
  form: FormData,
): Promise<PageLanguage | undefined> {
  const fields = form.getAll('language');
  const [language] = fields;
  if (fields.length !== 1 || !isSupportedLanguage(language)) return undefined;
  const published = await activeLanguages();
  if (!published.includes(language)) return undefined;
  return { language, published, copy: await loadLanguageCopy(language) };
}
