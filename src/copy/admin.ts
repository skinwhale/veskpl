export const adminCopy = {
  authenticationRequired: 'Authentication required.',
  invalidRequest: 'The request could not be processed.',
  temporarilyUnavailable: 'The review queue is temporarily unavailable.',
  exportUnavailable: 'The export is temporarily unavailable.',
  healthUnavailable: 'The health view is temporarily unavailable.',
  // E11.7-02: voiding and un-voiding a referral.
  referralVoidInvalid:
    'Send the referred member’s SteamID64 (17 digits) and a reason: one line of 1 to 200 characters, with no email or IP address.',
  referralNotFound: 'No referral exists for that subscriber.',
  referralAlreadyVoided: 'That referral is already voided.',
  referralNotVoided: 'That referral is not voided.',
  referralNotChangeable:
    'That referral cannot be changed: it was rejected, or its referrer is disqualified, being erased or erased.',
  referralVoidUnavailable: 'The referral command is temporarily unavailable.',
  // E8-01: the member lookup and the admin write limit.
  memberLookupInvalid:
    'Send exactly one of steam_id64 (17 digits) or email (a valid address).',
  memberLookupUnavailable: 'The member lookup is temporarily unavailable.',
  writeRateLimited:
    'Too many admin requests from this network. Try again later.',
  writeLimitUnavailable:
    'Admin requests that change or look up data are temporarily unavailable.',
  // E11.7-06: the partner review, contract and lifecycle commands.
  partnerInput: {
    partnerId: 'Name the partner by its id.',
    actor: 'A human actor is required.',
    date: 'Write the date as YYYY-MM-DD, using a real calendar date.',
    contractVersion:
      'A contract version is 1 to 50 letters, digits, dots, dashes or underscores, starting with a letter or digit. It cannot contain an IP address.',
    contractReference:
      'A contract reference is one line of 1 to 200 characters, with no email or IP address.',
    signedInFuture: 'A contract cannot be signed in the future.',
    signedBeforeSent: 'A contract cannot be signed before it was sent.',
    status:
      'A status is one of applied, approved, contract_sent, active, paused, terminated or rejected.',
    type: 'Choose creator, community or vendor.',
    code: 'This partner command requires a valid code and an eligible application.',
    legacyApplication:
      'This application must be submitted again using the current form.',
    notes: 'Notes are 1 to 2,000 characters, with no email or IP address.',
  },
  partnerListInvalid:
    'Filter by status, type, since (YYYY-MM-DD), stale=true or after, each at most once.',
  partnerBodyInvalid: 'The request body does not match this partner command.',
  partnerSignupLinkUnavailable:
    'A sign-up link requires an eligible partner without a linked Steam account.',
  partnerNotFound: 'No partner application exists with that id.',
  partnerPurged:
    'That application’s personal data has been purged, so it cannot change.',
  partnerWrongStatus: (status: string) =>
    `That command does not apply to a partner whose status is ${status}.`,
  partnerCodeRefusal: {
    // Approved by the founder on 2026-12-29 (P-007).
    format: 'That code is not 6 to 16 letters and digits without I, O, 0 or 1.',
    blocked: 'That code is on the blocklist.',
    taken: 'That code is already registered.',
  },
  partnerCodeAlternatives: (alternatives: readonly string[]) =>
    alternatives.length === 0
      ? 'No alternative is available.'
      : `Available instead: ${alternatives.join(', ')}.`,
  partnerUnavailable: 'The partner command is temporarily unavailable.',
  partnerExportUnavailable: 'The partners export is temporarily unavailable.',
  // E11.7-16: partners announce.
  partnerAnnouncement: {
    bodyInvalid:
      'Send { "id": "<announcement id>" } and, for a dry run, "dry_run": true.',
    notFound:
      'No announcement exists with that id in src/content/partner-announcements/.',
    invalid: (problems: readonly string[]) =>
      `That announcement breaks its rules: ${problems.join('; ')}.`,
    flagsOff: (flags: readonly string[]) =>
      `Nothing was queued: these flags are off: ${flags.join(', ')}.`,
    unavailable: 'The announcement command is temporarily unavailable.',
  },
  // E11.8-02: the per-platform signup report.
  sourceReport: {
    query:
      'Name the range as from=YYYY-MM-DD and to=YYYY-MM-DD, each once, and nothing else.',
    range:
      'The range must run from a real calendar date to the same date or a later one.',
    tooManyRows:
      'That range holds more rows than one report prints. Choose a shorter range.',
    actor: 'A human actor is required.',
    unavailable: 'The source report is temporarily unavailable.',
    retention:
      'UTM values are kept for 12 months, so this report covers only signups whose values are still held. Erased members and pending erasures are not counted.',
  },
  // E4-09: the activity check, the entry decisions and the winner checks.
  giveaway: {
    activityCheckInvalid: 'Send an empty JSON object.',
    // E8-04: the grounds are FOUNDER-INPUT P-057. No completed trade is
    // never a ground.
    entryReviewInvalid:
      'Send { "decision": "kept" } or { "decision": "excluded", "ground", "reason" }. The ground is self_referral, duplicate_identity or fake_account, and a kept entry has none. The reason is one line of 1 to 200 characters, with no email or IP address. A friend with no completed trade is never a ground on its own.',
    awardCheckInvalid:
      'Send { "check": "identity" or "trade", "outcome": "passed" or "failed" }.',
    awardReplaceInvalid: 'Send { "reason": "identity", "x_entry" or "trade" }.',
    notFound: 'Nothing exists with that id.',
    conflict:
      'That decision cannot be recorded now: it is already recorded, it does not apply to this record in its state, or the activity check or a draw snapshot has closed it.',
    tooEarly: 'The trade check can be recorded only once the hold has ended.',
    unavailable: 'The giveaway command is temporarily unavailable.',
    // E8-03: the activity-check import and the winner view. A refused file is
    // named by its line only; nothing from the file is repeated.
    activityImportInvalid:
      'Send the activity file as a text/csv body of at most 8 MiB and 100,000 rows.',
    activityImportLine: (line: number) =>
      `The activity file is refused at line ${String(line)}. Each line after the header steam_id64,first_trade_at,completed_trades holds one SteamID64 once, a UTC first trade time ending in Z (empty exactly when the count is 0) and a completed trade count, unquoted.`,
    activityImportTooEarly:
      'The activity file is accepted only once Giveaway 1 entries have closed.',
    activityImportClosed:
      'The activity file is no longer accepted: the activity check is recorded or a draw snapshot is committed.',
    // E8-04: what the list means. Grounds: FOUNDER-INPUT P-057.
    activityListNotice:
      'A friend on this list is missing from the activity file or has no completed trade. That only starts a check and is never a ground to exclude the entry. Exclude an entry only for self_referral, duplicate_identity or fake_account.',
    activityListInvalid:
      'Send no query, or only cursor set to the next_cursor of the previous page.',
    xPostInvalid: 'Send { "outcome": "passed" or "failed" }.',
  },
} as const;
