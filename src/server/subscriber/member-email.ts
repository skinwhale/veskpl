import type { SteamMember } from '../db/subscriber.ts';

export function maskPendingEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return `${Array.from(email.slice(0, at))[0]}***${email.slice(at)}`;
}

export function rejectsEmailStep(member: SteamMember): boolean {
  return member.status === 'unsubscribed' || member.status === 'disqualified';
}
