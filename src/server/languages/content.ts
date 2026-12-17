import type { MarkdownInstance } from 'astro';
import type { PageLanguage } from './routes.ts';

const markdown = import.meta.glob<MarkdownInstance<Record<string, string>>>(
  '/src/content/languages/**/*.md',
);
const documents = import.meta.glob<unknown>(
  '/src/content/languages/**/*.json',
  { eager: true, import: 'default' },
);

export async function languageMarkdown(
  context: PageLanguage | undefined,
  source: string,
) {
  if (context === undefined || context.language === 'en') return null;
  const load = markdown[`/src/content/languages/${context.language}/${source}`];
  if (load === undefined)
    throw new Error(`Missing ${context.language} document: ${source}`);
  const entry = await load();
  return {
    data: entry.frontmatter,
    Content: entry.Content,
    html: await entry.compiledContent(),
  };
}

export function languageDocument<T>(
  context: PageLanguage | undefined,
  source: string,
  english: T,
): T {
  if (context === undefined || context.language === 'en') return english;
  const entry =
    documents[`/src/content/languages/${context.language}/${source}`];
  if (entry === undefined)
    throw new Error(`Missing ${context.language} document: ${source}`);
  return entry as T;
}
