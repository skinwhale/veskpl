export const campaignFlagRegistry = Object.freeze({
  'signup.enabled': false,
  'referral.enabled': false,
  // E4-12: the public leaderboard. Off until the founder turns it on; off,
  // /leaderboard shows the paused card and /api/leaderboard answers 503.
  'leaderboard.public': false,
  // Everything public about Giveaway 1. Off until the founder turns it on; off,
  // no page names the giveaway and its pages answer 404
  // (docs/modules/giveaway.md#hidden-giveaway).
  'giveaway.visible': false,
  'giveaway.open': false,
  'member.dashboard': false,
  'email.broadcast': false,
  // The partner programme incident lever. Off pauses applications and
  // defers activation effects (docs/features/partner-programme.md#feature-flag).
  'partners.enabled': false,
  // E11.7-13: the partner digest. Off until the founder turns it on; off, no
  // digest is queued or sent (docs/features/partner-programme.md#feature-flag).
  'partners.digest': false,
  // E11.7-16: partner announcements. Off until the founder turns it on; off,
  // nothing is queued or sent and the command refuses
  // (docs/features/partner-programme.md#partner-announcements).
  'partners.announcements': false,
  // E11.8-03: the founder note in the weekly update. Off until the founder
  // turns it on; off, no run records a note and the weekly update is exactly
  // as before (docs/features/email-campaign.md#the-founder-note-e118-03).
  'email.weekly_note': false,
  'comparison.enabled': false,
  'auth.steam': true,
  // E4-03: persona, avatar and the limited-account check. Off, sign-in and
  // joining are exactly as E4-02 left them (docs/features/README.md).
  'steam.profile': false,
  'email.launch_announcement': false,
  // E4-08: the X-share and Discord-join entries on /me and the Discord bot.
  'giveaway.social_entries': false,
  // E5-18: every figure that lands in the bank (the hero's What you keep card
  // and the comparison section). Off until the payment provider confirms the
  // withdrawal fee (FOUNDER-INPUT P-009, OQ-04); off, the hero renders without
  // the card, the comparison section is not rendered and no menu or footer
  // link points at it (docs/features/README.md).
  'payout.figures': false,
} as const);

export type FlagKey = keyof typeof campaignFlagRegistry;

export const campaignFlagKeys = Object.freeze(
  Object.keys(campaignFlagRegistry) as FlagKey[],
);

export function isFlagKey(key: string): key is FlagKey {
  return Object.hasOwn(campaignFlagRegistry, key);
}
