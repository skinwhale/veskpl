import type { APIRoute } from 'astro';

const privatePages = [
  '/me',
  '/verify',
  '/partners/dashboard',
  '/partners/signup',
];

export const GET: APIRoute = async () => {
  const disallowed = ['/api/admin/', '/api/', ...privatePages];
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
