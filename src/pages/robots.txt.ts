import type { APIRoute } from 'astro';
import { languagePath } from '../server/languages/routes.ts';
import { activeLanguages } from '../server/languages/runtime.ts';

const privatePages = ['/me', '/verify', '/partners/dashboard'];

export const GET: APIRoute = async () => {
  const languages = await activeLanguages();
  const disallowed = [
    '/api/admin/',
    '/api/',
    ...privatePages,
    ...languages.flatMap((language) =>
      privatePages.map((page) => languagePath(language, page)),
    ),
  ];
  return new Response(
    [
      'User-agent: *',
      ...disallowed.map((path) => `Disallow: ${path}`),
      '',
    ].join('\n'),
    {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Type': 'text/plain; charset=utf-8',
      },
    },
  );
};
