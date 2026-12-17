import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import { marketsFileSchema } from '../../packages/price-index/src/schema/markets.ts';
import { emailTemplates } from '../../src/server/email/template-copy.ts';
import {
  readPublishedLanguages,
  supportedLanguages,
  type PublishedLanguage,
} from '../../src/server/languages/config.ts';
import type { LanguageCopy } from '../../src/server/languages/copy.ts';

/** Check the recorded English revision even while installed copy awaits publication. */
export async function checkTranslationSources(root: string): Promise<void> {
  const installed = await readdir(join(root, 'src/copy/languages'));
  const blobs = new Map<string, string>();
  for (const language of Object.keys(supportedLanguages)) {
    if (!installed.includes(`${language}.ts`)) continue;
    const directory = join(
      'test/fixtures/legacy/translation-source-headers',
      language,
    );
    const files = await readdir(join(root, directory), { recursive: true });
    for (const file of files.sort()) {
      if (
        !file.endsWith('.md') ||
        file === 'README.md' ||
        file === 'forbidden.md'
      )
        continue;
      const path = join(directory, file);
      const markdown = await readFile(join(root, path), 'utf8');
      const [, source, recorded] =
        /^- Source: `(src\/(?:copy|content)\/[\w./-]+|config\/markets\.json)` \(English blob `([a-f0-9]{40})`\)\r?$/mu.exec(
          markdown,
        ) ?? [];
      if (
        source === undefined ||
        recorded === undefined ||
        source.split('/').includes('..')
      )
        throw new Error(
          `${path}: missing or invalid English source blob header`,
        );
      let current = blobs.get(source);
      if (current === undefined) {
        const bytes = await readFile(join(root, source));
        current = createHash('sha1')
          .update(`blob ${bytes.length}\0`)
          .update(bytes)
          .digest('hex');
        blobs.set(source, current);
      }
      if (recorded !== current)
        throw new Error(
          `${path}: stale English source blob for ${source} (recorded ${recorded}, current ${current})`,
        );
    }
  }
}

