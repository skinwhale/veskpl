import type { APIRoute } from 'astro';
import { isSupportedLanguage } from '../../../server/languages/config.ts';
import { activeLanguages } from '../../../server/languages/runtime.ts';
import { languageSitemapEntries } from '../../../server/languages/sitemaps.ts';
import { urlsetXml } from '../../../server/seo.ts';

export const GET: APIRoute = async ({ params }) => {
  const { language } = params;
  if (
    !isSupportedLanguage(language) ||
    !(await activeLanguages()).includes(language)
  )
    return new Response(null, { status: 404 });

  return new Response(urlsetXml(await languageSitemapEntries(language)), {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};
