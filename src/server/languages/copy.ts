import type { PageLanguage } from './routes.ts';

export type LanguageCopy = Readonly<
  Record<string, Readonly<Record<string, unknown>>>
>;

/** Both the shell and presentational modules use the English module's shape. */
export function pageCopy<T extends Readonly<Record<string, unknown>>>(
  context: PageLanguage | undefined,
  module: string,
  english: T,
): T {
  if (context === undefined || context.language === 'en') return english;
  const translated = context.copy?.[module];
  if (translated === undefined)
    throw new Error(`Missing ${context.language} copy module: ${module}`);
  return translated as T;
}