/** Load repository copy in Vite's build environment without serving HTTP. */
async function loadCopyModules(root: string, files: readonly string[]) {
  const server = await createServer({
    root,
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  try {
    return await Promise.all(
      files.map((file) => server.ssrLoadModule(`/src/copy/${file}`)),
    );
  } finally {
    await server.close();
  }
}

export async function readLanguageCopy(
  root: string,
  language: PublishedLanguage,
) {
  const [module] = await loadCopyModules(root, [`languages/${language}.ts`]);
  return module?.default as LanguageCopy;
}

export async function englishCopyModules(root: string) {
  const directory = join(root, 'src/copy');
  const modules = (await readdir(directory))
    .filter((file) => file.endsWith('.ts'))
    .sort();
  const values = await loadCopyModules(root, modules);
  return Object.fromEntries(
    modules.map((file, index) => [file.slice(0, -3), values[index]]),
  );
}

export async function englishContentFiles(root: string) {
  const directory = join(root, 'src/content');
  return (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter((file) => file.isFile())
    .map((file) => join(file.parentPath, file.name).slice(directory.length + 1))
    .filter(
      (file) =>
        /\.(md|json)$/u.test(file) &&
        !/^(?:languages\/|weekly-notes\/|partner-announcements\/|partner-digest-note\.json$)/u.test(
          file,
        ),
    )
    .sort();
}

/** Validate the whole tree, including array entries and template functions. */
export function checkTranslationShape(
  source: unknown,
  translated: unknown,
  path: string,
): void {
  if (Array.isArray(source)) {
    if (!Array.isArray(translated) || source.length !== translated.length)
      throw new Error(`${path} needs ${source.length} entries`);
    source.forEach((entry: unknown, index) =>
      checkTranslationShape(entry, translated[index], `${path}[${index}]`),
    );
    return;
  }
  if (source !== null && typeof source === 'object') {
    if (
      translated === null ||
      typeof translated !== 'object' ||
      Array.isArray(translated)
    )
      throw new Error(`${path} needs a translated object`);
    const values = translated as Record<string, unknown>;
    for (const [key, value] of Object.entries(source)) {
      if (!Object.hasOwn(values, key))
        throw new Error(`Missing ${path}.${key}`);
      checkTranslationShape(value, values[key], `${path}.${key}`);
    }
    return;
  }
  if (
    (source === null && translated !== null) ||
    typeof source !== typeof translated
  )
    throw new Error(`Missing or invalid ${path}`);
  if (
    typeof source === 'string' &&
    typeof translated === 'string' &&
    source.trim() !== '' &&
    translated.trim() === ''
  )
    throw new Error(`Missing ${path}`);
  if (
    (typeof source === 'number' || typeof source === 'boolean') &&
    source !== translated
  )
    throw new Error(`Changed value at ${path}`);
}

function markdownShape(markdown: string) {
  const metadata = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/u.exec(markdown);
  const body =
    metadata === null ? markdown : markdown.slice(metadata[0].length);
  const slices = body.split(/^(#{1,6})[^\S\n]+[^\n]+$/mu);
  const sections = Array.from(
    { length: (slices.length - 1) / 2 },
    (_, index) => ({
      level: slices[index * 2 + 1]?.length,
      hasText: Boolean(slices[index * 2 + 2]?.trim()),
    }),
  );
  return {
    metadata: (metadata?.[1] ?? '')
      .split('\n')
      .flatMap((line) => {
        const key = /^(\w+):/u.exec(line)?.[1];
        // A localized rules article is never hashed.
        return key === undefined || key === 'sha256' ? [] : [key];
      })
      .sort(),
    intro: Boolean(slices[0]?.trim()),
    sections,
  };
}

export function checkContentSections(
  source: string,
  translated: string,
  path: string,
) {
  const original = markdownShape(source);
  const translation = markdownShape(translated);
  if (
    original.metadata.join(' ') !== translation.metadata.join(' ') ||
    (original.intro && !translation.intro) ||
    original.sections.length !== translation.sections.length ||
    original.sections.some((section, index) => {
      const actual = translation.sections[index];
      return (
        actual?.level !== section.level || (section.hasText && !actual.hasText)
      );
    })
  ) {
    throw new Error(`Missing content section in ${path}`);
  }
}

function checkEmailTemplates(language: PublishedLanguage, copy: LanguageCopy) {
  const context = { language, published: [language], copy };
  for (const [template, read] of Object.entries(emailTemplates)) {
    const path = `${language}.email.${template}`;
    let translated: unknown;
    try {
      translated = read(context);
    } catch (cause) {
      throw new Error(`Missing ${path}`, { cause });
    }
    checkTranslationShape(read(), translated, path);
  }
}

export async function checkLanguageCompleteness(root: string): Promise<void> {
  const published = readPublishedLanguages(
    JSON.parse(await readFile(join(root, 'config/languages.json'), 'utf8')),
  );
  if (published.length === 0) return;
  const [english, contentFiles, marketSource] = await Promise.all([
    englishCopyModules(root),
    englishContentFiles(root),
    readFile(join(root, 'config/markets.json'), 'utf8'),
  ]);
  const { markets } = marketsFileSchema.parse(JSON.parse(marketSource));
  for (const language of published) {
    for (const market of markets) {
      if (market.names?.[language] === undefined)
        throw new Error(
          `Missing ${language} market name for ${market.code} in config/markets.json`,
        );
    }
    const translated = await readLanguageCopy(root, language);
    // The site has an email copy module. Copy-only check fixtures may omit it.
    if (Object.hasOwn(english, 'email'))
      checkEmailTemplates(language, translated);
    checkTranslationShape(english, translated, `${language}.copy`);
    for (const relative of contentFiles) {
      const [source, text] = await Promise.all([
        readFile(join(root, 'src/content', relative), 'utf8'),
        readFile(
          join(root, 'src/content/languages', language, relative),
          'utf8',
        ),
      ]);
      const path = `${language}/${relative}`;
      if (relative.endsWith('.md')) checkContentSections(source, text, path);
      else checkTranslationShape(JSON.parse(source), JSON.parse(text), path);
    }
  }
}
