import type { AstroCookies } from 'astro';

import { sessionTokenSchema } from './token.ts';

const attributes = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const;

export function readSessionCookie(cookies: AstroCookies): string | undefined {
  return sessionTokenSchema.safeParse(
    cookies.get('__Host-velskins_session')?.value,
  ).data;
}

export function setSessionCookie(
  cookies: AstroCookies,
  token: string,
  maxAge: number,
): void {
  cookies.set('__Host-velskins_session', token, { ...attributes, maxAge });
}

export function clearSessionCookie(cookies: AstroCookies): void {
  cookies.delete('__Host-velskins_session', attributes);
}

export function hasSessionCookie(request: Request): boolean {
  return (
    request.headers
      .get('Cookie')
      ?.split(';')
      .some((cookie) =>
        cookie.trimStart().startsWith('__Host-velskins_session='),
      ) ?? false
  );
}
