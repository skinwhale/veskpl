interface MemberVerification {
  readonly status: string;
  readonly steam_id64: string | null;
  readonly verified_at: Date | null;
}

/** Use a repository-owned table alias to build the SQL form of the predicate. */
export function isVerifiedMember(alias: string): string;
export function isVerifiedMember(member: MemberVerification): boolean;
export function isVerifiedMember(
  value: string | MemberVerification,
): string | boolean {
  if (typeof value === 'string') {
    return `(${value}.status = 'verified' AND ${value}.steam_id64 IS NOT NULL AND ${value}.verified_at IS NOT NULL)`;
  }
  return (
    value.status === 'verified' &&
    value.steam_id64 !== null &&
    value.verified_at !== null
  );
}

export function confirmedReferralCredit(edge: string, friend: string): string {
  return `(${edge}.state = 'confirmed' AND ${edge}.voided_at IS NULL
    AND (${isVerifiedMember(friend)}
      OR (${edge}.referred_id IS NULL AND ${edge}.referred_verified_on_detachment)))`;
}
