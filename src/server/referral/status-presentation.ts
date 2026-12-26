import { memberStatusCopy } from '../../copy/member-status.ts';
import type { ReferralStatus } from './status.ts';

/** Shared display values for the member page and transactional referral mail. */
export function presentReferralStatus(status: ReferralStatus) {
  const values = {
    subscriberStatus:
      memberStatusCopy.authenticated.statusValues[status.subscriberStatus],
    confirmedReferrals: String(status.confirmedReferrals),
    ownRank:
      status.ownRank === null
        ? memberStatusCopy.authenticated.rankUnavailable
        : String(status.ownRank),
    giveawayEntries: String(status.giveawayEntries),
  };
  return {
    values,
    // Each field keeps its key so /me can place it on its own card; the email
    // surfaces print label and value only.
    fields: [
      {
        key: 'subscriberStatus' as const,
        label: memberStatusCopy.authenticated.status,
        value: values.subscriberStatus,
        tabular: false,
      },
      {
        key: 'confirmedReferrals' as const,
        label: memberStatusCopy.authenticated.confirmedReferrals,
        value: values.confirmedReferrals,
        tabular: true,
      },
      {
        key: 'ownRank' as const,
        label: memberStatusCopy.authenticated.rank,
        value: values.ownRank,
        tabular: true,
      },
      {
        key: 'giveawayEntries' as const,
        label: memberStatusCopy.authenticated.entries,
        value: values.giveawayEntries,
        tabular: true,
      },
    ],
    referralLink: status.referralLink,
  };
}

/**
 * The four query values `/me` reads (E5-14, founder decision 4 of
 * 2026-12-26): the native answers of `POST /api/me/marketing` and
 * `POST /api/me/leave`, and the leave confirmation step. Any other value, or
 * any other parameter, is ignored.
 */
export interface MemberPageQuery {
  readonly marketing: 'saved' | 'error' | null;
  readonly leave: 'confirm' | 'error' | null;
}

export function memberPageQuery(search: URLSearchParams): MemberPageQuery {
  const marketing = search.get('marketing');
  const leave = search.get('leave');
  return {
    marketing:
      marketing === 'saved' || marketing === 'error' ? marketing : null,
    leave: leave === 'confirm' || leave === 'error' ? leave : null,
  };
}

export type MemberPageState =
  | 'signed-out'
  | 'unavailable'
  | 'signed-in-no-email'
  | 'email-pending'
  | 'verified'
  | 'left'
  | 'disqualified';

/**
 * Which state of `/me` a request sees, from the session, the
 * `member.dashboard` flag and the session member's own status. It mirrors
 * the JoinBlock's states (E4-02): verified, pending, and every other status
 * as signed in with no e-mail; a left or disqualified member sees that.
 * With the flag off a session sees the unavailable state, and the page reads
 * no member data for it.
 */
export function memberPageState(input: {
  readonly signedIn: boolean;
  readonly dashboardEnabled: boolean;
  readonly member: {
    readonly status: string;
    readonly verified: boolean;
  } | null;
}): MemberPageState {
  if (!input.signedIn) return 'signed-out';
  if (!input.dashboardEnabled) return 'unavailable';
  const { member } = input;
  if (member === null) return 'signed-in-no-email';
  if (member.status === 'unsubscribed') return 'left';
  if (member.status === 'disqualified') return 'disqualified';
  if (member.verified) return 'verified';
  if (member.status === 'pending') return 'email-pending';
  return 'signed-in-no-email';
}

/** The e-mail status `/me` shows: never the address, only its status. */
export type MemberInboxStatus = 'verified' | 'pending' | 'none';

/**
 * Which e-mail status `/me` shows for a page state, or `null` when the page
 * shows no e-mail section (signed out, unavailable, left, disqualified).
 */
export function memberInboxStatus(
  state: MemberPageState,
): MemberInboxStatus | null {
  switch (state) {
    case 'verified':
      return 'verified';
    case 'email-pending':
      return 'pending';
    case 'signed-in-no-email':
      return 'none';
    default:
      return null;
  }
}
