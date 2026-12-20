import type { APIRoute } from 'astro';
import { sitemapIndexXml } from '../server/seo.ts';

export const GET: APIRoute = async () =>
  new Response(sitemapIndexXml(), {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
