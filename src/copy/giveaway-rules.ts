export const giveawayRulesCopy = {
  archivedNoticeBeforeLink:
    'This is an earlier version of our giveaway rules. It has been replaced and is kept here unchanged as a record. Some details in it are no longer accurate. The rules in force are at ',
  // The link text is the rules address on `site.canonicalHost` (E4-09 item 8).
  archivedNoticeLink: (host: string) => `${host}/giveaway/rules`,
  archivedNoticeAfterLink: '.',
} as const;
