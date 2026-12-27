import { landingCopy } from '../../copy/landing.ts';
import type { RulesRevision } from './rules.ts';

export function landingGiveaway(
  rules: Pick<
    RulesRevision,
    'html' | 'rulesVersion' | 'prizeCount' | 'prizeApproxRetailValueEur'
  >,
  referralEnabled: boolean,
) {
  const copy = landingCopy.rewards;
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

  const entry = referralEnabled ? copy.legacyEntries : copy.legacyOwnEntry;

  return {
    heading: copy.prize(rules),
    prizeCount: rules.prizeCount,
    drawDate: copy.draw(date),
    entry,
  };
}
