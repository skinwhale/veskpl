import type { APIRoute } from 'astro';
import { activeLanguages } from '../server/languages/runtime.ts';
import { languageSitemapPath } from '../server/languages/sitemaps.ts';
import { sitemapIndexXml } from '../server/seo.ts';

export const GET: APIRoute = async () =>
  new Response(
    sitemapIndexXml((await activeLanguages()).map(languageSitemapPath)),
    {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Type': 'application/xml; charset=utf-8',
      },
    },
  );
