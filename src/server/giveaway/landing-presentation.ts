import { landingCopy } from '../../copy/landing.ts';
import { pageCopy } from '../languages/copy.ts';
import { formatLanguageDate } from '../languages/locale.ts';
import type { PageLanguage } from '../languages/routes.ts';
import type { GiveawayBoxPolicy } from './age-policy.ts';
import type { RulesRevision } from './rules.ts';

export function landingGiveaway(
  rules: Pick<
    RulesRevision,
    'html' | 'rulesVersion' | 'prizeCount' | 'prizeApproxRetailValueEur'
  >,
  referralEnabled: boolean,
  policy: GiveawayBoxPolicy,
  context?: PageLanguage,
) {
  const copy = pageCopy(context, 'landing', { landingCopy }).landingCopy
    .rewards;
  // The published article supplies the date, including when a newer revision
  // supersedes it. Match the draw sentence in the validated, hashed article.
  const date =
    /\bWinners are drawn on <strong>(\d{1,2} [A-Za-z]+ \d{4})<\/strong>/u.exec(
      rules.html,
    )?.[1];
  if (date === undefined) {
    throw new Error(
      `Giveaway rules ${rules.rulesVersion} are missing the draw date.`,
    );
  }

  const entry = policy.boxRequiredForEveryone
    ? copy.optInEntry
    : referralEnabled
      ? copy.legacyEntries
      : copy.legacyOwnEntry;
  const ownEntryCondition = policy.boxRequiredForEveryone
    ? null
    : copy.legacyOwnEntryCondition;
  let referralEntry = null;
  if (referralEnabled) {
    if (policy.boxRequiredForEveryone) {
      referralEntry = policy.referralEntryWithoutGiveawayBox
        ? copy.friendOptInOptional
        : copy.friendOptInRequired;
    } else if (!policy.referralEntryWithoutGiveawayBox) {
      referralEntry = copy.legacyFriendEntryCondition;
    }
  }

  return {
    heading: copy.prize(rules),
    prizeCount: rules.prizeCount,
    drawDate: copy.draw(
      context === undefined || context.language === 'en'
        ? date
        : formatLanguageDate(context.language, `${date} UTC`, {
            dateStyle: 'long',
          }),
    ),
    entry,
    ownEntryCondition,
    referralEntry,
  };
}
