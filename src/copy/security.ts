// TD §17, BG §6.8
export const VERIFY_EXACT_URL = 'Verify the exact URL: velskins.com';
// TD §17, BG §6.8
export const STEAM_API_KEY_WARNING =
  'We will never ask for your Steam API key.';

export const securityCopy = {
  signedIn: 'Signed in',
  signedOut: 'Signed out',
  signOut: 'Sign out',
  sessionRequired: 'Sign in with Steam to continue.',
  csrfFailed: 'Open your account page and try again.',
  rateLimited: 'Too many requests, so wait a few minutes and try again.',
  signOutUnavailable: 'Sign-out is unavailable, so try again in a few minutes.',
  crossSiteForm: 'This form could not be submitted from another site.',
} as const;
